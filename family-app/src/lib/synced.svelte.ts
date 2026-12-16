// What every list on the phone shares (AB#57, AB#58, AB#120): the backend's records, with the phone's own changes
// shown on top straight away. Every change is an operation with ids made here, queued and sent in the background,
// and sent again until the backend has it, which is safe as the backend ignores one it already has. The backend
// decides how changes merge (design/family-app/notes.md, How sync works); a list only replays its own unsent changes
// over what it last heard, so a tap never flicks back while it's on its way. Everything worth keeping is saved to the
// phone's copy as it changes (copy.ts), so the list opens with no signal and closing the app loses nothing unsent.
// The Shopping list (shopping.svelte.ts) and To-dos (todos.svelte.ts) each say what their records are and how
// they're shown.

/** How long a ticked-off item stays on a list, as on the Hub and in the backend. */
export const TICKED_OFF_SHOWN_FOR = 10 * 60_000;
/** How long Undo shows after a remove. The remove is sent only once it's gone. */
export const UNDO_FOR = 5_000;
/** The longest an item's text can be, as the backend allows. */
export const MOST_TEXT = 200;
const MOST_OPERATIONS = 100;
// Sending again after a failure waits 1 second, then twice as long each time, up to a minute.
const RETRY_FIRST = 1_000;
const RETRY_MOST = 60_000;
// How often a list looks for ticked-off items whose 10 minutes are up.
const CLOCK_EVERY = 15_000;

/** The backend wants a fresh sign-in, or the token couldn't be renewed quietly. */
export class SignedOut extends Error {}

/** The backend refused a batch as invalid (a 422), so sending it again would never work. */
export class Rejected extends Error {}

/**
 * Whether the backend can be reached: yes, no (screen F's banner), or only after signing in again (screen G's).
 * It's what the last try found.
 */
export type Reach = 'ok' | 'offline' | 'signed-out';

/** A list's operations, each with its own id, so sending one again is safe. */
export interface Op {
	id: string;
}

/** One of the backend's lists: its operations, and what's changed after a number. */
export interface SyncApi<O extends Op, C extends { seq: number }> {
	send(operations: O[]): Promise<void>;
	changes(after: number): Promise<C>;
}

export interface Pending<O extends Op> {
	op: O;
	/** When it was made, for a tick's 10 minutes. */
	at: number;
}

export interface Options {
	/** Called after anything worth keeping changes, for the phone's copy to be saved. */
	onchange?: () => void;
	newId?: () => string;
}

export function validText(text: string, most = MOST_TEXT): string | null {
	const trimmed = text.trim();
	return trimmed && trimmed.length <= most ? trimmed : null;
}

export abstract class Synced<O extends Op, C extends { seq: number }> {
	#api: SyncApi<O, C>;
	protected readonly onchange: () => void;
	protected readonly newId: () => string;

	/** The changes not yet sent, oldest first. */
	protected queue: Pending<O>[] = $state([]);
	/** A remove waiting for its Undo to go, with the words the Undo shows. */
	protected held: (Pending<O> & { text: string; timer: ReturnType<typeof setTimeout> }) | null = $state(null);
	/** The time now, moved on by a clock, for ticked-off items whose 10 minutes are up. */
	protected now = $state(Date.now());
	/** The backend's number for the last change the list has heard. */
	protected seq = 0;
	/** The ids of the changes on their way to the backend now. */
	protected sending: string[] = [];
	#sending = false;
	#retryIn = RETRY_FIRST;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	#clock: ReturnType<typeof setInterval> | undefined;

	/** What the last try to reach the backend found. */
	reach: Reach = $state('ok');

	/** The words of what was just removed, while its Undo shows. */
	readonly undoable: string | null = $derived(this.held?.text ?? null);
	/** How many changes haven't reached the backend yet. */
	readonly waiting: number = $derived(this.queue.length);

	constructor(api: SyncApi<O, C>, options: Options = {}) {
		this.#api = api;
		this.onchange = options.onchange ?? (() => {});
		this.newId = options.newId ?? (() => crypto.randomUUID());
	}

	/** Takes in what the backend says has changed. */
	protected abstract merge(changes: C): void;
	/** Forgets everything heard from the backend, before loading it all again. */
	protected abstract forget(): void;

	/** The whole list from the backend. Throws if it can't be reached, or SignedOut. */
	async load(): Promise<void> {
		const changes = await this.#api.changes(0);
		this.forget();
		this.merge(changes);
		this.startClock();
	}

