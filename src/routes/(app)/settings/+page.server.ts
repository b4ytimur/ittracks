// Settings: one page of lines. Plain settings are saved one at a time through /api/settings, views
// through /api/views and Stats through /api/stats; what is an act rather than a setting is here.
import { fail } from '@sveltejs/kit';
import { verify } from '@node-rs/argon2';
import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { checkViews } from '#lib/rules/views.ts';
import { changePassword, logOutElsewhere, SESSION_COOKIE, signedInElsewhere } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { account, habit, metric, slot, tag, task, taskTag, variant } from '#lib/server/db/schema.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { ActionError, ALL_SCOPES, appActor, SCOPES, type Scope } from '#lib/server/core/actor.ts';
import { backupNow, changePlan, copyPath, getBackupState, getPlan, inContainer, keepBeforeRestore, listCopies, readChange } from '#lib/server/backups.ts';
import { hostPort, type CallResult } from '#lib/host/protocol.ts';
import { importReplace, keepTimeZone, readExport } from '#lib/server/core/export.ts';
import { finishFirstRun } from '#lib/server/onboarding.ts';
import { boot } from '#lib/server/boot.ts';
import { getConfig } from '#lib/server/config.ts';
import { knownHabits } from '#lib/server/core/private.ts';
import { createKey, listKeys, revokeKey } from '#lib/server/core/tokens.ts';
import { deviceTarget, notifier, osName } from '#lib/server/notify.ts';
import { setUpdateCheck, updateCheckOn } from '#lib/server/shell-prefs.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { usedRanges } from '#lib/server/repo/ranges.ts';
import { addTag, moveTag, removeTag, renameTag } from '#lib/server/repo/tags.ts';
import { addPause, changePause, pausesOf, removePause } from '#lib/server/pauses.ts';
import { listVacations } from '#lib/server/repo/vacations.ts';
import { stopHearing } from '#lib/server/hear/hear.ts';
import { dropModel, getModel, hearState } from '#lib/server/hear/model.ts';
import { forgetTell, keepTell, tellSetting } from '#lib/server/tell/key.ts';
import { getGroupings, getKinds, getNewLines, getPacks, getSettings, iconTap, setPins, waitingPins } from '#lib/server/settings.ts';
import { getStats, seedFields } from '#lib/server/stats.ts';
import { suggestions } from '#lib/stats/seed.ts';
import { userToday } from '#lib/server/today.ts';
import { ownTypes } from '#lib/server/settings-patch.ts';
import { quickLogs } from '#lib/settings/lines.ts';
import { hostOf, whyWords, type SyncNow } from '#lib/settings/sync.ts';
import { PLAIN_TASK_TYPES } from '#lib/task-types.ts';
import { STONE } from '#lib/themes/presets.ts';
import { unitTable, unitWord } from '#lib/units.ts';
import type { Actions, PageServerLoad } from './$types';
import { byName } from '#lib/server/db/order.ts';
import { scriptPath } from '#lib/server/mcp-bundle.ts';
import { homedir } from 'node:os';
import { keepWithheld, lockable, lockActions, seenOf, seenRows, showWay } from '#lib/server/withhold.ts';
import { shownViews } from '#lib/server/shown-views.ts';

/** The number fields each habit can take a value for, so the link builder can offer them. */
function numberFields(habitIds: string[]): Record<string, string[]> {
	if (!habitIds.length) return {};
	const rows = db
		.select({ habitId: variant.habitId, name: metric.name })
		.from(slot)
		.innerJoin(variant, eq(slot.variantId, variant.id))
		.innerJoin(metric, eq(metric.taskId, slot.taskId))
		.where(and(inArray(variant.habitId, habitIds), eq(variant.archived, false), isNotNull(slot.taskId), inArray(metric.type, ['number', 'count', 'duration'])))
		.orderBy(asc(slot.sortOrder), asc(metric.sortOrder))
		.all();
	const out: Record<string, string[]> = {};
	for (const r of rows) if (!(out[r.habitId] ??= []).includes(r.name)) out[r.habitId].push(r.name);
	return out;
}

