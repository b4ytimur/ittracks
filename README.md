<div align="center">

<img src="static/icon.svg" width="80" alt="">

# ittracks

**The habit tracker you can change completely.**<br>
Swimming, running, reading, sleep: build it to track anything.<br>
Free, open source, and yours to run on your own computer or server.

[![Release](https://img.shields.io/github/v/release/ittracks/ittracks?include_prereleases)](https://github.com/ittracks/ittracks/releases)
[![CI](https://github.com/ittracks/ittracks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ittracks/ittracks/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/ittracks/ittracks)](LICENSE)

[**Download**](https://github.com/ittracks/ittracks/releases) &nbsp;·&nbsp; [Run it on a server](#on-your-own-server) &nbsp;·&nbsp; [User guide](docs/README.md)

<img src="docs/images/today.gif" width="100%" alt="Today in ittracks, sorted by time: Spanish is marked done and turns green, Drink water gets three glasses one at a time, then Walk is marked done">

</div>

## Features

### Track anything

Swimming, running, reading, guitar, sleep: the sky is the limit. Each habit logs what you care about, such as laps, kilometres, pages, minutes, mood, or only that you did it.

<img src="docs/images/track-anything.png" width="100%" alt="Today with a swim in laps, a run in kilometres, guitar in minutes, reading in pages, and hours of sleep">

At the gym, it fills in last time’s weight and reps, so a set is one press.

<img src="docs/images/log-gym.png" width="100%" alt="Logging a gym session: set 1 of squats is done, set 2 is filled in with 82.5 kg for 5 reps">

### Type it the way you’d say it

“Read 10 pages every evening” becomes a habit with an amount, a schedule and a time. Press any word to change it.

<img src="docs/images/type-a-habit.gif" width="100%" alt="Typing “read 10 pages every evening” and pressing Start tracking puts Read on Today">

### Keep your streak on low days

Give a habit a Minimum, such as one page or five minutes. On a low day, do only that: it counts, and your streak goes on.

<img src="docs/images/low-day.gif" width="100%" alt="On a low day, Read is logged at its Minimum of one page instead of ten, and its streak goes from 48 to 49">

### See what’s working

Fill your own boards, and write formulas over what you log, such as `[Pages] / [Minutes] * 60`.

<img src="docs/images/stats.png" width="100%" alt="A Stats board: 26 times done this week, 93% consistency, 82% of targets met, and consistency for each habit">

### Let your assistant find the patterns

Ask Claude, or another AI assistant that supports MCP, what it sees in your stats. It points out trends, the weekdays you struggle with and what goes together, and says how sure it is.

<img src="docs/images/assistant-stats.png" width="100%" alt="An example: asked about the last eight weeks, Claude says swims are getting longer, Fridays are hard for reading, and runs are faster after more sleep">

<p align="center"><sub>An example, with made-up data.</sub></p>

<table>
<tr>
<td width="50%" valign="top">

### Every page is a sentence

Press a word to change what shows, in what order and how much. Keep the ones you like as views.

<img src="docs/images/view-words.gif" width="100%" alt="Changing words in Today’s sentence: “everything” becomes “what fits now”, and “short rows” becomes “names only”">

</td>
<td width="50%" valign="top">

### Make it look like yours

Thirteen themes, each light and dark. Or pick four colours of your own, and the rest follow.

<img src="docs/images/themes.gif" width="100%" alt="Switching the whole app between the Paper, Forest and Dusk themes, in light and dark">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Set it up by talking

Tell your assistant what you want to start. You choose what it may read and change, and it asks before it saves.

<img src="docs/images/assistant.png" width="100%" alt="An example: asked for gym every other day, Claude shows the plan and waits for a yes">

</td>
<td width="50%" valign="top">

### Take it with you

Run it on a server and add it to your phone’s Home Screen. Logs you make offline sync when you’re back.

<img src="docs/images/phone.png" width="100%" alt="Today on a phone: six habits in one list, each with a circle to tap, and the to-dos folded under it">

</td>
</tr>
</table>

### And also

- **Habits to stop.** Count slips, set a limit, and plan what to do instead.
- **Schedules that fit.** Weekdays, times a week, every few days, or rotations with rest days.
- **Streaks that forgive.** Never miss twice, grace days, and pauses for vacations.
- **A focus timer.** Work in rounds with breaks, and the minutes go straight into your habit’s log.
- **To-dos, notes and a journal**, beside your habits. Switch off what you don’t use.
- **A Gallery** of 20 ready-made habits, and templates to share your own.
- **Your data stays yours.** One file on your machine, no tracking, and export to JSON or CSV.

## Get it

### On your computer

[Download it](https://github.com/ittracks/ittracks/releases) for Mac, Windows or Linux. No account and no server.

It’s a preview and not signed yet, so your computer warns you the first time. [How to install it](docs/desktop.md)

### On your own server

You need Docker.

```sh
git clone https://github.com/ittracks/ittracks.git
cd ittracks
docker compose up -d
```

Open [localhost:3000](http://localhost:3000) and create your account. To reach it from your phone, follow [Private server](docs/private-server.md). For the address, the network and example data, see [Your own server](docs/self-host.md).

## Learn more

- [User guide](docs/README.md): every page of the app, one at a time
- [Integrations](docs/integrations.md): AI assistants, Shortcuts, Siri, NFC tags, export
- [Privacy](docs/privacy.md): what connects to the internet, and what never does
- [Code signing policy](docs/code-signing.md): how the Windows installer is signed

## Contribute

Found a bug or have an idea? [Open an issue](https://github.com/ittracks/ittracks/issues). To run the code (SvelteKit, TypeScript and SQLite):

```sh
make seed   # example habits, signed in as demo / demo1234
make up     # http://localhost:5173
npm test
```

[Contributing](CONTRIBUTING.md) has the rest.

## License

[AGPL-3.0](LICENSE). Use it, change it and share it. If you run a changed version for others, share your changes too.
