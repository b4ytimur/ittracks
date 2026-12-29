# Logging

Most logging happens on **Today**. Anything you log can be changed or undone later, and you can log days you forgot.

## Today

Today lists your habits in sections: **Due today**, **Tracking** ([trackers](habits.md#trackers), each with its last value and **Log**, or **Done** when there is nothing to fill in), **Breaking and limiting**, **Prepare for tomorrow**, **Paused** **[To-dos](todos.md)** and **Not due today** (each with **Log** or **Done**, to log it anyway: see [A day a habit isn't due](#a-day-a-habit-isnt-due)). What shows, in what order and how rows look is up to you: see [Views and changing pages in place](views-and-edit-mode.md).

On a new account Today asks one thing: **What do you want to track?** Write it as you would say it, in English or German: "read 10 pages every evening", "walk 3 times a week", "stop hitting snooze", "track my mood". It reads back as a sentence: *Read · to do · 10 pages · every day · in the evening*. Press a word to change it, or the name to fix it, then **Start tracking**; Undo takes all of it back. What it doesn't understand stays in the name. The box stays on Today until you have three habits, and is always at the end of the Gallery. See [First steps](README.md#first-steps) for all it reads.

Below it are the [starter packs](packs.md), each opening the Gallery on its habits, the Gallery, **Add a template file** and **Step by step** (on a phone, **By hand**). Nothing else is asked until it matters: the first time you open Today after midnight it asks whether that still counts as the day before (change it any time under **Settings → Day starts**; the day before is then open again, with nothing in it counted as missed), and a part of the day is made when a sentence first uses one.

### The days block

The days block shows how your days went: on Today at the top of the side column (in a narrower window, press the date under the title; on a phone, **Another day** in the **⋯**), on a day's page, and in History's side column (on a phone, over the days). Each day is a mark: full when everything due was done, half when some of it was, a ring when none was, a small square for today while something is still due, and nothing on a day with nothing due. Press a day to go to it; a day to come shows [what is due then](#look-ahead). **‹** and **›** step back and on, the title picks a week or a month, and **This week** (or **This month**) comes back.

Its **⋯** chooses what it shows: **A week**, **Last seven days**, **A month** (a tile a day) or **Last 12 months** (a column a week), and whether it counts **All habits** or one. The choice is one for every page, and the line above the tabs says so, with **Undo**. History draws the last 12 months across the page, so there the block shows a week instead.

### Logging a habit

Each habit that is due has one control: the usual way to log it on the button, and the others behind **⋯**. The habit that is up next stands out. On a phone the button is a circle and **⋯** is the sheet a tap on the row opens: see [On a phone](phone.md#today). A habit with Tasks can pick its own button under **Today’s button** on its page (see [Habits](habits.md#todays-button)); without a pick, the button is the usual one below.

| Button | Does |
| --- | --- |
| **Done** | A habit with nothing to fill in: marks it done. A habit with Tasks whose button is **Done**: logs its plan at Target in one tap, and **Same as last** waits in **⋯** |
| **Minimum** | A habit with Levels whose button is **Minimum**: logs the Minimum's plan in one tap (see **⋯ → Minimum** below). **Target**, **Stretch** and **Same as last** wait in **⋯** |
| **+1 glass**, **+5 min**, **+2.5 kg**… | A habit with one number to reach (glasses of water, minutes read): counts one step toward the target. The step is the field's **+/− step**. With another button picked (**Done**, **Same as last**, **Log**), that is the button and the step waits in **⋯**. Offline, each tap waits on the device and the row counts it at once, so two taps show two more; each counts once it syncs, never twice. Focus stays on the button for the next tap. Short of the target today, the row says **In progress**, or **Counts already** once the amount is enough for the habit's [short-day rule](streaks.md#a-day-that-falls-short) |
| **Log** | Opens the log screen. The usual button for a habit with Tasks; **Same as last** waits in **⋯** |
| **Same as last** | In **⋯**, or the button of a habit that picks it. Copies your last log and finishes it, with Undo. A Task that log left empty stays empty. Offered when that log has values to repeat, or one tick; a log of only ticked steps (a morning and an evening dose) or of readings that start blank has **Log** instead |
| **Resume** | A log you started and haven't finished |
| **⋯ → Minimum, Target, Stretch** | With Levels on: logs that level's plan, its Tasks with their sets and numbers. Where the habit gives Tasks a Minimum (a number or sets), Minimum logs only those Tasks, and a field without a Minimum number stays empty; a Task with only Minimum sets logs that many of its usual sets. To log a level set by set instead, open the log and pick the level there |
| **⋯ → Open the log** | Opens the log screen |
| **⋯ → Add a note…** | A habit with nothing to fill in: opens its log, for a note (and its level). On a past day, any habit: the note opens under its row (see [Log a past day](#log-a-past-day)) |
| **⋯ → Add an amount…** | A habit with one number to reach: opens its log, where **Add** puts any amount onto the total |
| **⋯ → Focus on this** | A habit whose log has one time field: opens the [focus timer](#the-focus-timer) on it. While the timer is on it, the row says **Focusing**, **On a break**, **Focus paused** or **Round ready**, and this reads **Open the timer** |
| **⋯ → Skip today** | Skips the day. A skip neither adds to nor breaks a streak |

A habit you finish keeps its place for a moment, with its reward and **Undo**; then it goes where finished habits go. The line above the tabs keeps the Undo of your last ten changes, also on other pages, and most of them after a reload or when you open the app again, for a day. A change that can only be undone on the page it was made on keeps its line after a reload, without an Undo, so an older one is never pressed by mistake. A finished row keeps its own **Undo** after a reload, in its **⋯**. For a day logged with one tap (**Done**, **Minimum**, **+1**, **Same as last** or **Skip**), today or in the past, it puts the day back exactly as it was before the tap, with what was logged earlier; when something was saved since, that stays and the day only opens again. One tap never lowers a number: **Minimum** after 25 minutes keeps the 25. The same **⋯** has **Open the log** (or **Add a note…**), and on a log of today with values in it, **Clear the log**: the log goes, values too, and the habit is open again. The band's **Undo** puts it back as it was.

### Several times a day

A habit [done several times a day](habits.md#several-times-a-day) stands at the first time that isn't logged, and says how far it is: "08:00, 0 of 2 done", then "1 of 2 done, next 20:00".

- **Done** logs the time it is now: a time can be logged from two hours before it (or from halfway since the one before, when they are closer), and the day's first at any hour. In the evening it logs the evening's, also when the morning's was never logged.
- Between two times the button gives way to **✓ 1 of 2**, so a second tap by mistake logs nothing. **⋯** has the others by name, such as **Done: 08:00** for one you forgot, or **Done early: 20:00**.
- **Open the log** shows the times so far, each under its hour. Those still to come wait behind **Show it here**, and **Save** leaves the day open for them.
- **Undo** takes back the one time. On a past day, **Done** logs the whole day.
- Skipped today and did one of its times after all? Logging it opens the day again, for the others.

### Raise the targets?

A habit with **Raise targets** on asks once its targets were hit enough times in a row at Target or better (times it was logged, not days): its row says so, with what each target would become, and offers **Raise** and **Not yet**. **Raise** changes them from now on; past logs keep what they aimed for. With several Tasks it is **Raise all**, and **Choose…** opens the whole list, a line for each Task: tick the ones to raise, and the others stay as they are. A Task that aims at different numbers in two Variants has a line for each. **Not yet** keeps them. After either, the count starts again from today for the whole habit; the band says how many more times it takes, or which targets were raised and how many stay. Both have an **Undo**, which puts the targets and the count back as they were. A row that says less than every line carries **Raise?** instead; open it with **›** to answer. A row opened with **›** answers it even while the view hides suggestions to raise. The habit's own page asks the same, under its **Raise targets** line, so it can be answered on any day.

### A row's number

An open row's **Number** picks the number that habit shows instead of the view's (a streak, consistency, this week's count, times done, the last value, or none), with **Undo**. When a number is picked on the habit's [Stats tab](stats.md), it shows, also in a view whose number is Nothing; **Its Stats number** comes first in that menu, with what it comes to now, and **Pick another on its Stats tab** goes there. Any other number picked here shows instead, until **Its Stats number** is picked here again or a number is picked on the Stats tab: the number picked last is the one Today shows.

Under Today's title are the date and how many of the day's habits are done, as the days block counts them: a skipped habit is neither done nor due ("1 of 2 done · 3 skipped"). With nothing due there is no count, and with no habits yet the line points to the box below.

### A day a habit isn't due

**Not due today** lists habits with nothing due today. Each has **Log**, which makes a log for today and opens it in full; a habit with nothing to fill in has **Done anyway** instead, which logs it at once, with **Undo**. A habit with several Variants lists them behind **⋯**: "Log: Pieces" for one with Tasks, "Done: Rest" for one with nothing to fill in. The day is an extra: it shows on Today and in History, and it counts as a day done, as any log does, streak included. A log opened and left empty is no extra: the habit stays under **Not due today**, and the empty log goes when the day ends. Undo of an extra Done takes the day away again, unless something is in it (a value, a note, a habit done inside a routine). A habit paused today has no Log: its pause says it isn't today. A rotation resting today also has **Start early**, which puts its next Variant on today's list, with **Undo**. Until something is logged in it, its **⋯** has **Not today** in place of **Skip today**: it goes back to resting, and the rotation's turn stays where it was. A resting habit with several Variants names the one due next ("Due Sun, Dec 13: W4 · 8 km").

**Tracking** works the same way: **Log** opens today's log in full, made when there is none.

A day logged short of its target reads like "Done · 5 of 6 glasses" or "Missed · 1 of 2 steps". Whether it counts is the habit's [short-day rule](streaks.md#a-day-that-falls-short). A day logged at the **Minimum** counts its steps against the Minimum's plan: three Tasks given a Minimum, all three done, read "3 of 3 steps".

With [Levels](habits.md#levels) on, the level follows what was logged, however it was logged (a tap, a link, an AI tool or the log): the highest one whose numbers, sets and steps are all there. A log finished at Stretch that falls short of it is a Target, or a Minimum; one short of every level, on a day that counts anyway, is a Minimum. A log you leave open gets its level the same way when its day ends. Correcting a finished log keeps the time it was done. A value corrected to below the lowest level opens today again, and a past day is judged again.

A note stays on its day also when nothing was logged, such as a day of "3 times a week" you wrote about but didn't do. It changes nothing about what counts: the misses of a week that ended short are on the same days as without it. It also stays when the habit is paused on that day, or when its plan moves to another day.

### Old logs an update corrected

In older versions, a link, an AI tool or a tap on **+1** could finish a day that reached only the **Minimum** and still have it say Target. An update puts those logs right once: it keeps a copy of the database first ([Copies](settings.md#backups-line) lists it as **Before an update corrected old logs**), then sets their level to Minimum. Nothing else in them changes: the numbers, the day and the streak stay. Today says how many there were; **Which ones** lists them, each a link to its log, **Put them back** makes them say Target again, and **OK** closes the note. When no copy can be made, nothing is changed and the next start tries again.

## The log screen

**Log** opens every Task in the habit's Variant for that day. A phone shows every set at once, each with a circle that logs it, and the open set's large numbers in a sheet: see [On a phone](phone.md#the-log).

- Values start from last time, the target, or blank, as each field is set (see [fields](tasks.md#fields-metrics)). A field that starts from last time starts from its target instead when the target asks more than last time did, after a raise or in a new phase. Each Task shows what you did last time and your best (the lowest, where less is better).
- **Sets**: one set is open at a time, with its numbers large. **Done set 2** logs it, and only that does: changing a number never logs a set. The next set takes its place under the same button.
- A number that starts from last time, changed by hand on one set, moves the sets still to do by as much ("+2.5 kg, as set 1"). One that starts from its target, such as reps, never does.
- The line above the open set says what you did; press it to go back and correct the last one, or untick it. **Add set** and **Remove set** change the count, for this log. **Remove set** also takes away a set that is done (logged by mistake), with **Undo**, also after a reload while the log is open.
- **Note**, under a set's numbers, writes a line about that set ("Left heel came up"), before or after it is done. It then says **Your note**, the set shows it in the list, and next time it stands at the same set ("Last time: “Left heel came up”"); a note on a set that isn't there next time stands at the last one. It is saved with its set, so only once that is ticked, and never copied: a set you add, **Same as last time** and **Fill the rest as last time and finish** leave it out. A round of a Circuit and a Task with no sets take none; they have the note of the whole log.
- Other Tasks are one line each. Press one to do it now (a machine is taken); press it again later to go on. **All open**, in the **⋯** beside the title, shows them all, and **One open at a time** goes back; it is kept per habit, on every device.
- **Change the plan**, at the end of the line under the title on an open log of today, changes the plan where it stands, from now on: the line reads "Changing Push day A, from now on." Drag a Task by its ⠿ into another order (or press ⠿ for **Move up** and **Move down**), rename one, or press "3 sets" or "8 reps" to change the number. **+ Task…** opens the Library, searched as a swap is, and adds the Task you pick at the end, with no target yet; **Remove** takes one out; a log that has values in it keeps it. **Replace…** on a Slot with its own Task puts another Task there, in its place and with its sets, aiming as **Keep in the plan** does (below). "rest 90 s" changes the Task's clock everywhere: type "90 s", "2 min", "1 min 30 s" or "1:30"; 0 or "no" turns it off. A time target takes the same ("1:30" is a minute and a half), and a plain number is minutes there. What holds no number says so under its line and changes nothing. Inside an open Task, sets can be moved too, for this log only. Every change has an Undo. **Finish**, **Same as last time** and the level step aside meanwhile; **Done** (or Esc) goes back to the log.
- **⋯** on a Task: **How to** (its notes), **Open the Task** (its editor, with its last times; the log is saved first), then the Tasks for its Slot, with a ✓ on the one in use: the plan's Task ("In the plan"), the one swapped in ("Today only"), and up to 2 Tasks used in that Slot before, newest first ("Used here 12 Nov · 50 kg × 8"). Tap one to swap at once. **Swap for another…** opens the Library: Tasks used here before, then up to 5 sharing a Tag with the plan's Task ("Like Bench press"), then the rest A to Z, with a search. Tap a row to swap. An [auto-filled slot](tasks.md#auto-filled-slots) has **Pick another** in place of the list.
- A swapped Task says so under its name: "Instead of Bench press, today only · 4 sets · rest 90 s". Its numbers start from its own last time; done for the first time, from what Bench press still had to do, in the fields with the same name and unit ("From Bench press"); else blank. Bench press's targets never show on it, and the rest is its own.
- A swap or **Pick another** is for that day only: "Using Incline bench press instead of Bench press, today only." On a past day it names the day instead: "Tue 18 Nov only". **Undo** goes back to the Task it showed before. Swapping back to the plan's own Task undoes the swap ("Back to Bench press, as planned."), so a later change to the plan still reaches that day. Sets you did before a swap keep the Task you did them with and stay in its card ("Bench press · 2 sets done"); the new Task gets the sets still to do. History, Stats and next time's values count each set for the Task it was done with, and a past log names the swap: History's **Show what a log holds** and the Task's recent sessions in Stats read "Incline bench press · instead of Bench press".
- **Keep in the plan**, beside **Undo** on the swap's line (or at the end of the swapped Task's ⋯, later in the visit), makes the swap the Slot's Task in that Variant from now on: "Replaced Bench press with Incline bench press in Push day A, from now on, aiming for 4 × 50 kg × 8." The Slot keeps its place and its planned sets. It aims only in the fields Bench press had a target in (same name and unit), at what most of today's sets used (on a tie, the one used last), or its last time when nothing is done yet; Minimum and Stretch are cleared, to set again in the habit editor. **Undo** puts the Slot back exactly, and today stays on the Task you swapped in. Other Variants, the Library and past logs stay as they are; later days list plain "Incline bench press". It isn't offered on an auto-filled slot (it would replace its rule) or on a past day. With no connection it says "Not saved: the server didn't answer, so nothing changed." with **Retry**.
- With Levels on, pick the level you are logging at, and the log becomes that level's plan, ready to log set by set. At the **Minimum**, only the Tasks the habit gives a Minimum to (or marks for **Every day**) are shown, and the line under the levels says how many it leaves out ("3 Tasks aren't in the Minimum."); with no Minimum anywhere, every Task is, except those marked **Target and Stretch** or **Stretch only**. A **Stretch only** Task shows only at the Stretch. Each Task takes the level's sets (rows not ticked yet come or go; a count you changed by hand stays), and the fields and sets not typed in or ticked take the level's numbers. A Task the level leaves out stays while it holds something you logged. **Change the plan** shows every Task, whatever the level. The level is kept with the log, so it opens at that level again. What you type decides in the end: Finish logs the day at the highest level its numbers reach (Minimum, Target or Stretch).
- A log starts from last time's numbers. When the Variant asks for something else than last time's did (a taper from 5 to 2 tablets), it starts from today's target instead.
- **Fill the rest as last time and finish** copies the numbers of your last log into what is still empty, never a tick: a step not done yet (an evening dose) stays open. Its **Undo** takes back only what it filled.
- A **Number** field can go below 0 (a balance, a temperature): type a minus (on a phone it opens the full keyboard, which has one), or press − past 0. Counts and times stop at 0.
- A number field that adds up through the day (its **Same day** is **Add**, as a day's water) shows "So far 6 glasses. Add" with a small box once it holds a value: type 2 and press **Add**, and it holds 8. The band's **Undo** takes it back.
- The note box takes Markdown.
- **Finish** saves the log, and so does Ctrl+Enter (⌘+Enter on a Mac). Fields marked **Required before Finish** must be filled: Finish says which, opens the first one and puts the cursor in it. A line above it says how many planned sets aren't ticked and so won't be saved, with **Tick all**.
- **Skip today** (on a past day, **Skip** and the date), in the **⋯** beside the title, skips the day from the log: what you logged is saved first and kept, and Today's band has **Undo**.
- The first time you log a habit done in sets, a short tour shows how the log works; small hints follow, one at a time, until you have used what they explain. **Settings → Hints** brings them back or turns them off.
- Values that start from last time or the target are suggestions until you finish: saving as you go leaves them out. A value you type, pick or time is logged, even when it is the same as the suggestion. A choice that only shows last time's pick (or the target) says so; tap it to keep it. A choice of several starts with none picked, since a new time is rarely the same mix. If some places still show only suggested values while you logged others (rounds you stopped before), a line says so, with **Keep them**. Finishing a log of values without touching anything saves it as planned.
- A finished log saves as you correct it, with one **Undo** back to what it was. A past day that isn't finished (skipped, missed or never logged) is kept on your device until **Finish**, all but its note: the note saves by itself as you type, and the day stays skipped or missed until you finish it. Coming back to it shows the note as it is kept now, so a change made to it on Today or another device is never written over.

The log saves as you go. It also works offline, for today and the next 3 days ([what else does](private-server.md#without-a-connection)): changes wait on the device and sync when the connection is back, in the order you made them. They wait just the same when the server has a problem, doesn't answer within a few seconds (the computer it runs on sleeps) or you were signed out, and go once it answers. Closing the app right after a tap loses nothing: it is sent the next time the app opens. A swap or **Pick another** waits the same way, and what you ticked before it is kept, on a past day too. A swap to the plan's Task, a Task in the ⋯ list or one already in the log shows at once, and its line adds "It will sync when you're back online."; the Library marks the others **Needs a connection**. If the server refuses a change, a line at the top says why, with **Try again** and **Discard**; nothing is dropped by itself. What waited counts from when you did it: a habit done at 8 in the morning that syncs in the evening was done at 8. If the day was done, skipped or opened again elsewhere after that, or the note or the swapped Slot changed, nothing is saved over it: the line at the top says so, and you choose **Keep mine** or **Use the other one**. A **+1** always counts. If the same log was changed on another device in the meantime, nothing is saved over it: the log says what differs and you choose **Keep mine** or **Use the other one**. Choosing the other one leaves an **Undo** that brings yours back.

### One set at a time

A log can lead you through itself, like a slide show. Turn it on for a habit in its log's **⋯**, under **Lead me through it**:

- **Off**: the log is the list alone, as it starts out.
- **With Start**: the list stays, with **Start** on top. Half done, the button reads **Go on** and takes up after what was done last.
- **Right away**: opening the log starts it. **Close** leads to the list.

**Rest after each set**, there or in the ⋯ of any set, is one rest for the whole log: none, or 15 to 90 seconds. A Task with a [rest timer](tasks.md#rest-timer) of its own keeps it. This rest starts only while the log leads you, not after a set ticked in the list.

- One set fills the screen: the Task, which set it is, what it was last time, and its numbers between a large **−** and **+**. **Done** logs it as the list would, so a changed weight moves the sets after it.
- **The rest** counts down on a screen of its own. When it is over, the next set is there, with a sound. **+15 s** gives it longer and **Skip the rest** ends it. Meanwhile **Just done** and **Next** can both be tapped to change their numbers.
- **A set held for a time**, in seconds or minutes, has **Start 20 s**: five seconds to get into position, then it counts down and logs itself. **Stop** logs what was held so far, and **Done, without the clock** logs it as it stands. It works for a time field and for a plain number whose unit is a time, such as Seconds in s. A time to beat, where less is better, has only **Done**, and so has a set that counts something too, such as 10 reps of 5 s.
- **Skip this set** leaves one out for now and **Back** goes to the one before; a set done already offers **Take it back**. "3 of 9" at the top lists every Task, to do another one first. What was left out comes up again after the last one.
- **Note**, under the numbers, writes a line about that set. In the rest it is about the set just done. What you wrote last time stands under the Task's name.
- **⋯** has what the list offers for that Task: add or remove a set, swap it for today, how to do it, or skip the rest of its sets.
- **The end** shows what every Task holds, each to tap and correct, with **Finish** and **Write a note**.

It is the same log: close it at any set, go on in the list, and start it again. A rest goes on in the line above the tabs. The screen of a phone or tablet stays awake while it is open. The sound follows the device's silent switch, and a locked phone or another app in front stays silent; the clock is right again when you come back.

It is there for a log of today with more than one thing to do. Past days, quick logs and finished logs have the list.

### Timers

A time field takes "36:45" (minutes and seconds), "1:02:30" or "40 min 15 s" as well as a plain number in its unit; a target on the habit page takes the same. In any number box "62,5" is a decimal and "10,000" is ten thousand. A box holding something it can't read says so, and **Finish** waits until it is fixed or cleared. A log whose one time field the [focus timer](#the-focus-timer) adds to has **Focus on this** under it; the minutes of each round land in the box as the round ends. A time field in a log of several parts keeps its own timer for now: **Stopwatch**, **Countdown** to the target, or a **Focus block** with **Work (min)** and **Break (min)** and a number of **Rounds**; **Stop** logs only the work minutes. **Finish** with one still running stops it and saves its time, and **Clear the log** stops it with nothing kept. A box left empty counts as the usual block (25, 5 and 4). That timer remembers the mode and block you last used with that field, on this device. A Task with a [rest timer](tasks.md#rest-timer) starts a rest after each set. It runs in the line above the tabs, also on other pages and with the phone locked, with **+15 s** and **Skip**; after it ends it says for how long.

### The focus timer

The timer's mark in each page's title line, after the page's name, opens the focus timer: a full screen with one big clock. On a phone it is under **More**, and the mark shows while the timer runs. It counts down in rounds, **25** minutes of focus, a **5** minute break, and a **15** minute long break after every **4** rounds; **⋯ → Lengths…** changes them (a round that has already run past its new length keeps the one it had), and **⋯ → Count up instead** turns it into a clock that runs until you stop it; after **3** hours it asks whether you are still there, and **Stop at 3:00:00** logs only up to the question. While it runs, the mark becomes the minutes left in a ring, blue while focusing and green on a break, with the clock beside it, and on a wide screen the habit too. Scroll down and the title line goes, but a running, paused or waiting timer stays as a small pin at the top; back at the top, or with nothing running, there is no pin. A page opened from a link only has no timer. While a round or a break runs, the browser tab's title starts with the clock ("18:42 · History · ittracks", "Break 4:30 · Today · ittracks"), never the habit. The timer keeps going when you close the screen or leave the page, in every tab of this browser.

The name at the top picks what the time is for: one of today's habits whose log has one time field (its minutes so far and its target beside it), or **Focus time**, for no habit. Each round adds its minutes to that habit's log as it ends, on whatever page is open, and the line above the tabs says so, with **Undo**. Reaching the target finishes the log; an **Undo** that takes it below the target opens it again. **Stop and log** ends a round early and adds what it ran, rounded to the minute; **Skip to break** does the same and starts the break. Picking another habit mid-round adds the minutes so far to the first one, and the round goes on for the new one. **⋯ → Throw away this round** logs nothing, with an **Undo** that puts the time back, also after a reload. Once a new day starts, the timer is on that day's log of the same habit; a round that began before the day changed adds its minutes to the day it began on, and the line says so ("for Friday"). If the habit has nothing to log that day, the minutes are kept as [focus time](#focus-time). Offline, the minutes wait on the device and are added once, when it syncs.

#### Focus time

**Focus time** is time for no habit. It is kept in [History](#history-and-the-chain), under the day it ended, and never shows on Today. The picker says how much of it there is today.

- A round of focus time that ends by itself, **Skip to break**, a phase picked on the track, **⋯ → Count up instead** and the three-hour stop never ask: the minutes are kept, and the line above the tabs says "Kept 25 min of focus time", with **Give it to…** and **Undo** (which deletes them).
- **Stop and log** keeps the minutes and asks **Where do these N minutes go?**: one of today's habits whose log takes time (they move to its log, with **Undo**), **Focus time** (the default; **Esc** or a tap outside picks it), or **Don't keep them**, whose **Undo** puts the minutes back on the timer, paused.
- **Give it to…** moves a stretch of focus time, whole, to one of that day's habits whose log takes time: "Gave 18 min of focus time to Reading", with **Undo**. **Keep it as focus time** closes it.
- Picking a habit while a round of focus time runs gives it the minutes so far, and the round goes on for it.

In History, each day with focus time has a **Focus time** card with the day's total, and a line for each stretch: when it ran, how it ended (a round, stopped, cut short) and its minutes. Its **⋯** has **Give it to a habit…** and **Delete these N min**, with **Undo**. Focus time is in an [export](integrations.md#export-and-import) and comes back with an import.

The timer keeps when a round started and when it was paused, not a ticking count, so a locked phone or a closed page loses nothing. A round that ended while no page was open logs the next time one opens, and the line above the tabs says "A round ended while you were away"; only that round logs, and its break ends and waits for you. A break that runs out plays a soft chime if a page is open, and the next round waits for **Start round 2**. While a round runs on a phone or a tablet with the full screen open, the screen stays awake.

There is one timer for all your devices, kept on the server. It runs on the device that last started, paused or changed it: that one logs each round. Another device draws the same clock from its first paint, says **On your phone** (or your computer, or your tablet) on the timer and in the full screen, and shows the minutes on Today as the rounds log. **Run it here**, or any press on its timer, moves it to that device. If the device it runs on is gone when a round ends, the next device with a page open logs the round two minutes later; if that device had ended it earlier with no connection, its own minutes take their place when it syncs.

On a keyboard, the full screen takes **Space** to pause and resume, **1** to **9** to pick a part, **B** to skip to a break and **Esc** to close.

A private habit shows as its scramble on the timer while private habits are hidden, and its minutes still count. With [no sign of them](habits.md#hide-private-habits-on-screen) to be left, it reads **Focus time** and today's total leaves it out.

#### All of today

Under the clock, "2 h 10 min focused today" is everything the timer counted today: the rounds of every habit and focus time, with the round that runs. Minutes typed into a log aren't in it, and changing a log later doesn't change it; an **Undo** of a round does. **Set a goal** takes a time for the day ("4 h", "2:30", or a plain number of hours), and the line then says **Goal 4 h**, with a ✓ once the day has reached it. Press it to change the goal or take it away (**No goal**).

#### Parts

A habit whose time goes to several things, such as a study session on Anki, vocabulary and listening, keeps them in a Choice that [can pick several](tasks.md#fields-metrics) (**What**, say). The timer shows its options as tiles under the clock, each with its own play:

- A tile starts the round on its part. Another tile while it runs moves the time to that part from then on; the clock keeps going and the first part keeps what it had. The tile of the part on now pauses the round, and pressed again goes on.
- A round started with no part: the first part picked within its first minute takes that minute too. After that, the time before it stays **not split**, shown under the tiles.
- In a break, a tile is the next part (dashed, in the break's green): the next round starts on it.
- Each tile shows its part's minutes today, the round's included. Picking another habit goes on with no part.

Each round's minutes are shared out by the time each part had, in half minutes, and the line above the tabs names them: "Added 25 min to Spanish: Anki 10½, Vocabulary 14½." **Undo** takes off the minutes and the parts. History and the log's line in Stats name each part with its time, and the CSVs have a row for each part's time. A card in Stats can add the minutes up [part by part](stats.md#all-settings), Insights can ask about one part alone, and a card of options counts the log once for each part it holds. The Choice keeps the part with the most time as its one value for what reads only one. The log page has a row of minutes for each part it picked, with what is **Not split** last: a part's minutes can change there, and the time field never goes below their sum. On a wide screen the timer names the part beside the habit.

A habit whose Choice picks one option has **⋯ → Split the time by What…** on the timer, which asks once before the field picks several from then on, for every habit with that Task. A Choice with a number for each option is a rating, so it is never offered. Turn **Can pick several** off on the Task's page to go back to one.

### Quick logs

`/q/<habit id>` opens a short log with only the fields marked **Show on quick logs**, and every tick box of a Yes-or-no Task or a step, so a checklist can be ticked there too; **Open the full log** has the rest (levels, swaps, the note). Logs made from Today open in full. Add `?go=1` to log "same as last time" at once, or `?value=250` to add a number. The link is at the bottom of the habit editor. See [Integrations](integrations.md#quick-log-links) to use it from Shortcuts, Siri, NFC tags or QR codes.

## Log a past day

Open a day from **Log a past day** on Today or History, a day in the [days block](#the-days-block) or History's last 12 months, **Log this day** in History, or a cell in a habit's chain. A past day is Today with a date: the same view, rows and controls, and a band that says which day what you log counts for, with the days either side and **Back to today**.

- **Due that day**: each habit with the same control as on Today (the usual way, and the others behind **⋯**). A missed day stays open to log. **Same as last** copies the last log from before that day, never one from a later day. A habit with several Variants and nothing logged that day (missed with nothing in it) lists the others of the phase that day was in, in its **⋯** ("Log Pieces…" for one with Tasks; "Done as Pieces" for one with nothing to fill in), for a day done another way. On a logged row, **Undo** in its **⋯** takes the log away, values too, so it isn't judged done again; the band's **Undo** puts it back. A row logged after the fact says when it was entered ("Done, entered Tue, Dec 8"). The days block shows the week of the day you are on.
- **− and +**: a habit with one number to reach (glasses of water, minutes read) has its number there in place of the **+1**, between **−** and **+**, since what the day came to is known by now. Press either, hold it to go on, or type the number; a time takes "1:30" too. It is saved once, a moment after you stop (at once with Enter), as one change with one **Undo**, and the day is judged by it: done, or missed when it falls short of what counts. 0 takes the number away again, except for a habit where [less is better](tasks.md#fields-metrics): there it is a day with none. On a phone they are in the row's sheet, and the circle still counts one step. A habit whose button you picked keeps that button.
- **Not logged that day**: habits that weren't due, each with **Log** (or **Done anyway**), so you can log an extra day; their Variants behind **⋯**. A habit paused that day has **Log** too.
- **Started later**: habits that start after this day. **Start from this day** moves their start back.
- **Breaking**: **Resisted**, **Log a slip…** and the day's slips and cravings, as on Today (below).
- **A note on the day**: each habit's **⋯** has **Add a note…** (or **Change the note…** once it has one), done, skipped or missed. The note opens under the row and saves by itself as you type; what was logged and whether the day was done, skipped or missed stay as they are. **Close** puts it away, and the row shows the note's first line. Offline it waits on the device and syncs later.

A late log counts like one made on the day, streaks included.

A value logged for a past day, here or through a [key](integrations.md) or [quick-log link](#quick-logs), is judged at once by the habit's [rule for a day that falls short](streaks.md#a-day-that-falls-short): done when it counts, missed when it doesn't.

**Settings → Logging past days** sets how far back you can log: **Any time** (default), a month, a week, 3 days, **Yesterday only**, or **Off: only today can be logged**. Slips can always be added for a past day. **Ask about yesterday** shows a **Log yesterday** nudge on Today. **Hide** dismisses it until tomorrow.

To skip a run of days at once (a sick week), see [Bulk editing](bulk-editing.md).

## Look ahead

**Look ahead**, in Today's **⋯**, shows what is due in the next two weeks, a card for each day: each habit with its time and the Variant that comes up, a group or a routine with what is due inside it, and the [to-dos](todos.md) for that day. What every day has alike stands once at the top, under **Every day**. A habit due so many times a week or a month has no days of its own, so it stands under **On days you choose**, with how often it is still to do.

Press a day to see it alone, with everything due on it, and **‹** and **›** to the days beside it. A day to come in the [days block](#the-days-block) opens the same, up to two months ahead.

It is only to look at: a day can be logged once it is here. The days are worked out as if each thing is done on its day, today's too. A rotation that waits stays where it is when a day is missed, so the days after it move. Pauses, phases and changes that apply from a later day are counted in; trackers, limits and what you break have no due days and aren't there, nor are private habits while they are hidden.

## A page to print

**A page to print** puts what you logged on paper, day by day, to take along to an appointment or to keep. It is in History's **⋯**, in a habit's **⋯** (with that habit picked) and in **Settings → Download your data**.

- **Dates**: the last 30 days, or any two dates.
- **Habits**: tick the ones that go on the page, archived ones too.
- **Notes**: whether the notes in their logs go along.

A habit with numbers, choices or several Tasks is a table: a line for each day with its values, the days that were **Missed** or **Skipped**, and the note. A Task you only tick has a column of its own, ✓ or **no**. Where a log has several sets or more than six columns, one column says all that was logged. A habit that is only done or not lists the days it was missed, done in part or skipped, and a break habit its slips.

**Print** opens your browser's own print window, which can save the page as a PDF too. The page is black on white in the dark theme as well, without the tabs. What you picked stands in the address, so a bookmark opens the same page; as long as you don't pick dates, it is always the last 30 days. Private habits are not on it, nor in its list, while they are hidden.

## Slips and cravings

A break habit on Today shows its counter: days since the last slip, or days within the limit. A limit for [some days or hours](habits.md#break-habits) says them beside its count ("1 of 3 today, until 22:00"), or **none allowed today**.

- **Resisted** counts an urge you didn't give in to, now. Offline it waits on the device with the time you tapped it, and each tap counts once it syncs.
- **⋯ → Log a slip…** (or **Log one…**, for a habit with a limit) opens a form: what counts as a slip (when the habit says), **Count**, **Date** (with **Today** and **Yesterday** a press away), **Time**, how you were feeling (the habit's feelings; with none yet, a link adds them in the habit's editor), **Where** and **With** (each offers what you typed before), and **Add a note** for a note in Markdown. All but the count and date are optional. **Close** puts it away. With no connection the slip waits on the device and counts for the date and time the form says; sent twice, it still counts once.
- **⋯ → Resisted earlier…** counts an urge from a while ago: its date and time.
- **⋯ → Slips today…** (or **Resisted cravings today…**, or **Logged today…** for a habit with a limit, as the day has them) lists the day's slips and resisted cravings. **Change** opens a slip in the form as it was; saving it replaces it. **Remove** takes one away. Each says so in the band, with **Undo**.

On a phone the row has no **⋯**: a tap on the habit's name opens the same ways, and each opens in a sheet. **Log a slip…** is in the **⋯** of the habit's own page there too.

Today shows what comes up most with slips ("Most slips: 60% when stressed · 50% in the evening"), with slip times read in your parts of the day from **Settings → Parts of the day** (Morning 05:00–11:00, Afternoon 11:00–17:00, Evening 17:00–22:00 and Night 22:00–05:00 until you set your own; Stats uses the same ones), and with a cost set, what slips cost this month and what was saved. A row opened with **›** lists its if-then plan, reframe line, identities and cost line with **Hide** or **Show**, so one the view hides comes back from the row.

## History and the chain

**History** is one page of days, newest first: what was done, skipped, missed and slipped, and what you wrote. **Last 12 months** across the top is a column a week, a tile a day: press a day to go to it (to its place in the list when the list shows it), or use the arrow keys to move from day to day. It folds to its heading and stays folded. On a phone or a touch tablet it is a picture, and the [days block](#the-days-block) is the way to a day; a phone shows one day at a time, with the 12 months and the earlier days folded under it: see [On a phone](phone.md#history). A day's count is done of what was due: a skip was not due, a log on a day off changes nothing, and a group or routine counts through the habits inside it, as on Today. Today's count includes what is still to do. Press a row to open its log, or its day when it was missed or skipped. The focus timer's [focus time](#focus-time) is a card of its own under a day's rows while nothing filters, searches or keeps to notes, and so are the [to-dos](todos.md) ticked that day. Search, filter by status, habit, Area and more, and use **⋯ → Show what a log holds** to see values like "80 kg × 8". **Show older** goes back further. **Notes only** is the [journal](notes-and-journal.md).

A habit's **Chain** tab is twelve weeks, a column a week. Press a day to read it, again to open it; the arrow keys move from day to day. The legend names the marks there are: **Done**, **Minimum**, **Stretch**, **Missed, forgiven** (a single miss under "never miss twice"), **Missed**, **Skipped**, **Not logged**; for a break habit **Clean**, **Within limit** or **Slip**.
