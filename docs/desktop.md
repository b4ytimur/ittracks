# Desktop app (technical preview)

ittracks runs as an app on your own computer: no server to set up, no account, no questions at the first start. Your habits stay on this computer.

This preview is not signed by Apple or Microsoft yet, so macOS and Windows warn the first time you open it. The steps below get past that once. See the [Code signing policy](code-signing.md) and [Privacy](privacy.md).

## Download

Open the newest release on the [Releases page](https://github.com/b4ytimur/ittracks/releases) and pick your file under **Assets**:

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or later) | `ittracks-<version>-mac-arm64.dmg` |
| Mac with an Intel processor | `ittracks-<version>-mac-x64.dmg` |
| Windows 10 or 11, x64 | `ittracks-<version>-win-x64.exe` |
| Ubuntu or Debian, x64 | `ittracks-<version>-linux-amd64.deb` |

To check which Mac you have, choose Apple menu › **About This Mac**: **Chip** means Apple silicon, **Processor** means Intel.

## Mac

1. Open the `.dmg` and drag **ittracks** onto **Applications**. Always open it from Applications: macOS runs an app opened from the disk image or from Downloads out of a random read-only copy (App Translocation).
2. Open ittracks from Applications. macOS says it can't check the app and doesn't open it. Close that message.
3. Choose Apple menu › **System Settings**, then **Privacy & Security** in the sidebar. Under **Security**, next to the line about ittracks, click **Open Anyway**. The button is there for about an hour after step 2.
4. Enter your login password and confirm. ittracks opens, and from now on opens normally.

These steps are for the first install. ittracks in Applications installs its own updates (see Updates). If you install a new version by hand instead, do steps 2 to 4 again.

**Reminders on a Mac.** When you switch on reminders, ittracks sends a "Reminders are on" notification and macOS asks whether ittracks may send notifications: click **Allow**. If you clicked Don't Allow, or reminders don't show, turn on **Allow notifications** for ittracks under **System Settings › Notifications**; ittracks can't tell that they are off. Reminders show while ittracks is open; the Mac app has no Start at login.

## Windows

1. Run `ittracks-<version>-win-x64.exe`. Windows says **Windows protected your PC**. Click **More info**, then **Run anyway**.
2. The installer shows a short notice: your data stays on this computer, the update check asks GitHub for new versions (you can turn it off in Settings), and the license. Click **I Agree**.
3. ittracks installs for your user only (no administrator password) and opens. Next time, start it from the Start menu.

**Smart App Control.** This preview can't run while Smart App Control is on: ittracks then says Windows blocked part of it. To check, open **Windows Security › App & browser control › Smart App Control settings**. Most PCs have it off; a new Windows 11 installation may have it on or in evaluation mode.

**Reminders on Windows.** With reminders on, closing the window keeps ittracks in the tray so reminders can show; quit it from the tray icon. Switching on your first reminder offers Start at login.

## Linux (Ubuntu, Debian)

Install the package from the folder you downloaded it to:

```sh
sudo apt install ./ittracks-<version>-linux-amd64.deb
```

Open **ittracks** from the app menu, or run `ittracks`. Reminders and Start at login work as on Windows: closing the window keeps ittracks in the tray while reminders are on. On GNOME the tray needs the AppIndicator extension, which Ubuntu includes.

## Updates

ittracks looks for a new version a little after it starts, then once a day. Nothing downloads or installs without asking.

| | What happens |
| --- | --- |
| Windows | ittracks asks whether to download the new version, then whether to restart now or when you quit. It installs while ittracks is closed. |
| Mac | The same as Windows when ittracks is in Applications, or another folder your account can change: it replaces itself while it is closed and opens the new version. If the new version doesn't start, ittracks puts the old one back, says so, and offers that version only as a download from then on. Opened from the disk image or Downloads, or from a folder your account can't change, ittracks says a new version is out and opens its download page instead. |
| Linux | ittracks says a new version is out and opens its download page. Install it over the old one, the same way as the first time. |

Your data stays where it is. Before a new version changes the way your data is stored, ittracks copies it into the `pre-update` folder in the backups folder. If a new version doesn't start, ittracks names the version that worked and offers its download page.

The update check asks GitHub for the newest release. To stop it, turn off **Settings › This app › Check for updates**; then look on the [Releases page](https://github.com/b4ytimur/ittracks/releases) yourself.

## Where your data is

| | Data and backups | Logs |
| --- | --- | --- |
| Mac | `~/Library/Application Support/ittracks/data` | `~/Library/Logs/ittracks` |
| Windows | `%LOCALAPPDATA%\ittracks\data` | `%LOCALAPPDATA%\ittracks\logs` |
| Linux | `~/.local/share/ittracks` | `~/.local/state/ittracks/logs` |

**File › Show Data Folder** and **File › Show Log Files** open them. Copies of your data are under **Settings › Data › Backups**, and **File › Restore a Backup…** puts one back (your data as it is now is kept first). ittracks refuses to start with its data inside iCloud Drive, OneDrive, another synced folder or a network drive, because a database there can be damaged.

To move your data from an ittracks server: download it there under **Settings → Data**, then restore it in the app.

## Reporting a problem

**Help › Report a Problem…** saves a report where you choose, shows it in your file manager and opens a new issue on GitHub in your browser, where you can attach it. The report is a zip with the app's versions, your system and the end of the two log files, with keys, secrets in links, email addresses and your user name taken out. Logs can still name your habits or pages, so look through it before you attach it. ittracks sends nothing itself. When the app closed without quitting, the next start offers the same report, and so does the window ittracks shows when it can't start.

## Removing ittracks

- **Mac**: drag ittracks from Applications to the Bin.
- **Windows**: **Settings › Apps › Installed apps**, then **Uninstall** next to ittracks.
- **Linux**: `sudo apt remove ittracks`.

Your data stays in the folders above, so installing again brings everything back. To delete it, use **Settings › Data › Delete all ittracks data on this computer** before you remove the app. It asks first, then deletes your habits and logs, every backup copy (also those in a backups folder you chose, leaving its other files), the log files and the app's settings, turns off Start at login, and closes. Download your data first if you want to keep a copy.
