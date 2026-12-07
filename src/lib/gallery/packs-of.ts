// Which starter pack each ready-made template is at home in: its units, groupings and measures come with it. Apart
// from the templates, so a page (an empty Today's pack chips) can name them without loading every file.

/** The starter pack a ready-made template is at home in: its units, groupings and measures come with it. */
export const PACK_OF: Record<string, string> = {
	'beginner-5x5': 'gym',
	'full-body-3': 'gym',
	'home-bodyweight': 'gym',
	'push-pull-legs': 'gym',
	'upper-lower-4': 'gym',
	'running-3': 'running',
	'daily-walk': 'running',
	'instrument-practice': 'music',
	reading: 'reading',
	'language-daily': 'study'
};

/** The ready-made templates at home in a pack, the way into it from an empty Today. */
export const slugsOfPack = (pack: string): string[] => Object.keys(PACK_OF).filter((slug) => PACK_OF[slug] === pack);
