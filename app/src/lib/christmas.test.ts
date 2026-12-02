import { describe, expect, it } from 'vitest';
import { christmasCountdown, countdownName, headerCountdown } from './christmas.ts';
import { dayKey } from './time.ts';

// The countdown follows the Hub's UK day, so these move the clock and go through dayKey as the header does.
const at = (iso: string) => christmasCountdown(dayKey(new Date(iso)));

describe('christmasCountdown', () => {
	it.each([2026, 2027, 2028])('counts the days from 1 to 24 December in %i', (year) => {
		expect(at(`${year}-12-01T12:00:00Z`)).toEqual({ kind: 'days', days: 24 });
		expect(at(`${year}-12-10T12:00:00Z`)).toEqual({ kind: 'days', days: 15 });
		expect(at(`${year}-12-24T12:00:00Z`)).toEqual({ kind: 'days', days: 1 });
	});

	it.each([2026, 2027, 2028])('is Christmas Day on 25 December in %i', (year) => {
		expect(at(`${year}-12-25T12:00:00Z`)).toEqual({ kind: 'today' });
	});

	it.each([2026, 2027, 2028])('is gone from 26 December to 30 November in %i', (year) => {
		for (const day of ['12-26', '12-31', '11-30', '10-28', '07-15', '01-01'])
			expect(at(`${year}-${day}T12:00:00Z`)).toBeNull();
	});

	it('changes at midnight UK time', () => {
		expect(at('2026-11-30T23:59:00Z')).toBeNull();
		expect(at('2026-12-01T00:00:00Z')).toEqual({ kind: 'days', days: 24 });
		expect(at('2026-12-24T23:59:00Z')).toEqual({ kind: 'days', days: 1 });
		expect(at('2026-12-25T00:00:00Z')).toEqual({ kind: 'today' });
		expect(at('2026-12-25T23:59:00Z')).toEqual({ kind: 'today' });
		expect(at('2026-12-26T00:00:00Z')).toBeNull();
	});

	it('is gone across the year boundary', () => {
		expect(at('2026-12-31T23:59:00Z')).toBeNull();
		expect(at('2027-01-01T00:00:00Z')).toBeNull();
	});
});

describe('headerCountdown', () => {
	it('steps aside while a timer runs or rings, and comes back when none does', () => {
		expect(headerCountdown('2026-12-09', { left: '10:00' })).toBeNull();
		expect(headerCountdown('2026-12-09', undefined)).toEqual({ kind: 'days', days: 16 });
		expect(headerCountdown('2026-12-25', null)).toEqual({ kind: 'today' });
	});
});

describe('countdownName', () => {
	it('reads for a screen reader', () => {
		expect(countdownName({ kind: 'days', days: 15 })).toBe('15 days to Christmas');
		expect(countdownName({ kind: 'days', days: 1 })).toBe('1 day to Christmas');
		expect(countdownName({ kind: 'today' })).toBe('Christmas Day');
	});
});
