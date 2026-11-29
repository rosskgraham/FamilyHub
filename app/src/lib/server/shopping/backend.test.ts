import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendRequestFailed, BackendSignInRefused, type BackendRequest } from '../backend/auth.ts';
import { MOST_ADDED_AT_ONCE, onTheList } from '#lib/shopping.ts';
import { createBackendFeed, offerable } from './backend.ts';
import type { BackendItem, Operation } from './from-backend.ts';
import type { ShoppingSource } from './source.ts';

// The data folder is a temporary one; this only keeps the store's import of the Hub's settings from failing.
vi.mock('$app/env/private', () => ({}));

/**
 * The backend's Shopping list, kept in memory, applying operations as the real one does: in order, each once however
 * often it's sent, and a whole batch turned down (422) if any of it is.
 */
function fakeBackend() {
	const items = new Map<string, BackendItem>();
	const applied = new Set<string>();
	let seq = 0;
	const posts: Operation[][] = [];
	const backend = {
		items: () => [...items.values()].filter((i) => !i.removed),
		posts,
		/** Thrown by every request while set, such as a failed fetch or a refused sign-in. */
		down: null as Error | null,
		/** Items a change to is turned down. */
		refuse: new Set<string>(),
		/** Applies the next batch, then loses its answer. */
		loseNextAnswer: false,
		/** How often the list was asked for. */
		gets: 0,
		/** The regulars it ranks, best first, before leaving any out (AB#110). */
		regulars: [] as string[],
		/** Names a dont_suggest has stopped. */
		notSuggested: new Set<string>(),
		/** How often the regulars were asked for. */
		regularsAsked: 0
	};
	const request: BackendRequest = async <T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
		if (backend.down) throw backend.down;
		if (method === 'GET' && path.startsWith('/lists/shopping/regulars')) {
			backend.regularsAsked += 1;
			expect(path).toBe('/lists/shopping/regulars?limit=24');
			const names = backend.regulars.filter((name) => !backend.notSuggested.has(name));
			return { regulars: names.map((name) => ({ name })) } as T;
		}
		if (method === 'GET') {
			backend.gets += 1;
			expect(path).toBe('/lists/shopping/items?after=0');
			return { items: backend.items(), shops: [], seq } as T;
		}
		expect(path).toBe('/lists/shopping/operations');
		const { operations } = body as { operations: Operation[] };
		posts.push(operations);
		if (operations.some((op) => 'item_id' in op && backend.refuse.has(op.item_id)))
			throw new BackendRequestFailed('Backend request failed, POST /lists/shopping/operations: 422', 422);
		const results = operations.map((op) => {
			if (applied.has(op.id)) return { id: op.id, seq, changed: false };
			applied.add(op.id);
			seq++;
			if (op.type === 'dont_suggest') {
				backend.notSuggested.add(op.name);
				return { id: op.id, seq, changed: true };
			}
			const found = items.get(op.item_id);
			if (op.type === 'add') backend.notSuggested.delete(op.text);
			if (op.type === 'add')
				items.set(op.item_id, {
					id: op.item_id,
					text: op.text,
					ticked_off: false,
					ticked_off_at: null,
					removed: false,
					seq,
					added_seq: seq
				});
			else if (found && op.type === 'remove') found.removed = true;
			else if (found) found.ticked_off = op.type === 'tick';
			return { id: op.id, seq, changed: true };
		});
		if (backend.loseNextAnswer) {
			backend.loseNextAnswer = false;
			throw new TypeError('fetch failed');
		}
		return { results } as T;
	};
	return { backend, request };
}

const sample: ShoppingSource = {
	list: async () => [{ id: 'sample-1', text: 'Sample milk', tickedOff: false }],
	add: async () => 'sample-2',
	setTickedOff: async () => {},
	remove: async () => {},
	regulars: async () => ['Sample bread', 'Sample milk', 'Sample apples'],
	dontSuggest: async () => {}
};

let dir: string;
let time: number;
let errors: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'hub-shopping-'));
	time = Date.parse('2026-11-26T08:00:00Z');
	errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
	vi.restoreAllMocks();
	await rm(dir, { recursive: true, force: true });
});

