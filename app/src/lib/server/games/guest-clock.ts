import type { ClockGame } from '#lib/clock-game.ts';
import { pickPracticeDay } from '#lib/guest-game.ts';
import type { DayKey } from '#lib/time.ts';
import { targetTimeFor } from './clock.ts';

/**
 * A guest's practice at Stop the clock (AB#132): an earlier day's target time, picked at random. The tries live only on
 * the page, and nothing here can reach the Hub's database. Null before there's an earlier day.
 */
export function guestClockGame(today: DayKey, next: () => number): ClockGame | null {
	const day = pickPracticeDay(today, next);
	return day ? { day, target: targetTimeFor(day), tries: [], cards: [] } : null;
}
