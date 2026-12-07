// Templates saved to your own Gallery: the file a download would give, kept on the server.
// Read back through the same parser as an imported file, so a saved one adds exactly as the
// downloaded file would.
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { savedTemplate } from '../db/schema';
import { templateFile, type TemplateFile } from '#lib/template.ts';

export interface SavedTemplate {
	id: string;
	template: TemplateFile;
	createdAt: Date;
}

/** Keep a template in the account's Gallery. Returns its id. */
export function saveTemplate(accountId: string, file: TemplateFile): string {
	const id = randomUUID();
	db.insert(savedTemplate).values({ id, accountId, name: file.name, file, createdAt: new Date() }).run();
	return id;
}

const read = (r: typeof savedTemplate.$inferSelect): SavedTemplate | null => {
	const parsed = templateFile.safeParse(r.file);
	return parsed.success ? { id: r.id, template: parsed.data, createdAt: r.createdAt } : null;
};

/** The account's saved templates, newest first. One this server can no longer read is left out. */
export function listSavedTemplates(accountId: string): SavedTemplate[] {
	return db
		.select()
		.from(savedTemplate)
		.where(eq(savedTemplate.accountId, accountId))
		.orderBy(desc(savedTemplate.createdAt))
		.all()
		.flatMap((r) => read(r) ?? []);
}

export function getSavedTemplate(accountId: string, id: string): SavedTemplate | null {
	const r = db
		.select()
		.from(savedTemplate)
		.where(and(eq(savedTemplate.id, id), eq(savedTemplate.accountId, accountId)))
		.get();
	return r ? read(r) : null;
}

export function deleteSavedTemplate(accountId: string, id: string): boolean {
	return db.delete(savedTemplate).where(and(eq(savedTemplate.id, id), eq(savedTemplate.accountId, accountId))).run().changes > 0;
}

/** The row as stored, to put back after deleting it. */
export const savedTemplateRow = (accountId: string, id: string) =>
	db.select().from(savedTemplate).where(and(eq(savedTemplate.id, id), eq(savedTemplate.accountId, accountId))).get() ?? null;

export function restoreSavedTemplate(accountId: string, row: typeof savedTemplate.$inferSelect) {
	db.insert(savedTemplate).values({ ...row, accountId, createdAt: new Date(row.createdAt) }).onConflictDoNothing().run();
}

/** Take a template out of your templates, and return it as it was, for its Undo; null when it isn't there. */
export function removeSavedTemplate(accountId: string, id: string) {
	const row = savedTemplateRow(accountId, id);
	if (!row || !deleteSavedTemplate(accountId, id)) return null;
	return { id: row.id, name: row.name, file: row.file, createdAt: row.createdAt.toISOString() };
}

const removed = z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(200), file: z.unknown(), createdAt: z.string().max(40) });

/** Put back what removeSavedTemplate returned (its Undo, sent back by the browser): its name, or why it can't be. */
export function putBackSavedTemplate(accountId: string, raw: unknown): { name: string } | { error: string } {
	const r = removed.safeParse(raw);
	if (!r.success) return { error: 'That template can’t be put back: what was sent isn’t one.' };
	// What goes back is the file as this server reads it, with its own name, never the text the browser sent.
	const file = templateFile.safeParse(r.data.file);
	if (!file.success) return { error: 'That template can’t be put back: its file can’t be read.' };
	const at = new Date(r.data.createdAt);
	restoreSavedTemplate(accountId, { id: r.data.id, accountId, name: file.data.name, file: file.data, createdAt: Number.isNaN(at.getTime()) ? new Date() : at });
	return { name: file.data.name };
}
