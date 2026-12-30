// For tests: the backend's Shopping list in memory, and ids made in order.
import type { HubPhoto, HubPhotoApi, PhotoOperation, PhotosCaughtUp } from './hub-photos.svelte.ts';
import { nextDue, todayOf } from './repeats.ts';
import type {
	RunningApi,
	RunningChanges,
	RunningOperation,
	ServerAthlete,
	ServerEvent,
	ServerResult
} from './running.svelte.ts';
import type { ServerTodo, TodoApi, TodoChanges, TodoOperation } from './todos.svelte.ts';
import {
	matchName,
	Rejected,
	placeIn,
	type Changes,
	type ItemOperation,
	type ListApi,
	type Operation,
	type ServerItem,
	type ServerShop
} from './shopping.svelte.ts';

/** The backend's Shopping list in memory, merging as backend/familyhub_api/lists.py does. */
export class FakeBackend implements ListApi {
	items = new Map<string, ServerItem>();
	shops = new Map<string, ServerShop>();
	seq = 0;
	applied = new Set<string>();
	sent: Operation[][] = [];
	failing: Error | null = null;
	failChanges: Error | null = null;
	/** The regulars, best first, as the backend works them out from the log (#109), and every limit asked for. */
	regularNames: string[] = [];
	regularsAsked: number[] = [];
	notSuggested = new Set<string>();

	async regulars(limit: number): Promise<string[]> {
		this.regularsAsked.push(limit);
		if (this.failChanges) throw this.failChanges;
		const onList = new Set(
			[...this.items.values()].filter((item) => !item.removed && !item.ticked_off).map((item) => matchName(item.text))
		);
		return this.regularNames
			.filter((name) => !onList.has(matchName(name)) && !this.notSuggested.has(matchName(name)))
			.slice(0, limit);
	}

	async send(operations: Operation[]): Promise<void> {
		this.sent.push(operations);
		if (this.failing) throw this.failing;
		for (const op of operations) this.apply(op);
	}

	async changes(after: number): Promise<Changes> {
		if (this.failChanges) throw this.failChanges;
		const items = [...this.items.values()].filter(
			(item) => item.seq > after && (after > 0 || (!item.removed && !item.ticked_off))
		);
		const shops = [...this.shops.values()].filter((shop) => shop.seq > after);
		return structuredClone({ items, shops, seq: this.seq });
	}

	apply(op: Operation): void {
		if (this.applied.has(op.id)) return;
		this.applied.add(op.id);
		if (op.type === 'dont_suggest') {
			this.notSuggested.add(matchName(op.name));
			return;
		}
		const seq = ++this.seq;
		if (op.type === 'add_shop') {
			if (!this.shops.has(op.shop_id)) this.shops.set(op.shop_id, { id: op.shop_id, name: op.name, order: [], seq });
			return;
		}
		if (op.type === 'place') {
			const shop = this.shops.get(op.shop_id);
			const order = shop && placeIn(shop.order, op.name, op.after);
			if (shop && order!.join('\n') !== shop.order.join('\n')) Object.assign(shop, { order, seq });
			return;
		}
		const item = this.items.get(op.item_id);
		if (op.type === 'add') {
			this.notSuggested.delete(matchName(op.text));
			if (!item) {
				this.items.set(op.item_id, {
					id: op.item_id,
					text: op.text,
					ticked_off: false,
					ticked_off_at: null,
					removed: false,
					seq,
					added_seq: seq
				});
			}
			return;
		}
		if (!item || item.removed) return;
		if (op.type === 'tick') Object.assign(item, { ticked_off: true, ticked_off_at: new Date().toISOString() });
		if (op.type === 'untick') Object.assign(item, { ticked_off: false, ticked_off_at: null });
		if (op.type === 'rename') item.text = op.text;
		if (op.type === 'remove') item.removed = true;
		item.seq = seq;
	}

	/** A change made somewhere else: the Hub or another phone. */
	elsewhere(type: ItemOperation['type'], itemId: string, text?: string): void {
		this.apply({ id: crypto.randomUUID(), type, item_id: itemId, text } as Operation);
	}
}

export function ids() {
	let n = 0;
	return () => `id-${++n}`;
}

/**
 * The backend's To-dos in memory, merging as backend/familyhub_api/todos.py does, with repeats as AB#119 has them
 * (backend/README.md, Repeats): a repeating To-do is never ticked off; a tick moves it to its next date, keeping the
 * occurrence done as done_occurrence and done_at, which untick puts back. A tick or skip for an occurrence that
 * isn't the current one changes nothing.
 */
