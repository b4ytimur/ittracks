// What a browser calls itself, in words someone knows their device by: "iPhone, Safari". The first that fits counts,
// so what passes itself off as something else as well comes before that.
const DEVICES: [name: string, says: RegExp][] = [
	['iPhone', /iPhone/],
	['iPad', /iPad/],
	['Android', /Android/],
	['Windows PC', /Windows/],
	['Chromebook', /CrOS/],
	['Mac', /Macintosh/],
	['Linux PC', /Linux/]
];
const BROWSERS: [name: string, says: RegExp][] = [
	['Edge', /Edg(e|A|iOS)?\//],
	['Opera', /OPR\//],
	['Samsung Internet', /SamsungBrowser\//],
	['Firefox', /Firefox\/|FxiOS\//],
	['Chrome', /Chrome\/|CriOS\//],
	// Added to the Home Screen it leaves out its own name.
	['Safari', /Safari\/|AppleWebKit\/.*Mobile\//]
];
const first = (of: typeof DEVICES, agent: string) => of.find(([, says]) => says.test(agent))?.[0];

/** Null when it says nothing known. */
export const deviceName = (agent: string): string | null => [first(DEVICES, agent), first(BROWSERS, agent)].filter(Boolean).join(', ') || null;
