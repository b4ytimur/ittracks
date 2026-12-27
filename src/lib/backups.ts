// Automatic backups: the plan (how often, where, how many to keep) and what was done, as data,
// with the decisions about them as pure functions. The server makes the copies (server/backups.ts).

/** How often a copy is made, in hours. 0 is off. Another choice is another row, not another branch. */
export const BACKUP_EVERY: { hours: number; label: string }[] = [
	{ hours: 0, label: 'Off' },
	{ hours: 1, label: 'Every hour' },
	{ hours: 6, label: 'Every 6 hours' },
	{ hours: 24, label: 'Every day' },
	{ hours: 168, label: 'Every week' }
];
export const KEEP_MIN = 1;
export const KEEP_MAX = 1000;
const KEEP_DEFAULT = 30;
const FOLDER_MAX = 500;
/** After a copy fails, it is tried again this soon, however long the plan waits between copies. */
export const RETRY_HOURS = 1;

export interface BackupPlan {
	/** Hours between copies; 0 is off. One of BACKUP_EVERY. */
	every: number;
	/** An absolute folder on the server. */
	folder: string;
	/** The newest this many copies in the folder stay; older ones are deleted. */
	keep: number;
}

/** What the last copies did. */
export interface BackupState {
	/** The last copy that was made. */
	ok?: { at: string; folder: string; file: string; bytes: number };
	/** The last try, when it failed after `ok`. Cleared by the next copy that is made. */
	failed?: { at: string; folder: string; error: string };
}

/**
 * A stored plan, with whatever is missing or wrong in it set to the default. The defaults are the
 * server's (its preset): a server starts with copies off, the desktop app with a copy every day.
 */
export function readPlan(raw: unknown, defaultFolder: string, defaults: { every: number; keep: number } = { every: 0, keep: KEEP_DEFAULT }): BackupPlan {
	const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof BackupPlan, unknown>>;
	const every = BACKUP_EVERY.some((c) => c.hours === o.every) ? (o.every as number) : defaults.every;
	const folder = typeof o.folder === 'string' && o.folder.trim() ? o.folder.trim() : defaultFolder;
	const keep = Number.isInteger(o.keep) && (o.keep as number) >= KEEP_MIN && (o.keep as number) <= KEEP_MAX ? (o.keep as number) : defaults.keep;
	return { every, folder, keep };
}

/** A whole path: from the root (/data/backups), a Windows drive (C:\Backups) or a network share (\\nas\backups). */
export const isWholePath = (f: string) => f.startsWith('/') || /^[A-Za-z]:[\\/]/.test(f) || f.startsWith('\\\\');

/** Why a change to the plan can't be saved, or ''. What the folder is on the server is checked there. */
export function planProblem(p: Partial<BackupPlan>): string {
	if (p.every !== undefined && !BACKUP_EVERY.some((c) => c.hours === p.every)) return 'Pick how often from the list.';
	if (p.keep !== undefined && (!Number.isInteger(p.keep) || p.keep < KEEP_MIN || p.keep > KEEP_MAX)) return `Keep a whole number of copies, from ${KEEP_MIN} to ${KEEP_MAX}.`;
	if (p.folder !== undefined) {
		const f = p.folder.trim();
		if (!f) return 'Name a folder on the server.';
		if (f.length > FOLDER_MAX) return 'That folder name is too long.';
		if (!isWholePath(f)) return 'Write the whole path, such as /data/backups (or C:\\Backups on Windows).';
		if (f.includes('\0')) return 'That is not a folder name.';
	}
	return '';
}

/** Whether a copy is due now: never with the plan off; at once in a new folder; an hour after a failed try. */
export function backupDue(plan: BackupPlan, state: BackupState, now: Date): boolean {
	if (!plan.every) return false;
	const hours = (iso: string) => (now.getTime() - new Date(iso).getTime()) / 3_600_000;
	if (state.failed?.folder === plan.folder && hours(state.failed.at) < Math.min(plan.every, RETRY_HOURS)) return false;
	if (!state.ok || state.ok.folder !== plan.folder) return true;
	return hours(state.ok.at) >= plan.every;
}

