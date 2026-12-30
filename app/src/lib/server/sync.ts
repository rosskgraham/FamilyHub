// Keeping a data source's last good answer, and fetching a new one in the background.
//
// Every source the Hub shows (the Calendars, the Shopping list, the weather, Octopus and the Zappi) works the same way:
// a page asks for the latest answer and gets it at once, without waiting on the internet. If it's time for a fresh one,
// one request goes out behind the scenes, and the page after next shows it. Failures are tried again sooner at first,
// then less often, and after an hour of them the Hub says it needs Ross.

import { forgetDrops, noteFailure } from './drops.ts';
import { howLong, whyFailed } from './logs.ts';

/** An answer, and when it arrived. */
export interface Kept<T> {
	value: T;
	at: string;
}

export interface Snapshot<T> {
	/** The last good answer. Null until there's been one, here or on disk. */
	value: T | null;
	/** When it arrived, as an ISO instant. */
	at: string | null;
	/** Why the latest try failed, or null if it worked. */
	error: unknown;
	/** When the run of failures started, once it's lasted an hour; otherwise null. */
	needsRoss: string | null;
}

/** A failure whose source said how long to wait before asking again, such as a 429 with Retry-After. */
export class RetryLater extends Error {
	readonly waitMs: number;

	constructor(message: string, waitMs: number) {
		super(message);
		this.name = 'RetryLater';
		this.waitMs = waitMs;
	}
}

export interface SyncOptions<T> {
	/** For the logs, such as "Calendar". A new sync with the same name takes the old one's place in `sourceHealth`. */
	name: string;
	/**
	 * The source Needs attention names it by, when several syncs make up one, such as "Octopus" for its tariff and its
	 * slots. The name, otherwise.
	 */
	source?: string;
	fetch: () => Promise<T>;
	/** How long an answer is good for before asking again. A function when it depends on something, such as the car. */
	everyMs: number | (() => number);
	/** The last answer kept on disk, read on the first ask, so a restart without internet still has something to show. */
	load?: () => Promise<Kept<T> | null>;
	/** Keeps an answer on disk. Called when it changes, and otherwise hourly, to spare the Pi's SD card. */
	save?: (kept: Kept<T>) => Promise<void>;
	/** Milliseconds since 1970: Date.now, or a fake one in tests. */
	clock?: () => number;
	/**
	 * Logs one line for a run of failures, when it starts, and one when it ends, instead of a line for each and another
	 * after an hour. For a source asked often whose failures can last, such as the Nest going offline.
	 */
	logOnce?: boolean;
}

export interface Sync<T> {
	/** The latest answer at once, starting a fetch if one is due. Waits only when there's nothing to show yet. */
	read(): Promise<Snapshot<T>>;
	/**
	 * Fetches now, such as after a change, sharing a fetch already under way. With `fresh`, the answer is from a fetch
	 * started after the call: one already under way may have been answered before the change, so it waits for that one,
	 * then asks again.
	 */
	refresh(options?: { fresh?: boolean }): Promise<void>;
}

/** How a source is doing, for Needs attention (AB#71). */
export interface SourceHealth {
	/** Such as "Calendar" or "Octopus". */
	source: string;
	/** When its run of failures started, once it has lasted an hour; otherwise null. */
	needsRoss: string | null;
	/** Why its latest try failed, or null if it worked. */
	error: unknown;
}

// Every sync the Hub has made, by name, so Needs attention sees every source without each page passing it along.
const syncs = new Map<string, { source: string; health: () => Omit<SourceHealth, 'source'> }>();

/**
 * Each source the Hub fetches, with the earliest needsRoss of its syncs. Asks again in the background for any that's
 * due, so one only a page nobody has open reads still clears once it works again.
 */
export function sourceHealth(): SourceHealth[] {
	const sources = new Map<string, SourceHealth>();
	for (const { source, health } of syncs.values()) {
		const { needsRoss, error } = health();
		const seen = sources.get(source);
		if (!seen) sources.set(source, { source, needsRoss, error });
		else {
			if (needsRoss && (!seen.needsRoss || needsRoss < seen.needsRoss)) seen.needsRoss = needsRoss;
			seen.error ??= error;
		}
	}
	return [...sources.values()];
}

/** For tests. */
export function forgetSyncs(): void {
	syncs.clear();
	forgetDrops();
}

/** The first retry comes this soon after a failure, then twice as long each time, up to the source's own interval. */
export const FIRST_RETRY_MS = 15_000;
export const NEEDS_ROSS_MS = 60 * 60_000;
const REWRITE_MS = 60 * 60_000;

