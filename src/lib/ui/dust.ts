// The dust (EL.7): the approved 48 specks, 45 small and 3 soft, frozen from the design's seed, so nothing is random when
// the page runs. Each speck sits on a band 200svh tall from the page's top: x and y are fractions of its width and height.
// size, and the drift paths in ground.css, are in pitches, so the dust follows the text size. bright is a position from 0
// to 1 that ground.css maps into each theme's range for a small or a soft speck. A soft speck is a radial gradient,
// never a filter: size is its whole glow, and peak is how bright its middle gets. drift (its path's length of time),
// delay (a start partway along) and sway are in seconds.
export interface Mote {
	x: number;
	y: number;
	size: number;
	bright: number;
	path: 'a' | 'b' | 'c' | 'd';
	drift: number;
	delay: number;
	sway: number;
	soft?: true;
	peak?: number;
}

const motes: Mote[] = [
	{ x: 0.1238, y: 0.0694, size: 0.1, bright: 0.764, path: 'a', drift: 28.3, delay: -37.8, sway: 9.8 },
	{ x: 0.701, y: 0.8792, size: 0.075, bright: 0.3, path: 'b', drift: 27.6, delay: -35.2, sway: 11.7 },
	{ x: 0.6222, y: 0.5085, size: 0.1083, bright: 0.55, path: 'c', drift: 49, delay: -19.8, sway: 6.9 },
	{ x: 0.5129, y: 0.403, size: 0.1042, bright: 0.382, path: 'd', drift: 48.3, delay: -49, sway: 6.9 },
	{ x: 0.0713, y: 0.5636, size: 0.0583, bright: 0.394, path: 'a', drift: 26.1, delay: -26.9, sway: 8.3 },
	{ x: 0.209, y: 0.9026, size: 0.0875, bright: 0.596, path: 'b', drift: 52.9, delay: -12.7, sway: 6.4 },
	{ x: 0.546, y: 0.1701, size: 0.1, bright: 0.286, path: 'c', drift: 28.2, delay: -25.7, sway: 11.6 },
	{ x: 0.4882, y: 0.1298, size: 0.075, bright: 0.374, path: 'd', drift: 26.8, delay: -23.1, sway: 10.2 },
	{ x: 0.4319, y: 0.1738, size: 0.0792, bright: 0.692, path: 'a', drift: 38.8, delay: -44.2, sway: 6.8 },
	{ x: 0.4924, y: 0.785, size: 0.0958, bright: 0.914, path: 'b', drift: 31.5, delay: -23, sway: 7.9 },
	{ x: 0.9083, y: 0.8726, size: 0.1, bright: 0.336, path: 'c', drift: 50.5, delay: -15.3, sway: 7.2 },
	{ x: 0.3234, y: 0.4098, size: 0.8708, bright: 0.429, path: 'd', drift: 43.2, delay: -52.5, sway: 5.3, soft: true, peak: 0.723 },
	{ x: 0.9428, y: 0.7946, size: 0.1125, bright: 0.156, path: 'a', drift: 34.1, delay: -17, sway: 11.9 },
	{ x: 0.1437, y: 0.7209, size: 0.0792, bright: 0.372, path: 'b', drift: 24.3, delay: -36.4, sway: 11.1 },
	{ x: 0.4521, y: 0.4309, size: 0.1042, bright: 0.144, path: 'c', drift: 41.7, delay: -15.3, sway: 9.5 },
	{ x: 0.2718, y: 0.5565, size: 0.0958, bright: 0.852, path: 'd', drift: 34.7, delay: -23.4, sway: 7.3 },
	{ x: 0.4353, y: 0.9422, size: 0.075, bright: 0.84, path: 'a', drift: 28, delay: -44.6, sway: 6.8 },
	{ x: 0.2895, y: 0.9842, size: 0.05, bright: 0.752, path: 'b', drift: 39.5, delay: -11.7, sway: 11.4 },
	{ x: 0.8119, y: 0.9082, size: 0.1167, bright: 0.764, path: 'c', drift: 26.5, delay: -7.4, sway: 6.7 },
	{ x: 0.0479, y: 0.5395, size: 0.05, bright: 0.33, path: 'd', drift: 45.3, delay: -1.7, sway: 5.3 },
	{ x: 0.6258, y: 0.79, size: 0.0417, bright: 0.022, path: 'a', drift: 54, delay: -3.7, sway: 8.9 },
	{ x: 0.6082, y: 0.6829, size: 0.0958, bright: 0.266, path: 'b', drift: 27.2, delay: -26, sway: 9.7 },
	{ x: 0.2135, y: 0.5307, size: 1.2458, bright: 0.429, path: 'c', drift: 34.1, delay: -26.2, sway: 12, soft: true, peak: 0.463 },
	{ x: 0.2725, y: 0.5335, size: 0.0833, bright: 0.294, path: 'd', drift: 27.4, delay: -31, sway: 8.1 },
	{ x: 0.5914, y: 0.8784, size: 0.1125, bright: 0.142, path: 'a', drift: 52.4, delay: -29.8, sway: 7.7 },
	{ x: 0.9424, y: 0.4087, size: 0.1042, bright: 0.062, path: 'b', drift: 48.5, delay: -34.6, sway: 8.4 },
	{ x: 0.1203, y: 0.46, size: 0.9, bright: 0.229, path: 'c', drift: 35.6, delay: -2.7, sway: 8.4, soft: true, peak: 0.499 },
	{ x: 0.7487, y: 0.2411, size: 0.0417, bright: 0.52, path: 'd', drift: 39.5, delay: -31.7, sway: 6.2 },
	{ x: 0.9899, y: 0.7683, size: 0.0542, bright: 0.754, path: 'a', drift: 38.9, delay: -45.2, sway: 11.9 },
	{ x: 0.8971, y: 0.3686, size: 0.0958, bright: 0.42, path: 'b', drift: 34.2, delay: -47.6, sway: 11.9 },
	{ x: 0.1114, y: 0.6443, size: 0.1042, bright: 0.47, path: 'c', drift: 24.5, delay: -38.4, sway: 5.4 },
	{ x: 0.6653, y: 0.323, size: 0.0542, bright: 0.26, path: 'd', drift: 29.7, delay: -3.3, sway: 10.3 },
	{ x: 0.7078, y: 0.2684, size: 0.0667, bright: 0.164, path: 'a', drift: 49.9, delay: -24.8, sway: 10 },
	{ x: 0.1854, y: 0.7351, size: 0.0833, bright: 0.06, path: 'b', drift: 51.7, delay: -46.9, sway: 5.8 },
	{ x: 0.2338, y: 0.9388, size: 0.0667, bright: 0.054, path: 'c', drift: 25.1, delay: -8.9, sway: 9.4 },
	{ x: 0.349, y: 0.8079, size: 0.0667, bright: 0.274, path: 'd', drift: 25.7, delay: -0.2, sway: 5.1 },
	{ x: 0.6173, y: 0.2585, size: 0.0958, bright: 0.922, path: 'a', drift: 32.5, delay: -35.8, sway: 10.9 },
	{ x: 0.4625, y: 0.589, size: 0.0875, bright: 0.796, path: 'b', drift: 53.4, delay: -26.2, sway: 5.9 },
	{ x: 0.8197, y: 0.5225, size: 0.0667, bright: 0.216, path: 'c', drift: 31.8, delay: -19.6, sway: 5.5 },
	{ x: 0.3201, y: 0.4305, size: 0.1042, bright: 0.338, path: 'd', drift: 37.3, delay: -26, sway: 7.9 },
	{ x: 0.7728, y: 0.0004, size: 0.0875, bright: 0.63, path: 'a', drift: 45.3, delay: -5.3, sway: 10.8 },
	{ x: 0.3744, y: 0.97, size: 0.1167, bright: 0.482, path: 'b', drift: 52.9, delay: -49, sway: 9.5 },
	{ x: 0.7255, y: 0.048, size: 0.0625, bright: 0.474, path: 'c', drift: 32.1, delay: -10.2, sway: 9.1 },
	{ x: 0.7098, y: 0.1102, size: 0.1083, bright: 0.252, path: 'd', drift: 39.5, delay: -43.7, sway: 9.7 },
	{ x: 0.1726, y: 0.379, size: 0.0542, bright: 0.65, path: 'a', drift: 51.4, delay: -41.3, sway: 5.1 },
	{ x: 0.1864, y: 0.2253, size: 0.1042, bright: 0.334, path: 'b', drift: 41.8, delay: -18.6, sway: 9.7 },
	{ x: 0.3262, y: 0.4435, size: 0.05, bright: 0.218, path: 'c', drift: 29.7, delay: -19.7, sway: 9.3 },
	{ x: 0.3923, y: 0.4745, size: 0.0833, bright: 0.198, path: 'd', drift: 40.3, delay: -7.9, sway: 6.7 }
];
export const DUST: readonly Readonly<Mote>[] = Object.freeze(motes.map((m) => Object.freeze(m)));

// The dust's clock: how far along its drift the dust is, in seconds. The browser keeps it in a cookie when a page is left
// (Ground), and the server draws the next page from there, so a reload carries on where the dust was rather than
// starting it over. It runs only while the dust moves, and wraps at CLOCK_WRAP.
export const DUST_COOKIE = 'dust';
const CLOCK_WRAP = 100000;

/** A clock as kept: wrapped, to the hundredth of a second. */
export const dustClock = (seconds: number): number => Math.round((((seconds % CLOCK_WRAP) + CLOCK_WRAP) % CLOCK_WRAP) * 100) / 100;

/** The cookie as the server reads it: a clock, or 0 for none or nonsense. */
export function readDustClock(cookie: string | undefined): number {
	const n = Number(cookie);
	return Number.isFinite(n) && n >= 0 && n < CLOCK_WRAP ? n : 0;
}