/** When the next copy is due, if copies are on: as soon as the check runs when one is due already. */
export function nextBackup(plan: BackupPlan, state: BackupState, now: Date): Date | null {
	if (!plan.every) return null;
	if (backupDue(plan, state, now)) return now;
	const from = state.failed?.folder === plan.folder ? { at: state.failed.at, hours: Math.min(plan.every, RETRY_HOURS) } : { at: state.ok!.at, hours: plan.every };
	return new Date(new Date(from.at).getTime() + from.hours * 3_600_000);
}

/** A copy's file name: its time in UTC, so names sort by age. */
export const backupName = (at: Date, kind: 'automatic' | 'by-hand' = 'automatic') => `${COPY_KINDS[kind].prefix}${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db`;
/** Only files named like a copy are ever counted or deleted; anything else in the folder is left alone. Copies made by
 *  hand count toward how many are kept like the automatic ones; a copy from before a restore or a correction is never deleted. */
export const isBackupName = (name: string) => {
	const k = readCopyName(name)?.kind;
	return k === 'automatic' || k === 'by-hand';
};

/** The copies to delete so the newest `keep` stay, by the time in their names (automatic and by hand together). */
export function pruneList(names: string[], keep: number): string[] {
	const at = (n: string) => readCopyName(n)?.at ?? '';
	return names
		.filter(isBackupName)
		.sort((a, b) => at(b).localeCompare(at(a)) || b.localeCompare(a))
		.slice(keep);
}

/** What made a copy in the backups folder. Another kind is another row here and in COPY_KINDS. */
export type CopyKind = 'automatic' | 'by-hand' | 'before-restore' | 'before-fix';
export const COPY_KINDS: Record<CopyKind, { prefix: string; label: string }> = {
	automatic: { prefix: 'ittracks-backup-', label: 'Automatic copy' },
	'by-hand': { prefix: 'ittracks-copy-', label: 'Copy made by hand' },
	'before-restore': { prefix: 'ittracks-before-restore-', label: 'Before a restore' },
	'before-fix': { prefix: 'ittracks-before-fix-', label: 'Before an update corrected old logs' }
};

/** A copy as Settings › Backups lists it: by its name, never its path. */
export interface Copy {
	file: string;
	kind: CopyKind;
	/** When it was made, from its name (UTC). */
	at: string;
	bytes: number;
}

const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;

/** What a file in the folder is, from its name alone; null for anything that is not a whole copy. */
export function readCopyName(file: string): { kind: CopyKind; at: string } | null {
	for (const [kind, { prefix }] of Object.entries(COPY_KINDS) as [CopyKind, { prefix: string }][]) {
		const m = file.startsWith(prefix) ? STAMP.exec(file.slice(prefix.length)) : null;
		if (m) return { kind, at: `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z` };
	}
	return null;
}

/** Newest first, one row per name. */
export const sortCopies = (copies: Copy[]): Copy[] => [...new Map(copies.map((c) => [c.file, c])).values()].sort((a, b) => b.at.localeCompare(a.at) || a.file.localeCompare(b.file));

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
/** A moment's date on this device's clock, as YYYY-MM-DD. */
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const when = (iso: string, today: string) => {
	const d = new Date(iso);
	const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
	return localDay(d) === today ? `today at ${time}` : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} at ${time}`;
};

/** "Automatic copy · today at 09:00 · 2.1 MB" */
export const copyWords = (c: Copy, today: string) => `${COPY_KINDS[c.kind].label} · ${when(c.at, today)} · ${size(c.bytes)}`;

/** The line in words: how it is set, then how the last copy went. */
export function backupWords(plan: BackupPlan, state: BackupState, today: string): string {
	if (!plan.every) return state.ok ? `Off. The last copy was made ${when(state.ok.at, today)}.` : 'Off.';
	const how = `${BACKUP_EVERY.find((c) => c.hours === plan.every)!.label} to ${plan.folder}, keeping ${plan.keep === 1 ? 'the newest copy' : `the newest ${plan.keep}`}.`;
	if (state.failed) return `${how} The last try failed ${when(state.failed.at, today)}: ${state.failed.error}`;
	if (state.ok?.folder === plan.folder) return `${how} Last copy ${when(state.ok.at, today)}, ${size(state.ok.bytes)}.`;
	return `${how} The first copy is made within a minute.`;
}
