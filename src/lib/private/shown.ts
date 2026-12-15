// Said on every answer drawn with private habits shown, so the service worker keeps no offline copy of it
// (src/service-worker/index.ts) and the page knows to hide them again after ten idle minutes.
export const SHOWN_HEADER = 'x-ittracks-private';
