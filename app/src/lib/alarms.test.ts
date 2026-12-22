import { describe, expect, it } from 'vitest';
import {
	cleanDays,
	describeDays,
	describeNext,
	isRinging,
	litForAlarm,
	nextRing,
	ringingAlarms,
	stepHour,
	stepMinute,
	hourShown,
	type Alarm
} from './alarms.ts';
import { dayKey } from './time.ts';

const d = (iso: string) => new Date(iso);
// Days: 0 Monday to 6 Sunday. 28 October 2026 is a Wednesday, in GMT: the clocks went back on 25 October.

describe('nextRing', () => {
	it('is later today when the time is still to come, with no days (once)', () => {
		expect(nextRing('09:00', [], d('2026-10-28T08:15:00Z'))).toEqual(d('2026-10-28T09:00:00Z'));
	});
	it('is tomorrow when the time has passed, and when it is exactly now', () => {
		expect(nextRing('08:15', [], d('2026-10-28T08:15:00Z'))).toEqual(d('2026-10-29T08:15:00Z'));
		expect(nextRing('07:00', [], d('2026-10-28T08:15:00Z'))).toEqual(d('2026-10-29T07:00:00Z'));
	});
	it('carries on across midnight, by the UK date', () => {
		// 23:30Z in summer is 00:30 the next UK day, so 00:15 has passed and the next is the day after.
		expect(nextRing('00:15', [], d('2026-07-01T23:30:00Z'))).toEqual(d('2026-07-02T23:15:00Z'));
		// 22:55Z in summer is 23:55 UK, so 23:50 has passed; the next is tomorrow's.
		expect(nextRing('23:50', [], d('2026-07-01T22:55:00Z'))).toEqual(d('2026-07-02T22:50:00Z'));
		expect(nextRing('00:05', [], d('2026-07-01T22:55:00Z'))).toEqual(d('2026-07-01T23:05:00Z'));
	});
	it('waits for a chosen day, and skips the others', () => {
		expect(nextRing('06:45', [5], d('2026-10-28T08:15:00Z'))).toEqual(d('2026-10-31T06:45:00Z'));
		expect(nextRing('07:00', [2], d('2026-10-28T08:15:00Z'))).toEqual(d('2026-11-04T07:00:00Z'));
	});
	it('goes from the end of the week to the start of the next', () => {
		// Sunday 1 November, Monday and Tuesday chosen.
		expect(nextRing('08:15', [0, 1], d('2026-11-01T08:00:00Z'))).toEqual(d('2026-11-02T08:15:00Z'));
		// Sunday only, and it has passed: next Sunday.
		expect(nextRing('08:15', [6], d('2026-11-01T09:00:00Z'))).toEqual(d('2026-11-08T08:15:00Z'));
	});
	it('rings at the same wall-clock time when the clocks go forward (29 March 2026)', () => {
		expect(nextRing('08:15', [], d('2026-03-28T08:30:00Z'))).toEqual(d('2026-03-29T07:15:00Z'));
		expect(nextRing('08:15', [], d('2026-03-29T07:15:00Z'))).toEqual(d('2026-03-30T07:15:00Z'));
	});
	it('rings at the same wall-clock time when the clocks go back (25 October 2026)', () => {
		expect(nextRing('08:15', [], d('2026-10-24T07:30:00Z'))).toEqual(d('2026-10-25T08:15:00Z'));
		expect(nextRing('08:15', [], d('2026-10-25T08:15:00Z'))).toEqual(d('2026-10-26T08:15:00Z'));
	});
	it('rings once, not twice, at a time the clocks repeat', () => {
		const first = nextRing('01:30', [], d('2026-10-24T23:00:00Z'));
		const second = nextRing('01:30', [], first);
		expect(dayKey(first)).toBe('2026-10-25');
		expect(dayKey(second)).toBe('2026-10-26');
	});
	it('rings once, that day, at a time the clocks skip', () => {
		const at = nextRing('01:30', [], d('2026-03-28T23:00:00Z'));
		expect(dayKey(at)).toBe('2026-03-29');
		expect(dayKey(nextRing('01:30', [], at))).toBe('2026-03-30');
	});
	it('keeps to chosen days across a clock change', () => {
		// Saturdays, from Saturday 24 October after the ring, to Saturday 31 October (GMT).
		expect(nextRing('06:45', [5], d('2026-10-24T06:46:00Z'))).toEqual(d('2026-10-31T06:45:00Z'));
	});
});

