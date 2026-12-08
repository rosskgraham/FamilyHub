// After about two minutes untouched, the Hub goes back to the Today view.
import { SLIDESHOW_PATH } from './photos.ts';

export const IDLE_MS = 2 * 60_000;

/** The latest of the times that count as someone being there: a touch, or an Alexa conversation heard (AB#164). */
export function latest(...times: (Date | null)[]): Date | null {
	return times.reduce<Date | null>((a, b) => (a && b ? (a > b ? a : b) : (a ?? b)), null);
}

/**
 * Whether to go back to the Today view. Never partway through signing in to Google, and never from a slideshow until
 * Sleep starts, which ends it (AB#146), and never while a photo is pinned full screen (AB#166).
 */
export function returnsToToday(path: string, now: Date, lastTouch: Date, asleep = false, pinned = false): boolean {
	if (path === '/' || path.startsWith('/auth') || pinned) return false;
	if (path === SLIDESHOW_PATH && !asleep) return false;
	return now.getTime() - lastTouch.getTime() >= IDLE_MS;
}

/**
 * Whether to reload for a new release. The screen's browser runs for days, so without this it keeps the code it
 * opened with, and new data reaches old components. It waits until the Hub's been left alone, so a reload never
 * interrupts someone, never reloads partway through signing in, and never while a timer rings (AB#152) or someone adds by voice (AB#164).
 */
export function reloadsForRelease(
	updated: boolean,
	path: string,
	now: Date,
	lastTouch: Date,
	ringing = false,
	talking = false
): boolean {
	if (!updated || ringing || talking || path.startsWith('/auth')) return false;
	return now.getTime() - lastTouch.getTime() >= IDLE_MS;
}
