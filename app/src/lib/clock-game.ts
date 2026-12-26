// Stop the clock (AB#132): a hidden clock to stop as close to the day's target time as you can. What the screen and
// the server share. Times are kept in whole hundredths of a second, so nothing is lost to rounding when they're
// compared; the target time is in whole seconds.

import type { DayKey } from './time.ts';

export const MAX_TRIES = 3;
export const TARGET_TIME_MIN = 5;
export const TARGET_TIME_MAX = 10;
/** How long the clock shows at the start of a try, before it hides. */
export const CLOCK_SHOWS_MS = 2000;
/** How long after the target time a try that's never stopped ends by itself. */
export const OVERRUN_SECONDS = 5;

/** One Member's card in Who's playing. */
export interface ClockCard {
	member: string;
	tries: number;
	/** How far their closest try is from the target time, in hundredths. Null before their first. */
	away: number | null;
	/** Whether nobody's closer today, a tie included. */
	leads: boolean;
	/** Days in a row with at least one try. */
	streak: number;
}

/** A game of Stop the clock: a Member's today, or a guest's practice. */
export interface ClockGame {
	day: DayKey;
	/** The target time, in seconds. */
	target: number;
	/** Each try's time in hundredths, oldest first. */
	tries: number[];
	/** Everyone today. None for a guest. */
	cards: ClockCard[];
}

/** The longest a try can last, in hundredths. */
export const longestTry = (target: number) => (target + OVERRUN_SECONDS) * 100;

/** A try's time in hundredths, from how long it ran in milliseconds. */
export function tryTime(ms: number, target: number): number {
	return Math.min(longestTry(target), Math.max(0, Math.round(ms / 10)));
}

/** How far a time is from the target time, in hundredths, early or late. */
export const awayFrom = (time: number, target: number) => Math.abs(time - target * 100);

/** The place of the closest try, the first of them on a tie, or -1 with no tries. */
export function closestTry(tries: readonly number[], target: number): number {
	const away = tries.map((time) => awayFrom(time, target));
	return away.indexOf(Math.min(...away));
}

/** Hundredths as seconds, for example "7.05". */
export const formatHundredths = (time: number) => (time / 100).toFixed(2);

/** How a try did, for example "0.05 late" or "0.59 early". */
export function earlyOrLate(time: number, target: number): string {
	const away = awayFrom(time, target);
	return away === 0 ? 'Exactly right' : `${formatHundredths(away)} ${time < target * 100 ? 'early' : 'late'}`;
}

/** For example "0.08 away". */
export const awayLabel = (away: number) => `${formatHundredths(away)} away`;

/** How a Member's game today is going, in words. */
export function clockStatus({ tries, leads }: Pick<ClockCard, 'tries' | 'leads'>): string {
	if (tries === 0) return 'Not played yet';
	if (tries < MAX_TRIES) return `${tries} of ${MAX_TRIES} tries so far`;
	return leads ? 'Closest so far' : 'Finished today';
}
