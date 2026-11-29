// The server's requests to the internet, each with a time limit. One that times out says how far it got: connected and
// waiting for an answer, which points to a stuck or slow service, or never connected, which points to the network
// (AB#78). Node's fetch is undici, which says on its diagnostics channels when a request is sent on a connection.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';

/** How long a request may take. A request that hangs is as good as none, and holds up the page while it waits. */
export const TIMEOUT_MS = 10_000;

/** A request that ran out of time, and whether it had connected. */
export class TimedOut extends Error {
	readonly connected: boolean;

	constructor(connected: boolean, ms: number, cause: unknown) {
		const where = connected ? 'connected and sent, but no answer came' : 'never connected';
		super(`Timed out after ${ms / 1000} s: ${where}`, { cause });
		this.name = 'TimedOut';
		this.connected = connected;
	}
}

interface Progress {
	connected: boolean;
}

const current = new AsyncLocalStorage<Progress>();
// Undici's own request, for each request made in a timed fetch, and how far that has got.
const progress = new WeakMap<object, Progress>();

// Undici makes its request in the caller's async context, so the timed fetch it belongs to is known then. It's sent
// once there's a connection, which may already be open, in whatever context the connection's in.
subscribe('undici:request:create', (message) => {
	const mine = current.getStore();
	if (mine) progress.set((message as { request: object }).request, mine);
});
subscribe('undici:client:sendHeaders', (message) => {
	const mine = progress.get((message as { request: object }).request);
	if (mine) mine.connected = true;
});

export interface TimedFetchOptions {
	/** How long it may take: `TIMEOUT_MS` unless said. */
	timeoutMs?: number;
	/** The fetch to use: Node's own, or a fake one in tests. */
	fetch?: typeof fetch;
}

/** `fetch`, given up after a time limit, with a `TimedOut` that says whether it had connected. */
export async function timedFetch(
	url: string,
	init: RequestInit = {},
	options: TimedFetchOptions = {}
): Promise<Response> {
	const { timeoutMs = TIMEOUT_MS, fetch: fetcher = fetch } = options;
	const mine: Progress = { connected: false };
	try {
		return await current.run(mine, () => fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }));
	} catch (e) {
		if (e instanceof Error && e.name === 'TimeoutError') throw new TimedOut(mine.connected, timeoutMs, e);
		throw e;
	}
}
