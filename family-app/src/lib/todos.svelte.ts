// To-dos on the phone (AB#120, design mockup boards A to D): the backend's To-dos (backend/README.md, To-dos), with
// the phone's own changes shown on top straight away, queued, sent and kept as the Shopping list's are
// (synced.svelte.ts). They're grouped by when they're due: Overdue, with how late; Today; No date; then each date
// coming up. A repeating To-do shows once, at its current date, with its repeat in words (AB#119). Ticking one
// off shows that occurrence done for 10 minutes, as a one-off is, then the To-do at its next date. The backend
// moves it on straight away, keeping the occurrence just done as done_occurrence and done_at for those 10 minutes.

import { SvelteSet } from 'svelte/reactivity';
import { describeRepeat, dayTitle, lateBy, nextDue, todayOf } from './repeats.ts';
import { Synced, TICKED_OFF_SHOWN_FOR, validText, type SyncApi } from './synced.svelte.ts';

/** A To-do as GET /lists/todos/items gives it. */
export interface ServerTodo {
	id: string;
	text: string;
	/** The Household's local date as YYYY-MM-DD, or null for none. */
	due: string | null;
	/** Its repeat, as an RRULE, or null for a one-off (AB#119). */
	repeat?: string | null;
	/** A one-off's tick. A repeating To-do is never ticked off: its occurrences are. */
	ticked_off: boolean;
	ticked_off_at: string | null;
	/** A repeating To-do's occurrence just ticked off, and when, for 10 minutes (AB#119). */
	done_occurrence?: string | null;
	done_at?: string | null;
	removed: boolean;
	seq: number;
}

export interface TodoChanges {
	todos: ServerTodo[];
	seq: number;
}

export type TodoOperation =
	| { id: string; type: 'add_todo'; todo_id: string; text: string; due?: string; repeat?: string }
	| { id: string; type: 'edit_todo'; todo_id: string; text?: string; due?: string | null; repeat?: string | null }
	/** A repeating To-do's tick or skip says which occurrence it was for, so two phones don't move it on twice. */
	| { id: string; type: 'tick' | 'skip_occurrence'; todo_id: string; occurrence?: string }
	| { id: string; type: 'untick' | 'remove' | 'stop_repeating'; todo_id: string };

/** The backend's To-dos. */
export type TodoApi = SyncApi<TodoOperation, TodoChanges>;

/** A To-do as the list shows it. */
export interface ShownTodo {
	id: string;
	text: string;
	due: string | null;
	repeat: string | null;
	/** The repeat in words, such as "Every week on Friday". */
	repeatWords: string | null;
	tickedOff: boolean;
	/** "3 days late", for one that's overdue. */
	late: string | null;
	/** A change to it hasn't reached the backend yet (screen F's "waiting"). */
	waiting: boolean;
}

export interface TodoGroup {
	/** Overdue, Today, No date, or a date coming up as "Mon 30 Nov". */
	title: string;
	overdue: boolean;
	todos: ShownTodo[];
}

/** A To-do's text, date and repeat, as added or edited. */
export interface TodoFields {
	text: string;
	due: string | null;
	repeat: string | null;
}

/** What the phone keeps of the To-dos between openings: what it last heard, and what it hasn't sent. */
export interface SavedTodos {
	seq: number;
	known: Record<string, Known>;
	queue: { op: TodoOperation; at: number }[];
	gone: string[];
}

interface Known {
	id: string;
	text: string;
	due: string | null;
	repeat: string | null;
	tickedOff: boolean;
	tickedOffAt: number | null;
	/** A repeating To-do's occurrence just done, and when: shown done until its 10 minutes are up. */
	doneOccurrence: string | null;
	doneAt: number | null;
	/** The backend's number for its last change, so an answer that arrives late doesn't undo a newer one. */
	seq: number;
}

/** The text, date and repeat the backend would accept, or null: a repeat needs a date. */
function validFields({ text, due, repeat }: TodoFields): TodoFields | null {
	const valid = validText(text);
	if (!valid || (repeat && !due)) return null;
	return { text: valid, due, repeat };
}

export class TodoList extends Synced<TodoOperation, TodoChanges> {
	#known: Record<string, Known> = $state({});
	// Removed for good, so an answer that arrives late can't bring a To-do back.
	#gone = new SvelteSet<string>();

