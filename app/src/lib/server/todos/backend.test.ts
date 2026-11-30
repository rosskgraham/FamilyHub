import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Todo, TodoChange } from '#lib/todos.ts';
import { BackendRequestFailed, type BackendRequest } from '../backend/auth.ts';
import { createTodosFeed, type TodosSource } from './backend.ts';
import { withOperations, type BackendTodo, type TodoOperation } from './from-backend.ts';

// The data folder is a temporary one; this only keeps the store's import of the Hub's settings from failing.
vi.mock('$app/env/private', () => ({}));

// Friday 27 November 2026, at 17:05 in the UK, as on boards F and G.
const TODAY = '2026-11-27';

/**
 * The backend's To-dos, kept in memory: each operation applied once however often it's sent, as the backend works
 * repeats out (the Hub's own replay of them is tested in from-backend.test.ts), and a whole batch turned down (422) if
 * any of it is.
 */
function fakeBackend(todos: BackendTodo[] = []) {
	let stored = todos;
	const applied = new Set<string>();
	const backend = {
		todos: () => stored,
		posts: [] as TodoOperation[][],
		/** Thrown by every request while set, such as a failed fetch. */
		down: null as Error | null,
		/** To-dos a change to is turned down. */
		refuse: new Set<string>(),
		gets: 0
	};
	const request: BackendRequest = async <T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
		if (backend.down) throw backend.down;
		if (method === 'GET') {
			backend.gets += 1;
			expect(path).toBe('/lists/todos/items?after=0');
			return { todos: stored, seq: 1 } as T;
		}
		expect(path).toBe('/lists/todos/operations');
		const { operations } = body as { operations: TodoOperation[] };
		backend.posts.push(operations);
		if (operations.some((op) => backend.refuse.has(op.todo_id)))
			throw new BackendRequestFailed('Backend request failed, POST /lists/todos/operations: 422', 422);
		const fresh = operations.filter((op) => !applied.has(op.id));
		for (const op of fresh) applied.add(op.id);
		stored = withOperations(stored, fresh, TODAY, new Date(time).toISOString());
		return { results: operations.map((op) => ({ id: op.id, seq: 2, changed: true })) } as T;
	};
	return { backend, request };
}

const todo = (id: string, fields: Partial<BackendTodo> = {}): BackendTodo => ({
	id,
	text: id,
	due: null,
	repeat: null,
	ticked_off: false,
	ticked_off_at: null,
	done_occurrence: null,
	done_at: null,
	removed: false,
	seq: 1,
	...fields
});
const bins = todo('Put the bins out', { due: TODAY, repeat: 'FREQ=WEEKLY;BYDAY=FR' });
const latch = todo('Fix the gate latch');

const sampleTodo: Todo = {
	id: 'sample-1',
	text: 'Sample oven',
	due: null,
	tickedOff: false,
	repeat: null,
	repeatWords: null,
	next: null
};
const sampleChanges: TodoChange[] = [];
const sample: TodosSource = {
	list: async () => [sampleTodo],
	apply: async (change) => void sampleChanges.push(change)
};

let dir: string;
let time: number;
let errors: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'hub-todos-'));
	time = Date.parse('2026-11-27T17:05:00Z');
	errors = vi.spyOn(console, 'error').mockImplementation(() => {});
	sampleChanges.length = 0;
});
afterEach(async () => {
	vi.restoreAllMocks();
	await rm(dir, { recursive: true, force: true });
});

function feedFor(request: BackendRequest | null, sampleOnly = false, live?: () => boolean, sent?: () => void) {
	return createTodosFeed({ api: () => request, sample, sampleOnly, live, sent, dir, clock: () => time });
}

const shown = (todos: Todo[]) => todos.map((t) => `${t.tickedOff ? '✓ ' : ''}${t.text}${t.due ? ` ${t.due}` : ''}`);
const queued = async () => JSON.parse(await readFile(join(dir, 'todos-backend-queue.json'), 'utf8')) as TodoOperation[];
const types = (posts: TodoOperation[][]) => posts.map((batch) => batch.map((op) => op.type));

