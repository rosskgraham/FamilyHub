// After about two minutes untouched, the Hub goes back to the Today view.
import { SLIDESHOW_PATH } from './photos.ts';

export const IDLE_MS = 2 * 60_000;

/**
 * Whether to go back to the Today view. Never partway through signing in to Google, and never from a slideshow until
 * Sleep starts, which ends it (AB#146).
 */
export function returnsToToday(path: string, now: Date, lastTouch: Date, asleep = false): boolean {
	if (path === '/' || path.startsWith('/auth')) return false;
	if (path === SLIDESHOW_PATH && !asleep) return false;
	return now.getTime() - lastTouch.getTime() >= IDLE_MS;
}

/**
 * Whether to reload for a new release. The screen's browser runs for days, so without this it keeps the code it
 * opened with, and new data reaches old components. It waits until the Hub's been left alone, so a reload never
 * interrupts someone, never reloads partway through signing in, and never while a timer rings (AB#152).
 */
export function reloadsForRelease(
	updated: boolean,
	path: string,
	now: Date,
	lastTouch: Date,
	ringing = false
): boolean {
	if (!updated || ringing || path.startsWith('/auth')) return false;
	return now.getTime() - lastTouch.getTime() >= IDLE_MS;
}
