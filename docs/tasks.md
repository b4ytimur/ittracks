# Tasks and the Library

A **Task** is a reusable thing you do: an exercise, "new words", "read", "meditate". Tasks live in your **Library** and are used by habits through [Slots](habits.md#what-you-do-variants-slots-and-targets). One Task can be used by many habits, and its history is shared.


A Task's page is one page of lines, like a [habit's](habits.md#a-habits-page): each line says what it means, opens where it stands, and saves by itself with **Undo**. A phone opens with how the Task goes, and folds the lines into parts: see [On a phone](phone.md#a-tasks-page). A field or step still being typed (no name yet, or a Choice with fewer than two options) waits until it is finished, and the page says so; the rest of its line saves. Only a change that touches what is logged waits for its own **Save**: a unit on a field with values (you choose whether they are converted or kept), or a field or step with logs taken away. Its Undo puts back exactly what it replaced, and leaves values you corrected since. A field or step added on another device since you opened the page is kept when you save, and shows up here.

## Find Tasks

The **Library** page lists your Tasks. Filter them with the search box (names and tags), **Areas** (each on or off, or the Tasks without one), a **Collection** or **Tags** (all picked tags must match); the sentence above the list says what shows, and each change has **Undo**. Sort and save filters like any page: see [Views](views-and-edit-mode.md#filters-and-saved-views).

**Collections** are folders of Tasks, one level deep. Make one with **+ Collection** beside the list, **⋯ → New collection**, or **+ New Collection** on a Task's Collections line. While the list is filtered by tags, an Area or a search, **⋯ → Save this filter as a smart Collection** starts one with those rules.

- **Hand-picked**: the Tasks you tick. Find them by name, tag or Area, and **Tick the N shown** ticks every one the search finds.
- **Smart**: the Tasks that match every rule, kept up to date: the tags it needs (pick them, or name one no Task has yet), an **Area**, and **Name contains**. The Tasks it catches show as you set the rules, each a link to its Task.

A saved Collection's page is lines, like a Task's: **Name**, **Inside** (another Collection, one level deep; one that holds Collections stays at the top) and **Its Tasks**. Each saves by itself, with **Undo** in the band. **⋯ → Delete** removes it at once, with **Undo**; deleting a Collection never deletes its Tasks, and Collections inside it move to the top. A Collection's count leaves out archived Tasks; hand-picked ones that were archived stay in it, and its page says how many.

On a Task's row in the Library, **⋯** holds **Rename**, **Duplicate** (the copy's name opens to rename it), **Archive** and **Delete**, each with **Undo**.

## Make a Task

**Library → New task**, or **+ New Task…** in a Slot of the habit editor. **New task** from a Collection puts the Task in it: a hand-picked one takes it in, and a smart one gives it its tags and Area, so it matches. A phone asks only the name and what you write down each time: see [On a phone](phone.md#new-task).

1. **Start from a type** to get its fields. Point at a type, or move to it with Tab, to read what it logs: **Timed** (minutes, with the built-in timer), **Count** (one number), **Yes or no** (nothing to fill in), the types your [packs](packs.md) brought, and types you saved yourself. A type replaces the fields so far, and **Undo** in the band puts them back. A saved Task with no fields can start from a type too.
2. Give it a **Name**, and optionally an **Area** and **Collections**. **+ New Area** and **+ New Collection** make one where you are; smart Collections are named there, since they pick their Tasks by their rules.
3. Add **Tags** with a level ([your own](#groupings-and-levels) levels, strongest first, as in Settings) to describe what it works on. A tag spelt like one you have, in any case, joins that one. With more than one grouping, pick which one a new tag goes in. [Auto-filled slots](#auto-filled-slots) and Stats use them.
4. Set the fields under **What you log**, or **Copy fields from…** another Task: they come over whole, with options, numbers and prompts.
5. **Save task**. The Task opens on its own page, where every line saves by itself, and **Undo** in the band takes the new Task away. Enter in a box never saves the new Task early: in an option it moves to the next one, and in a new tag, Area or Collection it adds it.

To reuse a set of fields, use **⋯ → Save fields as a type…** (or **Save these fields as a Task type** under the lines), name it and save. A type keeps the fields with their units, options and their numbers, prompts and starter text, the row words and the countdown. **Save as → In place of** replaces one of your own types with these fields, and so does a name one of your own types has, in any case: the page says so before you save. A name a [pack's](packs.md) type or a plain one (Count, Timed, Yes or no) has isn't taken: those keep their fields, and the page says so and suggests a name of its own. **Undo** in the band takes a saved type back. You can have 60 types of your own: with 60, a new one isn't saved, and the page says to save it in place of one or remove one in Settings › Task types. Nothing is dropped to make room.

### Task types in Settings

**Settings → Task types** lists your types, each as a line that opens where it stands. Change its name (two types never share one), what it says under the types, its fields, its countdown and its row words (**One row**, **Several rows**, **The pause between rows**). Each change saves by itself, with **Undo** in the band.

- **Add a type**, under the types, makes a new one: give it a name, and **Start with** no fields or the fields of any type you have.
- **Its fields**: change a field's name, kind and unit, tick **For each** row, drag ⠿ to reorder, and **Remove** one in its **⋯**. A Choice takes its options typed with commas between. **Add a field** opens a new field's name and kind in its place; **Add** adds it and leaves them open for the next, and **Cancel** or Esc closes them. Fields that can't be saved yet (a field with no name, two with one name, a Choice short of two options) wait, and the line says what they need. Option numbers, prompts and the rest of a field's settings are set on a Task; save its fields as the type again to keep them.
- A type a pack brought keeps the fields the pack gave it, since taking the pack out takes its types away. **Copy to change** makes one of your own from it, named "(copy)", to change as you like.
- **Delete** takes a type away; Tasks made from it stay as they are.

## Use a Task in a habit

After **Save task**, the band's **Use it in a new habit** opens a new habit with the Task already in its first Slot, named after the Task until you name it. A saved Task's **⋯ → Use in a new habit** does the same. In a habit's editor, **+ New Task…** in a Slot makes one there and puts it in the Slot. On a log, **Swap for another…** and **Change the plan → + Task…** offer **Add "name" to the Library** when nothing there has the name you typed (Enter does it too): the new Task is made with that name and picked at once. A name an archived Task has offers **Unarchive "name" and use it** instead, and the name of the Task in that Slot now says so. The pick's own **Undo** in the band takes the pick back; the Task stays in the Library, where you can open it later to say what it logs, or archive or delete it.

## Fields (Metrics)

Each field has a **Name** and a **Type**:

| Type | For |
| --- | --- |
| **Number** | Any decimal: a distance, money, a temperature |
| **Count** | Whole numbers: pages, glasses, laps |
| **Duration** | Minutes, hours or seconds (the log screen has a timer for it) |
| **Checkbox** | A yes or no tick |
| **Choice** | Pick one of your **Options** ("Great", "OK", "Bad"), or several |
| **Text** | A word, or several lines of Markdown |

Options per field:

- **Unit** (numbers, counts and durations). See [Units](units.md).
- **Once per log** or **For each** row (named by the Task's [own words](#a-tasks-own-words)), right under the name: one value for the whole log (total minutes), or a value in every row of it (every set, lap or round).
- **Options** (choices): a new Choice starts with two to name, and a set of options that go together fills them in one press. Enter in an option moves to the next, adding one after the last.
- **Give each option a number, so Stats can chart it** (choices), such as a scale from 5 down to 1. With numbers on, **Less is better** makes the lower number the better day in Stats, for something like effort or pain.
- **Can pick several, each with its own minutes** (choices logged once per log): a log picks as many options as it took, such as what a study session went on, and keeps the minutes spent on each. The [focus timer](logging.md#parts) shows them as parts to time.
- **Several lines (Markdown), for a journal entry or a reflection** (text), with optional **Starter text** and **Prompts**. See [Notes and journal](notes-and-journal.md#writing-fields).
- **When logging**, which says what it holds while closed: **Start with** last time's value, the target (numbers only) or blank; and the **+/− step** for the buttons on the log screen.
- **A second quick log the same day** (numbers logged once per log): **Adds to it**, for what adds up over a day, or **Replaces it**, for a reading taken again. It applies to [quick-log links](integrations.md#quick-log-links) and to an AI assistant logging a value; the log screen always shows the day's value to change.
- **Required before Finish**.
- **Show on quick logs**: the field appears on the short logs from [links](integrations.md#quick-log-links), shortcuts and an assistant. Required fields always show there.

Drag ⠿ to reorder fields, or use the arrow keys on it.

### Changing fields that have logs

- A field's type can't change once it has values, except between number, count and duration (they all store a number). Add a new field instead.
- **Once per log** or **For each** row is fixed once the field has values.
- Removing a field that has values **archives** it: its values stay in History and Stats. Under **What you log** it is listed as taken off, with **Put back**, which brings it back as it was, with its values lined up again. Targets that habits had set on it don't come back with it; set them again in the habit.
- Renaming a choice option renames it in past logs too. Removing one that was logged archives it.
- A changed option number applies from today; past days keep the numbers they had.
- A unit change asks whether to convert past values or keep their numbers. See [Units](units.md#change-a-unit).
- Renaming a field keeps its values, but [measures](stats.md#measures) find fields by name, so check them after a rename.

## Rest timer

Press **+ Pause between entries** (named by the Task's own words), tick **Start a countdown after each entry** and set the **Seconds**. It needs a field logged for each row.

One rest for a whole log, without setting it Task by Task, comes with [One set at a time](logging.md#one-set-at-a-time).

## A Task's own words

A new Task calls one row of what it logs an **entry**, several **entries**, and the pause between two **Pause**. A type can bring its own, such as set, sets and Rest. Change them on its page under **Its words** (**One row**, **Several rows**, **The pause between rows**), such as lap, laps and Breathe. The log, the clock, its page and the messages use them.

Under a field's **When logging**:

- **Written after a ×** says how a row reads: the field before it, then × and this one, as the page shows with your own units. A field without it stands beside the others: "80 bpm · 5 min".
- **Less is better** colours a change the other way in Stats, and makes the lowest number the record (a time, body weight). In a habit its target is a most ("at most 5 cigarettes"): a day at or under it is done, over it is not, and a day with nothing logged is still missed. With levels, the Minimum is the most that still counts and the Stretch the least. Today's +1 leaves the day open while you count; going over the most opens a finished day again.

## Groupings and levels

**Settings → Groupings** holds what your tags are members of. An account starts with one; you can rename it, and add others ("Skills", "Rooms").

- **Members** are tags. Add one before any Task has it, rename one (the rules, Collections, views and cards that name it follow), remove one no Task has, and move one to another grouping.
- **Levels** have a name and a weight, strongest first. Rename them, weigh them, add your own, and drag a level's ⠿ (or tap it for **Move up** and **Move down**) to change its order. A level Tasks have can come off your list; those Tasks keep it. Their order is what "at least" and "at most" compare in an auto-filled slot.
- **One is called** is the word used in card titles ("Hard sets per muscle group").

## Auto-filled slots

An auto-filled slot picks a Task from your Library each time the habit comes up, by tags. Add one with **+ Auto-filled** in the habit editor. Rules:

- **Must have**: a tag at **at least low**, **at least medium**, or **high** (your own levels, if you named them).
- **Must not have**: a tag **not at all**, **at most low** or **at most medium**.
- **Prefer**: tags that rank a Task higher.

How it picks: Tasks that pass the must and must-not rules, minus Tasks already used in this log, ranked by preferred tags, then by least recently done (never-done first), with ties broken at random.

On the log screen, **⋯ → Pick another** picks another Task, going through every Task that fits before one comes round again, and **Swap for another…** lets you choose one, for that day only, each with **Undo**. **Keep in the plan** isn't offered there: it would replace the rule. A tag can't be in both **Must have** and **Must not have**; the editor tells you if a rule can never match.

## Tasks inside Tasks

A Task can hold other things under **Inside this Task**, in order:

- **Add a step**: something you tick off.
- **Add a Task from your Library…**, then **Add**: a Task logged inside this one, like the stations of a circuit. A Task can sit inside several others. **+ A new Task…** at the end of the list makes one by its name and puts it inside at once; open it later to say what it logs.

Each Task inside can have its own **Sets** (how many rows of it each time) or **Rounds** (how many times through what is inside it, when it has Tasks inside), and **Minimum**, **Target** and **Stretch** per number field. Targets set here apply in every habit that uses this Task.

When a Task with parts and no per-set fields is used in a habit, its **Rounds** repeat everything inside it. A circuit of three exercises with 3 rounds logs each exercise three times. In the log the rounds are its rows: the open one lists what is in it, each with its own tick, and **Done round 2** ticks what is left of it in one press. Press one to change its numbers; a number changed from last time goes on to the rounds still to do.

Limits: nesting goes up to 4 levels deep, and a Task can't end up inside itself. Removing a step or Task that has logs archives it: its past logs keep their place.

## Archive, duplicate, delete

- **Archive** keeps the Task's history and hides it from the Library and pickers. Its page stays, saying it is archived, and **Undo** in the band brings it back. You can also archive, rename, duplicate and delete Tasks from a Task's **⋯** in the [Library](views-and-edit-mode.md#library).
- **Duplicate** makes a copy.
- **Delete** removes the Task and every log of it, with no question. **Undo** in the band brings it back. Until a day later it also waits under **Show archived** in the Library and on its own page, with **Put back**; then it goes for good with its logs.
- **Last times** on a Task's page shows its charts.

Several Tasks can change unit at once: see [Bulk editing](bulk-editing.md).

## Hints

The Library, a Task's page and a Collection's page show a short hint beside what is new to you, such as **Start from a type**, **For each** row, a Choice's options, Tags, **Inside this Task** and a smart Collection's rules, and a short tour of the Library on a first visit. Each says it in a few ways that change between visits. **Got it** puts one away, and so does using what it is about. [Settings → Hints](settings.md) brings them back or turns them off.
