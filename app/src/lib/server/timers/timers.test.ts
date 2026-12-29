import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openHubDatabase } from '../hub-db.ts';
import { createTimers } from './timers.ts';

// The timers' store, in a database in memory or a temporary folder. Never the Hub's own data.

let now = new Date('2026-10-28T08:15:00Z');
const clock = () => now;
const folders: string[] = [];

afterEach(() => {
	now = new Date('2026-10-28T08:15:00Z');
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const timers = () => createTimers({ db: openHubDatabase(':memory:'), clock });

describe('starting a timer', () => {
	it('ends its length from now, with its name', () => {
		const store = timers();
		const started = store.start(10, 'Pasta');
		expect(started).toMatchObject({ minutes: 10, name: 'Pasta', endsAt: '2026-10-28T08:25:00.000Z' });
		expect(store.list()).toEqual([started]);
	});

	it('keeps no name as null', () => {
		expect(timers().start(5, null)).toMatchObject({ name: null });
	});

	it('turns down a fifth timer, saving nothing', () => {
		const store = timers();
		for (let i = 0; i < 4; i++) expect(store.start(5, null)).not.toBe('limit');
		expect(store.start(5, null)).toBe('limit');
		expect(store.list()).toHaveLength(4);
	});

	it('lists them soonest first', () => {
		const store = timers();
		store.start(30, 'Oven');
		store.start(5, 'Eggs');
		store.start(10, 'Pasta');
		expect(store.list().map((t) => t.name)).toEqual(['Eggs', 'Pasta', 'Oven']);
	});
});

describe('+1 min and Stop', () => {
	it('adds a minute to the end time and the length', () => {
		const store = timers();
		const t = store.start(10, null);
		if (t === 'limit') throw new Error('limit');
		expect(store.addMinute(t.id)).toMatchObject({ minutes: 11, endsAt: '2026-10-28T08:26:00.000Z' });
	});

	it('counts a minute from now for one that has finished', () => {
		const store = timers();
		const t = store.start(1, null);
		if (t === 'limit') throw new Error('limit');
		now = new Date('2026-10-28T08:30:00Z');
		expect(store.addMinute(t.id)).toMatchObject({ endsAt: '2026-10-28T08:31:00.000Z' });
	});

	it('stops one, leaving the others, and says so for one that is gone', () => {
		const store = timers();
		const a = store.start(5, 'A');
		const b = store.start(6, 'B');
		if (a === 'limit' || b === 'limit') throw new Error('limit');
		expect(store.stop(a.id)).toBe(true);
		expect(store.stop(a.id)).toBe(false);
		expect(store.addMinute(a.id)).toBeNull();
		expect(store.list().map((t) => t.name)).toEqual(['B']);
	});
});

describe('a restart', () => {
	it('keeps a running timer in the database file', () => {
		const folder = mkdtempSync(join(tmpdir(), 'familyhub-timers-'));
		folders.push(folder);
		const path = join(folder, 'hub.db');
		const first = openHubDatabase(path);
		createTimers({ db: first, clock }).start(10, 'Pasta');
		first.close();

		const second = openHubDatabase(path);
		expect(createTimers({ db: second, clock }).list()).toMatchObject([
			{ minutes: 10, name: 'Pasta', endsAt: '2026-10-28T08:25:00.000Z' }
		]);
		second.close();
	});

	it('keeps a 5 hour timer, 300 whole minutes, in the database file (AB#211)', () => {
		const folder = mkdtempSync(join(tmpdir(), 'familyhub-timers-'));
		folders.push(folder);
		const path = join(folder, 'hub.db');
		const first = openHubDatabase(path);
		createTimers({ db: first, clock }).start(300, 'Stew');
		first.close();

		const second = openHubDatabase(path);
		expect(createTimers({ db: second, clock }).list()).toMatchObject([
			{ minutes: 300, name: 'Stew', endsAt: '2026-10-28T13:15:00.000Z' }
		]);
		second.close();
	});
});

describe('finished timers (AB#152)', () => {
	it('are cleared from the list 30 minutes after they finish', () => {
		const store = timers();
		store.start(1, 'Eggs'); // finishes 08:16
		now = new Date('2026-10-28T08:45:59Z');
		expect(store.list()).toHaveLength(1);
		now = new Date('2026-10-28T08:46:00Z');
		expect(store.list()).toHaveLength(0);
	});
});