/** The fields a formula can use, by name, with the Tasks that have them: only the Tasks to be shown. */
function formulaFields(accountId: string, seen: (taskId: string) => boolean): { name: string; tasks: string[] }[] {
	const rows = db
		.select({ name: metric.name, taskId: task.id, task: task.name })
		.from(metric)
		.innerJoin(task, eq(metric.taskId, task.id))
		.where(and(eq(task.accountId, accountId), inArray(metric.type, ['number', 'count', 'duration', 'checkbox']), eq(task.archived, false)))
		.all()
		.filter((r) => seen(r.taskId));
	const fields = new Map<string, string[]>();
	for (const r of rows) fields.set(r.name, [...new Set([...(fields.get(r.name) ?? []), r.task])]);
	return [...fields.entries()].map(([name, tasks]) => ({ name, tasks })).sort((a, b) => a.name.localeCompare(b.name));
}

/** How many fields are written in each unit, by its word. One not on the list of units is said only for the Tasks this page may see. */
function usedUnits(accountId: string, seen: (taskId: string) => boolean): Record<string, number> {
	const out: Record<string, number> = {};
	const listed = unitTable(getKinds(accountId));
	for (const r of db.select({ unit: metric.unit, taskId: task.id }).from(metric).innerJoin(task, eq(metric.taskId, task.id)).where(and(eq(task.accountId, accountId), isNotNull(metric.unit))).all().filter((r) => seen(r.taskId) || listed.find(r.unit))) {
		const w = unitWord(r.unit);
		if (w) out[w] = (out[w] ?? 0) + 1;
	}
	return out;
}

/** Every Area in its order, with how many habits and Tasks are in it. */
function areasWithUses(accountId: string) {
	const count = (rows: { areaId: string | null }[]) => rows.reduce<Record<string, number>>((n, r) => (r.areaId ? { ...n, [r.areaId]: (n[r.areaId] ?? 0) + 1 } : n), {});
	const habits = count(db.select({ areaId: habit.areaId }).from(habit).where(and(eq(habit.accountId, accountId), eq(habit.archived, false), isNull(habit.deleteAfter))).all());
	const tasks = count(db.select({ areaId: task.areaId }).from(task).where(and(eq(task.accountId, accountId), eq(task.archived, false))).all());
	return listAreas(accountId).map((a) => ({ ...a, habits: habits[a.id] ?? 0, tasks: tasks[a.id] ?? 0 }));
}

/** Every tag, the grouping it is in, and how many Tasks have it at each level. */
function tagsWithUses(accountId: string) {
	const uses = db
		.select({ tagId: taskTag.tagId, level: taskTag.level })
		.from(taskTag)
		.innerJoin(tag, eq(taskTag.tagId, tag.id))
		.where(eq(tag.accountId, accountId))
		.all();
	return db
		.select({ id: tag.id, name: tag.name, grouping: tag.grouping })
		.from(tag)
		.where(eq(tag.accountId, accountId))
		.orderBy(asc(tag.name))
		.all()
		.map((t) => ({ ...t, levels: uses.filter((x) => x.tagId === t.id).map((x) => x.level) }));
}

/** Syncing with other computers, where the config has any of it. No config does yet. */
async function syncing() {
	const cfg = getConfig();
	return cfg.syncServer || cfg.syncVia.length ? boot(cfg) : null;
}
/** What Settings shows of it. */
async function syncNow(): Promise<SyncNow | null> {
	const has = await syncing();
	if (!has) return null;
	return { member: has.member?.state() ?? null, computers: has.hub?.computers().map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })) ?? null, held: [...new Set(has.sync?.state().held.map((h) => h.why))], os: osName() };
}

