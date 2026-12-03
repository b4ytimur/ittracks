#!/usr/bin/env python3
"""A stand-in Linux notification server for the desktop spike's checks.

It owns org.freedesktop.Notifications on the session bus and writes one JSON line per Notify
call to the file given as the first argument, so a headless run can prove the app asked the
desktop to show a notification. Run it inside the same `dbus-run-session` as the app.
"""
import json
import sys

from gi.repository import Gio, GLib

LOG = sys.argv[1]
XML = """
<node>
  <interface name="org.freedesktop.Notifications">
    <method name="GetCapabilities"><arg type="as" direction="out"/></method>
    <method name="Notify">
      <arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/>
      <arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="as" direction="in"/>
      <arg type="a{sv}" direction="in"/><arg type="i" direction="in"/>
      <arg type="u" direction="out"/>
    </method>
    <method name="CloseNotification"><arg type="u" direction="in"/></method>
    <method name="GetServerInformation">
      <arg type="s" direction="out"/><arg type="s" direction="out"/>
      <arg type="s" direction="out"/><arg type="s" direction="out"/>
    </method>
  </interface>
</node>
"""
last_id = 0
owned = False


def on_call(conn, sender, path, iface, method, params, invocation):
    global last_id
    if method == "GetCapabilities":
        invocation.return_value(GLib.Variant("(as)", (["body", "actions"],)))
    elif method == "Notify":
        app, _replaces, _icon, summary, body, actions, _hints, _timeout = params.unpack()
        last_id += 1
        with open(LOG, "a") as f:
            f.write(json.dumps({"app": app, "summary": summary, "body": body, "actions": actions}) + "\n")
        invocation.return_value(GLib.Variant("(u)", (last_id,)))
    elif method == "CloseNotification":
        invocation.return_value(None)
    elif method == "GetServerInformation":
        invocation.return_value(GLib.Variant("(ssss)", ("stub", "ittracks", "1", "1.2")))


def on_bus(conn, _name):
    info = Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0]
    conn.register_object("/org/freedesktop/Notifications", info, on_call, None, None)


def on_owned(*_):
    global owned
    owned = True


def on_lost(*_):
    # Losing the name after owning it means the session bus is going away: a normal end.
    sys.exit(0 if owned else "could not own org.freedesktop.Notifications")


Gio.bus_own_name(Gio.BusType.SESSION, "org.freedesktop.Notifications", Gio.BusNameOwnerFlags.NONE, on_bus, on_owned, on_lost)
GLib.MainLoop().run()
