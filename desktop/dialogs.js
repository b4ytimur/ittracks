// What the shell says when ittracks can't start or keep running: one table from where it stopped
// (stage and code) to the words and the buttons. Pure data plus one lookup, so a new failure is a
// new row, and every row can be read and tested without Electron.

/** @typedef {'quit' | 'retry' | 'showData' | 'showLogs' | 'restore' | 'report' | 'download' | 'previous'} DialogAction */

/** Each button's words. Quit is always there and always last, so Escape quits. */
export const BUTTONS = /** @type {const} */ ({
	retry: 'Try again',
	restore: 'Restore a backup…',
	showData: 'Show data folder',
	showLogs: 'Show log files',
	report: 'Report a problem…',
	download: 'Get the newest version',
	previous: 'Get the version that worked',
	quit: 'Quit'
});

/**
 * @typedef {object} FatalRow
 * @property {string} title
 * @property {string} body       what happened and what to do, in a person's words
 * @property {DialogAction[]} actions  before Quit
 * @property {boolean} [newest]  add the line naming the newest copy of the data
 * @property {boolean} [ownFault] a fault in this version may be the cause: after an update, offer the
 *   version that worked before
 */

/**
 * Keyed `stage/code`, then `stage/*`, then `*`. Stages: the server's own (lock, native, listen, open,
 * migrate, boot) and the shell's (location, port, data, crashed).
 * @type {Readonly<Record<string, FatalRow>>}
 */
export const FATAL = Object.freeze({
	'lock/held': {
		title: 'ittracks is already using this data',
		body: 'Another copy of ittracks has this data open, perhaps one that someone else on this computer started. Quit that one, then open ittracks again.',
		actions: ['retry']
	},
	'lock/*': {
		title: "ittracks can't use its data folder",
		body: "ittracks couldn't take the lock that keeps two copies of the app from changing the same data. Check that you can write to the data folder.",
		actions: ['showData', 'retry']
	},
	'native/blocked': {
		title: 'Windows blocked part of ittracks',
		body: "Smart App Control or another app control policy stopped part of ittracks from loading. This preview isn't signed yet, so it can't run while Smart App Control is on.",
		actions: []
	},
	'native/*': {
		title: 'Part of ittracks is missing',
		body: "A part ittracks needs to read its data couldn't be loaded. Install ittracks again; your data stays where it is.",
		actions: ['download', 'showLogs'],
		ownFault: true
	},
	'listen/*': {
		title: "ittracks couldn't start its local server",
		body: 'ittracks talks to itself on this computer through a network port, and that failed. Restarting the computer usually frees it.',
		actions: ['retry', 'showLogs']
	},
	'port/*': {
		title: 'No free port for ittracks',
		body: 'Every port ittracks can use on this computer is taken by another program. Quit programs you no longer need, or restart the computer.',
		actions: ['retry']
	},
	'data/*': {
		title: "ittracks can't write to its data folder",
		body: "ittracks couldn't create or write to the folder it keeps your data in. Check that the disk isn't full and that you can write there.",
		actions: ['showData', 'retry']
	},
	'location/sync-root': {
		title: "ittracks can't keep its data in a synced folder",
		body: 'The data folder is inside a folder that a sync app copies. Copying a database while it is open can damage it. Move the data folder somewhere the sync app does not copy.',
		actions: ['showData']
	},
	'location/network': {
		title: "ittracks can't keep its data on a network drive",
		body: "A database on a network drive can be damaged when the connection drops. Move the data folder to this computer's own disk.",
		actions: ['showData']
	},
	'open/disk-full': {
		title: 'Your disk is full',
		body: 'ittracks needs a little free space to open your data. Free some space, then try again.',
		actions: ['retry', 'showData']
	},
	'open/read-only': {
		title: "ittracks can't write to your data",
		body: "The database file can be read but not changed. Check the file's permissions, or whether the disk is read-only.",
		actions: ['showData', 'retry']
	},
	'open/damaged': {
		title: 'Your data file is damaged',
		body: 'ittracks found damage in its database file and stopped before changing anything. Put back a backup to keep going.',
		actions: ['restore', 'showData'],
		newest: true
	},
	'open/newer-data': {
		title: 'This data is from a newer ittracks',
		body: "A newer version of ittracks has already updated this data, and this version can't read it safely. Nothing was changed. Install the newest version, or put back the copy made before that update (in the pre-update folder).",
		actions: ['download', 'restore']
	},
	'migrate/snapshot': {
		title: "ittracks couldn't make a copy before updating your data",
		body: 'Before it updates your data, ittracks keeps a copy of it, and that copy failed. Nothing was changed. Check that the data folder has free space.',
		actions: ['retry', 'showData']
	},
	'migrate/no-space': {
		title: 'Your disk is full',
		body: 'ittracks ran out of space while updating your data. Nothing was changed. Free some space, then try again.',
		actions: ['retry', 'showData']
	},
	'migrate/edited-migration': {
		title: "This data doesn't match this version of ittracks",
		body: "The data was updated by a version of ittracks this one doesn't know. Install the newest version; nothing was changed.",
		actions: ['download', 'report'],
		ownFault: true
	},
	'migrate/*': {
		title: "ittracks couldn't update your data",
		body: 'Updating your data to this version failed, and nothing was changed. The copy made just before is in the backups folder.',
		actions: ['restore', 'report', 'showLogs'],
		newest: true,
		ownFault: true
	},
	'crashed/*': {
		title: 'ittracks stopped working',
		body: 'The part of ittracks that keeps your data stopped several times in a row. Your data is saved up to your last change.',
		actions: ['retry', 'showLogs', 'report'],
		ownFault: true
	},
	'*': {
		title: "ittracks couldn't start",
		body: 'Something went wrong while ittracks was starting. The log files say what happened.',
		actions: ['retry', 'showLogs', 'report'],
		ownFault: true
	}
});

