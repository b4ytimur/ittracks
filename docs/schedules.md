# Schedules

A build habit's schedule decides which days it is due, and which Variant is due on each. Break habits have no schedule: they count every day.

Set it under **Days** on the habit's page. The quick buttons cover common cases: **Every day** (what a new habit starts with), **Weekdays**, **Mon, Wed, Fri**, **3 times a week** and **A/B with 1 rest day**. For anything else, pick one under **How often**. The line says it in words: all seven days read "Every day", Monday to Friday "Weekdays".

Under the choices, **Next due** says the next few days it comes up, with their Variant when it has several, before anything is saved. A plan that brings up no day in the next two months says so, and fixed weekdays with none picked get a warning, since the habit would never come up. N times a week shows no plan here, since any days do. A rotation by Variant that waits goes on from what was done and skipped so far. Saving a new schedule says in the band what it does to today when that changes: due now, not due any more, or another Variant's turn.

## Kinds of schedule

### On fixed weekdays

With one Variant, each weekday is a button: press the days it is on. With several, each weekday is **Rest** or a Variant. Use this for "Mon A, Wed B, Fri A".

### A number of times per week or month

**Times** per **week** or **month**, on any days. The habit is due every day until you reach the number for that period. If a period ends short, each missing session counts as one miss, placed on the last days of the period. A period that started part way through (a habit begun on a Thursday) asks only for its share, rounded down. A skip counts as a session.

### Every few days

**Every N days**, counted from the day the habit started. Every 2 days is every other day. **Count from another day** gives it a day of its own (**Counted from**).

### Rotate through Variants

Variants take turns. **Rotate by**:

- **Variant, with rest days between them.** Each turn is a Variant and **then rest N days**. Use this for "A, then 2 rest days, then B, then 1 rest day". **If you miss a day**:
  - **Wait**: the Variant stays due until you do it. Each time its gap comes round again without it, that is one more miss.
  - **Skip ahead to the next Variant**: the rotation runs like a roster. A missed day is missed and the next Variant comes up on its own date. A log on a day off is an extra and doesn't move the roster.
- **Week: a different Variant each week**, on the days you pick. Turn 1 in week 1, turn 2 in week 2, and round again.

**Order** lists the turns, and the rotation goes through them in that order, then round again. It is the rotation's own order, apart from the Variant list: moving a Variant under **Variants** doesn't change it.

- **Move a turn** by its grip: drag it, use the up and down arrow keys on it, or press it for **Move up** and **Move down**.
- **Pick each turn's Variant** in its row. A Variant can take more than one turn, such as A, B, A, C: each of its turns keeps its own rest days, and the rotation knows which of them came last.
- **+ Turn** adds one at the end: a Variant with no turn yet, or else the one after the last turn's. **Remove** takes a turn out; the last one stays.
- A Variant added under **Variants** gets a turn at the end of the habit's own rotation, also one added while another choice was picked under **How often**. One removed or archived leaves the order, and the others keep their places.
- A Variant with no turn never comes up, and the editor says so.

An order set up elsewhere, by an assistant or a template, stays as it was when you change other parts of the habit.

Both start on the day the habit started; **Count from another day** gives the rotation a day of its own (**Rotation starts on**).

### In phases: one schedule after another

Phases run schedules one after another from **Phases start on**: "every day with Ramp-up for 1 week, then every day with Maintain from then on". Each phase has a length (**For** N **days** or **weeks**) or runs **from then on, with no end**, and a schedule of its own, picked the same way as any schedule above. The title of each phase shows the dates it runs.

- **Targets change with the Variant.** Targets live on a Variant's Tasks, so give each phase its own Variant: Ramp-up aims for 5 glasses, Maintain for 1. Add Variants under **Variants** first.
- **Each phase starts fresh.** Its schedule runs as if it began on the phase's first day: a rotation starts with its first Variant, every N days counts from that day, and N times a week only counts what you did in this phase. A phase that starts or ends part way through a week asks for its share of the weekly number, rounded down.
- **A rotation in a phase** has its own **Order** of turns, set the same way: only the Variants with a turn take part. A Variant added under **Variants** doesn't join a phase's rotation by itself.
- **An end date.** When the last phase has a length, nothing is due after it: a 10-day course is one phase of 10 days. Pick **from then on** on the last phase to keep going.
- **Add, remove and reorder** phases with **+ phase**, **Remove** and the handle. A new phase runs from then on, and the one before it gets a length. Only the last phase can run with no end; the editor refuses a phase after one that never ends, and warns about a Variant no phase uses.

Moving the habit's **Started on** earlier doesn't move the phases. In a routine, habits that follow it on one Variant only come up in the phases that use that Variant, so a whole program can change from Base to Build weeks.

### From the habits inside it, and following a routine

These two only apply to habits inside other habits. See [Groups and routines](groups-and-routines.md).

### Which Variant comes up

"N times a week" and "every N days" use a single Variant: pick it under **Variant**. If a habit has more Variants than its schedule can use, the editor warns you. Use a rotation to take turns. A habit that follows a routine with several Variants can pair one of its own with each of the routine's (see [Keeping two rotations in step](groups-and-routines.md#keeping-two-rotations-in-step)). In phases, it logs whatever the routine's Variant in that phase is paired with.

[Look ahead](logging.md#look-ahead) shows what comes up in the next two weeks.

## Changing a schedule

When you change the schedule of a habit that already has days, the editor asks how the change applies:

- **From today on**: earlier days keep the plan they had. Misses already counted stay, and logging a past day later judges it by the schedule it had then.
- **To past days too**: the plan was wrong from the start. Missed days are counted again with the new schedule, from **Started on**. Everything you logged stays.

## Doing a habit on a day it isn't due

Today lists habits that aren't due under **Not due today**. Press **Start … early** to log one anyway. For a past day, open it and use **Not due that day. Did one anyway?** (see [Past days](logging.md#log-a-past-day)). A day like this counts as done. A rotation that waits moves on from it; one that skips ahead doesn't.

## Pause and vacation

- **Pause one habit**: at the end of the habit's page, under **Pauses**, pick **From** and **To**, or press **Today**, **Next 7 days** or **Last 7 days**, and add an optional **Note**. **To** never goes before **From**. Past days can be paused too, for a week you were ill. **Pause** acts at once, with **Undo** in the band, and so does **Remove**. Today shows it under **Paused** with **Streak is safe**.
- **Pause every habit**: **Settings → Vacation**. Each vacation's dates and note change where they stand, and one under way has **End today**, which keeps the days already away paused.
- **Pause many habits at once**: select them on the Habits page. See [Bulk editing](bulk-editing.md).

Paused days aren't due and never count as missed. A pause over past days takes back the misses already counted for them. What you logged on one stays, and counts neither way when it falls short. Break-habit counters keep running through a vacation.
