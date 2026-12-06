// Hints and tours for the task screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const TASK_HINTS = {
	/** New Task: the Start from a type card, while no field has a name. */
	'task-type-start': [
		'Pick a type to start with its fields, then change any of them; Undo puts back what you had.',
		'Start from a type, or add fields yourself under What you log; any of them can change later.',
		'Try a type: it fills in what you log, such as {field}, and each field can still be changed.'
	],
	/** What you log, while there is no field. */
	'task-fields-empty': [
		'Add a field to log a number, a choice or a note each time; with none it is just ticked off.',
		'Leave it with no fields to just tick it off, or add one to keep {field} or a rating with every log.',
		'Add a field for what you want to remember each time, like {field}.'
	],
	/** A field's settings: once per log or for each row. */
	'task-per-row': [
		'Pick For each when one log holds several rows, such as sets, laps or rounds; Once gives one value per log.',
		'Give each row its own value with For each; Once per log keeps one value for the whole log.',
		'Use For each for what repeats in one go, such as rounds, laps or batches; Its words then names them.'
	],
	/** A Choice with fewer than two named options. */
	'task-choice-two': [
		'Name two options or more, or fill them from a set while none has a name yet.',
		'Name two options or more; a number per option lets Stats chart them.',
		'Give a Choice two options or more, such as {option} and another.'
	],
	/** The Tags line, before any tag is added. */
	'task-tags': [
		'Add a tag for what a Task works on, such as {member}; its level says how much.',
		'Tag a Task so auto-filled Slots can pick it and Stats can split by it; groupings are in Settings.',
		'Set each tag’s level to say how much the Task works on it; Settings › Groupings holds the levels.'
	],
	/** Inside this Task, before any part is added. */
	'task-parts': [
		'Add a step to tick off, such as {step}, or a Task from the Library to log inside this one.',
		'Add a step as a tick box, or a Task that keeps its own fields and history inside this one.',
		'Put Tasks inside to log them together; in a habit, sets on this Task repeat them as rounds.'
	],
	/** A saved Task with a few fields, before any type of one's own. */
	'task-save-type': [
		'Save these fields as a Task type from ⋯, and the next Task can start with them.',
		'Reuse these fields: ⋯ › Save fields as a type offers them when you make a new Task.',
		'Save these fields as a type, options and prompts included, to start the next Task from them.'
	],
	/** The Library's Collections, with a few Tasks and no Collection yet. */
	'task-collections': [
		'Group Tasks you look for together into a Collection, such as {collection}.',
		'Make a Collection to hold Tasks: pick them yourself, or let tags and an Area pick them.',
		'Make a smart Collection that keeps up to date from its rules, or a hand-picked one that holds what you tick.'
	],
	/** A smart Collection with no rule yet. */
	'task-smart-rule': [
		'Pick a tag, an Area or a word: the Tasks it catches show here as you go.',
		'Set a rule to see which Tasks it picks; a smart Collection needs one or more.',
		'Choose what it catches: every tag picked, the Area, and a word in the name, such as {taskSearch}.'
	]
} as const satisfies HintPool;

export const TASK_TOURS = {
	/** The Library, the first time. */
	'task-library-tour': {
		title: 'Your Library',
		steps: [
			{
				lines: ['The Library holds Tasks: the things you do. Habits use them through Slots.', 'Each Task here is something you do, like {task}; habits pick from here.'],
				go: { href: '/library/new', label: 'New task' }
			},
			{
				lines: [
					'Open a Task to change what it logs. Each line saves by itself, with Undo in the band.',
					'A Task’s page saves each line as you change it; Undo in the band takes it back.'
				]
			},
			{
				lines: ['Collections group Tasks: tick them yourself, or let tags and an Area pick them.', 'Make a Collection, such as {collection}, to find a few Tasks together.'],
				go: { href: '/library/collections/new', label: 'New collection' }
			},
			{
				lines: ['Search names and tags, or press Select to change several Tasks at once.', 'Select ticks Tasks to archive them or change a unit together; search finds names and tags.']
			}
		]
	}
} as const satisfies TourPool;

/** The line under a new Task's title: what a Task is, at rest. Not a hint: it never goes. */
export const TASK_REST_LINES = [
	'A Task is something you do; its fields are what each log holds.',
	'Name it, then say what each log holds.',
	'Habits use Tasks from here, and one Task can serve several habits.'
] as const;
