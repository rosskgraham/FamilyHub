import { describe, expect, it } from 'vitest';
import {
	MAX_HOURS,
	MAX_MINUTES,
	MAX_NAME,
	MAX_TIMERS,
	PRESETS,
	cleanName,
	formatLength,
	lengthMinutes,
	stepHours,
	formatLeft,
	headerTimer,
	isMinutes,
	RING_CLEAR_MS,
	RING_REPEAT_MS,
	RING_SOUND_MS,
	finishedAgo,
	isCleared,
	keepsScreenLit,
	ringing,
	soundDue,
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
	const len = (hours: number, minutes: number) => ({ hours, minutes });

	it('goes up a minute to 10, then by 5, to 55, with no hours', () => {
		expect(stepMinutes(len(0, 0), 1)).toEqual(len(0, 1));
		expect(stepMinutes(len(0, 9), 1)).toEqual(len(0, 10));
		expect(stepMinutes(len(0, 10), 1)).toEqual(len(0, 15));
		expect(stepMinutes(len(0, 13), 1)).toEqual(len(0, 15));
		expect(stepMinutes(len(0, 55), 1)).toEqual(len(0, 55));
	});

	it('goes down the same way, to 0', () => {
		expect(stepMinutes(len(0, 15), -1)).toEqual(len(0, 10));
		expect(stepMinutes(len(0, 13), -1)).toEqual(len(0, 10));
		expect(stepMinutes(len(0, 10), -1)).toEqual(len(0, 9));
		expect(stepMinutes(len(0, 1), -1)).toEqual(len(0, 0));
		expect(stepMinutes(len(0, 0), -1)).toEqual(len(0, 0));
	});

	it('steps minutes by 5 from 0 once there are hours: 7 goes up to 10 and down to 5', () => {
		expect(stepMinutes(len(2, 0), 1)).toEqual(len(2, 5));
		expect(stepMinutes(len(2, 7), 1)).toEqual(len(2, 10));
		expect(stepMinutes(len(2, 7), -1)).toEqual(len(2, 5));
		expect(stepMinutes(len(2, 5), -1)).toEqual(len(2, 0));
		expect(stepMinutes(len(2, 0), -1)).toEqual(len(2, 0));
		expect(stepMinutes(len(2, 55), 1)).toEqual(len(2, 55));
	});

	it('never carries minutes into the hours', () => {
		expect(stepMinutes(len(1, 55), 1)).toEqual(len(1, 55));
	});

	it('steps hours 0 to 12, and nothing passes 12 h', () => {
		expect(stepHours(len(0, 10), 1)).toEqual(len(1, 10));
		expect(stepHours(len(0, 10), -1)).toEqual(len(0, 10));
		expect(stepHours(len(5, 0), -1)).toEqual(len(4, 0));
		expect(stepHours(len(11, 30), 1)).toEqual(len(12, 0));
		expect(stepHours(len(12, 0), 1)).toEqual(len(12, 0));
		expect(stepMinutes(len(12, 0), 1)).toEqual(len(12, 0));
		expect(stepHours(len(12, 0), -1)).toEqual(len(11, 0));
	});

	it('reaches 5 h 0 min from 0 h 10 min with five hours up and two minutes down', () => {
		let l = len(0, 10);
		for (let i = 0; i < 5; i++) l = stepHours(l, 1);
		l = stepMinutes(stepMinutes(l, -1), -1);
		expect(l).toEqual(len(5, 0));
		expect(lengthMinutes(l)).toBe(300);
	});

	it('has the presets the card lists, all valid', () => {
		expect(PRESETS).toEqual([1, 2, 3, 5, 10, 15, 20, 30]);
		expect(PRESETS.every(isMinutes)).toBe(true);
		expect(MAX_TIMERS).toBe(4);
		expect(MAX_MINUTES).toBe(720);
		expect(lengthMinutes({ hours: MAX_HOURS, minutes: 0 })).toBe(MAX_MINUTES);
	});

	it('accepts whole minutes from 1 to 720 only', () => {
		for (const bad of [0, 721, 2.5, -1, '10', null, undefined, NaN]) expect(isMinutes(bad)).toBe(false);
		expect(isMinutes(1)).toBe(true);
		expect(isMinutes(300)).toBe(true);
		expect(isMinutes(720)).toBe(true);
	});

	it('reads a length in minutes under an hour, then in hours', () => {
		expect(formatLength(45)).toBe('45 min');
		expect(formatLength(1)).toBe('1 min');
		expect(formatLength(60)).toBe('1 h');
		expect(formatLength(90)).toBe('1 h 30 min');
		expect(formatLength(300)).toBe('5 h');
		expect(formatLength(305)).toBe('5 h 5 min');
		expect(formatLength(720)).toBe('12 h');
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
		expect(timerLabel(timer({ minutes: 60 }))).toBe('1 h timer');
		expect(timerLabel(timer({ minutes: 90 }))).toBe('1 h 30 min timer');
		expect(timerLabel(timer({ minutes: 300 }))).toBe('5 h timer');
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

describe('ringing (AB#152)', () => {
	const t0 = at('2026-10-28T08:25:00Z');
	const after = (ms: number) => new Date(t0.getTime() + ms);

	it('is the finished timers, earliest first', () => {
		const pasta = timer({ id: 1, name: 'Pasta', endsAt: '2026-10-28T08:25:00Z' });
		const eggs = timer({ id: 2, name: 'Eggs', endsAt: '2026-10-28T08:24:00Z' });
		const oven = timer({ id: 3, name: 'Oven', endsAt: '2026-10-28T08:40:00Z' });
		expect(ringing([pasta, oven, eggs], after(1000)).map((t) => t.name)).toEqual(['Eggs', 'Pasta']);
		expect(ringing([pasta, oven], after(-1))).toEqual([]);
	});

	it('clears itself 30 minutes after finishing', () => {
		expect(ringing([timer()], after(RING_CLEAR_MS - 1))).toHaveLength(1);
		expect(ringing([timer()], after(RING_CLEAR_MS))).toHaveLength(0);
		expect(isCleared(timer(), after(RING_CLEAR_MS - 1))).toBe(false);
		expect(isCleared(timer(), after(RING_CLEAR_MS))).toBe(true);
		expect(isCleared(timer(), after(-60_000))).toBe(false);
	});

	it('sounds when it finishes, every few seconds, for 2 minutes, then never again', () => {
		const ends = [timer()];
		expect(soundDue(ends, after(-1000), null)).toBe(false);
		expect(soundDue(ends, after(0), null)).toBe(true);
		expect(soundDue(ends, after(RING_REPEAT_MS - 1), after(0))).toBe(false);
		expect(soundDue(ends, after(RING_REPEAT_MS), after(0))).toBe(true);
		expect(soundDue(ends, after(RING_SOUND_MS - 1), after(RING_SOUND_MS - RING_REPEAT_MS - 1000))).toBe(true);
		expect(soundDue(ends, after(RING_SOUND_MS), after(RING_SOUND_MS - RING_REPEAT_MS - 1000))).toBe(false);
		expect(soundDue(ends, after(20 * 60_000), null)).toBe(false);
	});

	it('sounds again after a reload that left no last sound, while inside the 2 minutes', () => {
		expect(soundDue([timer()], after(45_000), null)).toBe(true);
	});

	it('says how long ago it finished, as m:ss', () => {
		expect(finishedAgo(timer(), after(12_000))).toBe('0:12');
		expect(finishedAgo(timer(), after(125_000))).toBe('2:05');
		expect(finishedAgo(timer(), after(-5000))).toBe('0:00');
	});

	it('keeps the screen lit from a minute before a timer finishes, while it rings, until it clears', () => {
		expect(keepsScreenLit([], after(0))).toBe(false);
		expect(keepsScreenLit([timer()], after(-60 * 60_000))).toBe(false);
		expect(keepsScreenLit([timer()], after(-61_000))).toBe(false);
		expect(keepsScreenLit([timer()], after(-60_000))).toBe(true);
		expect(keepsScreenLit([timer()], after(10 * 60_000))).toBe(true);
		expect(keepsScreenLit([timer()], after(RING_CLEAR_MS))).toBe(false);
		expect(keepsScreenLit([timer({ minutes: 300 }), timer({ id: 2 })], after(-30_000))).toBe(true);
	});
});
