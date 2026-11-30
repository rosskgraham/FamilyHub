import { describe, expect, it } from 'vitest';
import { FIRST_PRACTICE_DAY, isPracticeDay, pickPracticeDay, practiceDayLabel } from './guest-game.ts';

describe('pickPracticeDay', () => {
	it('picks the first day of the games on the lowest random number', () => {
		expect(pickPracticeDay('2026-11-30', () => 0)).toBe(FIRST_PRACTICE_DAY);
		expect(FIRST_PRACTICE_DAY).toBe('2026-01-01');
	});

	it('picks yesterday, never today, on the highest random number', () => {
		expect(pickPracticeDay('2026-11-30', () => 0.999999999)).toBe('2026-11-29');
	});

	it('picks evenly: each of the days has an equal share of the random numbers', () => {
		// 2 January has one practice day, 1 January. 5 January has four.
		expect(pickPracticeDay('2026-01-02', () => 0.5)).toBe('2026-01-01');
		const days = [0, 0.24, 0.26, 0.49, 0.51, 0.74, 0.76, 0.99].map((n) => pickPracticeDay('2026-01-05', () => n));
		expect(days).toEqual([
			'2026-01-01',
			'2026-01-01',
			'2026-01-02',
			'2026-01-02',
			'2026-01-03',
			'2026-01-03',
			'2026-01-04',
			'2026-01-04'
		]);
	});

	it('just after midnight, yesterday is the day that has only just ended', () => {
		// The Household's day has turned over: today is the 1st, so yesterday is the 30th.
		expect(pickPracticeDay('2026-12-01', () => 0.9999)).toBe('2026-11-30');
	});

	it('has no practice day until the games have had a whole day', () => {
		expect(pickPracticeDay('2026-01-01', () => 0)).toBeNull();
		expect(pickPracticeDay('2025-12-31', () => 0)).toBeNull();
	});
});

describe('isPracticeDay', () => {
	const today = '2026-11-30';

	it('accepts the first day and yesterday', () => {
		expect(isPracticeDay('2026-01-01', today)).toBe(true);
		expect(isPracticeDay('2026-11-29', today)).toBe(true);
	});

	it('refuses today, a later day and a day before the games began', () => {
		expect(isPracticeDay('2026-11-30', today)).toBe(false);
		expect(isPracticeDay('2026-12-01', today)).toBe(false);
		expect(isPracticeDay('2027-06-01', today)).toBe(false);
		expect(isPracticeDay('2025-12-31', today)).toBe(false);
	});

	it('refuses anything that isn’t a real day', () => {
		for (const day of ['', 'today', '2026-02-30', '2026-1-5', '2026-11-29T00:00', 5, null, undefined]) {
			expect(isPracticeDay(day, today)).toBe(false);
		}
	});
});

describe('practiceDayLabel', () => {
	it('names the weekday, date and month, leaving the year out of this year', () => {
		expect(practiceDayLabel('2026-11-17', '2026-11-30')).toBe('Tuesday 17 November');
	});

	it('adds the year for another year', () => {
		expect(practiceDayLabel('2026-12-29', '2027-01-03')).toBe('Tuesday 29 December 2026');
	});
});
