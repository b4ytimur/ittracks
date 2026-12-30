# Private server with Tailscale

Run your own ittracks on a Mac, a home server or a small VPS, and reach it only from your own devices. [Tailscale](https://tailscale.com) puts your devices on a private network of their own (your *tailnet*), and Tailscale Serve gives the app an HTTPS address on it, such as `https://habits.tail1234.ts.net`. Nothing is opened to the internet: the app listens only on the server itself, and only devices signed in to your tailnet can reach the address.

HTTPS matters because phones add the app to the Home Screen and send reminders only over HTTPS.

The Tailscale steps follow Tailscale's documentation as of November 2026. If a label has moved, their pages on [Serve](https://tailscale.com/docs/features/tailscale-serve) and [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) have the current one.

## What you need

- A machine that stays on, with Docker: Docker Desktop on a Mac, Docker Engine with the Compose plugin on Linux. It also needs git.
- A free Tailscale account, and the Tailscale app on the server and on every phone and computer you'll use ittracks from.

| Machine | Good for | Watch out for |
| --- | --- | --- |
| Mac | Trying it on a computer you already leave on | While it sleeps or is away, the app can't be reached and reminders don't go out |
| Home server | Always on, and the data stays at home | A power or internet cut at home |
| Small VPS | Always on, wherever you are | The data sits on a rented machine. Close its firewall (see [On a VPS](#on-a-vps)) |

## 1. Set up Tailscale

1. Install Tailscale on the server and sign in.
   - **Mac**: Tailscale recommends its Standalone app from [pkgs.tailscale.com](https://pkgs.tailscale.com/stable/#macos); the Mac App Store app works too. To get the `tailscale` command with the Standalone app (macOS 13 or later), open Tailscale's **Settings**, find **CLI integration**, press **Show me how**, then **Install Now**. With the App Store app, add `alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"` to `~/.zshrc` instead.
   - **Linux** (home server or VPS): run `curl -fsSL https://tailscale.com/install.sh | sh`, then `sudo tailscale up`, and open the link it prints to sign in.
2. Install Tailscale on your phone and your other computers, and sign in with the same account.
3. In the [admin console](https://console.tailscale.com/admin/machines), give the server a name that says nothing about you, such as `habits`, from its **⋯** menu on the Machines page. The name becomes part of the app's address, and the next step publishes it.
4. On the [DNS page](https://console.tailscale.com/admin/dns), turn on **MagicDNS** if it is off, then under **HTTPS Certificates** select **Enable HTTPS**. Tailscale asks you to acknowledge that your machine names and your tailnet's DNS name will be published in a public certificate log. That log holds the address's name only: the app and your data stay private.

If you skip step 4, the command in the next section offers a link to turn HTTPS on.

## 2. Give the app an address

On the server (on Linux, put `sudo` in front of every `tailscale` command):

```sh
tailscale serve --bg 3000
```

It prints the app's address:

```text
Available within your tailnet:

https://habits.tail1234.ts.net/
|-- proxy http://127.0.0.1:3000
```

Tailscale now passes HTTPS requests from your tailnet to port 3000 on the server itself, with a certificate Tailscale provides. `--bg` keeps this running after you close the terminal, and brings it back after a restart. Until the app runs (next section), the address answers with an error.

## 3. Install and start ittracks

```sh
git clone https://github.com/ittracks/ittracks.git
cd ittracks
mkdir data
```

In that folder, make a file named `.env` (for example with `nano .env`) holding this line, with the address from section 2 and no slash at the end:

```sh
ORIGIN=https://habits.tail1234.ts.net
```

- `ORIGIN` is the address you open the app at. Signing in, links and the AI assistant setup use it.
- Leave `BIND_ADDRESS` out. Docker then opens the app's port on the server itself only, where Tailscale reaches it. `BIND_ADDRESS=0.0.0.0` opens port 3000 on every network the machine is on. On a VPS that is the internet, and Docker's ports get past firewalls such as ufw.
- Optional: `ALLOWED_HOSTS=habits.tail1234.ts.net` makes the server answer only to that host name (and `ORIGIN`'s), which protects it against DNS rebinding: a web page that points its own name at your server. List several with commas, with a port where it isn't 80 or 443. Behind nginx or another proxy, pass the original host on (`proxy_set_header Host $host;`). A refused host gets "This ittracks server doesn't answer to that address", and the server log names the host to add.

Then start it:

```sh
docker compose up -d --build
```

The first build takes a few minutes. Open the address on any device in your tailnet, and create the account for your server.

Open the app at its `https://…ts.net` address. On the server itself `http://localhost:3000` works too, also without internet or with Tailscale off: sign in there once more, as each address keeps its own sign-in. At any other address the pages load, but signing in and saving fail, because it doesn't match `ORIGIN`. If you set `ALLOWED_HOSTS`, list `localhost:3000` in it as well.

`.env` and `data` are yours: git ignores both, so [updates](#updates) never touch them.

### If ittracks already runs on this machine

Your data stays where it is; only the address changes. Make a copy first (**Settings → Data → Backups → Back up now**), and check that no device says something is **waiting to sync**: what waits belongs to the old address. Then, in the ittracks folder, make the `.env` file above, run `docker compose up -d`, and open the new address. Sign in once more on each device, and change the bookmarks: at the old address the pages load, but saving fails, unless it is `http://localhost:3000` on the server itself.

AI assistants on the same machine can keep `http://localhost:3000`: they use a key, which works at either address.

### On a Mac

- In Docker Desktop, open **Settings → General** and turn on **Start Docker Desktop when you sign in to your computer**. Once Docker runs, the app starts by itself. Docker Desktop runs only while you are signed in to the Mac, so stay signed in.
- Keep the Mac awake: in **System Settings → Energy**, turn on **Prevent automatic sleeping when the display is off**. On a laptop it is under **Battery → Options…**, and works only on the power adapter. A closed lid still puts most laptops to sleep.

### On a VPS

The app's port is closed to the internet, but the VPS still answers SSH there. In your provider's firewall, allow nothing in except SSH. Once Tailscale runs on the VPS, you can SSH to its tailnet name instead (`ssh you@habits`) and close SSH to the internet too. Keep the provider's web console as a way back in, in case Tailscale stops.

## 4. Check that nothing is public

- `docker compose ps` shows the port as `127.0.0.1:3000->3000/tcp`. If it shows `0.0.0.0:3000`, take `BIND_ADDRESS` out of `.env` and run `docker compose up -d`. If `.env` doesn't set it, your copy is from before that was the default: [update](#updates) it, or put `BIND_ADDRESS=127.0.0.1` in `.env`.
- `tailscale serve status` shows your address and the proxy to `http://127.0.0.1:3000`.
- Never run `tailscale funnel` for this app. Funnel is the Tailscale feature that puts a service on the public internet; Serve keeps it in your tailnet.
- On your phone, turn Tailscale off and open the address in a private browser tab: it should not load. (A private tab, because the installed app keeps an offline copy of pages it has shown.)
- On a VPS, from a device that isn't in your tailnet, `http://<the VPS's public IP>:3000` should not load either.

Every device in your tailnet can reach the sign-in page, and your ittracks password protects the rest. After five wrong passwords in a row the next try has to wait, longer each time, up to 15 minutes; devices that are signed in stay signed in. In a personal tailnet those are only your devices. If you share the machine or invite people to your tailnet, Tailscale's [private server guide](https://tailscale.com/docs/solutions/host-private-server-docker) shows how to limit who can reach it.

## Your phone

1. Install Tailscale, sign in, and turn it on. iPhone and Android run one VPN at a time, so turn off any other VPN app, and its auto-connect or kill switch, while you use ittracks.
2. Open the address. On iPhone and iPad, in Safari, press Share, then **Add to Home Screen**, and from now on open ittracks from its Home Screen icon. On Android, in Chrome's menu, choose **Add to Home screen** or **Install app**.
3. Open it from the icon. If it asks, sign in once more: a Home Screen app can keep its own sign-in, apart from the browser's.

On iPhone and iPad, while Tailscale is on it stays connected through restarts and updates (Tailscale's VPN On Demand). Don't add **VPN On Demand** rules of your own: they replace that, and a rule such as **Never** disconnects Tailscale, so the app can't reach your server.

### Without a connection

While the server can't be reached (no internet, the Mac sleeps, or the phone's Tailscale is off), the app works from the phone, and the line above the tabs says so. Each time you open it with the server there, it gets ready for this:

- **Today and its logs**, and the lists and logs of the next 3 days. A new day opens on its own list, made as if everything due before it gets done. After those 3 days Today stays on the last list, and the line above the tabs names its day.
- **Pages to look things up in**: Habits, each habit with its chain and stats, Stats, History, Library, Identities, Look ahead and Settings, as they were within the half day before. Any other page you opened before opens too.
- What you log waits on the phone and is sent once the server answers ([Logging](logging.md#the-log-screen)). It counts for the day and the time you logged it, also when the server slept through that day. Closing the app meanwhile loses nothing.

These need the server: signing in, making or changing habits, Tasks and settings, new numbers in Stats, showing private habits, and reminders. A page that isn't on the phone says that the server doesn't answer, and opens by itself once it does. Private habits hidden behind the passcode are never kept on the phone, and signing out deletes what is.

### Reminders

Reminders need HTTPS, which the address gives them. They haven't been tested over Tailscale yet, so try one when you set up:

1. In the app opened from the Home Screen, go to **Settings → Reminders**, press **Turn on**, and allow notifications.
2. Press **Send a test**.

How a reminder travels: the server hands it to Apple's or Google's push service, which delivers it to the phone. So it arrives even while the phone's Tailscale is off, as long as the server can reach the internet. The **Done**, **Minimum** and **Snooze** buttons on it call your server, so they need Tailscale connected; when the server can't be reached, pressing one opens the app instead. iPhone and iPad show no buttons on a reminder from the Home Screen app: tap it to open Today.

Reminders go out only while the server runs. One the server missed by more than two hours (a Mac that slept, say) is dropped, not sent late.

If the test doesn't arrive: on Android, check that notifications are allowed for ittracks (or for Chrome) in the phone's settings. On iPhone, check you opened the app from its Home Screen icon and not in Safari, and that **Settings → Notifications → ittracks** allows notifications. Then look for `Push refused` in `docker compose logs ittracks`: it names the push service and its reason.

## AI assistants (MCP)

The MCP server is a file that runs on the computer where your assistant runs (Claude Desktop, Claude Code, Cursor), not on the ittracks server. So that computer needs Tailscale too. Set it up as in [Integrations](integrations.md#set-it-up), with your address as `ITTRACKS_URL`:

```sh
claude mcp add ittracks -e ITTRACKS_URL=https://habits.tail1234.ts.net -e ITTRACKS_KEY=itk_… -- node /path/to/ittracks-mcp.mjs
```

**Settings → Other apps → AI assistants** fills in the address for you, in the Claude Desktop extension too, because it comes from `ORIGIN`.

Claude on the web and in the phone apps can't reach a tailnet. Don't use Tailscale Funnel to get around that: it would make your server public.

## Data and backups

Everything is in the `data` folder next to `docker-compose.yml`. `ittracks.db` holds your habits, logs, notes and settings, your login and keys, and the server's push keys. While the app runs, `ittracks.db-wal` and `ittracks.db-shm` sit next to it. A `speech` folder is there once you turn on [Hold the + to talk](settings.md#say-anything); it holds nothing of yours and needs no copy.

The app writes to the database while it runs, so a copy of `ittracks.db` alone, taken then, can miss changes or be broken. Let the app make its copies, or copy by hand one of the two ways below.

### Automatic backups

In **Settings → Data → Backups**, pick how often and how many copies to keep. The default folder, `/data/backups`, is `data/backups` next to `docker-compose.yml`. Each copy is a whole database, such as `ittracks-backup-2026-11-26T15-13-04Z.db`. See [Settings](settings.md#backups-line) for the rules.

`data/backups` is on the same disk as the database, so it helps with a bad update or a mistake, not with a dead disk. For that, put the copies on another drive. The app runs in a container and sees only folders mounted into it, so mount the drive's folder first. In `docker-compose.yml`, under `volumes:`, add a line with the folder on the server, a colon, and the path the app will see:

```yaml
    volumes:
      - ./data:/data
      - /Volumes/Backup/ittracks:/backups
```

On Linux the drive's folder is under `/mnt` or `/media` instead. Run `docker compose up -d`, then set the folder to `/backups` in Settings. A folder the container can't keep, such as `/backups` before it is mounted, is refused. If the drive is not connected when a copy is due, nothing is written and the line says so.

A cloud-synced folder (iCloud Drive, Dropbox, a NAS share) works the same way: mount it, then set its path.

### By hand

With the app stopped, copy the whole folder:

```sh
docker compose stop
cp -R data ~/ittracks-backup-$(date +%F)
docker compose start
```

With the app running, let it write a consistent copy into `data`:

```sh
docker compose exec ittracks node -e "require('better-sqlite3')('/data/ittracks.db').backup('/data/backup-$(date +%F).db')"
```

Then move the copy off the machine: to another computer, a drive, or cloud storage. On Linux the file belongs to root, so move it with `sudo mv`. Time Machine and other file backups are fine for these copies; don't count on them for the live database.

To back up on a schedule without the app, put that command (with `-T` after `exec`) in a script that starts with `cd` to the ittracks folder, and run the script from cron.

**Settings → Data → Everything (JSON)** is another backup: your account's data, which imports on any ittracks server. It leaves out your login, keys and reminder devices, so it suits moving to a new server more than restoring this one. See [Export and import](integrations.md#export-and-import).

### Restore

```sh
docker compose stop
rm -f data/ittracks.db-wal data/ittracks.db-shm
cp data/backups/ittracks-backup-2026-11-26T15-13-04Z.db data/ittracks.db
docker compose start
```

Put the name of the copy you want in the `cp` line: one from `data/backups`, from the folder you set for automatic backups, or one you made by hand. Delete the `-wal` and `-shm` files first: they belong to the database you are replacing. On Linux, put `sudo` in front of `rm` and `cp`.

## Updates

Back up first (**Back up now** under Backups), then:

```sh
cd ittracks
git log --oneline -1          # note the version you are on
git pull
docker compose up -d --build
docker compose logs --tail 20 ittracks
```

If you open the app at the machine's address on your home network (`http://192.168.1.20:3000`, say), put `BIND_ADDRESS=0.0.0.0` in `.env` before you update: Docker used to open the port on every network, and now opens it on the machine itself only.

Database changes run by themselves when the app starts. `docker image prune` frees the space old builds take.

An update can change the database so that an older version can't read it. To go back, use both the older code and the backup from before the update: `git checkout <the version you noted>`, [restore](#restore) the backup, and run `docker compose up -d --build`. `git checkout main` returns to the latest version later.

## A forgotten password

There is no reset by email: a new password is set on the server, by whoever can run commands there. In the ittracks folder:

```sh
docker compose exec ittracks node scripts/set-password.mjs --reset <username>
```

1. Put the name you sign in with in place of `<username>`. A name that isn't there is refused, and the names that are there are listed.
2. Type the new password, at least 8 characters, then type it again. Neither shows as you type, and it is never printed or written to a log.
3. Every device signed in as that account is signed out. Sign in on each with the new password; what was logged offline on a phone waits there and is sent once it is signed in again. Keys for other apps keep working: revoke those in the app, under **Settings → Other apps → Keys**.

Without a terminal to type in (a script, say), put the new password in the `ITTRACKS_NEW_PASSWORD` environment variable instead, for example with `docker compose exec -e ITTRACKS_NEW_PASSWORD ittracks …` after setting it in the shell. A command line with the password written in it stays in the shell's history, so prefer typing it when you can.

Data that came from the ittracks desktop app has no password at all. Run the same command without `--reset` to give it a username and a password; the login page says so when you try to sign in to it.

## Turn it off

- Stop the app: `docker compose down`. The `data` folder stays.
- Stop the address: `tailscale serve --https=443 off`, or `tailscale serve reset` to clear all of Tailscale Serve's settings on that machine.

## When something is wrong

| What you see | What to do |
| --- | --- |
| Signing in does nothing, or it says "this page isn't at the address this ittracks server is set up for" (in older versions "Cross-site POST form submissions are forbidden") | You opened the app at an address other than `ORIGIN`. Use the `ts.net` address, on the server itself also `http://localhost:3000`, or correct `.env` and run `docker compose up -d` |
| The app opens on the server, but not at its home network address from another device | Docker opens the port on the server itself only. Use the `ts.net` address, or put `BIND_ADDRESS=0.0.0.0` in `.env` and run `docker compose up -d` |
| The address doesn't load at all | Check Tailscale is on, on that device, and that MagicDNS is on in the admin console |
| The address answers with an error | Check the app runs: `docker compose ps`, then `docker compose logs ittracks` |
| A certificate warning | Check **Enable HTTPS** on the admin console's DNS page |
| A change to `.env` has no effect | Run `docker compose up -d`. A restart alone keeps the old settings |
| "Wrong username or password", and the password is forgotten | Set a new one on the server: [A forgotten password](#a-forgotten-password) |
