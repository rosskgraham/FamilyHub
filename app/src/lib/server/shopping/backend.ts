// The Hub's Shopping list, from the family app's backend since the switch from Google Tasks (AB#103): kept fresh in the
// background, shown from disk when the backend can't be reached, and changed at once or queued until it can be.
import { matchName, MOST_REGULARS, type Regulars, type ShoppingItem } from '#lib/shopping.ts';
import { randomUUID } from 'node:crypto';
import type { BackendRequest } from '../backend/auth.ts';
import { orElse } from '../fallback.ts';
import { createBackendList, OFFLINE, statusOf } from '../lists/backend-list.ts';
import type { Feed } from '../lists/list.ts';
import { readJson, writeJson } from '../store.ts';
import { toOperation, toShoppingItems, withOperations, type BackendItem, type Operation } from './from-backend.ts';
import type { ShoppingSource } from './source.ts';

const NAME = 'Shopping list';
// Files in the Hub's data folder, apart from the Google Tasks list's, so switching back and forth never mixes them.
const CACHE_FILE = 'shopping-backend-cache.json';
const QUEUE_FILE = 'shopping-backend-queue.json';
// The last regulars the backend gave, so the panel still has them offline (AB#110).
const REGULARS_FILE = 'shopping-backend-regulars.json';

const why = (e: unknown) => (e instanceof Error ? e.message : e);
export interface BackendFeedOptions {
	/** Calls the backend as the Hub, or null until the Hub has the backend's settings and its certificate. */
	api: () => BackendRequest | null;
	/** Shown until then, and whenever `sampleOnly`. */
	sample: ShoppingSource;
	/** CALENDAR_SOURCE=sample. */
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

export interface BackendFeed extends Feed<{ text: string }, ShoppingItem> {
	/** Asks the backend for the list now, such as when a live update says it changed. */
	refresh(): Promise<void>;
	/** Sends any changes still waiting, such as when live updates reconnect. Asks for nothing if none are. */
	sendWaiting(): Promise<void>;
	/** The regulars to offer: the backend's, or the last it gave while it can't be reached, minus what's on the list. */
	regulars(): Promise<Regulars>;
	/** Adds each name as its own item, in one go: 200 once the backend has them, 202 while they wait. */
	addAll(names: string[]): Promise<200 | 202>;
	/** Stops a name being offered as a regular until it's added again: 200 or 202, as above. */
	dontSuggest(name: string): Promise<200 | 202>;
}

/**
 * The regulars worth offering, at most MOST_REGULARS: not on the list, ticked off or not, and not stopped by a
 * dont_suggest still waiting to be sent. The backend leaves those out too, but the Hub's list may be newer, or the
 * regulars from disk older.
 */
export function offerable(names: string[], items: ShoppingItem[], waiting: Operation[]): string[] {
	const left = new Set([
		...items.map((i) => matchName(i.text)),
		...waiting.flatMap((op) => (op.type === 'dont_suggest' ? [matchName(op.name)] : []))
	]);
	return names.filter((name) => !left.has(matchName(name))).slice(0, MOST_REGULARS);
}

export function createBackendFeed(options: BackendFeedOptions): BackendFeed {
	const list = createBackendList<Operation, ShoppingItem[]>({
		...options,
		name: NAME,
		cacheFile: CACHE_FILE,
		queueFile: QUEUE_FILE,
		operationsPath: '/lists/shopping/operations',
		describe: (op) => ('item_id' in op ? op.item_id : op.name),
		fetch: async (request) => {
			const { items } = await request<{ items: BackendItem[] }>('GET', '/lists/shopping/items?after=0');
			return toShoppingItems(items);
		},
		toFile: (items) => ({ items }),
		fromFile: (file) => file.items as ShoppingItem[]
	});

	let regularsWritten: string | null = null;
	/** The backend's regulars, kept on disk when they change, or what's on disk if the backend can't be reached. */
	async function fetchRegulars(request: BackendRequest): Promise<{ names: string[]; offline: boolean }> {
		try {
			const { regulars } = await request<{ regulars: { name: string }[] }>(
				'GET',
				`/lists/shopping/regulars?limit=${MOST_REGULARS}`
			);
			const names = regulars.map((r) => r.name);
			const json = JSON.stringify(names);
			// Only written when they change, to spare the Pi's SD card.
			if (json !== regularsWritten) {
				await writeJson(REGULARS_FILE, names, options.dir);
				regularsWritten = json;
			}
			return { names, offline: false };
		} catch (e) {
			console.error(`${NAME}: couldn't get the regulars:`, why(e));
			return { names: (await readJson<string[]>(REGULARS_FILE, options.dir)) ?? [], offline: true };
		}
	}

	return {
		load: () =>
			orElse(
				NAME,
				async () => {
					const kept = await list.read();
					if (!kept) return { items: await options.sample.list(), status: { kind: 'sample', setUp: false } };
					return { items: withOperations(kept.value ?? [], kept.waiting), status: statusOf(kept) };
				},
				{ items: [], status: OFFLINE }
			),

		async apply(change) {
			// Behind any changes still waiting, so they reach the backend in the order they were made.
			const answer = await list.apply([toOperation(change)]);
			if (answer) return answer;
			if (change.action === 'add') await options.sample.add({ text: change.text });
			else if (change.action === 'tick') await options.sample.setTickedOff(change.id, change.tickedOff);
			else await options.sample.remove(change.id);
			return 200;
		},

		async regulars() {
			const request = list.request();
			if (!request) {
				const [names, items] = await Promise.all([options.sample.regulars(), options.sample.list()]);
				return { names: offerable(names, items, []), offline: false };
			}
			const [{ names, offline }, kept] = await Promise.all([fetchRegulars(request), list.read()]);
			const waiting = kept?.waiting ?? [];
			return { names: offerable(names, withOperations(kept?.value ?? [], waiting), waiting), offline };
		},

		async addAll(names) {
			const answer = await list.apply(
				names.map((text) => ({ id: randomUUID(), type: 'add', item_id: randomUUID(), text }))
			);
			if (answer) return answer;
			for (const text of names) await options.sample.add({ text });
			return 200;
		},

		async dontSuggest(name) {
			const answer = await list.apply([{ id: randomUUID(), type: 'dont_suggest', name }]);
			if (answer) return answer;
			await options.sample.dontSuggest(name);
			return 200;
		},

		refresh: () => list.refresh(),
		sendWaiting: () => list.sendWaiting()
	};
}