export class FakeTodos implements TodoApi {
	todos = new Map<string, ServerTodo>();
	seq = 0;
	applied = new Set<string>();
	sent: TodoOperation[][] = [];
	failing: Error | null = null;

	async send(operations: TodoOperation[]): Promise<void> {
		this.sent.push(operations);
		if (this.failing) throw this.failing;
		for (const op of operations) this.apply(op);
	}

	async changes(after: number): Promise<TodoChanges> {
		if (this.failing) throw this.failing;
		const todos = [...this.todos.values()].filter(
			(todo) => todo.seq > after && (after > 0 || (!todo.removed && !todo.ticked_off))
		);
		return structuredClone({ todos, seq: this.seq });
	}

	apply(op: TodoOperation): void {
		if (this.applied.has(op.id)) return;
		this.applied.add(op.id);
		const seq = ++this.seq;
		const todo = this.todos.get(op.todo_id);
		if (op.type === 'add_todo') {
			if (!todo) {
				this.todos.set(op.todo_id, {
					id: op.todo_id,
					text: op.text,
					due: op.due ?? null,
					repeat: op.repeat ?? null,
					ticked_off: false,
					ticked_off_at: null,
					done_occurrence: null,
					done_at: null,
					removed: false,
					seq
				});
			}
			return;
		}
		if (!todo || todo.removed) return;
		if (op.type === 'edit_todo') {
			if (op.text !== undefined) todo.text = op.text;
			if (op.due !== undefined) todo.due = op.due;
			if (op.repeat !== undefined) todo.repeat = op.repeat;
			Object.assign(todo, { done_occurrence: null, done_at: null });
		}
		const current = !('occurrence' in op) || op.occurrence === undefined || op.occurrence === todo.due;
		const moveOn = () => (todo.due = nextDue(todo.repeat!, todo.due!, todayOf()) ?? todo.due);
		if (op.type === 'tick' && current) {
			const at = new Date().toISOString();
			if (todo.repeat && todo.due) {
				Object.assign(todo, { done_occurrence: todo.due, done_at: at });
				moveOn();
			} else Object.assign(todo, { ticked_off: true, ticked_off_at: at });
		}
		if (op.type === 'untick') {
			if (todo.done_occurrence)
				Object.assign(todo, { due: todo.done_occurrence, done_occurrence: null, done_at: null });
			else Object.assign(todo, { ticked_off: false, ticked_off_at: null });
		}
		if (op.type === 'skip_occurrence' && current && todo.repeat && todo.due) moveOn();
		if (op.type === 'remove' || op.type === 'stop_repeating') todo.removed = true;
		todo.seq = seq;
	}

	/** A change made somewhere else: the Hub or another phone. */
	elsewhere(op: TodoOperation extends infer T ? (T extends unknown ? Omit<T, 'id'> : never) : never): void {
		this.apply({ id: crypto.randomUUID(), ...op } as TodoOperation);
	}
}

/**
 * The backend's photos in memory (AB#147), as backend/familyhub_api/photos.py keeps them: deletes and restores
 * with ids, each applied once, a catch-up from 0 with the photos not deleted, and a read URL for each photo shown
 * that's new with every catch-up.
 */
export class FakePhotos implements HubPhotoApi {
	photos = new Map<string, HubPhoto>();
	seq = 0;
	applied = new Set<string>();
	sent: PhotoOperation[][] = [];
	/** Every call fails: no signal, or SignedOut. */
	failing: Error | null = null;
	/** Only sends fail. */
	failSends: Error | null = null;
	/** The next send waits for this before it's applied. */
	holdNextSend: Promise<void> | null = null;
	/** How many catch-ups from 0 there have been. */
	fromZero = 0;
	#reads = 0;

	async send(operations: PhotoOperation[]): Promise<void> {
		this.sent.push(operations);
		const held = this.holdNextSend;
		this.holdNextSend = null;
		if (held) await held;
		if (this.failing ?? this.failSends) throw this.failing ?? this.failSends;
		for (const op of operations) this.apply(op);
	}

	async changes(after: number): Promise<PhotosCaughtUp> {
		if (this.failing) throw this.failing;
		if (after === 0) this.fromZero++;
		const read = ++this.#reads;
		const photos = [...this.photos.values()]
			.filter((photo) => photo.seq > after && (after > 0 || !photo.deleted))
			.map((photo) => ({
				...photo,
				url: photo.deleted || photo.purged ? null : `https://blobs.example/photos/${photo.id}.jpg?sig=read-${read}`
			}));
		return structuredClone({ photos, seq: this.seq });
	}

