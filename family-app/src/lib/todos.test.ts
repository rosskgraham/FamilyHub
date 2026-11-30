import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeTodos, ids } from './fakes.ts';
import { Live, type LiveSocket } from './live.ts';
import { SignedOut, TICKED_OFF_SHOWN_FOR, UNDO_FOR } from './synced.svelte.ts';
import { TodoList } from './todos.svelte.ts';

// Friday 27 November 2026, mid-morning, on the phone's own clock.
const NOW = new Date(2026, 10, 27, 10, 0);

/** Each group as its title and its To-dos, marked [x] when done, with how late and the repeat in words. */
const shown = (list: TodoList) =>
	list.groups.map((group) => [
		group.title,
		group.todos.map(
			(todo) =>
				(todo.tickedOff ? '[x] ' : '') +
				todo.text +
				(todo.late ? ` (${todo.late})` : '') +
				(todo.repeatWords ? ` · ${todo.repeatWords}` : '')
		)
	]);

type Seed = { text: string; due?: string; repeat?: string };

async function setUp(...start: Seed[]) {
	const backend = new FakeTodos();
	start.forEach((seed, n) => backend.elsewhere({ type: 'add_todo', todo_id: `t${n + 1}`, ...seed }));
	const onchange = vi.fn();
	const list = new TodoList(backend, { onchange, newId: ids() });
	await list.load();
	return { backend, list, onchange };
}

