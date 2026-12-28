import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sampleHousehold } from '#lib/household.ts';
import { MOST_FRUIT } from '#lib/snake.ts';

// A fixed moment: Tuesday 24 November 2026, mid-morning in the UK.
vi.mock('$app/env/private', () => ({ HUB_NOW: '2026-11-24T10:00:00Z', CALENDAR_SOURCE: 'sample' }));

const { bestOn, keepScore, snakeBests } = await import('./snake.ts');
const { MIGRATIONS } = await import('../hub-db.ts');
const { migrate } = await import('../sqlite.ts');
const { openGameStore } = await import('./store.ts');

const DAY = '2026-11-24';
const setupWith = (store = openGameStore(':memory:')) => ({ household: sampleHousehold, store, sample: true });

describe('keepScore', () => {
	it('keeps each Member’s best score of the day, and a lower one never replaces it', () => {
		const setup = setupWith();
		keepScore(setup, 'leo', 5, 1000);
		expect(keepScore(setup, 'leo', 3, 1000)).toEqual({ ok: true, bests: { leo: 5 } });
		keepScore(setup, 'maya', 4, 1000);
		expect(keepScore(setup, 'leo', 8, 1000)).toEqual({ ok: true, bests: { leo: 8, maya: 4 } });
		expect(setup.store.snakeScoresBy('leo')).toHaveLength(1);
	});

	it('counts a game still going at midnight for the day it started', () => {
		const setup = setupWith();
		const past = new Date('2026-11-25T00:01:00Z');
		// Nobody's played on the new day yet.
		expect(keepScore(setup, 'leo', 5, 90_000, past)).toEqual({ ok: true, bests: {} });
		expect(snakeBests(setup.store, DAY)).toEqual({ leo: 5 });
		keepScore(setup, 'leo', 2, 30_000, past);
		expect(snakeBests(setup.store, '2026-11-25')).toEqual({ leo: 2 });
		expect(snakeBests(setup.store, DAY)).toEqual({ leo: 5 });
	});

	it('refuses 0, anything that isn’t a score or a time, and anyone who isn’t a Member', () => {
		const setup = setupWith();
		for (const score of [0, -1, 1.5, NaN, MOST_FRUIT + 1])
			expect(keepScore(setup, 'leo', score, 0)).toEqual({ ok: false, problem: 'not a score' });
		for (const ms of [-1, NaN, 86_400_001])
			expect(keepScore(setup, 'leo', 1, ms)).toEqual({ ok: false, problem: 'not a score' });
		for (const member of ['guest', 'everyone', 'nobody'])
			expect(keepScore(setup, member, 1, 0)).toEqual({ ok: false, problem: 'not a player' });
		expect(snakeBests(setup.store)).toEqual({});
	});
});

it('the day’s best is everyone with the highest score, and nobody if nobody’s eaten a fruit', () => {
	const setup = setupWith();
	expect(bestOn(setup.store, DAY).size).toBe(0);
	keepScore(setup, 'ross', 3, 0);
	keepScore(setup, 'maya', 7, 0);
	expect([...bestOn(setup.store, DAY)]).toEqual(['maya']);
	keepScore(setup, 'leo', 7, 0);
	expect([...bestOn(setup.store, DAY)].sort()).toEqual(['leo', 'maya']);
});

it('a database from before Snake still opens, with its scores kept', () => {
	const folder = mkdtempSync(join(tmpdir(), 'hub-snake-'));
	try {
		const path = join(folder, 'hub.db');
		const before = MIGRATIONS.findIndex((step) => step.includes('snake_scores'));
		const old = new DatabaseSync(path);
		migrate(old, MIGRATIONS.slice(0, before));
		old.exec(`INSERT INTO clock_tries (day, member, time, at) VALUES ('${DAY}', 'leo', 705, '${DAY}T07:00:00Z');
			INSERT INTO word_goes (day, member, word, at) VALUES ('${DAY}', 'maya', 'tiger', '${DAY}T07:00:00Z');
			INSERT INTO number_results (day, member, value, at) VALUES ('${DAY}', 'sam', 424, '${DAY}T07:00:00Z');`);
		old.close();

		const store = openGameStore(path);
		expect(store.clockTries(DAY)).toMatchObject([{ member: 'leo', time: 705 }]);
		expect(store.goes(DAY)).toMatchObject([{ member: 'maya', word: 'tiger' }]);
		expect(store.numberResults(DAY)).toMatchObject([{ member: 'sam', value: 424 }]);
		keepScore(setupWith(store), 'leo', 5, 0);
		store.close();
		// And Snake's scores after a restart.
		const again = openGameStore(path);
		expect(snakeBests(again)).toEqual({ leo: 5 });
		again.close();
	} finally {
		rmSync(folder, { recursive: true });
	}
});
