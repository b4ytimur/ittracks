// The app menu as data: Electron roles for what the OS already knows how to do, and action ids for
// the shell's own items, which the composition root maps to functions. A new item is a new row.

/**
 * @typedef {object} MenuRow
 * @property {string} [label]
 * @property {string} [role]     an Electron menu role
 * @property {string} [action]   one of the shell's actions, run on click
 * @property {string} [accelerator]
 * @property {'separator'} [type]
 * @property {MenuRow[]} [submenu]
 */

/** @typedef {'showData' | 'showLogs' | 'restore' | 'docs' | 'report'} MenuAction */

const SEP = /** @type {MenuRow} */ ({ type: 'separator' });

/**
 * @param {{ os: NodeJS.Platform, productName: string, devTools: boolean }} o
 * @returns {MenuRow[]}
 */
export function menuRows({ os, productName, devTools }) {
	const mac = os === 'darwin';
	/** @type {MenuRow[]} */
	const file = [
		{ label: 'Show Data Folder', action: 'showData' },
		{ label: 'Show Log Files', action: 'showLogs' },
		SEP,
		{ label: 'Restore a Backup…', action: 'restore' },
		...(mac ? [SEP, { role: 'close' }] : [SEP, { label: `Quit ${productName}`, role: 'quit' }])
	];
	/** @type {MenuRow[]} */
	const view = [
		{ role: 'reload' },
		...(devTools ? [{ role: 'toggleDevTools' }] : []),
		SEP,
		{ role: 'resetZoom' },
		{ role: 'zoomIn' },
		{ role: 'zoomOut' },
		SEP,
		{ role: 'togglefullscreen' }
	];
	return [
		...(mac ? [{ label: productName, role: 'appMenu' }] : []),
		{ label: 'File', submenu: file },
		{ label: 'Edit', role: 'editMenu' },
		{ label: 'View', submenu: view },
		...(mac ? [{ label: 'Window', role: 'windowMenu' }] : []),
		{ label: 'Help', role: 'help', submenu: [{ label: 'Documentation', action: 'docs' }, { label: 'Report a Problem…', action: 'report' }] }
	];
}

/**
 * Electron's menu template from the rows: each action becomes a click that runs it.
 * @param {MenuRow[]} rows
 * @param {(action: MenuAction) => void} run
 * @returns {Electron.MenuItemConstructorOptions[]}
 */
export function toTemplate(rows, run) {
	return rows.map(({ action, submenu, ...rest }) => ({
		.../** @type {Electron.MenuItemConstructorOptions} */ (rest),
		...(submenu ? { submenu: toTemplate(submenu, run) } : {}),
		...(action ? { click: () => run(/** @type {MenuAction} */ (action)) } : {})
	}));
}
