# Bulk editing

Change many habits, Tasks or days in one go: skip a sick week, pause habits for a holiday, archive old habits, move habits to an Area, change their streak rule, or switch every Weight field from kg to lb. Every bulk change shows a preview first and can be undone.

## Select

1. On the **Habits** page or the **Library**, press **Select** in the title line; on **History**, press **Select days**. On a phone both are in the title line's **⋯**.
2. Tick rows. A tap anywhere on a row ticks it, and Shift-click ticks a range. **Select all N** ticks everything the current filter shows, so filter first to select "all Fitness habits".
3. Pick an action on the bar and fill in its form (on History the bar opens on **Skip**, its only action). The preview runs by itself a moment after each change, once the form has what it needs.
4. Each row says what will happen to it: a row that changes shows the change, and a row left as it is says why (a reminder needs a time, a group can't be paused). The bar counts what changes and what stays, and **Jump to next** brings the next row that changes into view. Press **Apply N changes**, or **Cancel**.
5. A message confirms the change with **Undo**.

Undo puts back everything the change did. Items you changed again since are kept as they are now, and the message says how many. While **Select** is on, the bar stands where the message would be, so **Undo the last change** beside **Select all** takes back the latest bulk change, until another one is made or it is undone. Undoing it on the bar takes its message away too; if the undo fails, for example with no connection, both stay so you can try again. The first time you press **Select**, a line on the bar says how it works.

While **Select** is on, a tap ticks a row instead of opening it, the title line stays at the top and its other buttons step aside. **Apply** keeps you in Select, with the rows still ticked. Esc, or a second press of **Select** (on History, **Select days**), leaves; on a phone, **Done** does. The Journal has no Select, so going there leaves it.

## Actions on habits

| Action | Asks for | What it does |
| --- | --- | --- |
| **Skip days** | **From**, **To** | Skips every due day in the range. Days already done stay done, and so do days with something logged (half a dose, a short session): skip one of those on its day if you mean to. Skipping a routine skips the habits inside it too, and the preview lists each of them, ticked or not. A habit with no fixed days (a weekly target, a rotation that waits) only has the days it was due and missed skipped. Days after today are left out: pause those instead. A skip neither adds to nor breaks a streak |
| **Pause** | **From**, **To**, **Note** | Pauses the habits, as [Pause](schedules.md#pause-and-vacation) in the editor does. Paused days aren't due, and a pause over past days takes back the misses counted for them. Archived habits, groups and habits already paused then are left out |
| **Archive** | **Archive** or **Bring back** | Archives the habits, as **Archive** on the Habits page does: their days up to today are counted first, and they keep every log. **Bring back** returns them, and days spent in the archive never count as missed. To bring habits back, show archived habits first. A group or routine is archived on its own: the habits inside it stay, and the preview names them |
| **Area** | An Area, or **No Area** | Moves the habits to that Area from today on; their past days keep the Area they had. **+ New Area** beside the list makes one there and picks it, with Undo |
| **Reminders** | **On** or **Off** | Turns reminders on or off. Habits without a time or part of the day are left as they are |
| **Streak rule** | **How the streak counts**, and **Misses** and **Per**, or **Over the last N days**, when the rule needs them | Sets the same streak rule on every habit. Break habits are left as they are. Streaks are worked out again from the days logged, and the preview says so. A grace rule with so many misses that the streak can never break is still set, with a warning next to the habit |
| **Days you don't log** | **Count as missed once the day is over** or **Don't count them: only what you log counts** | As the same choice under Streak in the editor. Not counting them takes away the misses written for days nobody logged; counting them again writes them back. Groups and break habits are left as they are |
| **Levels** | **On** or **Off** | Turns [Levels](habits.md#levels) (Minimum, Target, Stretch) on or off. Streaks and done days are worked out again, and the preview says so. **Off** leaves a habit whose Slots have Minimum or Stretch numbers as it is: turn Levels off in its editor, which takes those numbers away. Break habits, groups and trackers are left as they are |
| **Cue time** | A time, such as 07:30, or nothing to clear it | Sets the time in the cue. A habit with a part of the day instead is left as it is, with the reason: set **Part of the day** to **None** first |
| **Part of the day** | One of your parts of the day, or **None** | Sets the part of the day in the cue. A habit with a cue time instead is left as it is: clear its **Cue time** first |

## Actions on Tasks

### Archive

**Archive** or **Bring back**, as **Archive** in a Task's **⋯** in the Library. Archived Tasks keep their logs and leave the pickers.

### Change a unit

**Field** (by name, such as "Weight"), **New unit**, **Past values** and **Tasks inside them**:

**New unit** suggests another unit of the field's kind, such as lb for a field in kg. Once a unit is typed, each choice under **Past values** says what it does to a value in the field's unit:

- **Convert them**: converts past values and targets, such as "10 kg becomes 22.046 lb". Only between units of one kind (kg and lb, km and mi, min and h); for two that don't convert, the choice says so.
- **Keep the numbers**: "10 kg becomes 10 lb".

**Tasks inside them**: **Change them too** (the default) also changes the field in the Library Tasks inside the selected Tasks, at any depth, so selecting a workout changes its exercises. **Leave them** changes only the selected Tasks.

Each Task with a field of that name changes once, even when it is both selected and inside another. The preview shows where each one sits, such as "Leg day › Squat › Weight". See [Units](units.md) for what converts.

## Actions on days

### Skip

On **History**, press **Select days** and tick the days: the bar opens on **Skip** and previews it, so press **Apply**. Each ticked day is skipped, as **Skip** on the day itself: a missed day becomes skipped, which neither adds to nor breaks a streak. Done days stay done, and days after today or too far back to log are left out with the reason (you can change how far back in **Settings → Logging past days**). **Cancel** leaves **Select days** with nothing changed. For every day in a date range, use **Skip days** on the Habits page instead.

## From scripts and AI assistants

The same actions run through the `bulk` action of the [MCP server](integrations.md#ai-assistants-mcp): select by ids or by a filter (Area, build or break, tag), preview first, then apply with `apply: true`. Days are picked by id only: a log id, or the habit and the date as `Drink water@2026-11-16`. `bulk_undo` takes a change back. There, a cue time and a part of the day can be set or cleared in one change (`"cue.time": "07:30", "cue.range": null`). A schedule or Slots differ per habit, so they aren't a bulk setting: an assistant changes them with `setup`, one change per habit, in one preview with one undo. A key needs **Log** access, plus **Edit** for pausing, archiving, changing settings and units.
