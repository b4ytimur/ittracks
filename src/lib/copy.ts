// The mark on a page that came from this device's copy (src/service-worker keeps them): an attribute of <html>.
export const COPY = 'data-copy';

// Said with Today where the app opens on it: whose list it is and when days start ("2026-12-26 04:00"). Until that day
// ends the app may open on the copy without waiting for the server (src/service-worker), and reads it anew right after.
export const DAY_HEADER = 'x-ittracks-day';
export const sayDay = (day: string, dayStart: string) => `${day} ${dayStart}`;