/**
 * @typedef {object} FatalDialog
 * @property {string} title
 * @property {string} message
 * @property {string} detail
 * @property {DialogAction[]} actions  in button order, Quit last
 * @property {string[]} buttons
 */

/**
 * The dialog for a stop.
 * @param {{ stage?: string, code?: string, message?: string }} err
 * @param {{ newest?: string | null, lastGood?: string | null }} [ctx]
 *   newest: the date of the newest copy of the data, YYYY-MM-DD; lastGood: the last other version
 *   that started on this data, when this version never has (after an update)
 * @returns {FatalDialog}
 */
export function fatalDialog(err, { newest = null, lastGood = null } = {}) {
	const stage = err.stage ?? 'boot';
	const row = FATAL[`${stage}/${err.code ?? ''}`] ?? FATAL[`${stage}/*`] ?? FATAL['*'];
	const copy = row.newest ? (newest ? ` The newest copy of your data is from ${newest}.` : ' No copy of your data was found in the backups folder.') : '';
	const back = row.ownFault && lastGood;
	const previous = back ? ` Version ${lastGood} worked with this data, and you can install it again.` : '';
	/** @type {DialogAction[]} */
	const actions = [...row.actions.filter((a) => a !== 'quit'), ...(back ? /** @type {const} */ (['previous']) : []), 'quit'];
	return {
		title: row.title,
		message: row.title,
		detail: `${row.body}${copy}${previous}\n\n${err.message ?? ''}`.trim() + `\n(${stage}${err.code ? `, ${err.code}` : ''})`,
		actions,
		buttons: actions.map((a) => BUTTONS[a])
	};
}

/** A copy's name in the backups folders ends in its UTC moment; the first group sorts as time. */
const STAMP = /^ittracks-.*?((\d{4}-\d{2}-\d{2})T\d{2}-\d{2}-\d{2})Z\.db$/;

/**
 * The newest copy among file names in the backups folders (automatic, before a restore, before an
 * update), by the moment in its name.
 * @param {string[]} names
 * @returns {{ file: string, day: string } | null}
 */
export function newestCopy(names) {
	/** @type {{ file: string, at: string, day: string } | null} */
	let best = null;
	for (const file of names) {
		const m = STAMP.exec(file);
		if (m && (!best || m[1] > best.at)) best = { file, at: m[1], day: m[2] };
	}
	return best && { file: best.file, day: best.day };
}

/**
 * The confirmation before a copy is put back.
 * @param {string | null} day  the copy's date, when its name has one
 */
export function restoreConfirm(day) {
	return {
		message: day ? `Put back the copy from ${day}?` : 'Put back this copy?',
		detail: 'ittracks restarts with the data in that copy. Your data as it is now is kept first, as a copy in the backups folder, so you can go back to it.',
		buttons: ['Put it back', 'Cancel'],
		defaultId: 0,
		cancelId: 1
	};
}

/**
 * The confirmation before everything ittracks keeps here is deleted. Cancel is the default, so
 * Enter and Escape both keep the data.
 * @param {string[]} elsewhere  folders other than the data folder that hold automatic copies
 */
export function eraseConfirm(elsewhere) {
	const also = elsewhere.length ? `\n\nThe automatic copies in ${elsewhere.join(', ')} are deleted too. Other files there stay.` : '';
	return {
		message: 'Delete all ittracks data on this computer?',
		detail: `This deletes your habits, Tasks, logs, notes and settings, every copy of them ittracks made, and its log files. It can't be undone. To keep a copy, choose Cancel and use Download your data first.${also}\n\nittracks closes once it's done.`,
		buttons: ['Delete everything', 'Cancel'],
		defaultId: 1,
		cancelId: 1
	};
}

/**
 * What the app says after deleting, just before it closes.
 * @param {string[]} left  files that could not be deleted
 */
export function erasedNotice(left) {
	return left.length
		? { message: 'Most of your ittracks data is deleted', detail: `These files couldn't be deleted. You can delete them yourself:\n\n${left.join('\n')}\n\nittracks closes now.`, buttons: ['Close'] }
		: { message: 'Your ittracks data is deleted', detail: 'ittracks closes now. Open it again to start with no data, or uninstall it.', buttons: ['Close'] };
}
