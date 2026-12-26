import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sampleHousehold } from '#lib/household.ts';
import { addDays } from '#lib/time.ts';

// A fixed moment: Tuesday 24 November 2026, mid-morning in the UK.
vi.mock('$app/env/private', () => ({ HUB_NOW: '2026-11-24T10:00:00Z', CALENDAR_SOURCE: 'sample' }));

const { clockCards, clockGame, closestOn, makeTry } = await import('./clock-play.ts');
const { targetTimeFor } = await import('./clock.ts');
const { guestClockGame } = await import('./guest-clock.ts');
const { openGameStore } = await import('./store.ts');

const DAY = '2026-11-24';
const TARGET = targetTimeFor(DAY) * 100;
const setupWith = (store = openGameStore(':memory:')) => ({ household: sampleHousehold, store, sample: true });

describe('targetTimeFor', () => {
	it('is a whole second from 5 to 10, never the same two days running, over three years', () => {
		const seen = new Set<number>();
		for (let day = '2026-01-01', i = 0; i < 3 * 365; i++, day = addDays(day, 1)) {
			const target = targetTimeFor(day);
			expect([5, 6, 7, 8, 9, 10], day).toContain(target);
			expect(targetTimeFor(addDays(day, 1)), day).not.toBe(target);
			seen.add(target);
		}
		expect(seen.size).toBe(6);
	});

	it('is the same for a date whichever order the days are asked for in, and after a restart', async () => {
		const days = ['2027-06-01', '2026-02-03', DAY, '2026-10-28'];
		const before = days.map(targetTimeFor);
		vi.resetModules();
		const again = await import('./clock.ts');
		expect([...days].reverse().map(again.targetTimeFor)).toEqual([...before].reverse());
	});
});

describe('makeTry', () => {
	it('keeps three tries a day each, and refuses a fourth', () => {
		const setup = setupWith();
		for (const by of [-59, 22, 5]) expect(makeTry(setup, 'leo', DAY, TARGET + by).ok).toBe(true);
		expect(makeTry(setup, 'leo', DAY, TARGET)).toEqual({ ok: false, problem: 'finished' });
		expect(clockGame(setup, 'leo').tries).toEqual([TARGET - 59, TARGET + 22, TARGET + 5]);
		expect(makeTry(setup, 'maya', DAY, TARGET).ok).toBe(true);
	});

	it('keeps the tries after the Hub restarts', () => {
		const dir = mkdtempSync(join(tmpdir(), 'familyhub-clock-'));
		try {
			const before = openGameStore(join(dir, 'hub.db'));
			makeTry(setupWith(before), 'leo', DAY, TARGET + 5);
			before.close();
			const after = openGameStore(join(dir, 'hub.db'));
			expect(clockGame(setupWith(after), 'leo').tries).toEqual([TARGET + 5]);
			after.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('counts a try that ends after midnight for neither day', () => {
		const setup = setupWith();
		const next = addDays(DAY, 1);
		expect(makeTry(setup, 'leo', DAY, TARGET, new Date('2026-11-24T23:59:59Z')).ok).toBe(true);
		expect(makeTry(setup, 'leo', DAY, TARGET, new Date('2026-11-25T00:00:01Z'))).toEqual({
			ok: false,
			problem: 'not today'
		});
		expect(clockGame(setup, 'leo', next).tries).toEqual([]);
		expect(clockGame(setup, 'leo', DAY).tries).toHaveLength(1);
	});

	it('refuses a time that isn’t whole hundredths up to 5 seconds past the target, and anyone not in the Household', () => {
		const setup = setupWith();
		for (const time of [-1, 700.5, NaN, TARGET + 501]) {
			expect(makeTry(setup, 'leo', DAY, time)).toEqual({ ok: false, problem: 'not a time' });
		}
		expect(makeTry(setup, 'leo', DAY, TARGET + 500).ok).toBe(true);
		for (const member of ['guest', 'everyone', 'nobody']) {
			expect(makeTry(setup, member, DAY, TARGET)).toEqual({ ok: false, problem: 'not a player' });
		}
	});
});

describe('the closest', () => {
	it('is worked out from each Member’s closest try, in hundredths, early or late, and a tie has more than one', () => {
		const setup = setupWith();
		expect(closestOn(setup.store, DAY).size).toBe(0);
		makeTry(setup, 'ross', DAY, TARGET + 6);
		makeTry(setup, 'maya', DAY, TARGET + 90);
		makeTry(setup, 'maya', DAY, TARGET - 5);
		expect([...closestOn(setup.store, DAY)]).toEqual(['maya']);
		makeTry(setup, 'leo', DAY, TARGET + 5);
		expect([...closestOn(setup.store, DAY)].sort()).toEqual(['leo', 'maya']);
		expect(clockCards(setup).map((c) => [c.member, c.tries, c.away, c.leads])).toEqual([
			['ross', 1, 6, false],
			['sam', 0, null, false],
			['maya', 2, 5, true],
			['leo', 1, 5, true]
		]);
	});
});

describe('the streak', () => {
	it('needs one try a day', () => {
		const setup = setupWith();
		for (const i of [2, 1]) {
			const d = addDays(DAY, -i);
			makeTry(setup, 'sam', d, 900, new Date(`${d}T10:00:00Z`));
		}
		const streakNow = () => clockCards(setup).find((c) => c.member === 'sam')!.streak;
		expect(streakNow()).toBe(2);
		makeTry(setup, 'sam', DAY, TARGET + 300);
		expect(streakNow()).toBe(3);
	});
});

describe('a guest', () => {
	it('gets an earlier day’s target time, and none of the Members’ results', () => {
		for (const r of [0, 0.5, 0.999]) {
			const game = guestClockGame(DAY, () => r)!;
			expect(game.day < DAY && game.day >= '2026-01-01').toBe(true);
			expect(game).toEqual({ day: game.day, target: targetTimeFor(game.day), tries: [], cards: [] });
		}
		expect(guestClockGame('2026-01-01', () => 0)).toBeNull();
	});
});
