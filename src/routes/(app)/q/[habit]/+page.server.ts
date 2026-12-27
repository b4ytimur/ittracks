// Quick-log links for shortcuts, bookmarks, NFC tags and QR codes: /q/<habit id or name>.
// Signed in with no options it opens today's quick log; ?go=1 logs "Same as last time" at
// once; ?value=250 (with &field=… when the habit has several numbers) adds a value. With a
// key (?key=itk_…) it works without signing in and answers on this page; see core/quick.ts. Signed
// in, the answer is in the band on Today. A page of another site can send a signed-in browser here, so then it asks first.
import { redirect } from '@sveltejs/kit';
import { ensureToday, userToday } from '#lib/server/today.ts';
import { db } from '#lib/server/db/index.ts';
import { slot } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import type { ScheduleForm } from '#lib/forms.ts';
import { ActionError, appActor } from '#lib/server/core/actor.ts';
import { buildDay, dayOf, findHabit, occurrenceFor } from '#lib/server/core/day.ts';
import { withDayCopies } from '#lib/server/core/day-copies.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import { unshownOn } from '#lib/server/core/http.ts';
import { doneOcc } from '#lib/server/core/log.ts';
import { logsSomething, once, quickLog, quickOnce, quickParams } from '#lib/server/core/quick.ts';
import { setFlash, type Flash } from '#lib/server/flash.ts';
import { cameFromElsewhere } from '#lib/server/guard.ts';
import type { PageServerLoad } from './$types';
import { lockable, maybeLocked, privatePath } from '#lib/server/withhold.ts';

/** What this page says when it doesn't go on to another. `link`: it only asks, and this is what logs. */
interface Answer {
	name: string;
	ok: boolean;
	message: string;
	link?: string;
}

/** What a link would do, for the person to say yes to. */
function wouldLog(breaks: boolean, p: ReturnType<typeof quickParams>): string {
	const value = p.value?.slice(0, 100) ?? null;
	const slips = value === null || value === '1' ? 'a slip' : `${value} slips`;
	const what = breaks ? `It logs ${p.craving ? 'a resisted craving' : slips}` : value !== null ? `It logs ${value}` : 'It marks the habit done';
	return `${what}${p.date ? ` on ${p.date}` : ''}.`;
}

export const load: PageServerLoad = lockable(({ locals, params, url, cookies, request }) => {
	const accountId = locals.account!.id;
	const actor = locals.actor ?? { ...appActor(accountId, cookies.get('tz')), ...unshownOn(locals) };
	const viaKey = actor.source === 'link';
	/** Signed in, every answer is on Today; a link opened with a key alone answers here. */
	const answer = (f: Flash): Answer => {
		if (viaKey) return { name: h?.name ?? params.habit, ok: f.kind !== 'error', message: f.text };
		setFlash(cookies, f, url.protocol === 'https:');
		redirect(303, '/');
	};
	let h: ReturnType<typeof findHabit> | undefined;
	let p: ReturnType<typeof quickParams>;
	try {
		h = findHabit(actor, params.habit);
		p = quickParams((k) => url.searchParams.get(k));
	} catch (e) {
		if (e instanceof ActionError && (viaKey || h || !maybeLocked(locals, undefined))) return answer({ kind: 'error', text: e.message });
		if (!(e instanceof ActionError)) throw e;
		redirect(303, privatePath(url));
	}
	if (!viaKey && maybeLocked(locals, h.id)) redirect(303, privatePath(url));

	const asks = !viaKey && cameFromElsewhere(request.headers.get('sec-fetch-site'));
	/** The same link opened from this page logs: then it is ours that started it. */
	const ask = (): Answer => ({ name: h!.name, ok: true, message: `Another site opened this link. ${wouldLog(h!.direction === 'break', p)}`, link: url.pathname + url.search });

	if (viaKey || logsSomething(p)) {
		if (asks) return ask();
		let out: ReturnType<typeof quickOnce>;
		try {
			// Signed in, the day keeps a copy, so Undo puts back exactly what was there, values too.
			const log = () => quickLog(actor, h!.id, p);
			const kept = () => (viaKey || h!.direction === 'break' ? log() : withDayCopies(actor, [{ habitId: h!.id, date: dayOf(actor, p.date).date }], `Logged ${h!.name}`, log).result);
			const run = () => quickOnce(actor, h!.id, p, kept);
			out = viaKey ? once(`${actor.tokenId}|${url.pathname}|${url.search}`, run) : run();
		} catch (e) {
			if (!(e instanceof ActionError)) throw e;
			// Not due: it can be logged anyway.
			const [text, how] = e.message.split(' To log it anyway');
			return answer(e.code === 'not_due' ? { kind: 'notDue', text, ...(how ? { habit: h.id } : {}) } : { kind: 'error', text: e.message });
		}
		if (viaKey) return answer({ kind: 'did', text: out.message });
		if (out.needsInput && out.occurrenceId) redirect(303, `/log/${out.occurrenceId}?quick${p.time && p.time !== 'all' ? `&at=${p.time}` : ''}`);
		// Already done, or sent again under its id: say so instead of offering an Undo that would wipe that log.
		if (out.repeated || (out.result as { already?: boolean }).already) return answer({ kind: 'already', text: out.message, occurrence: out.occurrenceId ?? undefined });
		// A slip's Undo takes it out again, and so does a resisted craving's.
		const { slipId, cravingId } = out.result as { slipId?: string; cravingId?: string };
		if (slipId || cravingId) return answer({ kind: 'did', text: out.message, slip: slipId, craving: cravingId });
		// Without its copy (changed since), Undo after a one-tap done clears what it logged; after adding a value it only reopens.
		return answer({ kind: 'did', text: out.message, occurrence: out.occurrenceId ?? undefined, clear: p.value === null });
	}

	if (h.direction === 'break') redirect(303, '/');
	// A tracker logs any day: today's log opens, made when there is none, and stays open to change once something is in it.
	if (isTracker(h)) {
		let log;
		try {
			log = occurrenceFor(actor, buildDay(actor, h.id, null), { extra: true });
		} catch (e) {
			if (e instanceof ActionError) return answer({ kind: 'error', text: e.message });
			throw e;
		}
		redirect(303, `/log/${log.id}?quick`);
	}
	const occ = h.schedule ? ensureToday(accountId, h.id, h.schedule as ScheduleForm, userToday(accountId, cookies.get('tz'))) : null;
	if (!occ) return answer({ kind: 'notDue', text: `${h.name} isn't due today.`, habit: h.id });
	if (occ.status !== 'due') return answer({ kind: 'already', text: `${h.name} is already ${occ.status} today.`, occurrence: occ.id });
	const hasSlots = !!(occ.variantId && db.select({ id: slot.id }).from(slot).where(eq(slot.variantId, occ.variantId)).get());
	if (!hasSlots) {
		if (asks) return ask();
		doneOcc(actor, occ, 'targets', null);
		return answer({ kind: 'did', text: `${h.name}: done`, occurrence: occ.id, clear: true });
	}
	redirect(303, `/log/${occ.id}?quick`);
});
