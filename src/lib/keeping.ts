// The pages a device keeps ahead of time, to go on with while it can't reach the server. The server names them
// (server/keeping.ts), the service worker fetches and keeps them (src/service-worker), and both read this file.
export interface KeptPage {
	address: string;
	/** A day to come: the page is drawn as it will be on it. Without one, as it is now. */
	on?: string;
	/** How old its copy may get (ms) once something has changed, before it is drawn anew. */
	every: number;
	/** Drawn by the plan: a changed habit makes it old at once. */
	plan?: true;
}
export interface KeepList {
	/** What the data stood at when this was said: a copy drawn at the same is still right. */
	stands: string;
	/** The hour the user's days start, so the device knows which day's list is due. */
	dayStart: string;
	pages: KeptPage[];
}

/** Where the list is asked for. */
export const KEEP_LIST = '/api/keep';
/** Asks for a page as it will be on a day to come. */
export const ON_HEADER = 'x-ittracks-on';
/** Said with every page: what the data stood at when it was drawn. */
export const STANDS_HEADER = 'x-ittracks-stands';
/** When a copy was made, by the device's clock (ms). */
export const KEPT_HEADER = 'x-ittracks-kept';

/** The address a page's copy is kept under: Today has one for each day, everything else is its own. */
export const keptAs = ({ address, on }: Pick<KeptPage, 'address' | 'on'>): string => (address === '/' && on ? `/?on=${on}` : address);

/** What a page asks of the service worker: keep the pages now. */
export const KEEP_NOW = 'keep';
