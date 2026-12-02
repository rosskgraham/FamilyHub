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

	it('keeps the screen lit for a running timer or a ringing one, until it clears', () => {
		expect(keepsScreenLit([], after(0))).toBe(false);
		expect(keepsScreenLit([timer()], after(-60_000))).toBe(true);
		expect(keepsScreenLit([timer()], after(10 * 60_000))).toBe(true);
		expect(keepsScreenLit([timer()], after(RING_CLEAR_MS))).toBe(false);
	});
});
