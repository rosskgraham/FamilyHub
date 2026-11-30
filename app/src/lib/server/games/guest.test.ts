import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleHousehold } from '#lib/household.ts';
import type { Operator } from '#lib/number-game.ts';

// A fixed moment: 24 November 2026, mid-morning in the UK.
vi.mock('$app/env/private', () => ({ HUB_NOW: '2026-11-24T10:00:00Z', CALENDAR_SOURCE: 'sample' }));

const { guestGo, guestNumberMove } = await import('./guest.ts');
const { makeGo, playerCards, streakOf } = await import('./index.ts');
const { makeNumberMove, numberCards } = await import('./number-play.ts');
const { openGameStore } = await import('./store.ts');
const { seedNumberSample } = await import('./sample-numbers.ts');
const { drawFor, solutionFor } = await import('./numbers.ts');
const { wordFor } = await import('./today.ts');
const { answers } = await import('./words.ts');

const TODAY = '2026-11-24';
const DAY = '2026-11-17';
const ANSWER = wordFor(DAY, answers);
const MISSES = ['storm', 'clean', 'brick', 'judge', 'plant', 'tiger', 'beach', 'house'].filter((w) => w !== ANSWER);

/** Plays the day's way to the target as a guest, step by step. */
function playSolution() {
	let steps: { a: number; op: Operator; b: number }[] = [];
	let last: ReturnType<typeof guestNumberMove> | undefined;
	for (const s of solutionFor(DAY)) {
		last = guestNumberMove(DAY, TODAY, steps, { kind: 'step', a: s.a, op: s.op, b: s.b });
		if (!last.ok) throw new Error(`refused: ${last.problem}`);
		steps = last.game.steps;
	}
	return { steps, last: last! };
}

describe('guestGo', () => {
	it('marks a go against the practice day’s word, and sends no word while the game goes on', () => {
		const result = guestGo(DAY, TODAY, [], MISSES[0]!);
		expect(result).toMatchObject({ ok: true, state: 'playing', go: { word: MISSES[0] } });
		expect(JSON.stringify(result)).not.toContain(ANSWER);
		expect(result.ok && result.end).toBeUndefined();
	});

	it('solves the word wordFor gives that day, and sends it then', () => {
		expect(guestGo(DAY, TODAY, [], ANSWER)).toMatchObject({ ok: true, state: 'solved', end: { answer: ANSWER } });
	});

	it('ends a game missed after six goes, and sends the word then', () => {
		const result = guestGo(DAY, TODAY, MISSES.slice(0, 5), MISSES[5]!);
		expect(result).toMatchObject({ ok: true, state: 'lost', end: { answer: ANSWER } });
	});

	it('sends the word only for the go that ends the game', () => {
		for (let n = 0; n < 5; n++) expect(guestGo(DAY, TODAY, MISSES.slice(0, n), MISSES[n]!)).not.toHaveProperty('end');
	});

	it('refuses today, a later day, a day before the games began and anything that isn’t a day', () => {
		for (const day of [TODAY, '2026-11-25', '2025-12-31', 'x', undefined]) {
			expect(guestGo(day, TODAY, [], MISSES[0]!)).toEqual({ ok: false, problem: 'bad day' });
		}
		// Even asking with today's own word sends nothing, so today's can't be read by asking for today.
		expect(guestGo(TODAY, TODAY, [], wordFor(TODAY, answers))).toEqual({ ok: false, problem: 'bad day' });
	});

	it('uses no go for a short word or one it doesn’t know, and refuses goes that couldn’t have been made', () => {
		expect(guestGo(DAY, TODAY, [], 'pla')).toEqual({ ok: false, problem: 'too short' });
		expect(guestGo(DAY, TODAY, [], 'zzzzz')).toEqual({ ok: false, problem: 'not a word' });
		expect(guestGo(DAY, TODAY, ['zzzzz'], MISSES[0]!)).toEqual({ ok: false, problem: 'bad goes' });
		expect(guestGo(DAY, TODAY, 'plant', MISSES[0]!)).toEqual({ ok: false, problem: 'bad goes' });
		expect(guestGo(DAY, TODAY, [ANSWER], MISSES[0]!)).toEqual({ ok: false, problem: 'finished' });
		expect(guestGo(DAY, TODAY, MISSES.slice(0, 6), MISSES[6]!)).toEqual({ ok: false, problem: 'bad goes' });
	});
});

