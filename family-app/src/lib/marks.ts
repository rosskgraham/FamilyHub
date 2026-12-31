// Marks: what a result is, as typed in and as shown (AB#216). Small functions with no screen and no backend in them,
// so each is easy to read and to test (marks.test.ts).
//
// The backend keeps a mark as one number: seconds for a time, metres for a distance (backend/README.md, Running).
// People write a time as 4:39.80 and a distance as 1.61, so these turn one into the other and back.
//
// Marks are written to the hundredth, so the sums here are done in whole hundredths ("centiseconds"): 4:39.80 is
// 27980. Computers store 279.8 as a long binary fraction that's very slightly wrong, and whole numbers are always
// exact.

/** A time (seconds, lower is better) or a distance (metres, higher is better): the backend's word for it. */
export type Kind = 'time' | 'distance';

const MINUTE = 6_000;
const HOUR = 360_000;

/** Whole hundredths of a second or metre, from a mark. */
export function hundredths(mark: number): number {
	return Math.round(mark * 100);
}

/** Digits, then up to two after a point: 12, 12.5, 12.51. Returns hundredths, or null. */
function decimal(text: string): number | null {
	const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
	if (!match) return null;
	return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** A whole number of minutes or hours, as typed. */
function whole(text: string): number | null {
	return /^\d+$/.test(text) ? Number(text) : null;
}

/** Seconds as typed after a colon: two digits, under 60, with hundredths if wanted: 09, 39.80. */
function secondsAfterColon(text: string): number | null {
	if (!/^\d{2}(\.|$)/.test(text)) return null;
	const cs = decimal(text);
	return cs !== null && cs < MINUTE ? cs : null;
}

/** A time typed as 12.51, 4:39.80, 18:52 or 1:02:03, in hundredths. */
function parseTime(text: string): number | null {
	const parts = text.split(':');
	if (parts.length === 1) return decimal(text);
	if (parts.length > 3) return null;
	const seconds = secondsAfterColon(parts.at(-1)!);
	const minutes = whole(parts.at(-2)!);
	const hours = parts.length === 3 ? whole(parts[0]!) : 0;
	if (seconds === null || minutes === null || hours === null) return null;
	// With hours, the minutes are two digits under 60 as well: 1:02:03.
	if (parts.length === 3 && !(parts[1]!.length === 2 && minutes < 60)) return null;
	return hours * HOUR + minutes * MINUTE + seconds;
}

/**
 * What was typed, as the backend keeps it (seconds for a time, metres for a distance), or null if it isn't a mark
 * that makes sense: letters, minus signs, seconds of 60 or more, more than two decimal places, or nothing at all.
 * A distance may end in m, as it's shown.
 */
export function parseMark(typed: string, kind: Kind): number | null {
	const text = typed.trim();
	const cs = kind === 'time' ? parseTime(text) : decimal(text.replace(/m$/, ''));
	return cs !== null && cs > 0 ? cs / 100 : null;
}

const two = (n: number) => String(n).padStart(2, '0');

/** Hundredths of a second as 12.51, 4:39.80, 18:52 or 1:02:03. Hundredths show only when there are some, over a minute. */
function clock(cs: number): string {
	const hours = Math.floor(cs / HOUR);
	const minutes = Math.floor((cs % HOUR) / MINUTE);
	const seconds = cs % MINUTE;
	if (cs < MINUTE) return (seconds / 100).toFixed(2);
	// After a minute the seconds are always two digits: 4:09.50, 18:52.
	const secondsText = seconds % 100 === 0 ? two(seconds / 100) : (seconds / 100).toFixed(2).padStart(5, '0');
	return hours ? `${hours}:${two(minutes)}:${secondsText}` : `${minutes}:${secondsText}`;
}

/** A mark as it's written on the results: 4:39.80, 18:52, 12.51 for a time; 1.61m for a distance. */
export function formatMark(mark: number, kind: Kind): string {
	return kind === 'time' ? clock(hundredths(mark)) : `${(hundredths(mark) / 100).toFixed(2)}m`;
}

/** How much better one mark is than another: 1.47s, 1:15 for a long gap, or 0.03m. */
export function formatMargin(by: number, kind: Kind): string {
	const cs = hundredths(by);
	if (kind === 'distance') return `${(cs / 100).toFixed(2)}m`;
	return cs < MINUTE ? `${(cs / 100).toFixed(2)}s` : clock(cs);
}