describe('the backend’s To-dos', () => {
	it('shows the backend’s To-dos as live, a repeat once at its current date with its repeat in words', async () => {
		const { request } = fakeBackend([latch, bins]);
		const { items, status } = await feedFor(request).load();
		expect(shown(items)).toEqual(['Put the bins out 2026-11-27', 'Fix the gate latch']);
		expect(items[0]).toMatchObject({ repeatWords: 'Every week on Friday', next: '2026-12-04' });
		expect(status).toMatchObject({ kind: 'live' });
	});

	it('sends one tick with the occurrence for a repeating To-do, shows it done in its place, and a tap within 10 minutes unticks it', async () => {
		const { backend, request } = fakeBackend([bins]);
		const feed = feedFor(request);
		await feed.load();
		expect(await feed.apply({ action: 'tick', id: bins.id, tickedOff: true, occurrence: TODAY })).toBe(200);
		expect(backend.posts).toEqual([[{ id: expect.any(String), type: 'tick', todo_id: bins.id, occurrence: TODAY }]]);
		expect(shown((await feed.load()).items)).toEqual(['✓ Put the bins out 2026-11-27']);

		time += 9 * 60_000;
		await feed.apply({ action: 'tick', id: bins.id, tickedOff: false });
		expect(backend.posts[1]).toEqual([{ id: expect.any(String), type: 'untick', todo_id: bins.id }]);
		expect(shown((await feed.load()).items)).toEqual(['Put the bins out 2026-11-27']);
	});

	it('shows a repeating To-do at its next date once its 10 minutes are up', async () => {
		const { request } = fakeBackend([bins]);
		const feed = feedFor(request);
		await feed.apply({ action: 'tick', id: bins.id, tickedOff: true, occurrence: TODAY });
		time += 10 * 60_000;
		expect(shown((await feed.load()).items)).toEqual(['Put the bins out 2026-12-04']);
	});

	it('sends Skip this one with the occurrence, and Stop repeating', async () => {
		const { backend, request } = fakeBackend([bins]);
		const feed = feedFor(request);
		await feed.apply({ action: 'skip', id: bins.id, occurrence: TODAY });
		expect(shown((await feed.load()).items)).toEqual(['Put the bins out 2026-12-04']);
		await feed.apply({ action: 'stop-repeating', id: bins.id });
		expect((await feed.load()).items).toEqual([]);
		expect(backend.posts).toEqual([
			[{ id: expect.any(String), type: 'skip_occurrence', todo_id: bins.id, occurrence: TODAY }],
			[{ id: expect.any(String), type: 'stop_repeating', todo_id: bins.id }]
		]);
	});

	it('sends one add_todo with the text, and the due date if given', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: 'Book the car’s MOT', due: '2026-11-30' });
		await feed.apply({ action: 'add', text: 'Fix the gate latch', due: null });
		expect(backend.posts).toEqual([
			[
				{
					id: expect.any(String),
					type: 'add_todo',
					todo_id: expect.any(String),
					text: 'Book the car’s MOT',
					due: '2026-11-30'
				}
			],
			[{ id: expect.any(String), type: 'add_todo', todo_id: expect.any(String), text: 'Fix the gate latch' }]
		]);
		expect(shown((await feed.load()).items)).toEqual(['Book the car’s MOT 2026-11-30', 'Fix the gate latch']);
	});

	it('keeps adds, ticks, skips and removes on disk while the backend can’t be reached, shows them, says how many wait, and sends them in order', async () => {
		const pills = todo('Order the prescription', { due: TODAY });
		const { backend, request } = fakeBackend([bins, latch, pills]);
		const feed = feedFor(request);
		await feed.load();

		backend.down = new TypeError('fetch failed');
		expect(await feed.apply({ action: 'add', text: 'Book the car’s MOT', due: '2026-11-30' })).toBe(202);
		expect(await feed.apply({ action: 'tick', id: pills.id, tickedOff: true })).toBe(202);
		expect(await feed.apply({ action: 'skip', id: bins.id, occurrence: TODAY })).toBe(202);
		expect(await feed.apply({ action: 'remove', id: latch.id })).toBe(202);
		expect((await queued()).map((op) => op.type)).toEqual(['add_todo', 'tick', 'skip_occurrence', 'remove']);
		const offline = await feed.load();
		expect(shown(offline.items)).toEqual([
			'✓ Order the prescription 2026-11-27',
			'Book the car’s MOT 2026-11-30',
			'Put the bins out 2026-12-04'
		]);
		expect(offline.status).toMatchObject({ kind: 'stale', reason: 'offline', waiting: 4 });

		backend.down = null;
		time += 60_000;
		// The sync, in the background, sends the queue before asking for the To-dos.
		await vi.waitFor(async () => expect((await feed.load()).status).toMatchObject({ kind: 'live' }));
		expect(await queued()).toEqual([]);
		expect(types(backend.posts).at(-1)).toEqual(['add_todo', 'tick', 'skip_occurrence', 'remove']);
		expect(shown((await feed.load()).items)).toEqual([
			'✓ Order the prescription 2026-11-27',
			'Book the car’s MOT 2026-11-30',
			'Put the bins out 2026-12-04'
		]);
	});

	it('sends an add with its repeat, and an edit with only what changed (AB#122)', async () => {
		const { backend, request } = fakeBackend([bins]);
		const feed = feedFor(request);
		await feed.apply({
			action: 'add',
			text: 'Descale the kettle',
			due: '2026-12-07',
			repeat: 'FREQ=MONTHLY;BYDAY=1MO'
		});
		await feed.apply({ action: 'edit', id: bins.id, text: 'Bins out' });
		expect(backend.posts).toEqual([
			[
				{
					id: expect.any(String),
					type: 'add_todo',
					todo_id: expect.any(String),
					text: 'Descale the kettle',
					due: '2026-12-07',
					repeat: 'FREQ=MONTHLY;BYDAY=1MO'
				}
			],
			[{ id: expect.any(String), type: 'edit_todo', todo_id: bins.id, text: 'Bins out' }]
		]);
		const { items } = await feed.load();
		expect(items.map((t) => [t.text, t.due, t.repeatWords])).toEqual([
			['Bins out', TODAY, 'Every week on Friday'],
			['Descale the kettle', '2026-12-07', 'Every month on the first Monday']
		]);
	});

	it('keeps an add and edits on disk while the backend can’t be reached, shows them at once, counts them, and sends them when it’s back', async () => {
		const { backend, request } = fakeBackend([bins, latch]);
		const feed = feedFor(request);
		await feed.load();

		backend.down = new TypeError('fetch failed');
		const add = {
			action: 'add',
			text: 'Descale the kettle',
			due: '2026-12-07',
			repeat: 'FREQ=MONTHLY;BYDAY=1MO'
		} as const;
		expect(await feed.apply(add)).toBe(202);
		expect(await feed.apply({ action: 'edit', id: bins.id, due: '2026-12-02', repeat: 'FREQ=WEEKLY;BYDAY=WE' })).toBe(
			202
		);
		// A repeat for the gate latch, which has no date, would leave a repeat with no date: it changes nothing.
		expect(await feed.apply({ action: 'edit', id: latch.id, repeat: 'FREQ=DAILY' })).toBe(202);
		const offline = await feed.load();
		expect(offline.items.map((t) => [t.text, t.due, t.repeatWords])).toEqual([
			['Put the bins out', '2026-12-02', 'Every week on Wednesday'],
			['Descale the kettle', '2026-12-07', 'Every month on the first Monday'],
			['Fix the gate latch', null, null]
		]);
		expect(offline.status).toMatchObject({ kind: 'stale', reason: 'offline', waiting: 3 });

		backend.down = null;
		time += 60_000;
		await vi.waitFor(async () => expect((await feed.load()).status).toMatchObject({ kind: 'live' }));
		expect(types(backend.posts).at(-1)).toEqual(['add_todo', 'edit_todo', 'edit_todo']);
		expect((await feed.load()).items.map((t) => [t.text, t.due])).toEqual([
			['Put the bins out', '2026-12-02'],
			['Descale the kettle', '2026-12-07'],
			['Fix the gate latch', null]
		]);
	});

	it('shows the last To-dos it had from disk when it restarts without the backend', async () => {
		const { backend, request } = fakeBackend([bins]);
		await feedFor(request).load();
		backend.down = new TypeError('fetch failed');
		time += 60_000;
		const restarted = feedFor(request);
		// From disk at once, and Offline once the fetch it starts in the background has failed.
		expect(shown((await restarted.load()).items)).toEqual(['Put the bins out 2026-11-27']);
		await vi.waitFor(async () =>
			expect((await restarted.load()).status).toMatchObject({ kind: 'stale', reason: 'offline', waiting: 0 })
		);
	});

	it('logs and drops a change the backend turns down, and still sends the changes after it', async () => {
		const { backend, request } = fakeBackend([bins, latch]);
		const feed = feedFor(request);
		backend.refuse.add(latch.id);
		expect(await feed.apply({ action: 'remove', id: latch.id })).toBe(200);
		expect(errors).toHaveBeenCalledWith(expect.stringContaining('To-dos change dropped: remove'), expect.any(String));
		expect(await queued().catch(() => [])).toEqual([]);
	});

	it('shows the sample To-dos with CALENDAR_SOURCE=sample, or until the Hub has the backend’s settings', async () => {
		const { backend, request } = fakeBackend([bins]);
		for (const feed of [feedFor(request, true), feedFor(null)]) {
			const { items, status } = await feed.load();
			expect(shown(items)).toEqual(['Sample oven']);
			expect(status).toEqual({ kind: 'sample', setUp: false });
			expect(await feed.apply({ action: 'skip', id: 'sample-1', occurrence: TODAY })).toBe(200);
		}
		expect(sampleChanges).toHaveLength(2);
		expect(backend.posts).toEqual([]);
		expect(backend.gets).toBe(0);
	});
});

describe('sending what waits', () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
	afterEach(() => vi.useRealTimers());

	async function queuedWhileOffline() {
		const { backend, request } = fakeBackend([bins]);
		const sent = vi.fn();
		const feed = feedFor(request, false, () => true, sent);
		await feed.load();
		backend.down = new TypeError('fetch failed');
		expect(await feed.apply({ action: 'skip', id: bins.id, occurrence: TODAY })).toBe(202);
		return { backend, feed, sent };
	}

	it('sends it within 20 seconds of the backend coming back, and stops saying Offline', async () => {
		const { backend, feed, sent } = await queuedWhileOffline();
		backend.down = null;
		await vi.advanceTimersByTimeAsync(20_000);
		await vi.waitFor(() => expect(backend.todos()[0]!.due).toBe('2026-12-04'));
		await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
		expect((await feed.load()).status).toMatchObject({ kind: 'live' });
	});

	it('sends it when live updates reconnect', async () => {
		const { backend, feed, sent } = await queuedWhileOffline();
		backend.down = null;
		await feed.sendWaiting();
		expect(backend.todos()[0]!.due).toBe('2026-12-04');
		expect(sent).toHaveBeenCalledOnce();
	});
});