export const load: PageServerLoad = lockable(async ({ locals, cookies, url }) => {
	const accountId = locals.account!.id;
	const all = getSettings(accountId);
	const { dayStart, ranges, pastDays, nudgeYesterday, dayNote, guidedSetup, hints } = all;
	const views = shownViews(locals);
	const s = getStats(accountId);
	const { seen } = seenOf(locals);
	const tags = tagsWithUses(accountId);
	const shownTags = seenRows(locals, tags);
	/** A key only for habits kept from this page: it can still be revoked here, without its name, the user's own words for them. */
	const locked = locals.privacy?.locked;
	const there = knownHabits(appActor(accountId));
	const forHidden = (ids: string[] | null) => !!ids?.some((id) => locked?.has(id)) && !ids.some((id) => there.has(id) && !locked!.has(id));
	const habits = listHabits(accountId).map((h) => ({ id: h.id, name: h.name, direction: h.direction, range: h.cue?.range ?? null, quick: quickLogs(h), private: h.private, ...(h.direction === 'break' ? { iconTap: iconTap(all, h.id) } : {}) }));
	return {
		username: locals.account!.username,
		today: userToday(accountId, cookies.get('tz')),
		settings: { dayStart: dayStart ?? null, ranges, pastDays, nudgeYesterday, dayNote, guidedSetup, hints: hints ?? [], units: getKinds(accountId), groupings: getGroupings(accountId), taskTypes: ownTypes(accountId), pinned: all.pinned, newLines: getNewLines(all), theme: all.theme ?? STONE, scheme: all.scheme ?? 'device', themes: all.themes ?? [] },
		areas: areasWithUses(accountId),
		packs: getPacks(accountId),
		plainTypes: PLAIN_TASK_TYPES,
		tags: shownTags,
		/** The others: they still keep the grouping and the levels they are in. */
		tagsUnseen: tags.filter((t) => !shownTags.includes(t)).map(({ grouping, levels }) => ({ grouping, levels })),
		usedUnits: usedUnits(accountId, seen),
		usedRanges: usedRanges(accountId),
		vacations: listVacations(accountId),
		views,
		viewIssues: checkViews(views, { ranges: ranges.length }),
		stats: { measures: s.measures, fields: formulaFields(accountId, seen), suggestions: suggestions(seedFields(accountId).filter((f) => seen(f.taskId))) },
		device: deviceTarget(accountId),
		devices: notifier().targets(accountId),
		/** Every habit that could remind you, with whether it does. */
		reminders: db
			.select({ id: habit.id, name: habit.name, cue: habit.cue, remind: habit.remind, reminder: habit.reminder })
			.from(habit)
			.where(and(eq(habit.accountId, accountId), eq(habit.archived, false), isNull(habit.deleteAfter)))
			.orderBy(asc(byName))
			.all()
			.flatMap((h) => {
				const when = h.reminder?.time ?? h.cue?.time ?? h.cue?.range;
				return when ? [{ id: h.id, name: h.name, when, remind: h.remind }] : [];
			}),
		habits,
		/** Pinned habits that are archived or deleted: off the app icon's menu, holding no place, each with Take out. */
		pinWaiting: waitingPins(accountId),
		habitFields: numberFields(habits.map((h) => h.id)),
		keys: listKeys(accountId).map((k) => (forHidden(k.habitIds) ? { ...k, name: 'A key for private habits', habitIds: [] } : k)),
		scopes: SCOPES,
		/** "Say anything": its model and the end of its key; null while it is off. */
		tell: tellSetting(accountId),
		/** Whether this server makes words of speech, for holding a phone's +. */
		hear: hearState(),
		backup: {
			plan: getPlan(),
			state: getBackupState(),
			container: inContainer(),
			copies: listCopies(),
			folder: getConfig().backupsDir,
			/** The desktop app runs this server: it can restore a copy and show the folder. */
			shell: hostPort() ? osName() : null,
			/** In a group: a copy's data is restored here, as the file itself can't be put back. */
			inGroup: !!(await syncing())?.readCopy
		},
		sync: await syncNow(),
		/** The other devices signed in to this account. */
		elsewhere: signedInElsewhere(accountId, cookies.get(SESSION_COOKIE)),
		/** Whether the desktop app checks GitHub for updates; null without the desktop app. */
		updateCheck: hostPort() ? updateCheckOn() : null,
		origin: url.origin,
		/** The AI assistant script's whole path for the by-hand config; null where this server can't know it. */
		mcpScript: scriptPath(url.hostname, inContainer(), homedir())
	};
});


/** Plenty for years of logs; the server's BODY_SIZE_LIMIT has to allow it too. */
const MAX_IMPORT = 50 * 1024 * 1024;

