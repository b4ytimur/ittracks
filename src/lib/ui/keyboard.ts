// The keyboard of a phone lies over the page: the page stays as tall as it was, and only what is seen of it (the visual
// viewport) gets shorter. What stands on the bottom edge of the screen is under the keys then, unless it stands higher.

/** What a phone tells of the part of the page that is seen (window.visualViewport). */
export interface Seen {
	height: number;
	offsetTop: number;
	scale: number;
}

export interface Over {
	covers: number;
	room: number;
}

/** Less than this is a bar of the browser coming or going, never a keyboard. */
const LEAST = 120;

/** How much of a page `page` tall the keyboard covers at its foot, and how tall what is left over it is; null while there is none. */
export function keyboardOver(page: number, seen: Seen): Over | null {
	if (seen.scale > 1.01 || page - seen.height < LEAST) return null; // zoomed in, it is as short without one
	return { covers: Math.max(0, Math.round(page - seen.height - seen.offsetTop)), room: Math.round(seen.height) };
}

/** Says how the keyboard stands, now and each time it moves, until what it gives back is called. */
export function watchKeyboard(on: (over: Over | null) => void): () => void {
	const seen = window.visualViewport;
	if (!seen) return () => {};
	const look = () => on(keyboardOver(window.innerHeight, seen));
	look();
	seen.addEventListener('resize', look);
	seen.addEventListener('scroll', look);
	return () => {
		seen.removeEventListener('resize', look);
		seen.removeEventListener('scroll', look);
	};
}
