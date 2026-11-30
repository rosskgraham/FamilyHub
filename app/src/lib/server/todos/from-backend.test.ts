import { describe, expect, it } from 'vitest';
import { toOperation, toTodos, withOperations, type BackendTodo, type TodoOperation } from './from-backend.ts';

// Friday 27 November 2026, at 17:05 in the UK, as on boards F and G.
const NOW = new Date('2026-11-27T17:05:00Z');
const TODAY = '2026-11-27';
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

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

// An operation before it's given its id, for each kind of operation.
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

const bins = todo('Put the bins out', { due: TODAY, repeat: 'FREQ=WEEKLY;BYDAY=FR' });

describe('toTodos', () => {
	it('shows a repeating To-do once, at its current date, with its repeat in words and its next date (board F)', () => {
		expect(toTodos([bins], NOW, TODAY)).toEqual([
			{
				id: 'Put the bins out',
				text: 'Put the bins out',
				due: TODAY,
				tickedOff: false,
				repeat: 'FREQ=WEEKLY;BYDAY=FR',
				repeatWords: 'Every week on Friday',
				next: '2026-12-04'
			}
		]);
	});

	it('gives a one-off no repeat and no next date', () => {
		expect(toTodos([todo('Fix the gate latch')], NOW, TODAY)[0]).toMatchObject({
			due: null,
			repeat: null,
			repeatWords: null,
			next: null
		});
	});

	it('shows a repeating To-do’s occurrence just done, done in its place, for 10 minutes, then at its next date', () => {
		const done = todo('Put the bins out', {
			due: '2026-12-04',
			repeat: 'FREQ=WEEKLY;BYDAY=FR',
			done_occurrence: TODAY,
			done_at: minutesAgo(3)
		});
		expect(toTodos([done], NOW, TODAY)[0]).toMatchObject({ due: TODAY, tickedOff: true });
		const later = { ...done, done_at: minutesAgo(11) };
		expect(toTodos([later], NOW, TODAY)[0]).toMatchObject({ due: '2026-12-04', tickedOff: false, next: '2026-12-11' });
	});

	it('keeps a one-off ticked off in the last 10 minutes, and drops it after', () => {
		const ticked = (minutes: number) =>
			todo('Pay the window cleaner', { ticked_off: true, ticked_off_at: minutesAgo(minutes) });
		expect(toTodos([ticked(9)], NOW, TODAY).map((t) => t.tickedOff)).toEqual([true]);
		expect(toTodos([ticked(11)], NOW, TODAY)).toEqual([]);
	});

	it('puts To-dos in order of when they’re due, undated last, then by their words', () => {
		const todos = [
			todo('Undated'),
			todo('Later', { due: '2026-12-07' }),
			todo('Sooner b', { due: '2026-11-30' }),
			todo('Sooner a', { due: '2026-11-30' })
		];
		expect(toTodos(todos, NOW, TODAY).map((t) => t.text)).toEqual(['Sooner a', 'Sooner b', 'Later', 'Undated']);
	});

	it('leaves out a removed To-do, should one come', () => {
		expect(toTodos([todo('Gone', { removed: true })], NOW, TODAY)).toEqual([]);
	});
});

