# Logging

Most logging happens on **Today**. Anything you log can be changed or undone later, and you can log days you forgot.

## Today

Today lists your habits in sections: **Due today**, **Tracking** ([trackers](habits.md#trackers), each with its last value and **Log**, or **Done** when there is nothing to fill in), **Breaking and limiting**, **Prepare for tomorrow**, **Paused** and **Not due today** (each with **Log** or **Done**, to log it anyway: see [A day a habit isn't due](#a-day-a-habit-isnt-due)). What shows, in what order and how rows look is up to you: see [Views and changing pages in place](views-and-edit-mode.md).

On a new account Today asks one thing: **What do you want to track?** Write it as you would say it, in English or German: "read 10 pages every evening", "walk 3 times a week", "stop hitting snooze", "track my mood". It reads back as a sentence: *Read · to do · 10 pages · every day · in the evening*. Press a word to change it, or the name to fix it, then **Start tracking**; Undo takes all of it back. What it doesn't understand stays in the name. The box stays on Today until you have three habits, and is always at the end of the Gallery. See [First steps](README.md#first-steps) for all it reads.

Below it are the [starter packs](packs.md), each opening the Gallery on its habits, the Gallery, **Add a template file** and **Step by step**. Nothing else is asked until it matters: the first time you open Today after midnight it asks whether that still counts as the day before (change it any time under **Settings → Day starts**), and a part of the day is made when a sentence first uses one.

### The days block

The days block shows how your days went: on Today at the top of the side column (on a phone, press the date under the title), on a day's page, and in History's side column (on a phone, over the days). Each day is a mark: full when everything due was done, half when some of it was, a ring when none was, a small square for today while something is still due, and nothing on a day with nothing due. Press a day to go to it. **‹** and **›** step back and on, the title picks a week or a month, and **This week** (or **This month**) comes back.

Its **⋯** chooses what it shows: **A week**, **Last seven days**, **A month** (a tile a day) or **Last 12 months** (a column a week), and whether it counts **All habits** or one. The choice is one for every page, and the line above the tabs says so, with **Undo**. History draws the last 12 months across the page, so there the block shows a week instead.

### Logging a habit

Each habit that is due has one control: the usual way to log it on the button, and the others behind **⋯**. The habit that is up next stands out.

| Button | Does |
| --- | --- |
| **Done** | A habit with nothing to fill in: marks it done. A habit with Tasks and **One-tap Done** on: logs your targets. One-tap Done comes before **Same as last** |
| **+1**, **+5 min**, **+2.5 kg**… | A habit with one number to reach (glasses of water, minutes read): counts one step toward the target. The step is the field's **+/− step**. With **One-tap Done** on, the button is **Done** (it logs the target) and the step waits in **⋯**. Offline, each tap waits on the device and the row counts it at once, so two taps show two more; each counts once it syncs, never twice. Focus stays on the button for the next tap. Short of the target today, the row says **In progress**, or **Counts already** once the amount is enough for the habit's [short-day rule](streaks.md#a-day-that-falls-short) |
| **Log** | Opens the log screen |
| **Same as last** | Copies your last log and finishes it, with Undo. A Task that log left empty stays empty. Shown when that log has values to repeat, or one tick; a log of only ticked steps (a morning and an evening dose) or of readings that start blank opens with **Log** instead |
| **Resume** | A log you started and haven't finished |
| **⋯ → Minimum, Target, Stretch** | With Levels on: logs that level's plan, its Tasks with their sets and numbers. Where the habit gives Tasks a Minimum (a number or sets), Minimum logs only those Tasks, and a field without a Minimum number stays empty. To log a level set by set instead, open the log and pick the level there |
| **⋯ → Open the log** | Opens the log screen |
| **⋯ → Add a note…** | A habit with nothing to fill in: opens its log, for a note (and its level). On a past day, any habit: the note opens under its row (see [Log a past day](#log-a-past-day)) |
| **⋯ → Add an amount…** | A habit with one number to reach: opens its log, where **Add** puts any amount onto the total |
| **⋯ → Skip today** | Skips the day. A skip neither adds to nor breaks a streak |

A habit you finish keeps its place for a moment, with its reward and **Undo**; then it goes where finished habits go. The line above the tabs keeps the Undo of your last ten changes, also on other pages, and most of them after a reload or when you open the app again, for a day. A finished row keeps its own **Undo** after a reload, in its **⋯**; when the day was logged with one tap (Done or Same as last) and nothing was saved since, it takes away what that tap wrote. The same **⋯** has **Open the log** (or **Add a note…**), and on a log of today with values in it, **Clear the log**: the log goes, values too, and the habit is open again. The band's **Undo** puts it back as it was.

### Raise the targets?

A habit with **Raise targets** on asks once its targets were hit enough times in a row at Target or better (times it was logged, not days): its row says so, with what each target would become, and offers **Raise** and **Not yet**. **Raise** changes them from now on; past logs keep what they aimed for. **Not yet** keeps them, and the count starts again from today: the band says how many more times it takes. Either says what it did in the band, with **Undo**, which puts the targets and the count back as they were. A row that says less than every line carries **Raise?** instead; open it with **›** to answer. A row opened with **›** answers it even while the view hides suggestions to raise. The habit's own page asks the same, under its **Raise targets** line, so it can be answered on any day.

### A row's number

An open row's **Number** picks the number that habit shows instead of the view's (a streak, consistency, this week's count, times done, the last value, or none), with **Undo**. When a number is picked on the habit's [Stats tab](stats.md), it shows, also in a view whose number is Nothing; **Its Stats number** comes first in that menu, with what it comes to now, and **Pick another on its Stats tab** goes there. Any other number picked here shows instead, until **Its Stats number** is picked here again or a number is picked on the Stats tab: the number picked last is the one Today shows.

Under Today's title are the date and how many of the day's habits are done, as the days block counts them: a skipped habit is neither done nor due ("1 of 2 done · 3 skipped"). With nothing due there is no count, and with no habits yet the line points to the box below.

### A day a habit isn't due

**Not due today** lists habits with nothing due today. Each has **Log**, which makes a log for today and opens it in full; a habit with nothing to fill in has **Done anyway** instead, which logs it at once, with **Undo**. A habit with several Variants lists them behind **⋯**: "Log: Pieces" for one with Tasks, "Done: Rest" for one with nothing to fill in. The day is an extra: it shows on Today and in History, and it counts as a day done, as any log does, streak included. A log opened and left empty is no extra: the habit stays under **Not due today**, and the empty log goes when the day ends. Undo of an extra Done takes the day away again, unless something is in it (a value, a note, a habit done inside a routine). A habit paused today has no Log: its pause says it isn't today. A rotation resting today also has **Start early**, which puts its next Variant on today's list, with **Undo**. Until something is logged in it, its **⋯** has **Not today** in place of **Skip today**: it goes back to resting, and the rotation's turn stays where it was. A resting habit with several Variants names the one due next ("Due Sun, Dec 13: W4 · 8 km").

**Tracking** works the same way: **Log** opens today's log in full, made when there is none.

A day logged short of its target reads like "Done · 5 of 6 glasses" or "Missed · 1 of 2 steps". Whether it counts is the habit's [short-day rule](streaks.md#a-day-that-falls-short).

## The log screen

**Log** opens every Task in the habit's Variant for that day.

- Values start from last time, the target, or blank, as each field is set (see [fields](tasks.md#fields-metrics)). A field that starts from last time starts from its target instead when the target asks more than last time did, after a raise or in a new phase. Each Task shows what you did last time and your best (the lowest, where less is better).
- **Sets**: one set is open at a time, with its numbers large. **Done set 2** logs it, and only that does: changing a number never logs a set. The next set takes its place under the same button.
- A number that starts from last time, changed by hand on one set, moves the sets still to do by as much ("+2.5 kg, as set 1"). One that starts from its target, such as reps, never does.
- The line above the open set says what you did; press it to go back and correct the last one, or untick it. **Add set** and **Remove set** change the count, for this log. **Remove set** also takes away a set that is done (logged by mistake), with **Undo**.
- Other Tasks are one line each. Press one to do it now (a machine is taken); press it again later to go on. **All open**, in the **⋯** beside the title, shows them all, and **One open at a time** goes back; it is kept per habit, on every device.
- **Change the plan**, at the end of the line under the title on an open log of today, changes the plan where it stands, from now on: the line reads "Changing Push day A, from now on." Drag a Task by its ⠿ into another order (or press ⠿ for **Move up** and **Move down**), rename one, or press "3 sets" or "8 reps" to change the number. **+ Task…** opens the Library, searched as a swap is, and adds the Task you pick at the end, with no target yet; **Remove** takes one out; a log that has values in it keeps it. **Replace…** on a Slot with its own Task puts another Task there, in its place and with its sets, aiming as **Keep in the plan** does (below). "rest 90 s" changes the Task's clock everywhere: type "90 s", "2 min", "1 min 30 s" or "1:30"; 0 or "no" turns it off. A time target takes the same ("1:30" is a minute and a half), and a plain number is minutes there. What holds no number says so under its line and changes nothing. Inside an open Task, sets can be moved too, for this log only. Every change has an Undo. **Finish**, **Same as last time** and the level step aside meanwhile; **Done** (or Esc) goes back to the log.
- **⋯** on a Task: **How to** (its notes), **Open the Task** (its editor, with its last times; the log is saved first), then the Tasks for its Slot, with a ✓ on the one in use: the plan's Task ("In the plan"), the one swapped in ("Today only"), and up to 2 Tasks used in that Slot before, newest first ("Used here 12 Nov · 50 kg × 8"). Tap one to swap at once. **Swap for another…** opens the Library: Tasks used here before, then up to 5 sharing a Tag with the plan's Task ("Like Bench press"), then the rest A to Z, with a search. Tap a row to swap. An [auto-filled slot](tasks.md#auto-filled-slots) has **Pick another** in place of the list.
- A swapped Task says so under its name: "Instead of Bench press, today only · 4 sets · rest 90 s". Its numbers start from its own last time; done for the first time, from what Bench press still had to do, in the fields with the same name and unit ("From Bench press"); else blank. Bench press's targets never show on it, and the rest is its own.
- A swap or **Pick another** is for that day only: "Using Incline bench press instead of Bench press, today only." On a past day it names the day instead: "Tue 18 Nov only". **Undo** goes back to the Task it showed before. Swapping back to the plan's own Task undoes the swap ("Back to Bench press, as planned."), so a later change to the plan still reaches that day. Sets you did before a swap keep the Task you did them with and stay in its card ("Bench press · 2 sets done"); the new Task gets the sets still to do. History, Stats and next time's values count each set for the Task it was done with, and a past log names the swap: History's **Show what a log holds** and the Task's recent sessions in Stats read "Incline bench press · instead of Bench press".
- **Keep in the plan**, beside **Undo** on the swap's line (or at the end of the swapped Task's ⋯, later in the visit), makes the swap the Slot's Task in that Variant from now on: "Replaced Bench press with Incline bench press in Push day A, from now on, aiming for 4 × 50 kg × 8." The Slot keeps its place and its planned sets. It aims only in the fields Bench press had a target in (same name and unit), at what most of today's sets used (on a tie, the one used last), or its last time when nothing is done yet; Minimum and Stretch are cleared, to set again in the habit editor. **Undo** puts the Slot back exactly, and today stays on the Task you swapped in. Other Variants, the Library and past logs stay as they are; later days list plain "Incline bench press". It isn't offered on an auto-filled slot (it would replace its rule) or on a past day. With no connection it says "Not saved: the server didn't answer, so nothing changed." with **Retry**.
- With Levels on, pick the level you are logging at, and the log becomes that level's plan, ready to log set by set. At the **Minimum**, only the Tasks the habit gives a Minimum to are shown, and the line under the levels says how many it leaves out ("3 Tasks aren't in the Minimum."); with no Minimum anywhere, every Task is. Each Task takes the level's sets (rows not ticked yet come or go; a count you changed by hand stays), and the fields and sets not typed in or ticked take the level's numbers. A Task the level leaves out stays while it holds something you logged. **Change the plan** shows every Task, whatever the level. The level is kept with the log, so it opens at that level again. What you type decides in the end: Finish logs the day at the highest level its numbers reach (Minimum, Target or Stretch).
- **Fill the rest as last time and finish** copies the numbers of your last log into what is still empty, never a tick: a step not done yet (an evening dose) stays open. Its **Undo** takes back only what it filled.
- A **Number** field can go below 0 (a balance, a temperature): type a minus (on a phone it opens the full keyboard, which has one), or press − past 0. Counts and times stop at 0.
- A number field that adds up through the day (its **Same day** is **Add**, as a day's water) shows "So far 6 glasses. Add" with a small box once it holds a value: type 2 and press **Add**, and it holds 8. The band's **Undo** takes it back.
- The note box takes Markdown.
- **Finish** saves the log, and so does Ctrl+Enter (⌘+Enter on a Mac). Fields marked **Required before Finish** must be filled: Finish says which, opens the first one and puts the cursor in it. A line above it says how many planned sets aren't ticked and so won't be saved, with **Tick all**.
- **Skip today** (on a past day, **Skip** and the date), in the **⋯** beside the title, skips the day from the log: what you logged is saved first and kept, and Today's band has **Undo**.
- The first time you log a habit done in sets, a short tour shows how the log works; small hints follow, one at a time, until you have used what they explain. **Settings → Hints** brings them back or turns them off.
- Values that start from last time or the target are suggestions until you finish: saving as you go leaves them out. A value you type, pick or time is logged, even when it is the same as the suggestion. A choice that only shows last time's pick (or the target) says so; tap it to keep it. If some places still show only suggested values while you logged others (rounds you stopped before), a line says so, with **Keep them**. Finishing a log of values without touching anything saves it as planned.
- A finished log saves as you correct it, with one **Undo** back to what it was. A past day that isn't finished (skipped, missed or never logged) is kept on your device until **Finish**, all but its note: the note saves by itself as you type, and the day stays skipped or missed until you finish it. Coming back to it shows the note as it is kept now, so a change made to it on Today or another device is never written over.

The log saves as you go. It also works offline: changes wait on the device and sync when the connection is back, in the order you made them. They wait just the same when the server has a problem or you were signed out, and go once it answers. A swap or **Pick another** waits the same way, and what you ticked before it is kept, on a past day too. A swap to the plan's Task, a Task in the ⋯ list or one already in the log shows at once, and its line adds "It will sync when you're back online."; the Library marks the others **Needs a connection**. If the server refuses a change, a line at the top says why, with **Try again** and **Discard**; nothing is dropped by itself. If the same log was changed on another device in the meantime, nothing is saved over it: the log says what differs and you choose **Keep mine** or **Use the other one**. Choosing the other one leaves an **Undo** that brings yours back.

### Timers

A time field takes "36:45" (minutes and seconds), "1:02:30" or "40 min 15 s" as well as a plain number in its unit; a target on the habit page takes the same. A box holding something it can't read says so, and **Finish** waits until it is fixed or cleared. A duration field has a timer: **Stopwatch**, **Countdown** to the target, or a **Focus block** with **Work (min)** and **Break (min)** and a number of **Rounds**; **Stop** logs only the work minutes. A box left empty counts as the usual block (25, 5 and 4). The timer remembers the mode and block you last used with that field, on this device. A Task with a [rest timer](tasks.md#rest-timer) starts a rest after each set. It runs in the line above the tabs, also on other pages and with the phone locked, with **+15 s** and **Skip**; after it ends it says for how long.

### Quick logs

`/q/<habit id>` opens a short log with only the fields marked **Show on quick logs**, and every tick box of a Yes-or-no Task or a step, so a checklist can be ticked there too; **Open the full log** has the rest (levels, swaps, the note). Logs made from Today open in full. Add `?go=1` to log "same as last time" at once, or `?value=250` to add a number. The link is at the bottom of the habit editor. See [Integrations](integrations.md#quick-log-links) to use it from Shortcuts, Siri, NFC tags or QR codes.

## Log a past day

Open a day from **Log a past day** on Today or History, a day in the [days block](#the-days-block) or History's last 12 months, **Log this day** in History, or a cell in a habit's chain. A past day is Today with a date: the same view, rows and controls, and a band that says which day what you log counts for, with the days either side and **Back to today**.

- **Due that day**: each habit with the same control as on Today (the usual way, and the others behind **⋯**). A missed day stays open to log. **Same as last** copies the last log from before that day, never one from a later day. A habit with several Variants and nothing logged that day (missed with nothing in it) lists the others of the phase that day was in, in its **⋯** ("Log Pieces…" for one with Tasks; "Done as Pieces" for one with nothing to fill in), for a day done another way. On a logged row, **Undo** in its **⋯** takes the log away, values too, so it isn't judged done again; the band's **Undo** puts it back. A row logged after the fact says when it was entered ("Done, entered Tue, Dec 8"). The days block shows the week of the day you are on.
- **Not logged that day**: habits that weren't due, each with **Log** (or **Done anyway**), so you can log an extra day; their Variants behind **⋯**. A habit paused that day has **Log** too.
- **Started later**: habits that start after this day. **Start from this day** moves their start back.
- **Breaking**: **Resisted**, **Log a slip…** and the day's slips and cravings, as on Today (below).
- **A note on the day**: each habit's **⋯** has **Add a note…** (or **Change the note…** once it has one), done, skipped or missed. The note opens under the row and saves by itself as you type; what was logged and whether the day was done, skipped or missed stay as they are. **Close** puts it away, and the row shows the note's first line. Offline it waits on the device and syncs later.

A late log counts like one made on the day, streaks included.

A value logged for a past day, here or through a [key](integrations.md) or [quick-log link](#quick-logs), is judged at once by the habit's [rule for a day that falls short](streaks.md#a-day-that-falls-short): done when it counts, missed when it doesn't.

**Settings → Logging past days** sets how far back you can log: **Any time** (default), a month, a week, 3 days, **Yesterday only**, or **Off: only today can be logged**. Slips can always be added for a past day. **Ask about yesterday** shows a **Log yesterday** nudge on Today. **Hide** dismisses it until tomorrow.

To skip a run of days at once (a sick week), see [Bulk editing](bulk-editing.md).

## Slips and cravings

A break habit on Today shows its counter: days since the last slip, or days within the limit.

- **Resisted** counts an urge you didn't give in to, now. Offline it waits on the device with the time you tapped it, and each tap counts once it syncs.
- **⋯ → Log a slip…** (or **Log one…**, for a habit with a limit) opens a form: **Count**, **Date** (with **Today** and **Yesterday** a press away), **Time**, how you were feeling (the habit's feelings; with none yet, a link adds them in the habit's editor), **Where** and **With** (each offers what you typed before), and **Add a note** for a note in Markdown. All but the count and date are optional. **Close** puts it away.
- **⋯ → Resisted earlier…** counts an urge from a while ago: its date and time.
- **⋯ → Slips today…** (or **Resisted cravings today…**, or **Logged today…** for a habit with a limit, as the day has them) lists the day's slips and resisted cravings. **Change** opens a slip in the form as it was; saving it replaces it. **Remove** takes one away. Each says so in the band, with **Undo**.

Today shows what comes up most with slips ("Most slips: 60% when stressed · 50% in the evening"), with slip times read in your parts of the day from **Settings → Parts of the day** (Morning 05:00–11:00, Afternoon 11:00–17:00, Evening 17:00–22:00 and Night 22:00–05:00 until you set your own; Stats uses the same ones), and with a cost set, what slips cost this month and what was saved. A row opened with **›** lists its if-then plan, reframe line, identities and cost line with **Hide** or **Show**, so one the view hides comes back from the row.

## History and the chain

**History** is one page of days, newest first: what was done, skipped, missed and slipped, and what you wrote. **Last 12 months** across the top is a column a week, a tile a day: press a day to go to it (to its place in the list when the list shows it), or use the arrow keys to move from day to day. It folds to its heading and stays folded. On a phone or a touch tablet it is a picture, and the [days block](#the-days-block) is the way to a day. A day's count is done of what was due: a skip was not due, a log on a day off changes nothing, and a group or routine counts through the habits inside it, as on Today. Today's count includes what is still to do. Press a row to open its log, or its day when it was missed or skipped. Search, filter by status, habit, Area and more, and use **⋯ → Show what a log holds** to see values like "80 kg × 8". **Show older** goes back further. **Notes only** is the [journal](notes-and-journal.md).

A habit's **Chain** tab is twelve weeks, a column a week. Press a day to read it, again to open it; the arrow keys move from day to day. The legend names the marks there are: **Done**, **Minimum**, **Stretch**, **Missed, forgiven** (a single miss under "never miss twice"), **Missed**, **Skipped**, **Not logged**; for a break habit **Clean**, **Within limit** or **Slip**.