function feedFor(request: BackendRequest | null, sampleOnly = false, live?: () => boolean, sent?: () => void) {
	return createBackendFeed({ api: () => request, sample, sampleOnly, live, sent, dir, clock: () => time });
}

const texts = (items: { text: string; tickedOff: boolean }[]) =>
	items.map((i) => (i.tickedOff ? `✓ ${i.text}` : i.text));
const queued = async () => JSON.parse(await readFile(join(dir, 'shopping-backend-queue.json'), 'utf8')) as Operation[];

describe('the backend Shopping list', () => {
	it('shows the backend’s list, newest first, as live', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: 'Milk' });
		await feed.apply({ action: 'add', text: 'Eggs' });
		const { items, status } = await feed.load();
		expect(texts(items)).toEqual(['Eggs', 'Milk']);
		expect(status).toMatchObject({ kind: 'live' });
		expect(backend.items()).toHaveLength(2);
	});

	it('sends one operation for each add, tick, untick and remove, with ids made on the Hub', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		expect(await feed.apply({ action: 'add', text: 'Milk' })).toBe(200);
		const [{ id }] = (await feed.load()).items;
		await feed.apply({ action: 'tick', id, tickedOff: true });
		expect(texts((await feed.load()).items)).toEqual(['✓ Milk']);
		await feed.apply({ action: 'tick', id, tickedOff: false });
		await feed.apply({ action: 'remove', id });
		expect((await feed.load()).items).toEqual([]);

		expect(backend.posts.map((batch) => batch.map((op) => op.type))).toEqual([
			['add'],
			['tick'],
			['untick'],
			['remove']
		]);
		const add = backend.posts[0]![0] as Extract<Operation, { type: 'add' }>;
		expect(add).toEqual({ id: expect.any(String), type: 'add', item_id: id, text: 'Milk' });
		expect(new Set(backend.posts.map(([op]) => op!.id)).size).toBe(4);
		expect(backend.posts.slice(1).every(([op]) => op && 'item_id' in op && op.item_id === id)).toBe(true);
	});

	it('queues changes in a file while the backend can’t be reached, shows them, and sends them in order once it’s back', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: 'Eggs' });
		const [eggs] = (await feed.load()).items;

		backend.down = new TypeError('fetch failed');
		expect(await feed.apply({ action: 'add', text: 'Milk' })).toBe(202);
		expect(await feed.apply({ action: 'tick', id: eggs!.id, tickedOff: true })).toBe(202);
		expect((await queued()).map((op) => op.type)).toEqual(['add', 'tick']);
		const offline = await feed.load();
		expect(texts(offline.items)).toEqual(['Milk', '✓ Eggs']);
		expect(offline.status).toMatchObject({ kind: 'stale', reason: 'offline', waiting: 2 });

		backend.down = null;
		time += 60_000;
		// The sync, in the background, sends the queue before asking for the list.
		await vi.waitFor(async () => expect((await feed.load()).status).toMatchObject({ kind: 'live' }));
		expect(await queued()).toEqual([]);
		expect(texts((await feed.load()).items)).toEqual(['Milk', '✓ Eggs']);
		expect(backend.posts.at(-1)!.map((op) => op.type)).toEqual(['add', 'tick']);
	});

	it('sends the same ids again after a lost answer, so the backend changes nothing twice', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		backend.loseNextAnswer = true;
		expect(await feed.apply({ action: 'add', text: 'Milk' })).toBe(202);
		const [lost] = await queued();

		expect(await feed.apply({ action: 'add', text: 'Eggs' })).toBe(200);
		expect(backend.posts[1]![0]).toEqual(lost);
		expect(backend.items().map((i) => i.text)).toEqual(['Milk', 'Eggs']);
		expect(texts((await feed.load()).items)).toEqual(['Eggs', 'Milk']);
	});

	it('logs and drops a change the backend turns down, and still sends the changes after it', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: 'Eggs' });
		const [eggs] = (await feed.load()).items;

		backend.down = new TypeError('fetch failed');
		await feed.apply({ action: 'add', text: 'Milk' });
		await feed.apply({ action: 'tick', id: eggs!.id, tickedOff: true });
		await feed.apply({ action: 'add', text: 'Bread' });
		backend.down = null;
		backend.refuse.add(eggs!.id);

		expect(await feed.apply({ action: 'add', text: 'Jam' })).toBe(200);
		expect(await queued()).toEqual([]);
		expect(backend.items().map((i) => [i.text, i.ticked_off])).toEqual([
			['Eggs', false],
			['Milk', false],
			['Bread', false],
			['Jam', false]
		]);
		expect(errors).toHaveBeenCalledWith(
			expect.stringContaining('Shopping list change dropped: tick'),
			expect.any(String)
		);
	});

	it.each([401, 403])(
		'says Offline, not Sign in needed, when the backend refuses the Hub (%i), and logs it',
		async (status) => {
			const { backend, request } = fakeBackend();
			backend.down = new BackendSignInRefused(`Backend refused the Hub: GET /lists/shopping/items?after=0: ${status}`);
			const { status: shown } = await feedFor(request).load();
			expect(shown).toMatchObject({ kind: 'stale', reason: 'offline' });
			expect(errors).toHaveBeenCalledWith('Shopping list sync failed:', expect.stringContaining(`${status}`));
		}
	);

	it('shows the sample list with CALENDAR_SOURCE=sample, or until the Hub has the backend’s settings', async () => {
		const { backend, request } = fakeBackend();
		for (const feed of [feedFor(request, true), feedFor(null)]) {
			const { items, status } = await feed.load();
			expect(texts(items)).toEqual(['Sample milk']);
			expect(status).toEqual({ kind: 'sample', setUp: false });
			expect(await feed.apply({ action: 'add', text: 'Milk' })).toBe(200);
		}
		expect(backend.posts).toEqual([]);
	});
});