describe('toOperation', () => {
	let n = 0;
	const newId = () => `id-${++n}`;

	it.each([
		[
			{ action: 'add', text: 'Book the MOT', due: '2026-11-30' },
			{ type: 'add_todo', text: 'Book the MOT', due: '2026-11-30' }
		],
		[
			{ action: 'add', text: 'Fix the gate latch', due: null },
			{ type: 'add_todo', text: 'Fix the gate latch' }
		],
		[
			{ action: 'add', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' },
			{ type: 'add_todo', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }
		],
		[
			{ action: 'add', text: 'Fix the gate latch', due: null, repeat: null },
			{ type: 'add_todo', text: 'Fix the gate latch' }
		],
		[
			{ action: 'edit', id: 't1', text: 'Change the water filter' },
			{ type: 'edit_todo', todo_id: 't1', text: 'Change the water filter' }
		],
		[
			{ action: 'edit', id: 't1', due: null, repeat: null },
			{ type: 'edit_todo', todo_id: 't1', due: null, repeat: null }
		],
		[
			{ action: 'edit', id: 't1', due: '2026-12-09', repeat: 'FREQ=WEEKLY;BYDAY=WE' },
			{ type: 'edit_todo', todo_id: 't1', due: '2026-12-09', repeat: 'FREQ=WEEKLY;BYDAY=WE' }
		],
		[
			{ action: 'tick', id: 't1', tickedOff: true },
			{ type: 'tick', todo_id: 't1' }
		],
		[
			{ action: 'tick', id: 't1', tickedOff: true, occurrence: TODAY },
			{ type: 'tick', todo_id: 't1', occurrence: TODAY }
		],
		[
			{ action: 'tick', id: 't1', tickedOff: false },
			{ type: 'untick', todo_id: 't1' }
		],
		[
			{ action: 'remove', id: 't1' },
			{ type: 'remove', todo_id: 't1' }
		],
		[
			{ action: 'skip', id: 't1', occurrence: TODAY },
			{ type: 'skip_occurrence', todo_id: 't1', occurrence: TODAY }
		],
		[
			{ action: 'stop-repeating', id: 't1' },
			{ type: 'stop_repeating', todo_id: 't1' }
		]
	] as const)('sends %j as %j', (change, operation) => {
		const op = toOperation(change, newId);
		expect(op).toMatchObject(operation);
		// Never more than the backend takes: an add's due date only when it has one, and no occurrence on an untick.
		expect(Object.keys(op).sort()).toEqual(
			['id', ...Object.keys(operation), ...(operation.type === 'add_todo' ? ['todo_id'] : [])].sort()
		);
	});

	it('makes each operation’s id, and an added To-do’s, on the Hub', () => {
		const op = toOperation({ action: 'add', text: 'Book the MOT', due: null }, newId);
		expect(op.id).toMatch(/^id-/);
		expect('todo_id' in op && op.todo_id).toMatch(/^id-/);
		expect('todo_id' in op && op.todo_id).not.toBe(op.id);
	});
});

describe('withOperations', () => {
	const at = NOW.toISOString();
	const replay = (todos: BackendTodo[], ops: WithoutId<TodoOperation>[]) =>
		withOperations(
			todos,
			ops.map((op, i) => ({ id: `op-${i}`, ...op }) as TodoOperation),
			TODAY,
			at
		);

	it('adds a To-do', () => {
		expect(replay([], [{ type: 'add_todo', todo_id: 'n1', text: 'Book the MOT', due: '2026-11-30' }])).toMatchObject([
			{ id: 'n1', text: 'Book the MOT', due: '2026-11-30', repeat: null, ticked_off: false }
		]);
	});

	it('adds a repeating To-do with its repeat', () => {
		const added = replay(
			[],
			[
				{
					type: 'add_todo',
					todo_id: 'n1',
					text: 'Descale the kettle',
					due: '2026-12-07',
					repeat: 'FREQ=MONTHLY;BYDAY=1MO'
				}
			]
		);
		expect(added).toMatchObject([{ id: 'n1', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }]);
	});

	it('edits only what an edit sends: a null takes the date or repeat off', () => {
		expect(replay([bins], [{ type: 'edit_todo', todo_id: bins.id, text: 'Bins out' }])[0]).toMatchObject({
			text: 'Bins out',
			due: TODAY,
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		});
		expect(replay([bins], [{ type: 'edit_todo', todo_id: bins.id, repeat: null }])[0]).toMatchObject({
			due: TODAY,
			repeat: null
		});
		expect(replay([bins], [{ type: 'edit_todo', todo_id: bins.id, due: null, repeat: null }])[0]).toMatchObject({
			due: null,
			repeat: null
		});
		const latch = todo('Fix the gate latch');
		expect(
			replay(
				[latch],
				[{ type: 'edit_todo', todo_id: latch.id, due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }]
			)[0]
		).toMatchObject({ due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' });
	});

	it('changes nothing for an edit that would leave a repeat with no date, as at the backend', () => {
		expect(replay([bins], [{ type: 'edit_todo', todo_id: bins.id, text: 'Bins out', due: null }])).toEqual([bins]);
		const latch = todo('Fix the gate latch');
		expect(replay([latch], [{ type: 'edit_todo', todo_id: latch.id, repeat: 'FREQ=DAILY' }])).toEqual([latch]);
	});

	it('takes back a repeating To-do’s occurrence just done when its date or repeat is edited, as at the backend', () => {
		const done = { ...bins, due: '2026-12-04', done_occurrence: TODAY, done_at: at };
		expect(replay([done], [{ type: 'edit_todo', todo_id: bins.id, due: '2026-12-09' }])[0]).toMatchObject({
			due: '2026-12-09',
			repeat: 'FREQ=WEEKLY;BYDAY=FR',
			done_occurrence: null,
			done_at: null
		});
		expect(replay([done], [{ type: 'edit_todo', todo_id: bins.id, text: 'Bins out' }])[0]).toMatchObject({
			done_occurrence: TODAY
		});
	});

	it('ticks off a one-off now, and unticks it', () => {
		const ticked = replay([todo('t1')], [{ type: 'tick', todo_id: 't1' }]);
		expect(ticked[0]).toMatchObject({ ticked_off: true, ticked_off_at: at });
		expect(replay(ticked, [{ type: 'untick', todo_id: 't1' }])[0]).toMatchObject({ ticked_off: false });
	});

	it('marks a repeating To-do’s occurrence done and moves it on, as the backend does; untick puts it back', () => {
		const ticked = replay([bins], [{ type: 'tick', todo_id: bins.id, occurrence: TODAY }]);
		expect(ticked[0]).toMatchObject({ due: '2026-12-04', done_occurrence: TODAY, done_at: at, ticked_off: false });
		expect(replay(ticked, [{ type: 'untick', todo_id: bins.id }])[0]).toMatchObject({
			due: TODAY,
			done_occurrence: null
		});
	});

	it('skips an occurrence to the next date without counting it done', () => {
		expect(replay([bins], [{ type: 'skip_occurrence', todo_id: bins.id, occurrence: TODAY }])[0]).toMatchObject({
			due: '2026-12-04',
			done_occurrence: null
		});
	});

	it('changes nothing for a tick or skip of an occurrence that isn’t the current one any more', () => {
		const moved = { ...bins, due: '2026-12-04' };
		expect(replay([moved], [{ type: 'tick', todo_id: bins.id, occurrence: TODAY }])).toEqual([moved]);
		expect(replay([moved], [{ type: 'skip_occurrence', todo_id: bins.id, occurrence: TODAY }])).toEqual([moved]);
	});

	it('takes a To-do off for a remove or a stop repeating', () => {
		expect(
			replay(
				[bins, todo('t1')],
				[
					{ type: 'stop_repeating', todo_id: bins.id },
					{ type: 'remove', todo_id: 't1' }
				]
			)
		).toEqual([]);
	});

	it('never changes the To-dos it was given', () => {
		const todos = [bins];
		replay(todos, [{ type: 'skip_occurrence', todo_id: bins.id, occurrence: TODAY }]);
		expect(todos[0]!.due).toBe(TODAY);
	});
});