export function createSync<T>(options: SyncOptions<T>): Sync<T> {
	const clock = options.clock ?? Date.now;
	const everyMs = () => (typeof options.everyMs === 'number' ? options.everyMs : options.everyMs());
	let kept: Kept<T> | null = null;
	let loaded: Promise<void> | null = null;
	let inFlight: Promise<void> | null = null;
	// The fetch that starts once the one under way ends, for a fresh refresh. Shared by every fresh refresh meanwhile.
	let next: Promise<void> | null = null;
	let lastTry = -Infinity;
	let error: unknown = null;
	let failures = 0;
	let failingSince: number | null = null;
	let logged = false;
	let written = -Infinity;
	let writtenJson: string | null = null;

	function load(): Promise<void> {
		loaded ??= (async () => {
			try {
				kept = (await options.load?.()) ?? null;
				writtenJson = kept ? JSON.stringify(kept.value) : null;
			} catch (e) {
				console.error(`${options.name}: couldn't read the last answer from disk:`, e);
			}
		})();
		return loaded;
	}

	function due(): boolean {
		const backoff = failures === 0 ? everyMs() : Math.min(everyMs(), FIRST_RETRY_MS * 2 ** (failures - 1));
		const wait = error instanceof RetryLater ? Math.max(backoff, error.waitMs) : backoff;
		// Something kept from disk is shown, but checked again straight away.
		return lastTry === -Infinity || clock() - lastTry >= wait;
	}

	async function fetchOnce(): Promise<void> {
		lastTry = clock();
		try {
			const value = await options.fetch();
			if (options.logOnce && failingSince !== null) {
				const tries = failures === 1 ? '1 failure' : `${failures} failures`;
				console.info(`${options.name} sync working again after ${howLong(clock() - failingSince)}, ${tries}`);
			}
			kept = { value, at: new Date(clock()).toISOString() };
			error = null;
			failures = 0;
			failingSince = null;
			logged = false;
			await save(kept);
		} catch (e) {
			error = e;
			failures += 1;
			failingSince ??= lastTry;
			// Several sources failing on the network together is a short internet drop (AB#72).
			noteFailure(options.source ?? options.name, e, clock());
			// With the cause underneath, such as undici's code, which tells a service that's down from a stuck connection.
			const why = whyFailed(e);
			if (options.logOnce) {
				if (failures === 1)
					console.error(`${options.name} sync failing, since ${new Date(failingSince).toISOString()}:`, why);
			} else {
				console.error(`${options.name} sync failed:`, why);
			}
			if (!options.logOnce && !logged && clock() - failingSince >= NEEDS_ROSS_MS) {
				// The line telemetry will turn into an alert for Ross (ADR 0005).
				console.error(`${options.name} sync failing for over an hour, since ${new Date(failingSince).toISOString()}`);
				logged = true;
			}
		}
	}

	async function save(k: Kept<T>): Promise<void> {
		if (!options.save) return;
		const json = JSON.stringify(k.value);
		if (json === writtenJson && clock() - written < REWRITE_MS) return;
		try {
			await options.save(k);
			written = clock();
			writtenJson = json;
		} catch (e) {
			console.error(`${options.name}: couldn't keep the answer on disk:`, e);
		}
	}

	function refresh(): Promise<void> {
		inFlight ??= fetchOnce().finally(() => (inFlight = null));
		return inFlight;
	}

	function refreshFresh(): Promise<void> {
		if (!inFlight) return refresh();
		next ??= inFlight.then(() => {
			next = null;
			return refresh();
		});
		return next;
	}

	function needsRoss(): string | null {
		return failingSince !== null && clock() - failingSince >= NEEDS_ROSS_MS
			? new Date(failingSince).toISOString()
			: null;
	}

	syncs.set(options.name, {
		source: options.source ?? options.name,
		health() {
			// Never waits: the list is read on every page.
			void load().then(() => {
				if (due()) void refresh();
			});
			return { needsRoss: needsRoss(), error };
		}
	});

	return {
		async read() {
			await load();
			// With nothing to show, waits for a fetch under way, whoever started it: another sync's fetch may need this
			// answer, such as the costed days needing the billing period (AB#178).
			const fetching = due() ? refresh() : inFlight;
			if (kept === null && fetching) await fetching;
			return { value: kept?.value ?? null, at: kept?.at ?? null, error, needsRoss: needsRoss() };
		},
		async refresh(options) {
			await load();
			await (options?.fresh ? refreshFresh() : refresh());
		}
	};
}