describe('catching up', () => {
	/** Lets a fetch the read started in the background finish. */
	const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

	it('asks every 10 minutes while the live connection is open, and every minute while it isn’t', async () => {
		let connected = true;
		const { backend, request } = fakeBackend();
		const feed = feedFor(request, false, () => connected);
		await feed.load();
		expect(backend.gets).toBe(1);

		time += 9 * 60_000;
		await feed.load();
		await settle();
		expect(backend.gets).toBe(1);
		time += 60_000;
		await feed.load();
		await settle();
		expect(backend.gets).toBe(2);

		connected = false;
		time += 60_000;
		await feed.load();
		await settle();
		expect(backend.gets).toBe(3);
	});

	it('asks every minute without live updates', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.load();
		time += 60_000;
		await feed.load();
		await settle();
		expect(backend.gets).toBe(2);
	});

	it('asks at once when told the list changed, such as by a live update', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request, false, () => true);
		await feed.load();
		await feed.refresh();
		expect(backend.gets).toBe(2);
	});
});

describe('sending what waits (AB#108)', () => {
	// Only the retry's timer is faked: the queue and the cache are real files, read and written as on the Hub.
	beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
	afterEach(() => vi.useRealTimers());

	/** A queued change, made while the backend couldn't be reached, on a Hub whose live connection is open. */
	async function queuedWhileOffline() {
		const { backend, request } = fakeBackend();
		const sent = vi.fn();
		const feed = feedFor(request, false, () => true, sent);
		await feed.load();
		backend.down = new TypeError('fetch failed');
		expect(await feed.apply({ action: 'add', text: 'Milk' })).toBe(202);
		return { backend, feed, sent };
	}

	it('sends it again within 30 seconds once the backend answers, without waiting for the 10-minute catch-up', async () => {
		const { backend, feed, sent } = await queuedWhileOffline();
		backend.down = null;

		await vi.advanceTimersByTimeAsync(19_000);
		expect(backend.items()).toEqual([]);
		await vi.advanceTimersByTimeAsync(1_000);
		await vi.waitFor(() => expect(backend.items().map((i) => i.text)).toEqual(['Milk']));
		await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
		expect(await queued()).toEqual([]);
		expect((await feed.load()).status).toMatchObject({ kind: 'live' });
	});

	it('keeps trying every 20 seconds while the backend still can’t be reached', async () => {
		const { backend, sent } = await queuedWhileOffline();
		const tries = () =>
			(errors.mock.calls as unknown[][]).filter(([line]) => line === 'Shopping list still offline:').length;
		// A try is over once the next is set: the queue is written to disk after the log line and before the retry's
		// timer, so a slow write left the 20 seconds advanced before the timer was there to run (AB#130).
		const tried = (n: number) =>
			vi.waitFor(() => {
				expect(tries()).toBe(n);
				expect(vi.getTimerCount()).toBe(1);
			});
		await tried(1);

		await vi.advanceTimersByTimeAsync(20_000);
		await tried(2);
		await vi.advanceTimersByTimeAsync(20_000);
		await tried(3);

		backend.down = null;
		await vi.advanceTimersByTimeAsync(20_000);
		await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
		expect(backend.items().map((i) => i.text)).toEqual(['Milk']);
	});

	it('sends it straight away when live updates reconnect', async () => {
		const { backend, feed, sent } = await queuedWhileOffline();
		backend.down = null;

		await feed.sendWaiting();
		expect(backend.items().map((i) => i.text)).toEqual(['Milk']);
		expect(sent).toHaveBeenCalledOnce();
		expect(await queued()).toEqual([]);
	});

	it('asks for nothing more when nothing is waiting', async () => {
		const { backend, request } = fakeBackend();
		const sent = vi.fn();
		const feed = feedFor(request, false, () => true, sent);
		await feed.apply({ action: 'add', text: 'Milk' });
		const [posts, gets] = [backend.posts.length, backend.gets];

		await feed.sendWaiting();
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect([backend.posts.length, backend.gets]).toEqual([posts, gets]);
		expect(vi.getTimerCount()).toBe(0);
		expect(sent).not.toHaveBeenCalled();
	});
});

