// The themes on offer. Stone is the app's own colours, every one set as tokens.css has it; the others give their four
// keys per mode and set only what the keys can't say. In families: neutrals, warm, green, blue, violet and pink, then
// High contrast. They never change: a theme of your own starts from one (custom.ts).
import type { ThemeDef } from './model.ts';

export interface Preset extends ThemeDef {
	id: string;
	name: string;
	/** What it is, in a line. */
	line: string;
}

export const STONE = 'stone';

export const PRESETS: Preset[] = [
	{
		id: STONE,
		name: 'Stone',
		line: 'Warm greys, black at night, blue for every act.',
		light: {
			keys: { page: '#fafaf9', card: '#ffffff', text: '#1c1917', accent: '#2563eb' },
			set: { lifted: '#ffffff', hover: '#ecebe9', sunken: '#ecebe9', quiet: '#5f5954', line: '#e7e5e4', inset: '#d6d3d1', control: '#78716c', accentText: '#1d4dd4', onAccent: '#ffffff', danger: '#b11c1c', warn: '#92400e', goodEdge: '#068a06', dust: '#57534e', corners: '#44403c', grid: '#ecebe9', q1: '#cde2fb', q2: '#9ec5f4', q3: '#5598e7', q4: '#256abf', q5: '#104281' }
		},
		dark: {
			keys: { page: '#000000', card: '#1c1917', text: '#f5f5f4', accent: '#60a5fa' },
			set: { lifted: '#2e2a27', hover: '#2e2a27', sunken: '#141210', quiet: '#a8a29e', line: '#3a3532', inset: '#3a3532', control: '#918b86', accentText: '#60a5fa', onAccent: '#0c0a09', danger: '#fb8a8a', warn: '#fbbf24', goodEdge: '#0ca30c', dust: '#f3ebe1', corners: '#000000', grid: '#2e2a27', q1: '#184f95', q2: '#1c5cab', q3: '#2a78d6', q4: '#5598e7', q5: '#9ec5f4' }
		}
	},
	{
		id: 'graphite',
		name: 'Graphite',
		line: 'Neutral greys with no warmth; dark grey at night, not black; blue for acts.',
		light: { keys: { page: '#f3f4f6', card: '#ffffff', text: '#17191c', accent: '#1f63d6' } },
		dark: { keys: { page: '#141517', card: '#202226', text: '#eceef1', accent: '#79aefc' } }
	},
	{
		id: 'mono',
		name: 'Mono',
		line: 'No colour at all: greys, with every act in ink.',
		light: { keys: { page: '#f4f4f4', card: '#ffffff', text: '#111111', accent: '#1b1b1b' } },
		dark: { keys: { page: '#0a0a0a', card: '#1b1b1b', text: '#f2f2f2', accent: '#ececec' } }
	},
	{
		id: 'paper',
		name: 'Paper',
		line: 'Cream and brown ink by day, lamplight at night; indigo for acts.',
		light: { keys: { page: '#f5efe3', card: '#fffbf3', text: '#2b2219', accent: '#3d49c2' } },
		dark: { keys: { page: '#14100b', card: '#231c14', text: '#f3e9d9', accent: '#a5aef6' } }
	},
	{
		id: 'sepia',
		name: 'Sepia',
		line: 'Soft and warm for long looks: no pure black or white, gentler contrast.',
		light: { keys: { page: '#ebe1cc', card: '#f5eedd', text: '#3a2e20', accent: '#2d6274' } },
		dark: { keys: { page: '#1d1914', card: '#28221b', text: '#e2d7c3', accent: '#88b7c7' } }
	},
	{
		id: 'sage',
		name: 'Sage',
		line: 'A green-grey ground and soft blue acts; the quietest of them.',
		light: { keys: { page: '#f1f4ee', card: '#fbfcf9', text: '#1a2219', accent: '#2d68a6' } },
		dark: { keys: { page: '#080c08', card: '#161d15', text: '#e8eee5', accent: '#85b2e6' } }
	},
	{
		id: 'forest',
		name: 'Forest',
		line: 'Mossy days, deep green nights; sky blue for acts.',
		light: { keys: { page: '#e8f0e5', card: '#f8fbf6', text: '#10241a', accent: '#1d6aa0' } },
		dark: { keys: { page: '#05120b', card: '#0f2219', text: '#e1eee6', accent: '#7cc0f0' } }
	},
	{
		id: 'tide',
		name: 'Tide',
		line: 'Cool blue-grey, deep sea at night; teal for acts.',
		light: { keys: { page: '#eef4f7', card: '#ffffff', text: '#0e1c25', accent: '#0b7285' } },
		dark: { keys: { page: '#03101a', card: '#0d1e2b', text: '#e2eef4', accent: '#3fc5d6' } }
	},
	{
		id: 'night',
		name: 'Night',
		line: 'Navy at night, cool white by day; periwinkle for acts.',
		light: { keys: { page: '#f3f5fb', card: '#ffffff', text: '#111933', accent: '#3550d0' } },
		dark: { keys: { page: '#060a18', card: '#111832', text: '#e7ebf8', accent: '#93a9ff' } }
	},
	{
		id: 'dusk',
		name: 'Dusk',
		line: 'Lilac by day, plum at night; violet for acts.',
		light: { keys: { page: '#f6f2f9', card: '#fffdff', text: '#241a2f', accent: '#6f47e0' } },
		dark: { keys: { page: '#0d0912', card: '#1c1526', text: '#f1ebf8', accent: '#b49cfc' } }
	},
	{
		id: 'rose',
		name: 'Rose',
		line: 'Blush by day, deep wine at night; magenta for acts.',
		light: { keys: { page: '#fbeff3', card: '#fffafc', text: '#2b1720', accent: '#a31d83' } },
		dark: { keys: { page: '#14080d', card: '#26121b', text: '#f8e8ef', accent: '#f08ad6' } }
	},
	{
		id: 'neon',
		name: 'Neon',
		line: 'Ink-violet nights with electric cyan; lilac-white days with deep cyan.',
		light: { keys: { page: '#f3f1fb', card: '#ffffff', text: '#17122e', accent: '#0d6c8a' } },
		dark: { keys: { page: '#07051a', card: '#141031', text: '#ece9ff', accent: '#22d3ee' } }
	},
	{
		id: 'contrast',
		name: 'High contrast',
		min: 7,
		plain: true,
		line: 'Black and white, strong edges, a plain ground; every word at 7 to 1 or more.',
		light: {
			keys: { page: '#ffffff', card: '#ffffff', text: '#000000', accent: '#0036b8' },
			set: { quiet: '#333333', line: '#5c5c5c', inset: '#5c5c5c', control: '#000000', lifted: '#ffffff', hover: '#e6e6e6', sunken: '#ebebeb', corners: '#ffffff', good: '#006600', goodEdge: '#006600', onGood: '#ffffff' }
		},
		dark: {
			keys: { page: '#000000', card: '#000000', text: '#ffffff', accent: '#7cc4ff' },
			set: { quiet: '#d6d6d6', line: '#a3a3a3', inset: '#a3a3a3', control: '#ffffff', lifted: '#1a1a1a', hover: '#262626', sunken: '#141414', good: '#2fd22f', onGood: '#000000' }
		}
	}
];

export const presetOf = (id: string | null | undefined): Preset | undefined => PRESETS.find((p) => p.id === id);
