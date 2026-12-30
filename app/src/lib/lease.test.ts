import { describe, expect, it } from 'vitest';
import { addYears, leaseMileage, type Lease } from './lease.ts';

// A made-up lease: four years from 1 March 2026, 15,000 miles a year. 1,461 days, so 60,000 miles by 1 March 2030.
const lease: Lease = { start: '2026-03-01', years: 4, milesPerYear: 15_000 };

describe('addYears', () => {
	it('moves the date on, and 29 Feb rolls to 1 Mar', () => {
		expect(addYears('2026-03-01', 4)).toBe('2030-03-01');
		expect(addYears('2028-02-29', 1)).toBe('2029-03-01');
	});
});

describe('leaseMileage pace', () => {
	const at = (day: string, miles: number) => leaseMileage(lease, [], { day, miles }, day)!;

	it('is under pace when behind an even pace, rounded to 10', () => {
		// 28 Oct is 241 days in: 60,000 x 241 / 1,461 = 9,897.
		const result = at('2026-10-28', 7350);
		expect(result.pace).toBeCloseTo(9897.3, 1);
		expect(result.over).toBe(-2550);
	});

	it('is over pace when ahead of it', () => {
		expect(at('2026-10-28', 10_600).over).toBe(700);
	});

	it('shows from the first day, with no pace to be over yet', () => {
		const first = at('2026-03-01', 40);
		expect(first.pace).toBe(0);
		expect(first.over).toBe(40);
		expect(first.heading).toEqual({ kind: 'from', day: '2026-03-15' });
	});

	it('shows on the last day, when the pace is the whole allowance', () => {
		const last = at('2030-03-01', 58_000);
		expect(last.pace).toBe(60_000);
		expect(last.over).toBe(-2000);
	});

	it('is nothing before the lease or after its last day', () => {
		expect(leaseMileage(lease, [], { day: '2026-02-28', miles: 5 }, '2026-02-28')).toBeNull();
		expect(leaseMileage(lease, [], { day: '2030-03-02', miles: 5 }, '2030-03-02')).toBeNull();
	});
});

describe('leaseMileage heading', () => {
	// 30 Dec 2026 is 1,157 days before the lease ends on 1 Mar 2030.
	const latest = { day: '2026-12-30', miles: 7150 };
	const heading = (readings: { day: string; miles: number }[]) =>
		leaseMileage(lease, readings, latest, latest.day)!.heading;
	const projected = (rate: number) => ({ kind: 'projected', miles: Math.round((7150 + rate * 1157) / 100) * 100 });

	it('projects the rate from the reading nearest 60 days back, to the lease’s end, rounded to 100', () => {
		// 60 days back is 31 Oct: 1 Nov is nearest. 2,030 miles in 59 days.
		expect(
			heading([
				{ day: '2026-11-01', miles: 5120 },
				{ day: '2026-12-01', miles: 6230 }
			])
		).toEqual(projected(2030 / 59));
	});

	it('works from the Hub’s own daily readings alone', () => {
		expect(
			heading([
				{ day: '2026-11-10', miles: 6000 },
				{ day: '2026-12-10', miles: 6800 }
			])
		).toEqual(projected(1150 / 50));
	});

	it('lets a later reading win for the same day', () => {
		expect(
			heading([
				{ day: '2026-11-01', miles: 5000 },
				{ day: '2026-11-01', miles: 5120 }
			])
		).toEqual(projected(2030 / 59));
	});

	it('copes with a gap in the days', () => {
		expect(heading([{ day: '2026-12-10', miles: 6900 }])).toEqual(projected(250 / 20));
	});

	it('picks the older of two readings equally near', () => {
		// 31 Oct is one day from 30 Oct and from 1 Nov.
		expect(
			heading([
				{ day: '2026-10-30', miles: 5000 },
				{ day: '2026-11-01', miles: 5120 }
			])
		).toEqual(projected(2150 / 61));
	});

	it('says when it will start when there are fewer than 14 days between', () => {
		expect(heading([{ day: '2026-12-20', miles: 7000 }])).toEqual({ kind: 'from', day: '2027-01-03' });
		expect(heading([])).toEqual({ kind: 'from', day: '2027-01-13' });
	});

	it('starts at exactly 14 days', () => {
		expect(heading([{ day: '2026-12-16', miles: 7000 }]).kind).toBe('projected');
	});
});