describe('regulars (AB#110)', () => {
	const REGULARS = ['Bread', 'Milk', 'Apples', 'Kitchen roll'];

	it('offers the backend’s regulars, leaving out what’s on the list however it’s spelled', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = REGULARS;
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: ' milk.' });

		expect(await feed.regulars()).toEqual({ names: ['Bread', 'Apples', 'Kitchen roll'], offline: false });
		expect(backend.regularsAsked).toBe(1);
	});

	it('offers at most 24', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = Array.from({ length: 30 }, (_, n) => `Item ${n}`);
		expect((await feedFor(request).regulars()).names).toHaveLength(24);
	});

	it('offers the last regulars it was given while the backend can’t be reached, minus adds still waiting', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = REGULARS;
		const feed = feedFor(request);
		await feed.regulars();
		expect(JSON.parse(await readFile(join(dir, 'shopping-backend-regulars.json'), 'utf8'))).toEqual(REGULARS);

		backend.down = new TypeError('fetch failed');
		expect(await feed.apply({ action: 'add', text: 'Apples' })).toBe(202);
		expect(await feed.regulars()).toEqual({ names: ['Bread', 'Milk', 'Kitchen roll'], offline: true });
		expect(errors).toHaveBeenCalledWith("Shopping list: couldn't get the regulars:", 'fetch failed');
	});

	it('offers none offline before it’s ever had any', async () => {
		const { backend, request } = fakeBackend();
		backend.down = new TypeError('fetch failed');
		expect(await feedFor(request).regulars()).toEqual({ names: [], offline: true });
	});

	it('adds several as their own items in one request, and shows them', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = REGULARS;
		const feed = feedFor(request);

		expect(await feed.addAll(['Bread', 'Apples', 'Kitchen roll'])).toBe(200);
		expect(backend.posts).toHaveLength(1);
		expect(backend.posts[0]!.map((op) => op.type)).toEqual(['add', 'add', 'add']);
		expect(texts((await feed.load()).items)).toEqual(['Kitchen roll', 'Apples', 'Bread']);
		expect((await feed.regulars()).names).toEqual(['Milk']);
	});

	it('queues them while the backend can’t be reached, and sends them once it’s back', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.load();
		backend.down = new TypeError('fetch failed');

		expect(await feed.addAll(['Bread', 'Apples'])).toBe(202);
		expect((await queued()).map((op) => op.type === 'add' && op.text)).toEqual(['Bread', 'Apples']);
		expect((await feed.load()).status).toMatchObject({ kind: 'stale', waiting: 2 });

		backend.down = null;
		await feed.sendWaiting();
		expect(backend.items().map((i) => i.text)).toEqual(['Bread', 'Apples']);
	});

	it('stops suggesting one, and a later add brings it back', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = REGULARS;
		const feed = feedFor(request);

		expect(await feed.dontSuggest('Milk')).toBe(200);
		expect(backend.posts.at(-1)).toEqual([{ id: expect.any(String), type: 'dont_suggest', name: 'Milk' }]);
		expect((await feed.regulars()).names).toEqual(['Bread', 'Apples', 'Kitchen roll']);

		await feed.apply({ action: 'add', text: 'Milk' });
		const [milk] = (await feed.load()).items;
		await feed.apply({ action: 'remove', id: milk!.id });
		expect((await feed.regulars()).names).toContain('Milk');
	});

	it('leaves one out straight away when stopping it has to wait, offline too', async () => {
		const { backend, request } = fakeBackend();
		backend.regulars = REGULARS;
		const feed = feedFor(request);
		await feed.regulars();
		backend.down = new TypeError('fetch failed');

		expect(await feed.dontSuggest('Bread')).toBe(202);
		expect((await feed.regulars()).names).toEqual(['Milk', 'Apples', 'Kitchen roll']);
	});

	it('offers the sample’s regulars, minus the sample list, until the Hub has the backend’s settings', async () => {
		const added: string[] = [];
		const stopped: string[] = [];
		const feed = createBackendFeed({
			api: () => null,
			sample: {
				...sample,
				add: async ({ text }) => (added.push(text), 'sample-2'),
				dontSuggest: async (name) => void stopped.push(name)
			},
			sampleOnly: false,
			dir
		});
		expect(await feed.regulars()).toEqual({ names: ['Sample bread', 'Sample apples'], offline: false });
		expect(await feed.addAll(['Sample bread', 'Sample apples'])).toBe(200);
		expect(await feed.dontSuggest('Sample bread')).toBe(200);
		expect([added, stopped]).toEqual([['Sample bread', 'Sample apples'], ['Sample bread']]);
	});
});

