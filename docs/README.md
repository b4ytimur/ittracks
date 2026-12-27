# ittracks user guide

How to use ittracks, page by page. Each page is short and task-first: what a thing is, how to set it up, and the rules it follows. Names in **bold** are the labels you see in the app.

To use ittracks as an app on your own computer, see [Desktop app](desktop.md). To install or run your own server, see [Your own server](self-host.md). To run it privately on a Mac, a home server or a small VPS, with HTTPS and reachable only from your own devices, see [Private server with Tailscale](private-server.md).

## First steps

A new account opens on an empty **Today** that asks one thing: **What do you want to track?** Write it as you would say it, in English or German. The line under the box turns between visits and says what it reads, with examples:

- what, how much and in what unit: "read 10 pages", "drink 2 l of water", "walk 10,000 steps", "take vitamins 3 times a day";
- how often or which days: "a day", "every other day", "every 2 weeks", "3 times a week", "on weekdays", "on Mondays and Thursdays", "Tue Thu Sat";
- when: "in the evening", "before bed", "at 7:30", or a time on its own such as "7am". Several make it a habit done [several times a day](habits.md#several-times-a-day), with its amount each time: "take 2 tablets at 8:00 and 20:00", "eye drops 8am, 2pm and 8pm", "twice a day at 8 and 8";
- "less", "stop", "quit" or "no" first for something to stop: "less phone in bed". A limit first makes it one to stop with that limit a day or a week: "no more than 3 drinks a week", "at most 2 coffees", "cut down to 5 cigarettes a day", "limit coffee to 2 a day", "fewer than 3 coffees a day", "2 coffees a day max", "keep coffee under 3 a day";
- "track" first for a number to keep a log of, with nothing done or missed: "track my mood". How often and when say when it asks. With a number to reach, such as "log 8 glasses of water", it is a habit to do with that amount.

It reads back as a sentence, such as *Read · to do · 10 pages · every day · in the evening*. Press the name to fix it, and any underlined word to change it: what kind it is (**to do**, **to keep track of**, **to stop**), how much, how often, when, and its Area once you have Areas. What it doesn't understand stays in the name. **Start tracking** puts it on Today, with **Undo** and **Open it** (its page, for a reminder and the rest). An amount becomes a Task in the Library, which is what you log. A part of the day it names is made in Settings the first time, and the message says so; Undo takes that back too, unless another habit uses it by then.

The first time, a short tour above the box says what a habit is, where Tasks come from and where the Gallery is. Under the box are the other ways in:

- **Or add one as it comes**: three small ready-made habits from the Gallery, such as **+ Daily walk**, a different three each visit. A press adds it with its suggested answers, with Undo;
- the [starter packs](packs.md) as chips, each opening the Gallery on its habits (adding one brings the pack);
- **Gallery**: ready-made habits and plans, see [Templates and the Gallery](templates.md);
- **Add a template file**: a file someone shared;
- **Step by step**: four short steps, what, which days, when and a check. On a phone it is **By hand**: a name and a kind.

With one or two habits, Today keeps a smaller box at the end, **What else do you want to track?**, and the same box is always at the end of the Gallery.

## Pages

| Page | Covers |
| --- | --- |
| [Habits](habits.md) | Build and break habits, the habit editor, Variants and Slots, targets and Levels, cues and reminders, slips and limits, archive and delete |
| [Schedules](schedules.md) | Weekdays, N times a week, every N days, rotations, changing a schedule, pause and vacation |
| [Tasks and the Library](tasks.md) | Tasks, fields (Metrics), Task types, tags, auto-filled slots, Tasks inside Tasks, rest timer |
| [Groups and routines](groups-and-routines.md) | Habits inside habits: groups judged from their habits, routines with their own days |
| [Logging](logging.md) | Today, the log screen, timers and the focus timer, one-tap logging, past days, looking ahead, a page to print, slips and cravings, History and the chain |
| [To-dos](todos.md) | Things to do once: writing one with its day, lists, ones that repeat, what is old, switching them off |
| [Streaks and missed days](streaks.md) | Streak rules, what counts as missed, the Minimum rule, skips, break-habit counters |
| [Units](units.md) | Your kinds and units, which convert, changing a unit |
| [Starter packs](packs.md) | What a pack brings, taking one in and out, Task types |
| [On a phone](phone.md) | Today as one list, the log with every set in sight, a habit's page that opens with how it goes, a new habit said in a line or by hand, a new Task, a Task's page, the Gallery and Identities, the four tabs, Settings folded on More, what stands on Habits, the Library, Stats and History and what is behind their **⋯**, sheets |
| [Bulk editing](bulk-editing.md) | Selecting many habits, Tasks or days and changing them at once, with preview and Undo |
| [Views and changing pages in place](views-and-edit-mode.md) | View templates, filters and saved views, changing pages in place, switching features off |
| [Templates and the Gallery](templates.md) | Sharing a habit as a file, importing one, the built-in Gallery |
| [Notes and journal](notes-and-journal.md) | Markdown notes, journal habits, prompts, the day note, Obsidian export |
| [Stats](stats.md) | Boards and cards, card types, Insights (questions about your logs in plain words), your own measures, a habit's Stats tab |
| [Settings](settings.md) | One page of lines: how they open and save, finding one, themes and the theme editor, backups and automatic backups, logging out with changes waiting |
| [Integrations](integrations.md) | Keys, quick-log links and Shortcuts, AI assistants over MCP, export and import |
| [Desktop app](desktop.md) | The technical preview for macOS, Windows and Linux: install, reminders, updates, where the data is, removing it |
| [Privacy](privacy.md) | What ittracks collects (nothing) and everything that connects to the internet |
| [Code signing policy](code-signing.md) | How the Windows installer is signed, by whom, and what is not signed |
| [Your own server](self-host.md) | Running it with Docker: its address, your home network, example data |
| [Private server with Tailscale](private-server.md) | Your own server on a Mac, home server or VPS, reachable only from your devices: install, phone and reminders, MCP, automatic backups on another drive, updates |

## Words the app uses

| Term | Meaning |
| --- | --- |
| Habit | What you track: **Build** (something to do) or **Break** (something to stop) |
| Variant | A version of a habit, like Push day A and Pull day B. Most habits have one |
| Slot | A place in a Variant, holding a fixed Task or picking one by tags (an auto-filled slot) |
| Task | A reusable thing you do, kept in your Library: an exercise, "new words", "read" |
| Metric (field) | A value a Task logs: number, count, duration, checkbox, choice or text |
| Occurrence | One habit on one date: due, done, skipped or missed |
| Entry | One row of logged values, such as one set |
| To-do | Something to do once, or now and then, with no streak: beside your habits on Today, never counted with them |
| Slip | A logged lapse of a break habit |
| Level | **Minimum** (the two-minute version), **Target** and **Stretch** |
| Group | A habit whose days come from the habits inside it |
| Routine | A habit with its own days and habits inside it that follow it |
| Area | A life area (Fitness, Learning…) for grouping and filtering habits and Tasks |
| Day start | When your day rolls over (default 04:00). Logs before it count for the day before |
| Part of the day | A named time range such as Morning 05:00–11:00, set in **Settings → Parts of the day** |
