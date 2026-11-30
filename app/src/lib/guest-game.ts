// A guest's practice game (AB#114): a puzzle from an earlier day, kept nowhere. What the screen and the server share.

import { colours, type Owner } from './household.ts';
import { addDays, formatDayMonth, formatWeekday, type DayKey } from './time.ts';

/** The first day of both games' orders, so the first day a guest can practise. */
export const FIRST_PRACTICE_DAY: DayKey = '2026-01-01';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function daysBetween(from: DayKey, to: DayKey): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * A day for a guest to practise, picked evenly from the first day to yesterday, never today or later. Null before
 * there's a whole day to pick from. `next` gives numbers from 0 up to but not including 1.
 */
export function pickPracticeDay(today: DayKey, next: () => number = Math.random): DayKey | null {
	const count = daysBetween(FIRST_PRACTICE_DAY, today);
	if (count < 1) return null;
	return addDays(FIRST_PRACTICE_DAY, Math.min(count - 1, Math.floor(next() * count)));
}

/** Whether a day is one a guest may practise: a real day from the first day to yesterday, not today or later. */
export function isPracticeDay(day: unknown, today: DayKey): day is DayKey {
	if (typeof day !== 'string' || !DAY.test(day) || addDays(day, 0) !== day) return false;
	return day >= FIRST_PRACTICE_DAY && day < today;
}

/** For example "Tuesday 17 November", with the year only when it isn't this year's. */
export function practiceDayLabel(day: DayKey, today: DayKey): string {
	const label = `${formatWeekday(day, 'long')} ${formatDayMonth(day)}`;
	return day.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${day.slice(0, 4)}`;
}

/** Who a guest is on the screen: no Member's colour, a grey badge (AB#114). */
export const guestOwner: Owner = { id: 'guest', name: 'Guest', initial: 'G', ...colours.slate };
