// The data every simulated device starts from.
import { createHash } from 'node:crypto';

export const GROUP = 'ab'.repeat(16);
export const ACCOUNT = 'account-1';
export const START = Date.UTC(2026, 11, 1, 12);
export const TASKS = ['task-1', 'task-2'];
export const HABITS = ['habit-1', 'habit-2', 'habit-3'];
export const DATES = ['2026-11-29', '2026-11-30', '2026-12-01'];
export const deviceId = (i: number) => createHash('sha256').update(`device ${i}`).digest('hex').slice(0, 32);
