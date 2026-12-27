// The app's pages as the bar at the bottom shows them, as data. A wide bar has a tab for each. A phone's has four large
// ones: Library stands with Habits and History with Stats, a choice of two under the title of either (PagePair), and
// More holds Settings and the pages that have no tab. A new page is a new line here, and says where it stands on a phone.

import type { RouteId } from '$app/types';

export interface Tab {
	href: string;
	label: string;
	/** Its mark over the label on a phone: a path on a 24px square, drawn `stroke` wide. */
	icon: string;
	stroke?: number;
	/** The other addresses it is lit for. */
	holds?: string[];
}
interface Page extends Tab {
	/** Its route, whose scripts are fetched ahead of a tap. */
	route: RouteId;
	/** The page whose tab it shares on a phone. */
	beside?: string;
	/** What differs on a phone, for the tab that holds more there than its page. */
	phone?: Partial<Tab>;
}

export const TAB_PAGES: Page[] = [
	{ href: '/', route: '/(app)', label: 'Today', icon: 'M4.5 6h15v13.5h-15zM8.5 3.5V6M15.5 3.5V6M8.7 12.8l2.4 2.4 4.4-4.6', holds: ['/ahead'] },
	{ href: '/habits', route: '/(app)/habits', label: 'Habits', icon: 'M17 3.5l3 3-3 3M20 6.5H8a4 4 0 0 0-4 4v1M7 20.5l-3-3 3-3M4 17.5h12a4 4 0 0 0 4-4v-1' },
	{ href: '/library', route: '/(app)/library', label: 'Library', icon: 'M4.5 4.5h4.2v15H4.5zM8.7 4.5h4.2v15H8.7zM15 6l3-.8 3 13.4-3 .8z', beside: '/habits' },
	{ href: '/history', route: '/(app)/history', label: 'History', icon: 'M4.6 12.5a7.5 7.5 0 1 0 2-5.6L4.5 9M4.5 5v4h4M12 8.5v4l2.7 1.6', holds: ['/journal'], beside: '/stats' },
	{ href: '/stats', route: '/(app)/stats', label: 'Stats', icon: 'M4.5 13h3.6v6.5H4.5zM10.2 4.5h3.6v15h-3.6zM15.9 9.5h3.6v10h-3.6z' },
	{
		href: '/settings',
		route: '/(app)/settings',
		label: 'Settings',
		icon: 'M4 7.5h8.5M17.5 7.5H20M15 5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M4 16.5h2.5M11.5 16.5H20M9 14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
		phone: { label: 'More', icon: 'M5.5 12h.01M12 12h.01M18.5 12h.01', stroke: 3, holds: ['/identities', '/gallery'] }
	}
];

const besides = (href: string) => TAB_PAGES.filter((p) => p.beside === href);

/** The bar's tabs, for a phone or a wider screen. */
export const tabsFor = (phone: boolean): Tab[] =>
	phone
		? TAB_PAGES.filter((p) => !p.beside).map((p) => ({ ...p, ...p.phone, holds: [...(p.holds ?? []), ...(p.phone?.holds ?? []), ...besides(p.href).flatMap((b) => [b.href, ...(b.holds ?? [])])] }))
		: TAB_PAGES;

/** Whether a tab is the one lit at an address: its own page and what is under it, and the pages it holds. Nothing is under Today. */
export const lit = (tab: Tab, path: string) => (tab.href === '/' ? path === '/' : path.startsWith(tab.href)) || (tab.holds ?? []).some((h) => path.startsWith(h));

/** The pages that share a tab on a phone with the one at `href`, itself among them and the tab's own first; none when it has a tab alone. */
export function pairAt(href: string): Tab[] {
	const own = TAB_PAGES.find((p) => p.href === href);
	const first = TAB_PAGES.find((p) => p.href === (own?.beside ?? href));
	const rest = first ? besides(first.href) : [];
	return first && rest.length ? [first, ...rest] : [];
}
