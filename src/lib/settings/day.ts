/** "3 Dec", and the year too where it is another one. */
export const dayWords = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
