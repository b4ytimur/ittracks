// What the Share page starts with for a habit, and what "Keep as a template" saves in one press: its name, its Area,
// the Tasks its slots pick from and their How to notes, and the reminder suggested when it has one. No questions.
import { shareForm, type ShareCtx, type ShareForm } from '#lib/share.ts';

export const shareStart = (name: string, ctx: Pick<ShareCtx, 'area' | 'pool' | 'howTo' | 'remind'>): ShareForm =>
	shareForm.parse({ name, includeArea: !!ctx.area, includePool: ctx.pool > 0, includeHowTo: ctx.howTo > 0, suggestReminder: ctx.remind });

/** Questions a template can ask in all: the days, the time and up to eight starting numbers. */
export const MAX_NUMBERS = 8;
