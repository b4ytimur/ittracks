A technical preview of the ittracks desktop app: your habits on your own computer, with no server to set up.

**New since 1.0.0-beta.1:**

- **Themes:** thirteen to pick from under Settings › Look › Theme, and an editor for your own. The app has a new look throughout, on black in dark mode.
- **[To-dos](https://github.com/ittracks/ittracks/blob/main/docs/todos.md):** a card on Today for what is done once, written in one line, in English or German: "call the dentist mon 15:00". They can repeat, remind you and hold a list, and never count in your day or a streak.
- **[Focus timer](https://github.com/ittracks/ittracks/blob/main/docs/logging.md#the-focus-timer):** rounds and breaks that log their minutes to a habit, or keep them in History as focus time.
- **Private habits:** a passcode [hides them on every page](https://github.com/ittracks/ittracks/blob/main/docs/habits.md#hide-private-habits-on-screen), and a key for another app or an AI assistant reads them only if you allow it.
- **Logging:** each habit picks its button on Today, and picking Minimum, Target or Stretch on the log brings that level's plan. The button of a habit with Tasks is now **Log**, where it was **Same as last**; the habit's page changes it back.
- **Making habits:** hints and short tours, and what an AI assistant could set up can now be set up by hand.
- **AI assistants:** many logs at once with one undo, smaller changes to a plan, and clearer answers. A tool now refuses an argument it doesn't have, where it left it out before. The Claude Desktop extension downloads again. If you use your own copy of `ittracks-mcp.mjs`, download it again.
- **The Mac app installs its own updates**, starting with the version after this one.
- **Fixed in logging:** Undo puts a day back exactly as it was, also on a past day and after a reload. One tap never lowers what is already logged. A finished log can be corrected as often as you like.
- **Fixed in Stats:** missed days, routines and logs of several parts are counted right, so some numbers change. A weekly limit is the same all week. Stats opens much faster on years of data.
- **Fixed in routines, pauses and the archive:** a routine's day that was done no longer vanishes overnight, a note is never lost with its day, and changing an old day no longer turns the days a habit spent in the archive into misses.
- **Also fixed:** an app left open overnight shows the new day by itself, and on Linux the app no longer asks Google for a spelling dictionary when it starts. A page left open asks before it writes over what another device changed.
- **On your own server:** Settings › Account lists the devices signed in, each with Log out, and a new password logs the others out. Signing in waits after five wrong passwords. Reminders now reach iPhones and iPads, and the pages keep working while the server doesn't answer. Docker now opens the app on its own machine only: if you open it at the machine's address on your home network, [set `BIND_ADDRESS` before you update](https://github.com/ittracks/ittracks/blob/main/docs/private-server.md#updates).

**Updating from 1.0.0-beta.1:** your data stays where it is, and a copy is kept first. Windows offers the update in the app. On a Mac and on Linux, download it below and install it over the old one; a Mac asks for Open Anyway this one more time. ittracks has a new app id, so a Mac also asks again whether it may send notifications: click Allow if you use reminders.

**Install:** pick your file below, then follow [the install steps](https://github.com/ittracks/ittracks/blob/main/docs/desktop.md). The preview isn't signed by Apple or Microsoft yet:

- **Mac:** drag ittracks to Applications, then allow it once under System Settings › Privacy & Security › Open Anyway. From there it installs its own updates; a version installed by hand needs Open Anyway again.
- **Windows:** at "Windows protected your PC", click More info › Run anyway. It can't run while Smart App Control is on.
- **Linux:** `sudo apt install ./ittracks-<version>-linux-amd64.deb`

| Computer | File |
| --- | --- |
| Mac, Apple silicon | `…-mac-arm64.dmg` |
| Mac, Intel | `…-mac-x64.dmg` |
| Windows x64 | `…-win-x64.exe` |
| Ubuntu or Debian x64 | `…-linux-amd64.deb` |

The `.zip`, `.blockmap` and `latest*.yml` files are for the app's update check.

[Code signing policy](https://github.com/ittracks/ittracks/blob/main/docs/code-signing.md) · [Privacy](https://github.com/ittracks/ittracks/blob/main/docs/privacy.md)
