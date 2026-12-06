import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openHubDatabase } from '../hub-db.ts';
import { createAlarms } from './alarms.ts';

// The alarms' store, in a database in memory or a temporary folder, with the clock moved by hand. Never the Hub's
// own data. 28 October 2026 is a Wednesday, in GMT.

let now = new Date('2026-10-28T08:15:00Z');
const clock = () => now;
const folders: string[] = [];

afterEach(() => {
	now = new Date('2026-10-28T08:15:00Z');
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const alarms = () => createAlarms({ db: openHubDatabase(':memory:'), clock });
const at = (iso: string) => {
	now = new Date(iso);
};

describe('saving an alarm', () => {
	it('rings at the next time it comes round, listed by time of day', () => {
		const store = alarms();
		const late = store.create({ time: '19:00', days: [2], name: 'Bins out' });
		const early = store.create({ time: '06:45', days: [], name: null });
		expect(late).toMatchObject({ enabled: true, days: [2], name: 'Bins out', nextAt: '2026-10-28T19:00:00.000Z' });
		expect(early).toMatchObject({ days: [], name: null, nextAt: '2026-10-29T06:45:00.000Z' });
		expect(store.list().map((a) => a.time)).toEqual(['06:45', '19:00']);
	});

	it('stops at 20', () => {
		const store = alarms();
		for (let i = 0; i < 20; i++) store.create({ time: '07:00', days: [], name: null });
		expect(store.create({ time: '07:00', days: [], name: null })).toBe('limit');
	});
});

describe('switching, editing and deleting', () => {
	it('a switched-off alarm keeps its settings and has no next time; switching on again finds one', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:30', days: [0, 1], name: 'School' }) as { id: number };
		expect(store.update(id, { enabled: false })).toMatchObject({
			enabled: false,
			nextAt: null,
			time: '08:30',
			days: [0, 1],
			name: 'School'
		});
		at('2026-10-28T09:00:00Z');
		expect(store.update(id, { enabled: true })).toMatchObject({ enabled: true, nextAt: '2026-11-02T08:30:00.000Z' });
	});

	it('edits the time, days and name, and works out the next ring again', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:30', days: [], name: null }) as { id: number };
		expect(store.update(id, { time: '09:00', days: [5], name: 'Swimming bag' })).toMatchObject({
			time: '09:00',
			days: [5],
			name: 'Swimming bag',
			nextAt: '2026-10-31T09:00:00.000Z'
		});
	});

	it('deletes, and says so when it is already gone', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:30', days: [], name: null }) as { id: number };
		expect(store.remove(id)).toBe(true);
		expect(store.remove(id)).toBe(false);
		expect(store.update(id, { enabled: false })).toBeNull();
		expect(store.list()).toEqual([]);
	});
});

describe('ringing', () => {
	it('stop moves a repeating alarm to its next day, across midnight and the week end', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:20', days: [0, 6], name: null }) as { id: number };
		expect(store.list()[0]!.nextAt).toBe('2026-11-01T08:20:00.000Z'); // Sunday
		at('2026-11-01T08:21:00Z');
		expect(store.stop(id)).toMatchObject({ enabled: true, nextAt: '2026-11-02T08:20:00.000Z' }); // Monday
		at('2026-11-02T08:20:30Z');
		expect(store.stop(id)).toMatchObject({ nextAt: '2026-11-08T08:20:00.000Z' }); // Sunday again
	});

	it('stop switches a once alarm off after it rings, keeping its settings', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:20', days: [], name: 'Once' }) as { id: number };
		at('2026-10-28T08:20:10Z');
		expect(store.stop(id)).toMatchObject({ enabled: false, nextAt: null, time: '08:20', name: 'Once' });
	});

	it('stop on one that has not rung yet skips that ring', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:20', days: [], name: null }) as { id: number };
		expect(store.stop(id)).toMatchObject({ enabled: false, nextAt: null });
	});

	it('+5 min rings again five minutes from now, and Stop then moves on', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:20', days: [2], name: null }) as { id: number };
		at('2026-10-28T08:21:00Z');
		expect(store.snooze(id)).toMatchObject({ nextAt: '2026-10-28T08:26:00.000Z' });
		at('2026-10-28T08:26:05Z');
		expect(store.stop(id)).toMatchObject({ nextAt: '2026-11-04T08:20:00.000Z' });
	});

	it('clears itself 30 minutes after it rang: a repeating one moves on, a once one switches off', () => {
		const store = alarms();
		store.create({ time: '08:20', days: [0, 1, 2, 3, 4], name: null });
		store.create({ time: '08:25', days: [], name: null });
		at('2026-10-28T08:49:59Z');
		expect(store.list().map((a) => a.nextAt)).toEqual(['2026-10-28T08:20:00.000Z', '2026-10-28T08:25:00.000Z']);
		at('2026-10-28T08:50:00Z');
		expect(store.list()).toMatchObject([
			{ enabled: true, nextAt: '2026-10-29T08:20:00.000Z' },
			{ enabled: true, nextAt: '2026-10-28T08:25:00.000Z' }
		]);
		at('2026-10-28T08:55:00Z');
		expect(store.list()[1]).toMatchObject({ enabled: false, nextAt: null });
	});

	it('rings at the same wall-clock time either side of the clocks going forward', () => {
		const store = alarms();
		const { id } = store.create({ time: '08:15', days: [], name: null }) as { id: number };
		// Saturday 28 March 2026 08:16 GMT, the day before the change.
		at('2026-03-28T08:16:00Z');
		store.update(id, { enabled: true });
		expect(store.list()[0]!.nextAt).toBe('2026-03-29T07:15:00.000Z'); // 08:15 BST
		at('2026-03-29T07:16:00Z');
		store.stop(id);
		expect(store.list()[0]).toMatchObject({ enabled: false });
	});

	it('a repeating alarm keeps 08:15 across the clocks going back', () => {
		const store = alarms();
		at('2026-10-24T07:20:00Z'); // Saturday 08:20 BST
		const { id: daily } = store.create({ time: '08:15', days: [0, 1, 2, 3, 4, 5, 6], name: null }) as { id: number };
		expect(store.list().find((a) => a.id === daily)!.nextAt).toBe('2026-10-25T08:15:00.000Z');
		at('2026-10-25T08:16:00Z');
		store.stop(daily);
		expect(store.list().find((a) => a.id === daily)!.nextAt).toBe('2026-10-26T08:15:00.000Z');
	});
});

describe('keeping alarms', () => {
	it('survives the server restarting', () => {
		const folder = mkdtempSync(join(tmpdir(), 'familyhub-alarms-'));
		folders.push(folder);
		const path = join(folder, 'hub.db');
		const first = openHubDatabase(path);
		createAlarms({ db: first, clock }).create({ time: '08:30', days: [0, 4], name: 'School' });
		first.close();

		const second = openHubDatabase(path);
		expect(createAlarms({ db: second, clock }).list()).toMatchObject([
			{ time: '08:30', days: [0, 4], name: 'School', enabled: true, nextAt: '2026-10-30T08:30:00.000Z' }
		]);
		second.close();
	});
});