describe('a meal’s ingredients (AB#100)', () => {
	it('adds a meal’s 50 ingredients in one go', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		const names = Array.from({ length: MOST_ADDED_AT_ONCE }, (_, i) => `Ingredient ${i + 1}`);
		expect(MOST_ADDED_AT_ONCE).toBe(50);

		expect(await feed.addAll(names)).toBe(200);
		expect(backend.items().map((i) => i.text)).toEqual(names);
		expect((await feed.load()).items).toHaveLength(50);
	});

	it('offline, still marks what’s on the cached list and adds waiting, and sends the adds once it’s back', async () => {
		const { backend, request } = fakeBackend();
		const feed = feedFor(request);
		await feed.apply({ action: 'add', text: 'Onions' });
		await feed.apply({ action: 'add', text: 'Milk' });
		const milk = (await feed.load()).items.find((i) => i.text === 'Milk');
		await feed.apply({ action: 'tick', id: milk!.id, tickedOff: true });
		backend.down = new TypeError('fetch failed');

		expect(await feed.addAll(['beef mince', 'garlic'])).toBe(202);
		const { items, status } = await feed.load();
		expect(status).toMatchObject({ kind: 'stale', waiting: 2 });
		const listed = onTheList(items);
		// On the cached list, still to get or ticked off, and waiting to be sent.
		expect(['onions.', 'milk', 'Beef mince', 'garlic', 'spaghetti'].map(listed)).toEqual([
			true,
			false,
			true,
			true,
			false
		]);

		backend.down = null;
		await feed.sendWaiting();
		expect(backend.items().map((i) => i.text)).toEqual(['Onions', 'Milk', 'beef mince', 'garlic']);
		expect((await feed.load()).status).toMatchObject({ kind: 'live' });
	});
});

describe('offerable', () => {
	const item = (text: string, tickedOff = false) => ({ id: text, text, tickedOff });

	it('leaves out names on the list, ticked off or not, and ones a waiting dont_suggest stops', () => {
		const waiting: Operation[] = [{ id: '1', type: 'dont_suggest', name: 'cheddar' }];
		expect(offerable(['Bread', 'Eggs', 'Cheddar', 'Apples'], [item('Bread.'), item('eggs', true)], waiting)).toEqual([
			'Apples'
		]);
	});
});