	/** Stops the list's timers. Anything unsent is lost. */
	stop(): void {
		clearInterval(this.#clock);
		clearTimeout(this.#retryTimer);
		if (this.held) clearTimeout(this.held.timer);
		this.#clock = undefined;
	}

	/** Puts back what was just removed. Nothing was sent, so nothing needs undoing at the backend. */
	undo(): void {
		if (!this.held) return;
		clearTimeout(this.held.timer);
		this.held = null;
	}

	/** The app's been put away: send a remove now rather than wait for its Undo, which may never come back. */
	hidden(): void {
		this.sendHeld();
	}

	/** The app's back in front: send anything waiting, and catch up with changes made elsewhere. */
	async visible(): Promise<void> {
		this.now = Date.now();
		await this.refresh();
	}

	/** Sends anything waiting and catches up, as when the app opens from the phone's copy. */
	async refresh(): Promise<void> {
		await Promise.all([this.flush(), this.catchUp()]);
	}

	/** Signing in again is needed (screen G). The list stays usable, and changes are kept until then. */
	signedOut(): void {
		clearTimeout(this.#retryTimer);
		this.reach = 'signed-out';
	}

	/**
	 * Sends what's waiting. A failure is tried again later, with what's waiting kept; a 401 means signing in
	 * again first.
	 */
	async flush(): Promise<void> {
		if (this.#sending || this.queue.length === 0) return;
		clearTimeout(this.#retryTimer);
		this.#sending = true;
		const batch = this.queue.slice(0, MOST_OPERATIONS).map((pending) => pending.op);
		this.sending = batch.map((op) => op.id);
		try {
			try {
				await this.#api.send(batch);
			} catch (error) {
				if (!(error instanceof Rejected)) throw error;
				// Never sent again, as it would never work. The catch-up below shows what the backend has.
			}
			this.#reached();
			// Catch up before dropping the sent changes, so the list goes straight from showing them to showing
			// the backend's answer, without a moment of neither.
			await this.catchUp();
			const sent = batch.map((op) => op.id);
			this.queue = this.queue.filter((pending) => !sent.includes(pending.op.id));
			this.onchange();
		} catch (error) {
			this.#failed(error);
			return;
		} finally {
			this.#sending = false;
			this.sending = [];
		}
		await this.flush();
	}

	/** A live update says the list changed up to seq (AB#59). Catches up only if that's past what the list has. */
	async heard(seq: number): Promise<void> {
		if (seq > this.seq) await this.catchUp();
	}

	/** Asks the backend what's changed since it last said. A failure is tried again later. */
	async catchUp(): Promise<void> {
		try {
			this.merge(await this.#api.changes(this.seq));
			this.#reached();
			this.onchange();
		} catch (error) {
			this.#failed(error);
		}
	}

	protected startClock(): void {
		this.#clock ??= setInterval(() => (this.now = Date.now()), CLOCK_EVERY);
	}

	/** Queues a change, which shows straight away, and sends it. */
	protected push(op: O, at = Date.now()): void {
		this.pushAll([op], at);
	}

	/** Queues several changes at once, so they go in one batch. */
	protected pushAll(ops: O[], at = Date.now()): void {
		this.queue.push(...ops.map((op) => ({ op, at })));
		this.onchange();
		void this.flush();
	}

	/** Holds a remove until its Undo has gone, sending any remove already held. */
	protected hold(op: O, text: string): void {
		this.sendHeld();
		this.held = { op, at: Date.now(), text, timer: setTimeout(() => this.sendHeld(), UNDO_FOR) };
	}

	/** The queue with any held remove at the end: what the list shows on top of what it's heard. */
	protected unsent(): Pending<O>[] {
		return this.held ? [...this.queue, this.held] : this.queue;
	}

	protected sendHeld(): void {
		if (!this.held) return;
		const { op, at, timer } = this.held;
		clearTimeout(timer);
		this.held = null;
		this.push(op, at);
	}

	#reached(): void {
		this.#retryIn = RETRY_FIRST;
		if (this.reach === 'offline') this.reach = 'ok';
	}

	#failed(error: unknown): void {
		if (error instanceof SignedOut) {
			this.signedOut();
			return;
		}
		if (this.reach === 'signed-out') return;
		this.reach = 'offline';
		clearTimeout(this.#retryTimer);
		this.#retryTimer = setTimeout(() => void this.refresh(), this.#retryIn);
		this.#retryIn = Math.min(this.#retryIn * 2, RETRY_MOST);
	}
}
