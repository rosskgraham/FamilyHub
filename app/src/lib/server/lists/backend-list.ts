// A list the Hub keeps from the family app's backend, such as the Shopping list (AB#103), the meals (AB#98) and To-dos
// (AB#121): kept fresh in the background, shown from disk when the backend can't be reached, and changed at once or
// queued until it can be. Each feed says what its list is and how it's kept; this does the rest the same way for all.
import type { ListStatus } from '#lib/lists.ts';
import type { BackendRequest } from '../backend/auth.ts';
import { createOperationQueue, type BackendOperation } from '../backend/operations.ts';
import { readJson, writeJson } from '../store.ts';
import { createSync, type Kept, type Sync } from '../sync.ts';

// Changes at the Hub refresh the list straight away, and live updates bring changes made elsewhere. The catch-up is
// the safety net for a missed message, and every minute while the live connection is down.
export const REFRESH_MS = 60_000;
export const CATCH_UP_MS = 10 * 60_000;
// While a change waits to be sent, it's tried again this often, whatever the catch-up (AB#108).
export const RETRY_MS = 20_000;

export interface BackendListOptions<O extends BackendOperation, V> {
	/** For logs and the sync's own messages, such as "Shopping list". */
	name: string;
	/** Files in the Hub's data folder: the last list the backend gave, and changes waiting to be sent. */
	cacheFile: string;
	queueFile: string;
	/** The backend's operations endpoint, such as /lists/shopping/operations. */
	operationsPath: string;
	/** What a dropped operation was about, for the log, without its text. */
	describe?: (op: O) => string;
	/** Asks the backend for the list. What's waiting has been sent just before, so the answer includes it. */
	fetch: (request: BackendRequest) => Promise<V>;
	/** The list as it's kept on disk, and read back, so files written by earlier releases still read. */
	toFile: (value: V) => object;
	fromFile: (file: Record<string, unknown>) => V;
	/** Calls the backend as the Hub, or null until the Hub has the backend's settings and its certificate. */
	api: () => BackendRequest | null;
	/** CALENDAR_SOURCE=sample: the feed shows its sample, and this never calls the backend. */
	sampleOnly: boolean;
	/** Whether the live connection is open, so the list can catch up less often. */
	live?: () => boolean;
	/** The data folder, for tests. */
	dir?: string;
	/** Milliseconds since 1970, for tests. */
	clock?: () => number;
	/** Told when changes that waited have all been sent, so the screen stops saying Offline. */
	sent?: () => void;
}

/** What the Hub has of the list: the backend's last answer, and the changes still waiting to be sent over it. */
export interface BackendSnapshot<O, V> {
	value: V | null;
	at: string | null;
	/** Why the latest fetch failed, or null if it worked. */
	error: unknown;
	waiting: O[];
}

export interface BackendList<O extends BackendOperation, V> {
	/** Calls the backend as the Hub, or null while the feed shows its sample. */
	request(): BackendRequest | null;
	/** The list and what's waiting, or null while the feed shows its sample. */
	read(): Promise<BackendSnapshot<O, V> | null>;
	/**
	 * Sends the operations behind any still waiting, so they reach the backend in the order they were made, and
	 * refreshes the list once they're in: 200, 202 while they wait, or null while the feed shows its sample.
	 */
	apply(operations: O[]): Promise<200 | 202 | null>;
	/** Asks the backend for the list now, such as when a live update says it changed. */
	refresh(): Promise<void>;
	/** Sends any changes still waiting, such as when live updates reconnect. Asks for nothing if none are. */
	sendWaiting(): Promise<void>;
}

/** The status line for a backend list: Offline, with how many changes wait, until the backend has them all. */
export function statusOf({
	at,
	error,
	waiting
}: {
	at: string | null;
	error: unknown;
	waiting: unknown[];
}): ListStatus {
	// A refused sign-in says Offline too, not Sign in needed: nothing at the Hub can fix it. The sync logs it.
	if (error || waiting.length > 0) return { kind: 'stale', reason: 'offline', updatedAt: at, waiting: waiting.length };
	return { kind: 'live', updatedAt: at! };
}

/** What a feed shows when even its file can't be read. */
export const OFFLINE: ListStatus = { kind: 'stale', reason: 'offline', updatedAt: null, waiting: 0 };

export function createBackendList<O extends BackendOperation, V>(options: BackendListOptions<O, V>): BackendList<O, V> {
	const queue = createOperationQueue<O>(
		options.queueFile,
		{ path: options.operationsPath, name: options.name, describe: options.describe },
		options.dir
	);
	let sync: Sync<V> | undefined;
	let retry: ReturnType<typeof setTimeout> | null = null;

	/** Sends what's waiting, then `more`, and tries again later while anything is left. */
	async function send(request: BackendRequest, more?: O[]): Promise<O[]> {
		const left = await queue.send(request, more);
		if (left.length > 0) retryLater();
		return left;
	}

	function retryLater() {
		if (retry) return;
		retry = setTimeout(() => {
			retry = null;
			void sendWaiting();
		}, RETRY_MS);
		// So it never keeps Node running after the server has closed (AB#41).
		retry.unref();
	}

	async function sendWaiting(): Promise<void> {
		const live = current();
		if (!live || (await queue.read()).length === 0) return;
		// The list's fetch sends the queue first, so the list that comes back includes the changes.
		await live.sync.refresh({ fresh: true });
		if ((await queue.read()).length === 0) options.sent?.();
	}

	function listSync(request: BackendRequest): Sync<V> {
		sync ??= createSync({
			name: options.name,
			fetch: async () => {
				// Changes made while offline go first, so the list that comes back includes them.
				await send(request);
				return options.fetch(request);
			},
			everyMs: () => (options.live?.() ? CATCH_UP_MS : REFRESH_MS),
			load: async () => {
				const cached = await readJson<Record<string, unknown> & { at: string }>(options.cacheFile, options.dir);
				return cached && { value: options.fromFile(cached), at: cached.at };
			},
			save: (k: Kept<V>) => writeJson(options.cacheFile, { ...options.toFile(k.value), at: k.at }, options.dir),
			clock: options.clock
		});
		return sync;
	}

	function current() {
		const request = options.sampleOnly ? null : options.api();
		return request && { request, sync: listSync(request) };
	}

	return {
		request: () => current()?.request ?? null,

		async read() {
			const live = current();
			if (!live) return null;
			const [{ value, at, error }, waiting] = await Promise.all([live.sync.read(), queue.read()]);
			return { value, at, error, waiting };
		},

		async apply(operations) {
			const live = current();
			if (!live) return null;
			const waiting = await send(live.request, operations);
			if (waiting.length > 0) return 202;
			// So the page the screen loads next shows the change.
			await live.sync.refresh({ fresh: true });
			return 200;
		},

		async refresh() {
			await current()?.sync.refresh({ fresh: true });
		},

		sendWaiting
	};
}
