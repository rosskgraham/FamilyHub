import { randomUUID } from 'node:crypto';
import { describeRepeat, nextDue } from '#lib/repeats.ts';
import { compareDue, type Todo, type TodoChange } from '#lib/todos.ts';
import type { DayKey } from '#lib/time.ts';
import { TICKED_MS } from '../lists/list.ts';

/** A To-do as GET /lists/todos/items gives it. See backend/README.md (To-dos). */
export interface BackendTodo {
	id: string;
	text: string;
	/** The Household's local date as YYYY-MM-DD, or null for none. */
	due: string | null;
	/** Its repeat, as an RRULE, or null for a one-off (AB#119). */
	repeat: string | null;
	/** A one-off's tick. A repeating To-do is never ticked off: its occurrences are. */
	ticked_off: boolean;
	ticked_off_at: string | null;
	/** A repeating To-do's occurrence just ticked off, and when, for 10 minutes. */
	done_occurrence: string | null;
	done_at: string | null;
	removed: boolean;
	seq: number;
}

/**
 * A change as POST /lists/todos/operations takes it. Both ids are made on the Hub, so a resend changes nothing. A
 * repeating To-do's tick or skip says which occurrence it was for, so it never moves on twice.
 */
export type TodoOperation =
	| { id: string; type: 'add_todo'; todo_id: string; text: string; due?: string; repeat?: string }
	/** Changes only what it sends: a due date or repeat of null takes it off (AB#122). */
	| { id: string; type: 'edit_todo'; todo_id: string; text?: string; due?: string | null; repeat?: string | null }
	| { id: string; type: 'tick' | 'skip_occurrence'; todo_id: string; occurrence?: string }
	| { id: string; type: 'untick' | 'remove' | 'stop_repeating'; todo_id: string };

/** The operation for a change at the Hub. An added To-do gets its id here, so it never needs swapping for another. */
export function toOperation(change: TodoChange, newId: () => string = randomUUID): TodoOperation {
	const id = newId();
	const occurrence = (date?: string) => (date ? { occurrence: date } : {});
	switch (change.action) {
		case 'add':
			return {
				id,
				type: 'add_todo',
				todo_id: newId(),
				text: change.text,
				...(change.due ? { due: change.due } : {}),
				...(change.repeat ? { repeat: change.repeat } : {})
			};
		case 'edit': {
			const { action: _, id: todoId, ...edit } = change;
			return { id, type: 'edit_todo', todo_id: todoId, ...edit };
		}
		case 'tick':
			return change.tickedOff
				? { id, type: 'tick', todo_id: change.id, ...occurrence(change.occurrence) }
				: { id, type: 'untick', todo_id: change.id };
		case 'skip':
			return { id, type: 'skip_occurrence', todo_id: change.id, ...occurrence(change.occurrence) };
		case 'stop-repeating':
			return { id, type: 'stop_repeating', todo_id: change.id };
		case 'remove':
			return { id, type: 'remove', todo_id: change.id };
	}
}

/**
 * The To-dos as the backend will have them once the operations waiting are sent, worked out as it does (backend
 * README, Repeats): a tick or skip of an occurrence that isn't the current one any more changes nothing. `at` is when
 * a tick waiting to be sent counts as made, so it shows done until it's sent.
 */
export function withOperations(
	todos: BackendTodo[],
	operations: TodoOperation[],
	today: DayKey,
	at: string
): BackendTodo[] {
	const result = new Map(todos.map((t) => [t.id, { ...t }]));
	const current = (op: { todo_id: string; occurrence?: string }) => {
		const found = result.get(op.todo_id);
		return found && (op.occurrence === undefined || op.occurrence === found.due) ? found : undefined;
	};
	const moveOn = (todo: BackendTodo) => {
		if (todo.repeat && todo.due) todo.due = nextDue(todo.repeat, todo.due, today) ?? todo.due;
	};
	for (const op of operations) {
		const todo = result.get(op.todo_id);
		switch (op.type) {
			case 'add_todo':
				if (!todo)
					result.set(op.todo_id, {
						id: op.todo_id,
						text: op.text,
						due: op.due ?? null,
						repeat: op.repeat ?? null,
						ticked_off: false,
						ticked_off_at: null,
						done_occurrence: null,
						done_at: null,
						removed: false,
						seq: 0
					});
				break;
			case 'edit_todo':
				if (todo) edit(todo, op);
				break;
			case 'tick': {
				const ticked = current(op);
				if (ticked?.repeat && ticked.due) {
					Object.assign(ticked, { done_occurrence: ticked.due, done_at: at });
					moveOn(ticked);
				} else if (ticked) Object.assign(ticked, { ticked_off: true, ticked_off_at: at });
				break;
			}
			case 'untick':
				if (todo?.done_occurrence)
					Object.assign(todo, { due: todo.done_occurrence, done_occurrence: null, done_at: null });
				else if (todo) Object.assign(todo, { ticked_off: false, ticked_off_at: null });
				break;
			case 'skip_occurrence': {
				const skipped = current(op);
				if (skipped) moveOn(skipped);
				break;
			}
			case 'remove':
			case 'stop_repeating':
				result.delete(op.todo_id);
				break;
		}
	}
	return [...result.values()];
}

/**
 * An edit as the backend makes it (backend/familyhub_api/todos.py, _edited): only what it sends changes, and one that
 * would leave a repeat with no date changes nothing. A new date or repeat takes back an occurrence just done.
 */
function edit(todo: BackendTodo, op: Extract<TodoOperation, { type: 'edit_todo' }>): void {
	const due = op.due !== undefined ? op.due : todo.due;
	const repeat = op.repeat !== undefined ? op.repeat : todo.repeat;
	if (repeat && !due) return;
	if (due !== todo.due || repeat !== todo.repeat) Object.assign(todo, { done_occurrence: null, done_at: null });
	Object.assign(todo, { text: op.text ?? todo.text, due, repeat });
}

/**
 * To-dos as the screen shows them: those still to do, and those ticked off in the last 10 minutes, so a mis-tap can be
 * undone. A repeating To-do's occurrence just done shows done in its place for those 10 minutes, then the To-do at its
 * next date. In order of when they're due, undated last, then by their words.
 */
export function toTodos(todos: BackendTodo[], now: Date, today: DayKey): Todo[] {
	const recent = (at: string | null) => at !== null && now.getTime() - Date.parse(at) < TICKED_MS;
	return todos
		.filter((t) => !t.removed && (!t.ticked_off || recent(t.ticked_off_at)))
		.map((t): Todo => {
			const done = t.done_occurrence !== null && recent(t.done_at);
			const due = done ? t.done_occurrence : t.due;
			const tickedOff = done || t.ticked_off;
			return {
				id: t.id,
				text: t.text,
				due,
				tickedOff,
				repeat: t.repeat,
				repeatWords: t.repeat && due ? describeRepeat(t.repeat, due) : null,
				next: t.repeat && due && !tickedOff ? nextDue(t.repeat, due, today) : null
			};
		})
		.sort((a, b) => compareDue(a.due, b.due) || a.text.localeCompare(b.text, 'en-GB'));
}
