// Every route the app's pages read goes through withhold.ts, so a page or endpoint added later can't hand a hidden
// private habit's name to the browser by being forgotten. Keys go their own way (core/private.ts) and are not held here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string, name: RegExp): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? files(p, name) : name.test(f) ? [p] : [];
	});
}

/** Endpoints that send nothing of a habit, or hold to private habits their own way, and why. */
const OWN_WAY: Record<string, string> = {
	'src/routes/(app)/gallery/[slug]/template.json/+server.ts': 'a Gallery template, never the account’s own',
	'src/routes/(app)/routine/[id]/+server.ts': 'only a redirect to the log, which asks for the passcode',
	'src/routes/(app)/settings/[page]/+server.ts': 'a Settings page by its name',
	'src/routes/(app)/settings/ittracks.mcpb/+server.ts': 'the assistant bundle, a file of the app',
	'src/routes/(app)/q/[habit]/+server.ts': 'a quick log: its answer is withheld or scrubbed in place',
	'src/routes/api/hear/+server.ts': 'the words of what somebody just said, as they were heard',
	'src/routes/api/keys/[id]/+server.ts': 'when a key was last used',
	'src/routes/api/occurrence/[id]/+server.ts': 'ok, or where to log: Today’s Done on a locked row comes here',
	'src/routes/api/push/+server.ts': 'reminder devices and a reminder’s buttons',
	'src/routes/api/sync/v1/blobs/[...name]/+server.ts': 'files for a computer signed in with the password: it gets private habits, and the passcode that hides them there too',
	'src/routes/api/sync/v1/enroll/+server.ts': 'the key for such a computer',
	'src/routes/api/tell/+server.ts': 'a sentence, read for the person as if they had no private habits, shown or not (tell/talk.ts)',
	'src/routes/api/templates/+server.ts': 'ok, or that a template is gone',
	'src/routes/api/undelete/+server.ts': 'ok',
	'src/routes/api/undo/+server.ts': 'ok',
	'src/routes/api/up/+server.ts': 'up',
	'src/routes/api/v1/actions/+server.ts': 'the actions’ list',
	'src/routes/api/v1/actions/[name]/+server.ts': 'an action, run by an actor that leaves locked habits out (http.ts apiActor)',
	'src/routes/api/v1/hello/+server.ts': 'who is asking',
	'src/routes/manifest.webmanifest/+server.ts': 'the app’s icon menu, which names a pinned private habit only as one'
};

describe('every route the app reads holds hidden private habits back', () => {
	it('wraps each page and layout load in lockable, and its actions in lockActions', () => {
		const bad: string[] = [];
		for (const f of files('src/routes/(app)', /^\+(page|layout)\.server\.ts$/)) {
			const s = readFileSync(f, 'utf8');
			if (/export const load\b/.test(s) && !/export const load(: \w+)? = lockable\(/.test(s)) bad.push(`${f}: load`);
			if (/export const actions\b/.test(s) && !/export const actions(: \w+)? = lockActions\(/.test(s)) bad.push(`${f}: actions`);
			if (/export (async )?function (load|actions)\b/.test(s)) bad.push(`${f}: a function load or actions can't be wrapped`);
		}
		expect(bad).toEqual([]);
	});
	it('answers from each endpoint with lockedJson, withhold or a gate, unless it sends nothing of a habit', () => {
		const bad: string[] = [];
		for (const f of files('src/routes', /^\+server\.ts$/)) {
			if (f in OWN_WAY) continue;
			const s = readFileSync(f, 'utf8');
			const held = /lockedJson\(|withhold\(|gateDownload\(|gateApi\(/.test(s);
			const bare = /(?<![\w.])json\(/.test(s);
			if (!held) bad.push(`${f}: nothing held back`);
			else if (bare && !/withhold\(/.test(s)) bad.push(`${f}: json() where lockedJson() belongs`);
		}
		expect(bad).toEqual([]);
	});
	it('lists only endpoints that are there', () => {
		const all = new Set(files('src/routes', /^\+server\.ts$/));
		expect(Object.keys(OWN_WAY).filter((f) => !all.has(f))).toEqual([]);
	});
});