describe('guestNumberMove', () => {
	const { numbers, target } = drawFor(DAY);

	it('starts from the practice day’s numbers and target, and makes a step', () => {
		const [a, b] = [numbers[0]!, numbers[1]!];
		const result = guestNumberMove(DAY, TODAY, [], { kind: 'step', a, op: '+', b });
		expect(result.ok && result.game).toMatchObject({
			target,
			state: 'playing',
			steps: [{ a, op: '+', b, answer: a + b }]
		});
		expect(result.ok && result.game.numbers).toHaveLength(numbers.length - 1);
		expect(result.ok && result.end).toBeUndefined();
	});

	it('sends no way to the target while the game goes on', () => {
		const result = guestNumberMove(DAY, TODAY, [], { kind: 'undo' });
		expect(Object.keys(result).sort()).toEqual(['game', 'ok']);
	});

	it('refuses a step that uses a number that isn’t left, as for a Member', () => {
		expect(guestNumberMove(DAY, TODAY, [], { kind: 'step', a: 99999, op: '+', b: 1 })).toEqual({
			ok: false,
			problem: 'not-left'
		});
	});

	it('takes back the last step with Undo and every step with Start again', () => {
		const one = guestNumberMove(DAY, TODAY, [], { kind: 'step', a: numbers[0]!, op: '+', b: numbers[1]! });
		if (!one.ok) throw new Error('refused');
		const two = guestNumberMove(DAY, TODAY, one.game.steps, {
			kind: 'step',
			a: one.game.numbers.at(-1)!,
			op: '+',
			b: one.game.numbers[0]!
		});
		if (!two.ok) throw new Error('refused');
		const undone = guestNumberMove(DAY, TODAY, two.game.steps, { kind: 'undo' });
		expect(undone.ok && undone.game).toEqual(one.game);
		const again = guestNumberMove(DAY, TODAY, two.game.steps, { kind: 'restart' });
		expect(again.ok && again.game).toMatchObject({ numbers, steps: [], state: 'new' });
	});

	it('finishes on the target with one way to reach it, and the game is then over', () => {
		const { steps, last } = playSolution();
		expect(last.ok && last.game).toMatchObject({ state: 'got', away: 0 });
		expect(last.ok && last.end).toEqual({ value: target, solution: solutionFor(DAY) });
		expect(guestNumberMove(DAY, TODAY, steps, { kind: 'undo' })).toEqual({ ok: false, problem: 'finished' });
	});

	it('finishes away with a number that’s left, and refuses one that isn’t', () => {
		const value = numbers[0]!;
		const result = guestNumberMove(DAY, TODAY, [], { kind: 'finish', value });
		expect(result.ok && result.game).toMatchObject({ state: 'away', away: Math.abs(value - target) });
		expect(result.ok && result.end).toEqual({ value, solution: solutionFor(DAY) });
		expect(guestNumberMove(DAY, TODAY, [], { kind: 'finish', value: 123456 })).toEqual({
			ok: false,
			problem: 'not left'
		});
	});

	it('refuses today, a later day, a day before the games began, and steps that couldn’t have been made', () => {
		for (const day of [TODAY, '2026-11-25', '2025-12-31', 7]) {
			expect(guestNumberMove(day, TODAY, [], { kind: 'undo' })).toEqual({ ok: false, problem: 'bad day' });
		}
		const bad = [{ a: 1, op: '+', b: 99999 }];
		expect(guestNumberMove(DAY, TODAY, bad, { kind: 'undo' })).toEqual({ ok: false, problem: 'bad steps' });
		expect(guestNumberMove(DAY, TODAY, 'no', { kind: 'undo' })).toEqual({ ok: false, problem: 'bad steps' });
		expect(guestNumberMove(DAY, TODAY, [null], { kind: 'undo' })).toEqual({ ok: false, problem: 'bad steps' });
	});
});

describe('a guest writes nothing to the Hub’s database', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'familyhub-guest-'));
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it('leaves goes, steps, results, cards and streaks as they were after guest games of both kinds', () => {
		const store = openGameStore(join(dir, 'games.db'));
		seedNumberSample(store, TODAY);
		for (const member of ['maya', 'leo']) {
			store.record({ day: '2026-11-23', member, word: MISSES[0]!, at: '2026-11-23T07:00:00.000Z' });
		}
		const setup = { household: sampleHousehold, store, sample: true };
		makeGo(setup, 'leo', MISSES[0]!);
		makeNumberMove(setup, 'leo', { kind: 'step', a: 4, op: '+', b: 4 });

		const days = ['2026-11-23', TODAY, DAY];
		const snapshot = () =>
			JSON.stringify({
				goes: days.map((d) => store.goes(d)),
				steps: days.map((d) => store.numberSteps(d)),
				results: days.map((d) => store.numberResults(d)),
				cards: playerCards(setup, TODAY),
				numbers: numberCards(setup, TODAY),
				streaks: ['maya', 'leo', 'ross', 'sam'].map((m) => streakOf(store, m, TODAY))
			});
		const before = snapshot();

		// Guests in a row: one solves the word, one misses it; one makes the target, one finishes away.
		expect(guestGo(DAY, TODAY, [], ANSWER)).toMatchObject({ ok: true, state: 'solved' });
		expect(guestGo(DAY, TODAY, MISSES.slice(0, 5), MISSES[5]!)).toMatchObject({ ok: true, state: 'lost' });
		expect(playSolution().last).toMatchObject({ ok: true, game: { state: 'got' } });
		expect(guestNumberMove(DAY, TODAY, [], { kind: 'finish', value: drawFor(DAY).numbers[0]! })).toMatchObject({
			ok: true
		});

		expect(snapshot()).toBe(before);
		store.close();
	});
});
