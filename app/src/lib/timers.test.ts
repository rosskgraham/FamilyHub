import { describe, expect, it } from 'vitest';
import {
	MAX_MINUTES,
	MAX_NAME,
	MAX_TIMERS,
	PRESETS,
	cleanName,
	formatLeft,
	headerTimer,
	isMinutes,
	stepMinutes,
	timerLabel,
	timeLeft,
	type Timer
} from './timers.ts';

const at = (iso: string) => new Date(iso);
const timer = (over: Partial<Timer> = {}): Timer => ({
	id: 1,
	minutes: 10,
	name: null,
	endsAt: '2026-10-28T08:25:00.000Z',
	...over
});

describe('the length steps', () => {
	it('goes up a minute to 10, then by 5, to 180', () => {
		expect(stepMinutes(1, 1)).toBe(2);
		expect(stepMinutes(9, 1)).toBe(10);
		expect(stepMinutes(10, 1)).toBe(15);
		expect(stepMinutes(12, 1)).toBe(15);
		expect(stepMinutes(175, 1)).toBe(180);
		expect(stepMinutes(180, 1)).toBe(180);
	});

	it('goes down the same way, to 1', () => {
		expect(stepMinutes(15, -1)).toBe(10);
		expect(stepMinutes(13, -1)).toBe(10);
		expect(stepMinutes(10, -1)).toBe(9);
		expect(stepMinutes(2, -1)).toBe(1);
		expect(stepMinutes(1, -1)).toBe(1);
	});

	it('has the presets the card lists, all valid', () => {
		expect(PRESETS).toEqual([1, 2, 3, 5, 10, 15, 20, 30]);
		expect(PRESETS.every(isMinutes)).toBe(true);
		expect(MAX_TIMERS).toBe(4);
		expect(MAX_MINUTES).toBe(180);
	});

	it('accepts whole minutes from 1 to 180 only', () => {
		for (const bad of [0, 181, 2.5, -1, '10', null, undefined, NaN]) expect(isMinutes(bad)).toBe(false);
		expect(isMinutes(1)).toBe(true);
		expect(isMinutes(180)).toBe(true);
	});
});

describe('names and labels', () => {
	it('trims a name, and treats an empty one as no name', () => {
		expect(cleanName('  Pasta ')).toBe('Pasta');
		expect(cleanName('   ')).toBeNull();
		expect(cleanName(undefined)).toBeNull();
		expect(cleanName(5)).toBeNull();
	});

	it('keeps a name to 20 characters', () => {
		expect(cleanName('x'.repeat(MAX_NAME))).toBe('x'.repeat(20));
		expect(cleanName('x'.repeat(21))).toBeNull();
	});

	it('shows no name as "N min timer"', () => {
		expect(timerLabel(timer({ minutes: 10 }))).toBe('10 min timer');
		expect(timerLabel(timer({ minutes: 1 }))).toBe('1 min timer');
		expect(timerLabel(timer({ name: 'Pasta' }))).toBe('Pasta');
	});
});

describe('time left', () => {
	it('counts from the end time, in whole seconds rounded up', () => {
		expect(timeLeft(timer(), at('2026-10-28T08:15:00Z'))).toBe(600);
		expect(timeLeft(timer(), at('2026-10-28T08:24:59.500Z'))).toBe(1);
		expect(timeLeft(timer(), at('2026-10-28T08:25:00Z'))).toBe(0);
		expect(timeLeft(timer(), at('2026-10-28T09:00:00Z'))).toBe(0);
	});

	it('shows m:ss under an hour and h:mm:ss over', () => {
		expect(formatLeft(462)).toBe('7:42');
		expect(formatLeft(9)).toBe('0:09');
		expect(formatLeft(3599)).toBe('59:59');
		expect(formatLeft(3600)).toBe('1:00:00');
		expect(formatLeft(7325)).toBe('2:02:05');
		expect(formatLeft(0)).toBe('0:00');
	});
});

describe('the header’s timer', () => {
	const now = at('2026-10-28T08:15:00Z');

	it('is nothing with no timers', () => {
		expect(headerTimer([], now)).toBeNull();
	});

	it('is the soonest, with the others counted', () => {
		const shown = headerTimer(
			[
				timer({ id: 1, name: 'Oven', endsAt: '2026-10-28T08:39:00Z' }),
				timer({ id: 2, name: 'Pasta', endsAt: '2026-10-28T08:23:00Z' }),
				timer({ id: 3, endsAt: '2026-10-28T08:45:00Z' })
			],
			now
		);
		expect(shown).toEqual({ left: '8:00', done: false, name: 'Pasta', more: 2 });
	});

	it('says Done at zero, and keeps a done timer first until it’s stopped', () => {
		const shown = headerTimer(
			[
				timer({ id: 1, endsAt: '2026-10-28T08:20:00Z' }),
				timer({ id: 2, name: 'Eggs', endsAt: '2026-10-28T08:14:00Z' })
			],
			now
		);
		expect(shown).toEqual({ left: 'Done', done: true, name: 'Eggs', more: 1 });
	});

	it('names an unnamed timer by its length', () => {
		expect(headerTimer([timer({ minutes: 20 })], now)?.name).toBe('20 min timer');
	});
});
