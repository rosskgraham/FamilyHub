import { describe, expect, it } from 'vitest';
import { describeRepeat, nextDue, parseRepeat } from './repeats.ts';

// The family app's own tests for these (family-app/src/lib/repeats.test.ts), so the wall and the phones say a repeat
// the same way and agree on where it goes next.
describe('a repeat in words (board A)', () => {
	it.each([
		['FREQ=DAILY', '2026-11-27', 'Every day'],
		['FREQ=WEEKLY;BYDAY=FR', '2026-11-27', 'Every week on Friday'],
		['FREQ=WEEKLY;BYDAY=MO,TH', '2026-11-30', 'Every week on Monday and Thursday'],
		['FREQ=WEEKLY;BYDAY=MO,WE,FR', '2026-11-30', 'Every week on Monday, Wednesday and Friday'],
		['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2026-11-30', 'Every 2 weeks on Monday'],
		['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', '2026-11-30', 'Every 2 weeks on Monday and Thursday'],
		['FREQ=MONTHLY;BYMONTHDAY=26', '2026-11-26', 'Every month on the 26th'],
		['FREQ=MONTHLY;BYDAY=1MO', '2026-12-07', 'Every month on the first Monday'],
		['FREQ=MONTHLY;BYDAY=-1FR', '2026-11-27', 'Every month on the last Friday'],
		['FREQ=YEARLY', '2026-12-07', 'Every year on 7 December'],
		['FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=1', '2026-12-07', 'Every year on 1 March']
	])('%s is "%s"', (repeat, due, words) => {
		expect(describeRepeat(repeat, due)).toBe(words);
	});

	it('says only that it repeats, for a rule it does not know', () => {
		expect(describeRepeat('FREQ=HOURLY', '2026-11-27')).toBe('Repeats');
		expect(parseRepeat('FREQ=HOURLY')).toBeNull();
	});
});

describe('the next date, as the backend works it out (AB#119)', () => {
	it('moves a weekly To-do due Monday to the next Monday', () => {
		expect(nextDue('FREQ=WEEKLY;BYDAY=MO', '2026-11-30', '2026-11-30')).toBe('2026-12-07');
	});

	it("never moves to a past date: a daily one missed for days goes to today, or tomorrow if today's was ticked", () => {
		expect(nextDue('FREQ=DAILY', '2026-11-24', '2026-11-27')).toBe('2026-11-27');
		expect(nextDue('FREQ=DAILY', '2026-11-27', '2026-11-27')).toBe('2026-11-28');
	});

	it('keeps an every-2-weeks To-do on its own weeks', () => {
		expect(nextDue('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2026-11-30', '2026-11-30')).toBe('2026-12-14');
		expect(nextDue('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2026-11-16', '2026-11-30')).toBe('2026-11-30');
		// On chosen days: Thursday of the same week, then Monday two weeks on.
		expect(nextDue('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', '2026-11-30', '2026-11-30')).toBe('2026-12-03');
		expect(nextDue('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', '2026-12-03', '2026-12-03')).toBe('2026-12-14');
	});

	it('finds the first and last weekdays of the month across the year end', () => {
		expect(nextDue('FREQ=MONTHLY;BYDAY=1MO', '2026-12-07', '2026-12-07')).toBe('2027-01-04');
		expect(nextDue('FREQ=MONTHLY;BYDAY=-1FR', '2026-12-25', '2026-12-25')).toBe('2027-01-29');
	});

	it('keeps to chosen days of the week', () => {
		expect(nextDue('FREQ=WEEKLY;BYDAY=MO,TH', '2026-11-30', '2026-11-30')).toBe('2026-12-03');
		expect(nextDue('FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-03', '2026-12-03')).toBe('2026-12-07');
	});

	it('moves a yearly one on a year, and a monthly one by its date', () => {
		expect(nextDue('FREQ=YEARLY', '2026-12-07', '2026-12-07')).toBe('2027-12-07');
		expect(nextDue('FREQ=MONTHLY;BYMONTHDAY=26', '2026-11-26', '2026-11-27')).toBe('2026-12-26');
		// A month without the date is skipped, as RFC 5545 and the backend have it.
		expect(nextDue('FREQ=MONTHLY;BYMONTHDAY=31', '2026-12-31', '2026-12-31')).toBe('2027-01-31');
		expect(nextDue('FREQ=MONTHLY;BYMONTHDAY=31', '2027-01-31', '2027-01-31')).toBe('2027-03-31');
	});
});
