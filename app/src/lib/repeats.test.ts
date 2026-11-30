import { describe, expect, it } from 'vitest';
import {
	describeRepeat,
	isPresetRepeat,
	nextDue,
	parseRepeat,
	presets,
	repeatFor,
	weeklyDays,
	withDays
} from './repeats.ts';

// The family app's own tests for these (family-app/src/lib/repeats.test.ts), so the wall and the phones say a repeat
// the same way and agree on where it goes next.
describe('the repeat presets, worded from the date (board C)', () => {
	it('offers each preset for Mon 7 Dec, with the first Monday', () => {
		expect(presets('2026-12-07').map((preset) => [preset.label, preset.repeat])).toEqual([
			['Doesn’t repeat', null],
			['Every day', 'FREQ=DAILY'],
			['Every week on Monday', 'FREQ=WEEKLY;BYDAY=MO'],
			['Every 2 weeks on Monday', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'],
			['Every month on the 7th', 'FREQ=MONTHLY;BYMONTHDAY=7'],
			['Every month on the first Monday', 'FREQ=MONTHLY;BYDAY=1MO'],
			['Every year on 7 December', 'FREQ=YEARLY']
		]);
	});

	it('offers the last weekday as well when the date is in the last week of its month', () => {
		const labels = presets('2026-12-28').map((preset) => preset.label);

		expect(labels).toContain('Every month on the fourth Monday');
		expect(labels).toContain('Every month on the last Monday');
		expect(presets('2026-12-31').map((preset) => preset.label)).toContain('Every month on the last Thursday');
		expect(presets('2026-12-31').map((preset) => preset.label)).not.toContain('Every month on the fifth Thursday');
	});

	it('words the day of the month with its ending', () => {
		const monthly = (due: string) => presets(due).find((preset) => preset.repeat?.includes('BYMONTHDAY'))!.label;

		expect(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-11', '2026-12-22', '2026-12-31'].map(monthly)).toEqual([
			'Every month on the 1st',
			'Every month on the 2nd',
			'Every month on the 3rd',
			'Every month on the 11th',
			'Every month on the 22nd',
			'Every month on the 31st'
		]);
	});

	it('offers the presets for a date in a middle week of its month', () => {
		// Thu 17 Dec is the third Thursday, and not in the month's last week.
		expect(presets('2026-12-17').map((preset) => preset.label)).toEqual([
			'Doesn’t repeat',
			'Every day',
			'Every week on Thursday',
			'Every 2 weeks on Thursday',
			'Every month on the 17th',
			'Every month on the third Thursday',
			'Every year on 17 December'
		]);
	});

	it('reads the days of a weekly repeat, and none for another repeat', () => {
		expect(weeklyDays('FREQ=WEEKLY;BYDAY=MO,TH')).toEqual(['MO', 'TH']);
		expect(weeklyDays('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')).toBeNull();
		expect(weeklyDays(null)).toBeNull();
	});

	it('changes the days of a weekly repeat, in week order, keeping at least one', () => {
		expect(withDays('FREQ=WEEKLY;BYDAY=MO', ['TH', 'MO'])).toBe('FREQ=WEEKLY;BYDAY=MO,TH');
		expect(withDays('FREQ=WEEKLY;BYDAY=MO', [])).toBe('FREQ=WEEKLY;BYDAY=MO');
	});
});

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

describe('a repeat when its date changes (AB#120 review)', () => {
	it("moves a weekly or every-2-weeks repeat on one day to the new date's weekday", () => {
		// Fri 27 Nov to Tue 1 Dec.
		expect(repeatFor('FREQ=WEEKLY;BYDAY=FR', '2026-12-01')).toBe('FREQ=WEEKLY;BYDAY=TU');
		expect(repeatFor('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', '2026-12-01')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU');
	});

	it("adds the new date's day to a repeat on several days, keeping the others", () => {
		expect(repeatFor('FREQ=WEEKLY;BYDAY=MO,FR', '2026-12-01')).toBe('FREQ=WEEKLY;BYDAY=MO,TU,FR');
		expect(repeatFor('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', '2026-12-01')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,TH');
	});

	it("moves a monthly repeat on a date to the new date's day of the month", () => {
		expect(repeatFor('FREQ=MONTHLY;BYMONTHDAY=7', '2026-12-10')).toBe('FREQ=MONTHLY;BYMONTHDAY=10');
	});

	it("moves a monthly repeat on a weekday to the new date's weekday and place in the month", () => {
		// Thu 17 Dec is the third Thursday; Thu 31 Dec the last; Mon 28 Dec the fourth Monday.
		expect(repeatFor('FREQ=MONTHLY;BYDAY=1MO', '2026-12-17')).toBe('FREQ=MONTHLY;BYDAY=3TH');
		expect(repeatFor('FREQ=MONTHLY;BYDAY=1MO', '2026-12-31')).toBe('FREQ=MONTHLY;BYDAY=-1TH');
		expect(repeatFor('FREQ=MONTHLY;BYDAY=1MO', '2026-12-28')).toBe('FREQ=MONTHLY;BYDAY=4MO');
		// A last-weekday repeat stays the last when the new date is in its month's last week.
		expect(repeatFor('FREQ=MONTHLY;BYDAY=-1FR', '2026-12-28')).toBe('FREQ=MONTHLY;BYDAY=-1MO');
	});

	it("leaves a weekly repeat already on the new date's day, and other repeats, as they are", () => {
		expect(repeatFor('FREQ=WEEKLY;BYDAY=MO,TU', '2026-12-01')).toBe('FREQ=WEEKLY;BYDAY=MO,TU');
		expect(repeatFor('FREQ=DAILY', '2026-12-01')).toBe('FREQ=DAILY');
		expect(repeatFor('FREQ=MONTHLY;BYMONTHDAY=1', '2026-12-01')).toBe('FREQ=MONTHLY;BYMONTHDAY=1');
		expect(repeatFor('FREQ=YEARLY', '2026-12-01')).toBe('FREQ=YEARLY');
	});
});

describe('a repeat the backend takes, in its spelling (AB#122)', () => {
	it.each([
		'FREQ=DAILY',
		'FREQ=WEEKLY;BYDAY=MO',
		'FREQ=WEEKLY;BYDAY=MO,TH',
		'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
		'FREQ=MONTHLY;BYMONTHDAY=7',
		'FREQ=MONTHLY;BYDAY=1MO',
		'FREQ=MONTHLY;BYDAY=-1FR',
		'FREQ=YEARLY'
	])('takes %s', (repeat) => {
		expect(isPresetRepeat(repeat)).toBe(true);
	});

	it.each([
		['not a repeat', 'every week'],
		['an hourly one', 'FREQ=HOURLY'],
		['every 3 weeks', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO'],
		['days out of week order', 'FREQ=WEEKLY;BYDAY=TH,MO'],
		['a day twice', 'FREQ=WEEKLY;BYDAY=MO,MO'],
		['lower case', 'freq=daily'],
		['a yearly one on another date', 'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=1'],
		['a fifth weekday', 'FREQ=MONTHLY;BYDAY=5MO'],
		['a leading zero', 'FREQ=MONTHLY;BYMONTHDAY=07'],
		['an RRULE: prefix', 'RRULE:FREQ=DAILY']
	])('turns down %s', (_, repeat) => {
		expect(isPresetRepeat(repeat)).toBe(false);
	});
});