describe('ringing', () => {
	const alarm = (nextAt: string | null, enabled = true): Alarm => ({
		id: 1,
		time: '08:15',
		days: [],
		name: null,
		enabled,
		nextAt
	});
	it('rings from its time until 30 minutes later', () => {
		const a = alarm('2026-10-28T08:15:00Z');
		expect(isRinging(a, d('2026-10-28T08:14:59Z'))).toBe(false);
		expect(isRinging(a, d('2026-10-28T08:15:00Z'))).toBe(true);
		expect(isRinging(a, d('2026-10-28T08:44:59Z'))).toBe(true);
		expect(isRinging(a, d('2026-10-28T08:45:00Z'))).toBe(false);
	});
	it('a switched-off alarm never rings or lights the screen', () => {
		const a = alarm(null, false);
		expect(isRinging(a, d('2026-10-28T08:15:00Z'))).toBe(false);
		expect(litForAlarm([a], d('2026-10-28T08:15:00Z'))).toBe(false);
	});
	it('lights the screen from a minute before until it clears', () => {
		const a = alarm('2026-10-28T08:15:00Z');
		expect(litForAlarm([a], d('2026-10-28T08:13:59Z'))).toBe(false);
		expect(litForAlarm([a], d('2026-10-28T08:14:00Z'))).toBe(true);
		expect(litForAlarm([a], d('2026-10-28T08:44:59Z'))).toBe(true);
		expect(litForAlarm([a], d('2026-10-28T08:45:00Z'))).toBe(false);
	});
	it('lists the earliest first', () => {
		const a = { ...alarm('2026-10-28T08:15:00Z'), id: 2 };
		const b = { ...alarm('2026-10-28T08:10:00Z'), id: 1 };
		expect(ringingAlarms([a, b], d('2026-10-28T08:20:00Z')).map((x) => x.id)).toEqual([1, 2]);
	});
});

describe('wording and steps', () => {
	it('describes days', () => {
		expect(describeDays([])).toBe('Once');
		expect(describeDays([0, 1, 2, 3, 4])).toBe('Mon–Fri');
		expect(describeDays([5, 6])).toBe('Weekends');
		expect(describeDays([2])).toBe('Wednesdays');
		expect(describeDays([0, 2, 4])).toBe('Mon, Wed, Fri');
		expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
	});
	it('says when it next rings', () => {
		const a = { id: 1, time: '08:15', days: [], name: null, enabled: true };
		const now = d('2026-10-28T08:00:00Z');
		expect(describeNext({ ...a, nextAt: '2026-10-28T09:00:00Z' }, now)).toBe('today');
		expect(describeNext({ ...a, nextAt: '2026-10-29T09:00:00Z' }, now)).toBe('tomorrow');
		expect(describeNext({ ...a, nextAt: '2026-10-31T09:00:00Z' }, now)).toBe('Saturday');
	});
	it('steps the hour by 1, wrapping without touching the minute', () => {
		expect(stepHour('08:20', 1)).toBe('09:20');
		expect(stepHour('23:42', 1)).toBe('00:42');
		expect(stepHour('00:42', -1)).toBe('23:42');
	});
	it('steps the minute by 1, wrapping without touching the hour', () => {
		expect(stepMinute('08:20', 1)).toBe('08:21');
		expect(stepMinute('08:59', 1)).toBe('08:00');
		expect(stepMinute('08:00', -1)).toBe('08:59');
		expect(stepMinute('23:59', 1)).toBe('23:00');
	});
	it('shows the hour as 00 to 23, or 1 to 12 with am or pm', () => {
		expect(hourShown('07:05', '24h')).toEqual({ text: '07', label: 'hour' });
		expect(hourShown('00:05', '12h')).toEqual({ text: '12', label: 'hour am' });
		expect(hourShown('11:05', '12h')).toEqual({ text: '11', label: 'hour am' });
		expect(hourShown('12:05', '12h')).toEqual({ text: '12', label: 'hour pm' });
		expect(hourShown('19:05', '12h')).toEqual({ text: '7', label: 'hour pm' });
	});
	it('cleans days', () => {
		expect(cleanDays([4, 0, 4])).toEqual([0, 4]);
		expect(cleanDays([7])).toBeNull();
		expect(cleanDays('x')).toBeNull();
	});
});
