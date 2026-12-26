# Your own server

Run ittracks with Docker, and open it from any device you let in. For a server only your own devices can reach, over HTTPS, follow [Private server with Tailscale](private-server.md) instead: it goes step by step.

## Start it

```sh
git clone https://github.com/ittracks/ittracks.git
cd ittracks
docker compose up -d
```

The app listens on port 3000 of the machine it runs on, and keeps its database in `./data`. On first visit you create the account for your server.

Run it from a normal folder (not one reached through a symlink), so that Docker Desktop creates `./data` on your computer. Creating the folder first with `mkdir data` also works.

## Its address

Settings go in a file named `.env` next to `docker-compose.yml`:

| Setting | What it does |
| --- | --- |
| `ORIGIN` | The address you open the app at, such as `https://habits.example.org`. Links and the setup in Settings → AI assistants use it. Without it: `http://localhost:3000` |
| `BIND_ADDRESS` | `0.0.0.0` lets other devices reach port 3000. Without it, only the machine itself does |
| `ALLOWED_HOSTS` | The only host names the server answers to. See [Install and start ittracks](private-server.md#3-install-and-start-ittracks) |

To open the app at the machine's address on your home network:

```sh
ORIGIN=http://192.168.1.20:3000
BIND_ADDRESS=0.0.0.0
```

That opens it on every network the machine is on, so not on a server with a public address.

Run `docker compose up -d` again after changing `.env`.

## On your phone

Open the app in the phone's browser and choose **Add to Home Screen**. Phones only offer this, and reminders, over HTTPS. [Private server with Tailscale](private-server.md) walks through that with nothing open to the internet. A reverse proxy with a certificate (for example Caddy or Traefik) also works.

## Backups, updates and a forgotten password

These work the same on every server: [Automatic backups](private-server.md#automatic-backups), [Updates](private-server.md#updates) and [A forgotten password](private-server.md#a-forgotten-password).

Large backups need `BODY_SIZE_LIMIT` to restore. The Docker image sets 50M.

## Example data

To try the app without setting everything up, create your account and then add example habits (a gym rotation, a Spanish checklist with a timer, a deep-work target and habits to stop), with a few weeks of history:

```sh
docker compose exec ittracks node scripts/seed-demo.mjs --today "$(date +%F)"
docker compose restart
```

If your day starts at 04:00 and it is past midnight, pass yesterday's date. It only adds rows, never changes what you made, and refuses to run twice. On a server nobody has set up yet, add `--create-user name:password` to make the account too. The restart lets the app pick up the new rows. Outside Docker, run `make seed`.
