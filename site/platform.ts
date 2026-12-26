// Which download to put first. Phones and tablets get none: there is no app for them to download.
export type Computer = 'Mac' | 'Windows' | 'Linux';
export const COMPUTERS: Computer[] = ['Mac', 'Windows', 'Linux'];

/** The computer a browser says it runs on; null on a phone, a tablet or anything else. An iPad says it is a Mac, but has touch. */
export function computerOf(userAgent: string, touchPoints: number): Computer | null {
	if (/android|iphone|ipad|ipod|mobile|cros/i.test(userAgent)) return null;
	if (/windows/i.test(userAgent)) return 'Windows';
	if (/macintosh|mac os x/i.test(userAgent)) return touchPoints > 1 ? null : 'Mac';
	return /linux/i.test(userAgent) ? 'Linux' : null;
}
