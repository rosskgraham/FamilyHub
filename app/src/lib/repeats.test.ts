import { describe, expect, it } from 'vitest';
import {
	describeRepeat,
	everyOf,
	everyRepeat,
	everyUnits,
	everyWords,
	quickPicks,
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
		['every 53 weeks', 'FREQ=WEEKLY;INTERVAL=53;BYDAY=MO'],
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

describe('every N days, weeks or months (AB#171)', () => {
	it.each([
		['FREQ=DAILY;INTERVAL=60', '2026-12-07', 'Every 60 days'],
		['FREQ=DAILY;INTERVAL=2', '2026-12-07', 'Every 2 days'],
		['FREQ=WEEKLY;INTERVAL=3;BYDAY=MO', '2026-12-07', 'Every 3 weeks on Monday'],
		['FREQ=WEEKLY;INTERVAL=6;BYDAY=MO,TH', '2026-12-07', 'Every 6 weeks on Monday and Thursday'],
		['FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7', '2026-12-07', 'Every 2 months on the 7th'],
		['FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=28', '2026-12-28', 'Every 12 months on the 28th']
	])('%s is "%s"', (repeat, due, words) => {
		expect(describeRepeat(repeat, due)).toBe(words);
	});

	it('reads only the numbers and days the backend takes: 2 to 365 days, 52 weeks, 12 months to the 28th', () => {
		for (const repeat of [
			'FREQ=DAILY;INTERVAL=366',
			'FREQ=WEEKLY;INTERVAL=53;BYDAY=MO',
			'FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=7',
			'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=29',
			'FREQ=MONTHLY;INTERVAL=2;BYDAY=1MO',
			'FREQ=YEARLY;INTERVAL=2'
		]) {
			expect(parseRepeat(repeat), repeat).toBeNull();
		}
	});

	it('counts from the due date, so one ticked late goes to the next date in its series', () => {
		expect(nextDue('FREQ=DAILY;INTERVAL=60', '2026-12-07', '2026-12-07')).toBe('2027-02-05');
		expect(nextDue('FREQ=DAILY;INTERVAL=60', '2027-02-05', '2027-02-10')).toBe('2027-04-06');
		expect(nextDue('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO', '2026-12-07', '2026-12-07')).toBe('2026-12-28');
		expect(nextDue('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO', '2026-12-28', '2026-12-28')).toBe('2027-01-18');
		expect(nextDue('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7', '2026-12-07', '2026-12-07')).toBe('2027-02-07');
		expect(nextDue('FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=28', '2026-11-28', '2026-11-28')).toBe('2027-02-28');
	});

	it('moves with its date: weeks to the new weekday, months to the new day, days as they are', () => {
		expect(repeatFor('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO', '2026-12-10')).toBe('FREQ=WEEKLY;INTERVAL=3;BYDAY=TH');
		expect(repeatFor('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7', '2026-12-10')).toBe(
			'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=10'
		);
		expect(repeatFor('FREQ=DAILY;INTERVAL=60', '2026-12-10')).toBe('FREQ=DAILY;INTERVAL=60');
	});

	it('stops repeating every N months when its date moves past the 28th', () => {
		expect(repeatFor('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7', '2026-12-30')).toBeNull();
	});

	it('makes the rule from a number and a unit, worded from the date', () => {
		expect(everyRepeat({ n: 60, unit: 'days' }, '2026-12-07')).toBe('FREQ=DAILY;INTERVAL=60');
		expect(everyRepeat({ n: 3, unit: 'weeks' }, '2026-12-07')).toBe('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO');
		expect(everyRepeat({ n: 2, unit: 'months' }, '2026-12-07')).toBe('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7');
		// A number a preset covers is that preset.
		expect(everyRepeat({ n: 2, unit: 'weeks' }, '2026-12-07')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO');
	});

	it('keeps the number between 2 and the most for its unit', () => {
		expect(everyRepeat({ n: 1, unit: 'days' }, '2026-12-07')).toBe('FREQ=DAILY;INTERVAL=2');
		expect(everyRepeat({ n: 400, unit: 'days' }, '2026-12-07')).toBe('FREQ=DAILY;INTERVAL=365');
		expect(everyRepeat({ n: 60, unit: 'weeks' }, '2026-12-07')).toBe('FREQ=WEEKLY;INTERVAL=52;BYDAY=MO');
		expect(everyRepeat({ n: 60, unit: 'months' }, '2026-12-07')).toBe('FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=7');
	});

	it('offers months only for a date up to the 28th, and quick picks that fit the date', () => {
		expect(everyUnits('2026-12-28')).toEqual(['days', 'weeks', 'months']);
		expect(everyUnits('2026-12-29')).toEqual(['days', 'weeks']);
		expect(quickPicks('2026-12-07').map((every) => everyWords(every))).toEqual([
			'28 days',
			'30 days',
			'56 days',
			'60 days',
			'90 days',
			'3 months'
		]);
		expect(quickPicks('2026-12-30').map((every) => everyWords(every))).toEqual([
			'28 days',
			'30 days',
			'56 days',
			'60 days',
			'90 days'
		]);
	});

	it('reads the number and unit back from a rule, and none from a preset', () => {
		expect(everyOf('FREQ=DAILY;INTERVAL=60')).toEqual({ n: 60, unit: 'days' });
		expect(everyOf('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO')).toEqual({ n: 3, unit: 'weeks' });
		expect(everyOf('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7')).toEqual({ n: 2, unit: 'months' });
		expect(everyOf('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')).toBeNull();
		expect(everyOf('FREQ=DAILY')).toBeNull();
		expect(everyOf(null)).toBeNull();
	});
});

describe('the repeats the Hub can queue (AB#171)', () => {
	it('takes every N days, weeks and months in the spelling the backend keeps', () => {
		expect(isPresetRepeat('FREQ=DAILY;INTERVAL=60')).toBe(true);
		expect(isPresetRepeat('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO')).toBe(true);
		expect(isPresetRepeat('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7')).toBe(true);
		expect(isPresetRepeat('FREQ=DAILY;INTERVAL=1')).toBe(false);
		expect(isPresetRepeat('INTERVAL=60;FREQ=DAILY')).toBe(false);
		expect(isPresetRepeat('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=30')).toBe(false);
	});
});
