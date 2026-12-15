// The recovery phrase's words: 256 plain ones, so eight of them make 64 random bits. Written down once, when the
// private-habits passcode is made (src/lib/server/private-lock.ts), they can set a new passcode on any device.
export const WORDS: readonly string[] = [
	'acorn', 'amber', 'anchor', 'apple', 'arch', 'arrow', 'aspen', 'atlas', 'autumn', 'badge', 'baker', 'bamboo',
	'banjo', 'barn', 'basil', 'beach', 'beacon', 'bear', 'berry', 'birch', 'bison', 'blade', 'blanket', 'bloom', 'boat',
	'bolt', 'bonnet', 'border', 'bottle', 'branch', 'bread', 'breeze', 'brick', 'bridge', 'brook', 'broom', 'bubble',
	'bucket', 'bunny', 'butter', 'cabin', 'cactus', 'camel', 'candle', 'canoe', 'canyon', 'cape', 'carpet', 'carrot',
	'castle', 'cedar', 'chalk', 'cherry', 'chess', 'cider', 'circle', 'cliff', 'clock', 'cloud', 'clover', 'coast',
	'cobalt', 'comet', 'copper', 'coral', 'cotton', 'cradle', 'crane', 'crayon', 'creek', 'crown', 'daisy', 'dance',
	'delta', 'denim', 'desert', 'dinner', 'donkey', 'dove', 'dragon', 'drum', 'dune', 'eagle', 'easel', 'echo', 'elbow',
	'ember', 'engine', 'fable', 'falcon', 'feather', 'fern', 'ferry', 'fiddle', 'field', 'finch', 'flag', 'flame',
	'flint', 'flute', 'forest', 'fossil', 'fox', 'frost', 'garden', 'garlic', 'gate', 'ginger', 'globe', 'goose',
	'granite', 'grape', 'gravel', 'guitar', 'gull', 'hammer', 'harbor', 'harp', 'hawk', 'hazel', 'heron', 'hill',
	'honey', 'hornet', 'iris', 'island', 'ivory', 'jacket', 'jade', 'jelly', 'jungle', 'kettle', 'kite', 'koala',
	'ladder', 'lagoon', 'lake', 'lamp', 'lantern', 'lark', 'lava', 'lemon', 'lilac', 'lily', 'linen', 'lion', 'lizard',
	'locket', 'lotus', 'magnet', 'mango', 'maple', 'marble', 'meadow', 'melon', 'mint', 'mirror', 'moon', 'moss',
	'mule', 'needle', 'nest', 'nickel', 'noodle', 'north', 'oak', 'oasis', 'ocean', 'olive', 'onion', 'orange', 'orbit',
	'orchid', 'otter', 'owl', 'paddle', 'panda', 'paper', 'parrot', 'peach', 'pebble', 'pepper', 'piano', 'pigeon',
	'pillow', 'pine', 'planet', 'plum', 'pocket', 'pond', 'poppy', 'puddle', 'pumpkin', 'quail', 'quartz', 'quilt',
	'rabbit', 'radish', 'rain', 'raven', 'reed', 'ribbon', 'river', 'robin', 'rocket', 'rose', 'ruby', 'saddle',
	'salmon', 'sand', 'scarf', 'shell', 'shore', 'silver', 'sketch', 'sled', 'slope', 'snail', 'sparrow', 'spice',
	'spruce', 'squash', 'star', 'stone', 'storm', 'straw', 'stream', 'sugar', 'summit', 'sun', 'swan', 'tea', 'tiger',
	'timber', 'toast', 'tomato', 'topaz', 'torch', 'tower', 'trail', 'tulip', 'tundra', 'turnip', 'valley', 'velvet',
	'violet', 'violin', 'walnut', 'walrus', 'willow', 'window', 'winter', 'wolf', 'wren', 'yarn', 'zebra'
];