/** What to restore: a file sent along, or a `copy` in the backups folder, by its name. */
async function fileFrom(request: Request): Promise<{ raw: unknown; form: FormData } | { error: string }> {
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return { error: 'The file is too big for this server. Raise BODY_SIZE_LIMIT (see Your own server in the guide) and try again.' };
	}
	const copy = form.get('copy');
	if (typeof copy === 'string') {
		const read = (await syncing())?.readCopy;
		const path = copyPath(copy);
		if (!read || !path) return { error: 'That copy is not there any more.' };
		try {
			return { raw: read(path), form };
		} catch (e) {
			return { error: e instanceof ActionError ? e.message : `That copy could not be read. ${(e as Error).message}` };
		}
	}
	const file = form.get('file');
	if (!(file instanceof File) || !file.size) return { error: 'Pick a backup file first.' };
	if (file.size > MAX_IMPORT) return { error: 'That file is bigger than 50 MB, so it is not an ittracks backup.' };
	try {
		return { raw: JSON.parse(await file.text()), form };
	} catch {
		return { error: 'This is not an ittracks backup (it is not JSON).' };
	}
}

export const actions: Actions = lockActions({
	/** A vacation pauses every habit for a date range. The Undo of a removed one sends the `id` it had, so earlier Undos still find it. */
	vacation: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const r = addPause(locals.account!.id, null, String(f.get('start') ?? ''), String(f.get('end') ?? ''), String(f.get('note') ?? ''), userToday(locals.account!.id, cookies.get('tz')), String(f.get('id') ?? '') || undefined);
		return 'error' in r ? fail(400, r) : r;
	},
	/** A vacation's dates or note, changed where it stands. Its Undo sends what it was. */
	changeVacation: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const id = String(f.get('id') ?? '');
		if (!pausesOf(locals.account!.id, null).some((x) => x.id === id)) return fail(404, { error: 'That vacation is already gone.' });
		const r = changePause(locals.account!.id, id, String(f.get('start') ?? ''), String(f.get('end') ?? ''), String(f.get('note') ?? ''), userToday(locals.account!.id, cookies.get('tz')));
		if ('error' in r) return fail(400, r);
		return { was: { start: r.was.start, end: r.was.end, note: r.was.note ?? '' } };
	},
	unvacation: async ({ request, locals, cookies }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const p = pausesOf(locals.account!.id, null).find((x) => x.id === id);
		if (!p) return fail(404, { error: 'That vacation is already gone.' });
		removePause(locals.account!.id, id, userToday(locals.account!.id, cookies.get('tz')));
	},
	/** The app icon's menu, exactly: habit ids in order, comma-separated. Its Undo sends the list it was, with `restore`. */
	pins: async ({ request, locals }) => {
		const f = await request.formData();
		const ids = String(f.get('ids') ?? '').split(',').filter(Boolean).slice(0, 50);
		return { was: setPins(locals.account!.id, keepWithheld(locals, getSettings(locals.account!.id).pinned, ids), f.get('restore') === '1').was.join(',') };
	},
	/** A member for a grouping: a tag no Task has yet. */
	addTag: async ({ request, locals }) => {
		const f = await request.formData();
		const r = addTag(locals.account!.id, String(f.get('name') ?? ''), String(f.get('grouping') ?? ''));
		return 'error' in r ? fail(r.status, { error: r.error }) : { id: r.id };
	},
	renameTag: async ({ request, locals }) => {
		const f = await request.formData();
		const r = renameTag(locals.account!.id, String(f.get('id') ?? ''), String(f.get('name') ?? ''));
		return 'error' in r ? fail(400, r) : r;
	},
	/** Put a member in another grouping. Its Tasks keep their level. */
	moveTag: async ({ request, locals }) => {
		const f = await request.formData();
		const r = moveTag(locals.account!.id, String(f.get('id') ?? ''), String(f.get('grouping') ?? '') || null);
		return 'error' in r ? fail(r.status, { error: r.error }) : { was: r.was ?? '' };
	},
	/** Only one no Task has. */
	removeTag: async ({ request, locals }) => {
		const r = removeTag(locals.account!.id, String((await request.formData()).get('id') ?? ''));
		if ('error' in r) return fail(r.status, { error: r.error });
	},
	testReminder: async ({ locals }) => {
		const host = getConfig().notify === 'host';
		const sent = await notifier().send(locals.account!.id, { title: 'ittracks', body: host ? 'Reminders work on this computer.' : 'Reminders work on this device.', url: '/settings#reminders' });
		if (sent) return { sent };
		const targets = notifier().targets(locals.account!.id);
		if (!host) return fail(400, { error: targets ? 'Not delivered: the push service didn’t take it. The server’s log says why.' : 'No device is set up for reminders any more. Turn them on again on each device.' });
		return fail(400, { error: targets ? 'Only the desktop app shows reminders.' : 'Reminders are off on this computer.' });
	},
	/** Say what a file holds, without changing anything. */
	preview: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const got = await fileFrom(request);
		if ('error' in got) return fail(400, got);
		const r = readExport(got.raw);
		if ('error' in r) return fail(400, { error: r.error });
		return { preview: r.preview };
	},
	import: async ({ request, locals, cookies }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const got = await fileFrom(request);
		if ('error' in got) return fail(400, { error: got.error });
		if (got.form.get('confirm') !== 'yes') return fail(400, { error: 'This replaces your data, and that was not confirmed.' });
		// Checked before the copy, so a file that can't be read leaves no copy behind.
		const read = readExport(got.raw);
		if ('error' in read) return fail(400, { error: read.error });
		let kept: string;
		try {
			kept = await keepBeforeRestore();
		} catch (e) {
			return fail(500, { error: `ittracks couldn't keep a copy of your current data, so nothing was replaced. ${(e as Error).message}` });
		}
		try {
			const r = importReplace(appActor(locals.account.id, cookies.get('tz')), got.raw);
			keepTimeZone(locals.account.id, cookies.get('tz'));
			// Data brought in from a server: the first-run greeting has done its job.
			finishFirstRun();
			return { imported: r.counts, renumbered: r.renumbered, kept };
		} catch (e) {
			if (e instanceof ActionError) return fail(400, { error: e.message });
			throw e;
		}
	},
	/** Change how often copies are made, where, or how many stay. `set` and `was` are JSON. */
	backupPlan: async ({ request, locals }) => {
		// Actions don't run the layout's sign-in check, and nothing else here reads the account.
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const f = await request.formData();
		const json = (k: string) => {
			try {
				return JSON.parse(String(f.get(k) ?? ''));
			} catch {
				return null;
			}
		};
		const set = readChange(json('set'));
		const was = readChange(json('was') ?? {});
		if (!set || !was) return fail(400, { error: 'Not saved: that is not a change to backups.' });
		const r = await changePlan(set, was);
		return 'error' in r ? fail(r.status, { error: r.error }) : r;
	},
	backupNow: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const r = await backupNow();
		return r.error ? fail(400, { error: r.error }) : { made: r.state.ok };
	},
	/** The desktop app puts a listed copy back: it asks, stops the server, swaps the files and starts it again. */
	restoreCopy: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const port = hostPort();
		if (!port) return fail(400, { error: 'A copy can be put back from the desktop app only.' });
		const file = copyPath(String((await request.formData()).get('file') ?? ''));
		if (!file) return fail(404, { error: 'That copy is not there any more.' });
		try {
			return { result: (await port.call({ name: 'restoreBackup', file })) as CallResult };
		} catch (e) {
			return fail(500, { error: `The copy was not put back: ${(e as Error)?.message ?? e}` });
		}
	},
	/** The desktop app shows the backups folder in Finder, Explorer or the file manager. */
	showCopies: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const port = hostPort();
		if (!port) return fail(400, { error: 'Only the desktop app can show the folder.' });
		await port.call({ name: 'revealPath', path: getPlan().folder }).catch(() => null);
		return {};
	},
	/** Signs this computer in at a server, to sync through it. When both have data it says what, and goes on once one is chosen (`keep`). */
	syncConnect: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const member = (await syncing())?.member;
		if (!member) return fail(400, { error: 'This computer can’t sync.' });
		const f = await request.formData();
		const [url, username, password, name] = ['url', 'username', 'password', 'name'].map((k) => String(f.get(k) ?? ''));
		const keep = f.get('keep');
		const r = await member.connect(locals.account.id, { url, username, password, name, keep: keep === 'mine' || keep === 'theirs' ? keep : undefined });
		return 'why' in r ? fail(400, { error: whyWords(r.why, hostOf(url)) }) : r;
	},
	syncAgain: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		await (await syncing())?.member?.now();
	},
	syncLeave: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		await (await syncing())?.member?.leave();
	},
	/** On a server that computers sync through: accepts one no more. */
	syncRemove: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const id = String((await request.formData()).get('id') ?? '');
		if (!(await syncing())?.hub?.remove(id)) return fail(404, { error: 'That computer is already gone.' });
	},
	/** Whether the desktop app checks GitHub for updates. */
	updateCheck: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		if (!hostPort()) return fail(400, { error: 'Only the desktop app checks for updates.' });
		setUpdateCheck((await request.formData()).get('on') === 'true');
		return {};
	},
	/** The desktop app deletes everything it keeps on this computer, after a confirmation of its own, and closes. */
	deleteAllData: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const port = hostPort();
		if (!port) return fail(400, { error: 'Only the desktop app can delete its data.' });
		try {
			return { result: (await port.call({ name: 'deleteAllData', copies: [getPlan().folder] })) as CallResult };
		} catch (e) {
			return fail(500, { error: `Nothing was deleted: ${(e as Error)?.message ?? e}` });
		}
	},
	createKey: async ({ request, locals }) => {
		const f = await request.formData();
		const scopes = f.getAll('scope').map(String).filter((s): s is Scope => (ALL_SCOPES as string[]).includes(s));
		const name = String(f.get('name') ?? '');
		// Such a key reads what the passcode hides, so making one needs it as seeing them here does.
		if (scopes.includes('private') && locals.privacy?.locked.size) return fail(403, { error: `Not made: your private habits are hidden. Show them first (${showWay(locals)}), then make a key that may see them.` });
		const made = createKey(locals.account!.id, { name, scopes, habitIds: f.get('limit') === 'some' ? f.getAll('habit').map(String) : null });
		if ('error' in made) return fail(400, { error: made.error });
		return { created: { id: made.id, name: name.trim(), secret: made.secret } };
	},
	revokeKey: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!revokeKey(locals.account!.id, id)) return fail(404, { error: 'That key is already gone.' });
		return { revoked: true };
	},
	/** Turns "Say anything" on with a `key`, or gives the one it has another `model`. */
	tell: async ({ request, locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const f = await request.formData();
		const key = f.get('key');
		try {
			await keepTell(locals.account.id, { key: key === null ? undefined : String(key).trim(), model: String(f.get('model') ?? '') });
		} catch (e) {
			if (e instanceof ActionError) return fail(e.status, { error: e.message });
			throw e;
		}
	},
	/** Takes its key out, which turns it off. */
	tellOff: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		forgetTell(locals.account.id);
	},
	/** Fetches what speech is read with; the page asks api/hear how far it is. */
	hear: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		void getModel();
	},
	/** Deletes it again, or stops fetching it. */
	hearOff: async ({ locals }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		stopHearing();
		dropModel();
	},
	/** Logs out another device, by its `id`, or every other one. */
	logOutElsewhere: async ({ request, locals, cookies }) => {
		if (!locals.account) return fail(401, { error: 'Sign in first.' });
		const id = (await request.formData()).get('id');
		const ended = logOutElsewhere(locals.account.id, cookies.get(SESSION_COOKIE), id === null ? undefined : String(id));
		if (!ended && id !== null) return fail(404, { error: 'That device is already logged out.' });
	},
	/** Every other device is logged out with it, and with `keys` every key is revoked. */
	password: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const current = String(f.get('current') ?? '');
		const next = String(f.get('next') ?? '');
		const row = db.select().from(account).where(eq(account.id, locals.account!.id)).get();
		if (!row || !(await verify(row.passwordHash, current))) return fail(400, { error: 'Your current password is wrong.' });
		if (next.length < 8) return fail(400, { error: 'Use at least 8 characters.' });
		return changePassword(row.id, next, cookies.get(SESSION_COOKIE), { keys: f.has('keys') });
	}
});
