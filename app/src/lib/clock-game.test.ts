import { describe, expect, it } from 'vitest';
import { awayLabel, clockStatus, closestTry, earlyOrLate, formatHundredths, tryTime } from './clock-game.ts';

describe('a try’s time', () => {
	it('is kept to the nearest hundredth of a second', () => {
		expect(tryTime(7051.4, 7)).toBe(705);
		expect(tryTime(7055.2, 7)).toBe(706);
		expect(formatHundredths(705)).toBe('7.05');
		expect(formatHundredths(1000)).toBe('10.00');
	});

	it('is never longer than 5 seconds past the target time', () => {
		expect(tryTime(12_000, 7)).toBe(1200);
		expect(tryTime(12_300, 7)).toBe(1200);
	});

	it('says how early or late it was', () => {
		expect(earlyOrLate(705, 7)).toBe('0.05 late');
		expect(earlyOrLate(641, 7)).toBe('0.59 early');
		expect(earlyOrLate(1200, 7)).toBe('5.00 late');
		expect(earlyOrLate(700, 7)).toBe('Exactly right');
	});
});

describe('closestTry', () => {
	it('finds the closest, early or late, the first of them on a tie', () => {
		expect(closestTry([641, 722, 705], 7)).toBe(2);
		expect(closestTry([695, 705], 7)).toBe(0);
		expect(closestTry([], 7)).toBe(-1);
	});
});

describe('clockStatus', () => {
	it('says how a Member’s game is going', () => {
		expect(clockStatus({ tries: 0, leads: false })).toBe('Not played yet');
		expect(clockStatus({ tries: 1, leads: true })).toBe('1 of 3 tries so far');
		expect(clockStatus({ tries: 3, leads: false })).toBe('Finished today');
		expect(clockStatus({ tries: 3, leads: true })).toBe('Closest so far');
		expect(awayLabel(8)).toBe('0.08 away');
	});
});
