import { TARGET_TIME_MAX, TARGET_TIME_MIN } from '#lib/clock-game.ts';
import type { DayKey } from '#lib/time.ts';
import { daysBetween, random } from './random.ts';

// Stop the clock's target time (AB#132): the same for everyone, worked out from the date, as the other games' are.

/** The day the times start from. Changing it changes every day's time. */
const FIRST_DAY = '2026-01-01';
/** The times' seed. Changing it changes every day's time. */
const SEED = 0x5eed_0132;
const COUNT = TARGET_TIME_MAX - TARGET_TIME_MIN + 1;

const next = random(SEED);
/** Each day's time from the first day, worked out as far as it's been asked for. */
const times: number[] = [TARGET_TIME_MIN + Math.floor(next() * COUNT)];

/** A day's target time in whole seconds, from 5 to 10, and never the same as the day before's. */
export function targetTimeFor(day: DayKey): number {
	// Days before the first aren't played; counting back the same way keeps them in the range too.
	const index = Math.abs(daysBetween(FIRST_DAY, day));
	while (times.length <= index) {
		// From 1 to one less than the count of times further on, round the range, so it's never the same again.
		const further = 1 + Math.floor(next() * (COUNT - 1));
		times.push(TARGET_TIME_MIN + ((times.at(-1)! - TARGET_TIME_MIN + further) % COUNT));
	}
	return times[index]!;
}
