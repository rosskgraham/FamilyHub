import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

let dir: string | undefined;
afterEach(async () => {
	vi.resetModules();
	vi.doUnmock('$app/env/private');
	vi.doUnmock('../backend/index.ts');
	if (dir) await rm(dir, { recursive: true, force: true });
});

/** The To-dos module with these settings, and a temporary data folder, never app/data. */
async function todosWith(env: { CALENDAR_SOURCE?: string }) {
	dir = await mkdtemp(join(tmpdir(), 'hub-todos-'));
	vi.doMock('$app/env/private', () => ({
		HUB_NOW: '2026-11-27T17:05:00Z',
		HUB_DATA_DIR: dir,
		CALENDAR_SOURCE: undefined,
		...env
	}));
	return import('./index.ts');
}

/** As todosWith, with the backend's settings: a fake backend that counts how often the To-dos are asked for. */
async function withBackend(env: { CALENDAR_SOURCE?: string } = {}) {
	const asked = { count: 0 };
	const latch = {
		id: 'a',
		text: 'Fix the gate latch',
		due: null,
		repeat: null,
		ticked_off: false,
		ticked_off_at: null,
		done_occurrence: null,
		done_at: null,
		removed: false,
		seq: 1
	};
	const request = async () => (asked.count++, { todos: [latch], seq: 1 });
	vi.doMock('../backend/index.ts', () => ({ backend: () => ({ request }) }));
	const todos = await todosWith(env);
	const { onListChanged } = await import('../changes.ts');
	const told: string[] = [];
	onListChanged((list) => told.push(list));
	return { ...todos, asked, told };
}

// The e2e tests show the sample To-dos, as they run with CALENDAR_SOURCE=sample.
describe('todos', () => {
	it('is the backend’s To-dos once the Hub has the backend’s settings', async () => {
		const { loadTodos, asked } = await withBackend();
		const { items, status } = await loadTodos();
		expect(asked.count).toBeGreaterThan(0);
		expect(items.map((i) => i.text)).toEqual(['Fix the gate latch']);
		expect(status.kind).toBe('live');
	});

	it('is the sample To-dos, repeats among them, without the backend’s settings', async () => {
		vi.doMock('../backend/index.ts', () => ({ backend: () => null }));
		const { loadTodos } = await todosWith({});
		const { items, status } = await loadTodos();
		expect(status.kind).toBe('sample');
		expect(items.map((i) => i.text)).toContain('Clean the oven');
		expect(items.filter((i) => i.repeat).map((i) => [i.text, i.repeatWords])).toEqual([
			['Enter meter readings', 'Every month on the 27th'],
			['Water the plants', 'Every 2 weeks on Friday'],
			['Put the bins out', 'Every week on Saturday'],
			['Descale the kettle', 'Every month on the first Tuesday']
		]);
		// Done just now: shown done today, for 10 minutes.
		expect(items.find((i) => i.text === 'Water the plants')).toMatchObject({ due: '2026-11-27', tickedOff: true });
	});

	it('is the sample To-dos with CALENDAR_SOURCE=sample, even with the backend’s settings', async () => {
		const { loadTodos, asked } = await withBackend({ CALENDAR_SOURCE: 'sample' });
		const { items, status } = await loadTodos();
		expect(status).toEqual({ kind: 'sample', setUp: false });
		expect(items.map((i) => i.text)).toContain('Clean the oven');
		expect(asked.count).toBe(0);
	});
});

describe('onTodosMessage', () => {
	it('fetches the backend’s To-dos and tells the screen', async () => {
		const { onTodosMessage, asked, told } = await withBackend();
		await onTodosMessage('todos');
		expect(asked.count).toBe(1);
		expect(told).toEqual(['todos']);
	});

	it('ignores other lists’ messages', async () => {
		const { onTodosMessage, asked, told } = await withBackend();
		await onTodosMessage('shopping');
		expect([asked.count, told]).toEqual([0, []]);
	});

	it('ignores everything while the Hub shows the sample To-dos', async () => {
		const { onTodosMessage, asked, told } = await withBackend({ CALENDAR_SOURCE: 'sample' });
		await onTodosMessage('todos');
		expect([asked.count, told]).toEqual([0, []]);
	});
});
