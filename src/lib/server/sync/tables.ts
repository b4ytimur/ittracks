// The tables of this app that sync, ready for the engine.
import { MANIFEST } from '#lib/sync/manifest.ts';
import { tablesOf } from '#lib/sync/tables.ts';
import { wholeSettings } from '../settings';

export const TABLES = tablesOf(MANIFEST, { settings: (raw) => ({ ...wholeSettings(raw) }) });