	async me(): Promise<string | null> {
		if (this.failing) throw this.failing;
		return 'member-1';
	}

	apply(op: PhotoOperation): void {
		if (this.applied.has(op.id)) return;
		this.applied.add(op.id);
		const photo = this.photos.get(op.photo_id);
		if (!photo || photo.purged) return;
		photo.deleted = op.type === 'delete';
		photo.deleted_at = photo.deleted ? new Date().toISOString() : null;
		photo.seq = ++this.seq;
	}

	photo(id: string): HubPhoto {
		return this.photos.get(id)!;
	}

	/** A photo added somewhere else: the Hub's sample, or another phone. */
	elsewhere({ id, takenAt = null, by = 'member-2' }: { id: string; takenAt?: string | null; by?: string }): void {
		this.photos.set(id, {
			id,
			sha256: id.padEnd(64, '0'),
			taken_at: takenAt,
			width: 1920,
			height: 1440,
			added_by: by,
			added_at: new Date().toISOString().slice(0, 19) + 'Z',
			deleted: false,
			deleted_at: null,
			purged: false,
			seq: ++this.seq,
			url: null
		});
	}

	/** Gone for good, 30 days after it was deleted. */
	purge(id: string): void {
		Object.assign(this.photo(id), { purged: true, seq: ++this.seq });
	}
}

/**
 * The backend's Running athletes, events and results in memory (AB#216), as backend/familyhub_api/running.py keeps
 * them: each operation applied once, an athlete or result id already used not added again, and a catch-up from 0 with
 * the results not removed. A result for an athlete or event never added is refused, as a 422 is (Rejected).
 */
export class FakeRunning implements RunningApi {
	athletes = new Map<string, ServerAthlete>();
	events = new Map<string, ServerEvent>();
	results = new Map<string, ServerResult>();
	seq = 0;
	applied = new Set<string>();
	sent: RunningOperation[][] = [];
	failing: Error | null = null;
	/** Who GET /me says is signed in. */
	memberId: string | null = null;

	async send(operations: RunningOperation[]): Promise<void> {
		this.sent.push(operations);
		if (this.failing) throw this.failing;
		if (operations.some((op) => op.type === 'add_result' && !this.#known(op))) throw new Rejected('Unknown');
		for (const op of operations) this.apply(op);
	}

	async changes(after: number): Promise<RunningChanges> {
		if (this.failing) throw this.failing;
		const newer = <T extends { seq: number }>(all: Map<string, T>) =>
			[...all.values()].filter((one) => one.seq > after);
		return structuredClone({
			athletes: newer(this.athletes),
			events: newer(this.events),
			results: newer(this.results).filter((result) => after > 0 || !result.removed),
			seq: this.seq
		});
	}

	async me(): Promise<string | null> {
		if (this.failing) throw this.failing;
		return this.memberId;
	}

	#known(op: Extract<RunningOperation, { type: 'add_result' }>): boolean {
		return this.athletes.has(op.athlete_id) && this.events.has(op.event_id);
	}

	apply(op: RunningOperation): void {
		if (this.applied.has(op.id)) return;
		this.applied.add(op.id);
		const seq = ++this.seq;
		if (op.type === 'add_athlete' && !this.athletes.has(op.athlete_id)) {
			this.athletes.set(op.athlete_id, {
				id: op.athlete_id,
				name: op.name,
				member_id: op.member_id ?? null,
				seq
			});
		}
		if (op.type === 'add_result' && !this.results.has(op.result_id)) {
			this.results.set(op.result_id, {
				id: op.result_id,
				athlete_id: op.athlete_id,
				event_id: op.event_id,
				mark: op.mark,
				date: op.date,
				meeting: op.meeting ?? null,
				age_group: op.age_group ?? null,
				removed: false,
				seq
			});
		}
	}

	/** An event added somewhere else: events are added by #217, so for now the tests and the backend's own do it. */
	addEvent(event: Omit<ServerEvent, 'seq'>): void {
		this.events.set(event.id, { ...event, seq: ++this.seq });
	}

	/** A change made somewhere else: the Hub or another phone. */
	elsewhere(op: RunningOperation extends infer T ? (T extends unknown ? Omit<T, 'id'> : never) : never): void {
		this.apply({ id: crypto.randomUUID(), ...op } as RunningOperation);
	}

	/** A result removed somewhere else (#217 will do it from a phone). */
	removeResult(id: string): void {
		Object.assign(this.results.get(id)!, { removed: true, seq: ++this.seq });
	}
}
