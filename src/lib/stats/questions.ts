// Starting a card from a question (Add a card): each fills in what a card of that kind reads, how it counts and how it
// is drawn, and opens the builder on it, where the preview says what is still to pick ("Pick a field to read").
import { makeCard, type StatCard } from './model';

export interface Question {
	label: string;
	card: () => StatCard;
}

/** The questions offered, with the card each starts from. Those about a field leave the field to pick. */
export const QUESTIONS: Question[] = [
	{ label: 'How often is it done?', card: () => makeCard({ what: { source: 'outcomes' }, perLog: 'done', overTime: 'sum', bucket: 'week', range: '90d', look: { chart: 'bars', size: 'wide' } }) },
	{ label: 'How much each week?', card: () => makeCard({ what: { source: 'field' }, perLog: 'value', overTime: 'sum', bucket: 'week', range: '90d', look: { chart: 'bars', size: 'wide' } }) },
	{ label: 'Where is it heading?', card: () => makeCard({ what: { source: 'field' }, perLog: 'value', overTime: 'avg', bucket: 'week', range: '90d', look: { chart: 'line', size: 'wide' } }) },
	{ label: 'What is the best so far?', card: () => makeCard({ what: { source: 'field' }, perLog: 'value', overTime: 'max', range: 'all', look: { chart: 'records' } }) },
	{ label: 'Am I on track for a goal?', card: () => makeCard({ what: { source: 'field' }, perLog: 'value', overTime: 'sum', bucket: 'week', range: 'week', look: { chart: 'goal' } }) },
	{ label: 'When does it happen?', card: () => makeCard({ what: { source: 'outcomes' }, perLog: 'done', overTime: 'sum', range: '90d', look: { chart: 'pattern', size: 'wide' } }) },
	{ label: 'Which one most?', card: () => makeCard({ what: { source: 'outcomes' }, perLog: 'done', overTime: 'sum', split: 'habit', range: '30d', look: { chart: 'breakdown', size: 'wide' } }) }
];
