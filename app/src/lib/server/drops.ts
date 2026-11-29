// Short internet drops (AB#72), seen from the Hub's own fetches: several sources failing on the network together. A
// drop of a second or two is far too short for a source to reach an hour of failures, so Needs attention would never
// hear of it otherwise. Kept in memory only, like each source's needsRoss: a restart starts the count again.
import { TimedOut } from './timed-fetch.ts';

/** This many different sources failing on the network... */
export const DROP_SOURCES = 3;
/** ...within this long of each other is one drop. */
export const DROP_WINDOW_MS = 15_000;
/** A run of drops goes on while each is within this long of the last. */
export const DROP_HOUR_MS = 60 * 60_000;

// The codes Node and undici give when the network fails, rather than a service answering.
const NETWORK_CODES = new Set([
	'ECONNRESET',
	'ECONNREFUSED',
	'ECONNABORTED',
	'ENOTFOUND',
	'EAI_AGAIN',
	'ETIMEDOUT',
	'ENETUNREACH',
	'ENETDOWN',
	'EHOSTUNREACH',
	'EPIPE',
	'UND_ERR_CONNECT_TIMEOUT',
	'UND_ERR_HEADERS_TIMEOUT',
	'UND_ERR_BODY_TIMEOUT',
	'UND_ERR_SOCKET'
]);

const MAX_DEPTH = 4;

/** Whether a failure was a timeout or the network, not an HTTP answer or a sign-in problem. */
export function isNetworkFailure(e: unknown): boolean {
	for (let depth = 0; e instanceof Error && depth < MAX_DEPTH; depth++) {
		if (e instanceof TimedOut) return true;
		// What undici's fetch throws when the request never got an answer.
		if (e instanceof TypeError && e.message === 'fetch failed') return true;
		const code = (e as { code?: unknown }).code;
		if (typeof code === 'string' && NETWORK_CODES.has(code)) return true;
		e = e.cause;
	}
	return false;
}

/** The current run of drops. */
export interface RecentDrops {
	/** Drops in the run. */
	count: number;
	/** When the run's first drop began, as an ISO instant. */
	since: string;
}

export interface DropLog {
	/** A source's fetch failed, at a time in milliseconds since 1970. Only network failures count. */
	failed(source: string, error: unknown, at: number): void;
	/** The current run of drops, or null once it's been an hour since the last. */
	recent(now: number): RecentDrops | null;
}

export function createDropLog(): DropLog {
	// Network failures in the last DROP_WINDOW_MS that aren't part of a drop yet.
	let pending: { source: string; at: number }[] = [];
	// The drop under way, which goes on while failures keep coming within DROP_WINDOW_MS of each other.
	let lastInDrop = -Infinity;
	// The current run: when its first drop began, how many, and when the last began.
	let runSince = 0;
	let count = 0;
	let lastStart = -Infinity;

	return {
		failed(source, error, at) {
			if (!isNetworkFailure(error)) return;
			if (at - lastInDrop <= DROP_WINDOW_MS) {
				lastInDrop = at;
				return;
			}
			pending = pending.filter((f) => at - f.at <= DROP_WINDOW_MS);
			pending.push({ source, at });
			if (new Set(pending.map((f) => f.source)).size < DROP_SOURCES) return;
			const start = pending[0]!.at;
			pending = [];
			lastInDrop = at;
			if (start - lastStart > DROP_HOUR_MS) {
				runSince = start;
				count = 0;
			}
			count += 1;
			lastStart = start;
		},
		recent(now) {
			if (now - lastStart > DROP_HOUR_MS) return null;
			return { count, since: new Date(runSince).toISOString() };
		}
	};
}

let log = createDropLog();

/** For tests. */
export function forgetDrops(): void {
	log = createDropLog();
}

/** Notes a sync's failure in the Hub's own drop log. */
export const noteFailure: DropLog['failed'] = (source, error, at) => log.failed(source, error, at);

/** The Hub's current run of drops, for Needs attention. */
export const recentDrops = (now: number = Date.now()): RecentDrops | null => log.recent(now);