/** Lets the background sends and catch-ups finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('the To-dos, grouped by when they are due (board A)', () => {
	it('shows Overdue with how late, Today, No date, then each date coming up, and each repeat once in words', async () => {
		const { list } = await setUp(
			{ text: 'Book the car’s MOT', due: '2026-11-30' },
			{ text: 'Fix the gate latch' },
			{ text: 'Renew the car insurance', due: '2026-11-24' },
			{ text: 'Enter meter readings', due: '2026-11-26', repeat: 'FREQ=MONTHLY;BYMONTHDAY=26' },
			{ text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' },
			{ text: 'Change the water filter', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' },
			{ text: 'Pay the window cleaner', due: '2026-11-27' },
			{ text: 'Return library books' }
		);

		expect(shown(list)).toEqual([
			[
				'Overdue',
				['Renew the car insurance (3 days late)', 'Enter meter readings (1 day late) · Every month on the 26th']
			],
			['Today', ['Pay the window cleaner', 'Put the bins out · Every week on Friday']],
			['No date', ['Fix the gate latch', 'Return library books']],
			['Mon 30 Nov', ['Book the car’s MOT']],
			['Mon 7 Dec', ['Change the water filter · Every month on the first Monday']]
		]);
		expect(list.groups.map((group) => group.overdue)).toEqual([true, false, false, false, false]);
		expect(list.due).toBe(4);
	});

	it('moves on to the next day at midnight, with the clock', async () => {
		const { list } = await setUp({ text: 'Pay the window cleaner', due: '2026-11-27' });

		await vi.advanceTimersByTimeAsync(14 * 60 * 60_000);

		expect(shown(list)).toEqual([['Overdue', ['Pay the window cleaner (1 day late)']]]);
	});

	it('is empty with nothing to do', async () => {
		const { list } = await setUp();

		expect(list.empty).toBe(true);
		expect(list.groups).toEqual([]);
		expect(list.due).toBe(0);
	});
});

describe('adding and editing', () => {
	it('adds a To-do with a date and a weekly repeat in one add_todo, and shows it straight away', async () => {
		const { list, backend } = await setUp();

		expect(list.add({ text: ' Put the bins out ', due: '2026-12-04', repeat: 'FREQ=WEEKLY;BYDAY=FR' })).toBe(true);

		expect(shown(list)).toEqual([['Fri 4 Dec', ['Put the bins out · Every week on Friday']]]);
		await settle();
		expect(backend.sent).toEqual([
			[
				{
					id: 'id-1',
					type: 'add_todo',
					todo_id: 'id-2',
					text: 'Put the bins out',
					due: '2026-12-04',
					repeat: 'FREQ=WEEKLY;BYDAY=FR'
				}
			]
		]);
		expect(shown(list)).toEqual([['Fri 4 Dec', ['Put the bins out · Every week on Friday']]]);
	});

	it('adds one with no date and no repeat, leaving both out', async () => {
		const { list, backend } = await setUp();

		list.add({ text: 'Fix the gate latch', due: null, repeat: null });
		await settle();

		expect(backend.sent.flat()).toEqual([
			{ id: 'id-1', type: 'add_todo', todo_id: 'id-2', text: 'Fix the gate latch' }
		]);
	});

	it("doesn't add empty text, or a repeat with no date", async () => {
		const { list, backend } = await setUp();

		expect(list.add({ text: '  ', due: null, repeat: null })).toBe(false);
		expect(list.add({ text: 'Bins', due: null, repeat: 'FREQ=DAILY' })).toBe(false);
		await settle();

		expect(backend.sent).toEqual([]);
	});

	it('edits the text, date and repeat in one edit_todo, with only what changed', async () => {
		const { list, backend } = await setUp({ text: 'Bins', due: '2026-11-27' });

		expect(list.edit('t1', { text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' })).toBe(true);

		expect(shown(list)).toEqual([['Today', ['Put the bins out · Every week on Friday']]]);
		await settle();
		expect(backend.sent.flat()).toEqual([
			{ id: 'id-1', type: 'edit_todo', todo_id: 't1', text: 'Put the bins out', repeat: 'FREQ=WEEKLY;BYDAY=FR' }
		]);
	});

	it('takes the date off with null, and sends nothing when nothing changed', async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch', due: '2026-11-30' });

		expect(list.edit('t1', { text: 'Fix the gate latch ', due: '2026-11-30', repeat: null })).toBe(false);
		expect(list.edit('t1', { text: 'Fix the gate latch', due: null, repeat: null })).toBe(true);
		await settle();

		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'edit_todo', todo_id: 't1', due: null }]);
		expect(shown(list)).toEqual([['No date', ['Fix the gate latch']]]);
	});

	it('stops a repeat with repeat null, keeping this one', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});

		list.edit('t1', { text: 'Put the bins out', due: '2026-11-27', repeat: null });
		await settle();

		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'edit_todo', todo_id: 't1', repeat: null }]);
		expect(shown(list)).toEqual([['Today', ['Put the bins out']]]);
	});

	it('shows an edit that would leave a repeat with no date changing nothing, as the backend does', async () => {
		const backend = new FakeTodos();
		const list = new TodoList(backend, { newId: ids() });
		list.restore({
			seq: 1,
			known: {
				t1: {
					id: 't1',
					text: 'Put the bins out',
					due: '2026-11-27',
					repeat: 'FREQ=WEEKLY;BYDAY=FR',
					tickedOff: false,
					tickedOffAt: null,
					doneOccurrence: null,
					doneAt: null,
					seq: 1
				}
			},
			queue: [{ op: { id: 'op-1', type: 'edit_todo', todo_id: 't1', due: null }, at: Date.now() }],
			gone: []
		});

		expect(shown(list)).toEqual([['Today', ['Put the bins out · Every week on Friday']]]);
		list.stop();
	});
});

describe('ticking off', () => {
	it('shows a one-off done for 10 minutes, then drops it', async () => {
		const { list, backend } = await setUp({ text: 'Pay the window cleaner', due: '2026-11-27' });

		list.toggle('t1');
		expect(shown(list)).toEqual([['Today', ['[x] Pay the window cleaner']]]);
		expect(list.due).toBe(0);
		await settle();
		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'tick', todo_id: 't1' }]);

		await vi.advanceTimersByTimeAsync(TICKED_OFF_SHOWN_FOR + 30_000);
		expect(list.groups).toEqual([]);
	});

	it('shows a repeating one done, and then at its next date', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});

		list.toggle('t1');
		expect(shown(list)).toEqual([['Today', ['[x] Put the bins out · Every week on Friday']]]);
		await settle();
		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'tick', todo_id: 't1', occurrence: '2026-11-27' }]);
		expect(shown(list)).toEqual([['Today', ['[x] Put the bins out · Every week on Friday']]]);

		await vi.advanceTimersByTimeAsync(TICKED_OFF_SHOWN_FOR + 30_000);
		expect(shown(list)).toEqual([['Fri 4 Dec', ['Put the bins out · Every week on Friday']]]);
	});

	it('unticks a repeating one just done, putting it back on this date', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});

		list.toggle('t1');
		await settle();
		list.toggle('t1');
		expect(shown(list)).toEqual([['Today', ['Put the bins out · Every week on Friday']]]);
		await settle();

		expect(backend.sent.flat().map((op) => op.type)).toEqual(['tick', 'untick']);
		expect(backend.todos.get('t1')?.due).toBe('2026-11-27');
		expect(shown(list)).toEqual([['Today', ['Put the bins out · Every week on Friday']]]);
	});

	it('moves a repeating one on once when two phones tick the same occurrence', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});
		backend.elsewhere({ type: 'tick', todo_id: 't1', occurrence: '2026-11-27' });

		list.toggle('t1');
		await settle();

		expect(backend.todos.get('t1')?.due).toBe('2026-12-04');
	});

	it('unticks straight away', async () => {
		const { list, backend } = await setUp({ text: 'Pay the window cleaner', due: '2026-11-27' });

		list.toggle('t1');
		list.toggle('t1');
		await settle();

		expect(backend.sent.flat().map((op) => op.type)).toEqual(['tick', 'untick']);
		expect(shown(list)).toEqual([['Today', ['Pay the window cleaner']]]);
	});
});

describe('removing, skipping and stopping (board D)', () => {
	it('removes a one-off straight away, and sends the remove once Undo has gone', async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch' }, { text: 'Return library books' });

		list.remove('t1');

		expect(shown(list)).toEqual([['No date', ['Return library books']]]);
		expect(list.undoable).toBe('Fix the gate latch');
		await vi.advanceTimersByTimeAsync(UNDO_FOR - 100);
		expect(backend.sent).toEqual([]);

		await vi.advanceTimersByTimeAsync(200);
		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'remove', todo_id: 't1' }]);
		expect(list.undoable).toBeNull();
	});

	it('puts it back on Undo, sending nothing', async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch' });

		list.remove('t1');
		list.undo();
		await vi.advanceTimersByTimeAsync(UNDO_FOR + 100);

		expect(backend.sent).toEqual([]);
		expect(shown(list)).toEqual([['No date', ['Fix the gate latch']]]);
	});

	it('skips this one: the next date, shown straight away, with skip_occurrence', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});

		expect(list.next('t1')).toBe('2026-12-04');
		list.skip('t1');

		expect(shown(list)).toEqual([['Fri 4 Dec', ['Put the bins out · Every week on Friday']]]);
		await settle();
		expect(backend.sent.flat()).toEqual([
			{ id: 'id-1', type: 'skip_occurrence', todo_id: 't1', occurrence: '2026-11-27' }
		]);
		expect(shown(list)).toEqual([['Fri 4 Dec', ['Put the bins out · Every week on Friday']]]);
	});

	it('stops repeating: gone, with stop_repeating', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});

		list.stopRepeating('t1');

		expect(list.groups).toEqual([]);
		await settle();
		expect(backend.sent.flat()).toEqual([{ id: 'id-1', type: 'stop_repeating', todo_id: 't1' }]);
		expect(list.groups).toEqual([]);
	});

	it("doesn't skip or stop a one-off", async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch' });

		expect(list.next('t1')).toBeNull();
		list.skip('t1');
		list.stopRepeating('t1');
		await settle();

		expect(backend.sent).toEqual([]);
	});
});

describe('with no signal, and changes made elsewhere', () => {
	it('keeps changes waiting with no signal, marked, and sends them when the signal is back', async () => {
		const { list, backend } = await setUp({
			text: 'Put the bins out',
			due: '2026-11-27',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});
		backend.failing = new TypeError('Failed to fetch');

		list.skip('t1');
		list.add({ text: 'Fix the gate latch', due: null, repeat: null });
		await settle();

		expect(list.reach).toBe('offline');
		expect(list.waiting).toBe(2);
		expect(list.groups.flatMap((group) => group.todos.map((todo) => [todo.text, todo.waiting]))).toEqual([
			['Fix the gate latch', true],
			['Put the bins out', true]
		]);

		backend.failing = null;
		await vi.advanceTimersByTimeAsync(1_000);

		expect(list.reach).toBe('ok');
		expect(list.waiting).toBe(0);
		expect(backend.todos.get('t1')?.due).toBe('2026-12-04');
		expect(shown(list)).toEqual([
			['No date', ['Fix the gate latch']],
			['Fri 4 Dec', ['Put the bins out · Every week on Friday']]
		]);
	});

	it('keeps changes until signing in again, when sign-in has run out', async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch' });
		backend.failing = new SignedOut();

		list.toggle('t1');
		await settle();

		expect(list.reach).toBe('signed-out');
		expect(list.waiting).toBe(1);
	});

	it('shows a change made elsewhere when a live update says the To-dos changed, without a reload', async () => {
		const { list, backend } = await setUp({ text: 'Fix the gate latch' });
		const sockets: LiveSocket[] = [];
		const live = new Live({
			liveUrl: async () => 'wss://live.example/client',
			onchanged: (changed, seq) => {
				if (changed === 'todos') void list.heard(seq);
			},
			onconnected: () => void list.catchUp(),
			onsignedout: () => list.signedOut(),
			open: () => {
				const socket: LiveSocket = { onopen: null, onmessage: null, onclose: null, close: () => {} };
				sockets.push(socket);
				return socket;
			}
		});
		live.start();
		await settle();
		sockets[0]!.onopen?.();
		backend.elsewhere({ type: 'add_todo', todo_id: 'hub-1', text: 'Return library books' });
		sockets[0]!.onmessage?.({ data: JSON.stringify({ list: 'todos', seq: backend.seq }) });
		await settle();

		expect(shown(list)).toEqual([['No date', ['Fix the gate latch', 'Return library books']]]);
		live.stop();
	});

	it('keeps what it heard and what is waiting for the next opening, and starts from it', async () => {
		const { list, backend, onchange } = await setUp({ text: 'Fix the gate latch' });
		backend.failing = new TypeError('Failed to fetch');
		list.add({ text: 'Return library books', due: '2026-11-30', repeat: null });
		await settle();
		expect(onchange).toHaveBeenCalled();
		const saved = list.snapshot();
		list.stop();

		const reopened = new TodoList(backend, { newId: ids() });
		reopened.restore(saved);

		expect(shown(reopened)).toEqual([
			['No date', ['Fix the gate latch']],
			['Mon 30 Nov', ['Return library books']]
		]);
		expect(reopened.waiting).toBe(1);
		reopened.stop();
	});
});