	/** The phone's date, which moves on with the list's clock. */
	readonly today: string = $derived(todayOf(this.now));
	readonly #todos: ShownTodo[] = $derived.by(() => this.#view());
	/** Overdue, Today, No date, then each date coming up (board A). Empty groups aren't shown. */
	readonly groups: TodoGroup[] = $derived.by(() => this.#group());
	/** How many are overdue or due today and not done: board A's "3 due". */
	readonly due: number = $derived(
		this.#todos.filter((todo) => !todo.tickedOff && todo.due !== null && todo.due <= this.today).length
	);
	readonly empty: boolean = $derived(this.#todos.length === 0);

	/**
	 * Starts from the phone's copy, with no wait for the backend, or from nothing. refresh() then catches up and
	 * sends.
	 */
	restore(saved: SavedTodos | undefined): void {
		this.startClock();
		if (!saved) return;
		this.#known = structuredClone(saved.known);
		this.queue = structuredClone(saved.queue);
		this.#gone.clear();
		for (const id of saved.gone) this.#gone.add(id);
		this.seq = saved.seq;
	}

	/** What to keep on the phone. A remove waiting for its Undo isn't in it: it's sent when the app's put away. */
	snapshot(): SavedTodos {
		return {
			seq: this.seq,
			known: $state.snapshot(this.#known),
			queue: $state.snapshot(this.queue),
			gone: [...this.#gone]
		};
	}

	/** The To-do as shown, if it is. */
	find(id: string): ShownTodo | undefined {
		return this.#todos.find((todo) => todo.id === id);
	}

	/** Adds a To-do, with a date and a repeat if given. Empty or too-long text, or a repeat with no date, adds nothing. */
	add(fields: TodoFields): boolean {
		const valid = validFields(fields);
		if (!valid) return false;
		this.push({
			id: this.newId(),
			type: 'add_todo',
			todo_id: this.newId(),
			text: valid.text,
			...(valid.due ? { due: valid.due } : {}),
			...(valid.repeat ? { repeat: valid.repeat } : {})
		});
		return true;
	}

	/** Changes what's changed of the text, date and repeat, in one edit_todo. Nothing changed sends nothing. */
	edit(id: string, fields: TodoFields): boolean {
		const todo = this.find(id);
		const valid = validFields(fields);
		if (!todo || !valid) return false;
		const changed: { text?: string; due?: string | null; repeat?: string | null } = {};
		if (valid.text !== todo.text) changed.text = valid.text;
		if (valid.due !== todo.due) changed.due = valid.due;
		if (valid.repeat !== todo.repeat) changed.repeat = valid.repeat;
		if (!Object.keys(changed).length) return false;
		this.push({ id: this.newId(), type: 'edit_todo', todo_id: id, ...changed });
		return true;
	}

	toggle(id: string): void {
		const todo = this.find(id);
		if (!todo) return;
		if (todo.tickedOff) this.push({ id: this.newId(), type: 'untick', todo_id: id });
		else this.push({ id: this.newId(), type: 'tick', todo_id: id, ...this.#occurrence(todo) });
	}

	/** Where a repeating To-do would go if this occurrence were skipped: board D's "Next: Fri 4 Dec". */
	next(id: string): string | null {
		const todo = this.find(id);
		return todo?.repeat && todo.due ? nextDue(todo.repeat, todo.due, this.today) : null;
	}

	/** Moves a repeating To-do on to its next date, without counting this one as done. */
	skip(id: string): void {
		const todo = this.find(id);
		if (todo?.repeat && !todo.tickedOff) {
			this.push({ id: this.newId(), type: 'skip_occurrence', todo_id: id, ...this.#occurrence(todo) });
		}
	}

	/** Takes a repeating To-do off for good. */
	stopRepeating(id: string): void {
		if (this.find(id)?.repeat) this.push({ id: this.newId(), type: 'stop_repeating', todo_id: id });
	}

	/** Takes a To-do off straight away, and sends the remove once its Undo has gone. */
	remove(id: string): void {
		const todo = this.find(id);
		if (!todo) return;
		this.hold({ id: this.newId(), type: 'remove', todo_id: id }, todo.text);
	}

	#occurrence(todo: ShownTodo): { occurrence?: string } {
		return todo.repeat && todo.due ? { occurrence: todo.due } : {};
	}

	protected forget(): void {
		this.#known = {};
	}

	protected merge(changes: TodoChanges): void {
		for (const todo of changes.todos) {
			const known = this.#known[todo.id];
			if (todo.removed || this.#gone.has(todo.id)) {
				this.#gone.add(todo.id);
				delete this.#known[todo.id];
			} else if (!known || todo.seq >= known.seq) {
				this.#known[todo.id] = {
					id: todo.id,
					text: todo.text,
					due: todo.due,
					repeat: todo.repeat ?? null,
					tickedOff: todo.ticked_off,
					tickedOffAt: todo.ticked_off_at ? Date.parse(todo.ticked_off_at) : null,
					doneOccurrence: todo.done_occurrence ?? null,
					doneAt: todo.done_at ? Date.parse(todo.done_at) : null,
					seq: todo.seq
				};
			}
		}
		this.seq = Math.max(this.seq, changes.seq);
	}

	/** What the backend would make of the phone's unsent changes, over what it last said. */
	#replayed(): Record<string, Known> {
		const todos: Record<string, Known> = {};
		for (const [id, todo] of Object.entries(this.#known)) todos[id] = { ...todo };
		// As the backend does it: the occurrence must still be the current one.
		const current = (todo: Known | undefined, occurrence?: string) =>
			todo && (occurrence === undefined || occurrence === todo.due) ? todo : undefined;
		const moveOn = (todo: Known) => {
			if (todo.repeat && todo.due) todo.due = nextDue(todo.repeat, todo.due, this.today) ?? todo.due;
		};
		for (const { op, at } of this.unsent()) {
			const todo = todos[op.todo_id];
			switch (op.type) {
				case 'add_todo':
					if (!todo && !this.#gone.has(op.todo_id)) {
						todos[op.todo_id] = {
							id: op.todo_id,
							text: op.text,
							due: op.due ?? null,
							repeat: op.repeat ?? null,
							tickedOff: false,
							tickedOffAt: null,
							doneOccurrence: null,
							doneAt: null,
							seq: 0
						};
					}
					break;
				case 'edit_todo': {
					if (!todo) break;
					const due = op.due !== undefined ? op.due : todo.due;
					const repeat = op.repeat !== undefined ? op.repeat : todo.repeat;
					// An edit that would leave a repeat with no date changes nothing, as at the backend (Ross, AB#119).
					if (repeat && !due) break;
					if (op.text !== undefined) todo.text = op.text;
					Object.assign(todo, { due, repeat });
					Object.assign(todo, { doneOccurrence: null, doneAt: null });
					break;
				}
				case 'tick': {
					const ticked = current(todo, op.occurrence);
					if (!ticked) break;
					if (ticked.repeat && ticked.due) {
						Object.assign(ticked, { doneOccurrence: ticked.due, doneAt: at });
						moveOn(ticked);
					} else {
						Object.assign(ticked, { tickedOff: true, tickedOffAt: at });
					}
					break;
				}
				case 'untick':
					if (todo?.doneOccurrence) {
						Object.assign(todo, { due: todo.doneOccurrence, doneOccurrence: null, doneAt: null });
					} else if (todo) {
						Object.assign(todo, { tickedOff: false, tickedOffAt: null });
					}
					break;
				case 'skip_occurrence': {
					const skipped = current(todo, op.occurrence);
					if (skipped) moveOn(skipped);
					break;
				}
				case 'remove':
				case 'stop_repeating':
					delete todos[op.todo_id];
					break;
			}
		}
		return todos;
	}

	#view(): ShownTodo[] {
		const unsent = this.queue.map(({ op }) => op.todo_id);
		return Object.values(this.#replayed())
			.flatMap((todo) => {
				const shownFor = (at: number | null) => (at ?? 0) > this.now - TICKED_OFF_SHOWN_FOR;
				// A repeating To-do's occurrence just done shows done in its place, then the To-do at its next date.
				if (todo.doneOccurrence && shownFor(todo.doneAt)) {
					return [{ ...todo, due: todo.doneOccurrence, tickedOff: true }];
				}
				return !todo.tickedOff || shownFor(todo.tickedOffAt) ? [todo] : [];
			})
			.map((todo) => ({
				id: todo.id,
				text: todo.text,
				due: todo.due,
				repeat: todo.repeat,
				repeatWords: todo.repeat && todo.due ? describeRepeat(todo.repeat, todo.due) : null,
				tickedOff: todo.tickedOff,
				late: !todo.tickedOff && todo.due && todo.due < this.today ? lateBy(todo.due, this.today) : null,
				waiting: unsent.includes(todo.id)
			}));
	}

	#group(): TodoGroup[] {
		const today = this.today;
		// By date, those with none first, then by their words.
		const sorted = this.#todos.toSorted(
			(a, b) => (a.due ?? '').localeCompare(b.due ?? '') || a.text.localeCompare(b.text, 'en-GB')
		);
		const group = (title: string, todos: ShownTodo[], overdue = false): TodoGroup[] =>
			todos.length ? [{ title, overdue, todos }] : [];
		const coming = sorted.filter((todo) => todo.due !== null && todo.due > today);
		const dates = coming.map((todo) => todo.due!).filter((date, i, all) => all.indexOf(date) === i);
		return [
			...group(
				'Overdue',
				sorted.filter((todo) => todo.due !== null && todo.due < today),
				true
			),
			...group(
				'Today',
				sorted.filter((todo) => todo.due === today)
			),
			...group(
				'No date',
				sorted.filter((todo) => todo.due === null)
			),
			...dates.flatMap((date) =>
				group(
					dayTitle(date),
					coming.filter((todo) => todo.due === date)
				)
			)
		];
	}
}
