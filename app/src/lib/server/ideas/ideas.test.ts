import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendRequestFailed, type BackendRequest } from '../backend/auth.ts';
import { openHubDatabase } from '../hub-db.ts';
import { createIdeas, type NewIdea } from './ideas.ts';

// The Hub's ideas over a fake backend, in a database in memory. Nothing here reaches the real backend or the board.

interface Call {
	method: string;
	path: string;
	body?: unknown;
}

/** A pretend backend: each POST /ideas makes the next card, GET /ideas says where each is, and PUT votes keeps the count. */
function fakeBackend() {
	const calls: Call[] = [];
	let up = true;
	let nextId = 500;
	const board = new Map<number, { column: string; state_changed_at: string }>();
	const votes = new Map<number, number>();
	let gone = false;
	const request = (async (method: string, path: string, body?: unknown) => {
		calls.push({ method, path, body });
		if (!up) throw new BackendRequestFailed('Backend answered 503', 503);
		if (method === 'POST' && path === '/ideas') {
			const id = ++nextId;
			board.set(id, { column: 'Idea', state_changed_at: '2026-10-28T08:15:00Z' });
			return { id };
		}
		if (method === 'GET' && path === '/ideas') return { ideas: [...board].map(([id, where]) => ({ id, ...where })) };
		const put = method === 'PUT' && /^\/ideas\/(\d+)\/votes$/.exec(path);
		if (put) {
			if (gone) throw new BackendRequestFailed('Backend answered 404', 404);
			votes.set(Number(put[1]), (body as { count: number }).count);
			return undefined;
		}
		throw new Error(`Unexpected ${method} ${path}`);
	}) as BackendRequest;
	return {
		calls,
		board,
		request,
		votes,
		posts: () => calls.filter((c) => c.method === 'POST'),
		puts: () => calls.filter((c) => c.method === 'PUT'),
		cardGone: () => (gone = true),
		goDown: () => (up = false),
		comeBack: () => (up = true)
	};
}

const idea = (over: Partial<NewIdea> = {}): NewIdea => ({
	sender: 'maya',
	senderName: 'Maya',
	kind: 'idea',
	part: null,
	text: 'A page with all our pets and when to feed them',
	...over
});

let now = new Date('2026-10-28T08:15:00Z');
const clock = () => now;
let backend: ReturnType<typeof fakeBackend>;

function ideas(api: BackendRequest | null = backend.request) {
	return createIdeas({ db: openHubDatabase(':memory:'), api: () => api, clock });
}

beforeEach(() => {
	now = new Date('2026-10-28T08:15:00Z');
	backend = fakeBackend();
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

describe('sending an idea', () => {
	it('saves it, sends it to the backend with who sent it, and keeps its card id', async () => {
		const hub = ideas();
		expect(await hub.send(idea({ kind: 'bug', part: 'Games', text: 'the number game said i got 605' }))).toBe('sent');
		expect(backend.posts()).toEqual([
			{
				method: 'POST',
				path: '/ideas',
				body: { kind: 'bug', text: 'the number game said i got 605', sender: 'Maya', part: 'Games' }
			}
		]);
		expect(hub.list()).toMatchObject([
			{
				sender: 'maya',
				senderName: 'Maya',
				kind: 'bug',
				part: 'Games',
				cardId: 501,
				column: 'Idea',
				at: now.toISOString()
			}
		]);
	});

	it('leaves the part out for an idea', async () => {
		const hub = ideas();
		await hub.send(idea());
		expect(backend.posts()[0]?.body).toEqual({ kind: 'idea', text: idea().text, sender: 'Maya' });
	});

	it('lists them newest first', async () => {
		const hub = ideas();
		await hub.send(idea({ text: 'first' }));
		now = new Date('2026-10-28T08:20:00Z');
		await hub.send(idea({ text: 'second', sender: 'leo', senderName: 'Leo' }));
		expect(hub.list().map((i) => i.text)).toEqual(['second', 'first']);
	});

	it('turns down a fourth in a UK day, saving nothing', async () => {
		const hub = ideas();
		for (const text of ['one', 'two', 'three']) expect(await hub.send(idea({ text }))).toBe('sent');
		expect(await hub.send(idea({ text: 'four' }))).toBe('limit');
		expect(hub.list()).toHaveLength(3);
		expect(backend.posts()).toHaveLength(3);
		// Someone else still can.
		expect(await hub.send(idea({ sender: 'leo', senderName: 'Leo' }))).toBe('sent');
		// And Maya can again after midnight, UK time.
		now = new Date('2026-10-29T00:01:00Z');
		expect(await hub.send(idea({ text: 'four' }))).toBe('sent');
	});
});

describe('when the backend can’t be reached', () => {
	it('keeps the idea, Not sent yet, and sends it once the backend answers, only once', async () => {
		const hub = ideas();
		backend.goDown();
		expect(await hub.send(idea())).toBe('waiting');
		expect(hub.list()).toMatchObject([{ cardId: null, column: null }]);

		backend.comeBack();
		await hub.sendWaiting();
		await hub.sendWaiting();
		expect(backend.posts()).toHaveLength(2); // the failed try, then the one that worked
		expect(hub.list()).toMatchObject([{ cardId: 501, column: 'Idea' }]);
	});

	it('sends what waited in the order it was sent, before the new one', async () => {
		const hub = ideas();
		backend.goDown();
		await hub.send(idea({ text: 'one' }));
		await hub.send(idea({ text: 'two' }));
		backend.comeBack();
		await hub.send(idea({ text: 'three' }));
		const sent = backend
			.posts()
			.slice(-3)
			.map((c) => (c.body as { text: string }).text);
		expect(sent).toEqual(['one', 'two', 'three']);
		expect(hub.list().map((i) => [i.text, i.cardId])).toEqual([
			['three', 503],
			['two', 502],
			['one', 501]
		]);
	});

	it('never sends one twice when two sends overlap', async () => {
		const hub = ideas();
		backend.goDown();
		await hub.send(idea());
		backend.comeBack();
		await Promise.all([hub.sendWaiting(), hub.sendWaiting(), hub.check()]);
		expect(backend.posts()).toHaveLength(2);
		expect(hub.list()).toMatchObject([{ cardId: 501 }]);
	});

	it('waits, Not sent yet, while the Hub has no backend at all', async () => {
		const hub = ideas(null);
		expect(await hub.send(idea())).toBe('waiting');
		await hub.sendWaiting();
		expect(hub.list()).toMatchObject([{ cardId: null }]);
	});

	it('logs one line for a run of failures, and one when it works again', async () => {
		const hub = ideas();
		backend.goDown();
		await hub.send(idea());
		await hub.sendWaiting();
		await hub.check();
		expect(console.error).toHaveBeenCalledTimes(1);
		backend.comeBack();
		await hub.sendWaiting();
		expect(console.info).toHaveBeenCalledTimes(1);
	});
});

describe('reading where ideas are', () => {
	it('updates each idea’s column and when it moved', async () => {
		const hub = ideas();
		await hub.send(idea());
		backend.board.set(501, { column: 'Active', state_changed_at: '2026-10-29T09:00:00Z' });
		await hub.check();
		expect(hub.list()).toMatchObject([{ cardId: 501, column: 'Active', movedAt: '2026-10-29T09:00:00Z' }]);
	});

	it('leaves an idea alone when its card isn’t in the answer', async () => {
		const hub = ideas();
		await hub.send(idea());
		backend.board.clear();
		await hub.check();
		expect(hub.list()).toMatchObject([{ cardId: 501, column: 'Idea' }]);
	});

	it('keeps what it knew when the backend can’t be reached', async () => {
		const hub = ideas();
		await hub.send(idea());
		backend.goDown();
		await hub.check();
		expect(hub.list()).toMatchObject([{ cardId: 501, column: 'Idea' }]);
	});

	it('drops Not this time after 7 days and It’s on the Hub! after 14, from the database too', async () => {
		const db = openHubDatabase(':memory:');
		const hub = createIdeas({ db, api: () => backend.request, clock });
		await hub.send(idea({ text: 'removed' }));
		await hub.send(idea({ text: 'done' }));
		await hub.send(idea({ text: 'thinking' }));
		backend.board.set(501, { column: 'Removed', state_changed_at: '2026-10-28T09:00:00Z' });
		backend.board.set(502, { column: 'Done', state_changed_at: '2026-10-28T09:00:00Z' });
		await hub.check();

		now = new Date('2026-11-04T08:59:00Z');
		expect(hub.list().map((i) => i.text)).toEqual(['thinking', 'done', 'removed']);
		now = new Date('2026-11-04T09:00:00Z');
		expect(hub.list().map((i) => i.text)).toEqual(['thinking', 'done']);
		now = new Date('2026-11-11T09:00:00Z');
		expect(hub.list().map((i) => i.text)).toEqual(['thinking']);
		expect(db.prepare('SELECT text FROM ideas').all()).toEqual([{ text: 'thinking' }]);
	});

	it('reads them every 15 minutes in waking hours, and not in Sleep hours', async () => {
		const hub = ideas();
		const sleep = { from: '22:00', until: '06:30' };
		const reads = () => backend.calls.filter((c) => c.method === 'GET').length;

		await hub.tick(sleep);
		expect(reads()).toBe(1);
		now = new Date('2026-10-28T08:29:00Z');
		await hub.tick(sleep);
		expect(reads()).toBe(1);
		now = new Date('2026-10-28T08:30:00Z');
		await hub.tick(sleep);
		expect(reads()).toBe(2);
		now = new Date('2026-10-28T23:00:00Z');
		await hub.tick(sleep);
		expect(reads()).toBe(2);
		now = new Date('2026-10-29T06:30:00Z');
		await hub.tick(sleep);
		expect(reads()).toBe(3);
	});

	it('sends what’s waiting each time it reads', async () => {
		const hub = ideas();
		backend.goDown();
		await hub.send(idea());
		backend.comeBack();
		await hub.tick({ from: '22:00', until: '06:30' });
		expect(hub.list()).toMatchObject([{ cardId: 501 }]);
	});
});

describe('me too', () => {
	const sam = { member: 'sam', name: 'Sam' };
	const leo = { member: 'leo', name: 'Leo' };

	/** A Hub with Maya's idea on the board, as card 501, in Idea. */
	async function withIdea() {
		const hub = ideas();
		await hub.send(idea());
		return { hub, id: hub.list()[0]!.id };
	}

	it('backs someone else’s idea, keeping who, and sends the new count to the card', async () => {
		const { hub, id } = await withIdea();
		expect(await hub.setBacking(id, sam, true)).toBe('done');
		expect(await hub.setBacking(id, leo, true)).toBe('done');
		expect(hub.list()[0]?.backers).toEqual([sam, leo]);
		expect(backend.puts()).toEqual([
			{ method: 'PUT', path: '/ideas/501/votes', body: { count: 1 } },
			{ method: 'PUT', path: '/ideas/501/votes', body: { count: 2 } }
		]);
	});

	it('takes a Me too back, and sends the count down again', async () => {
		const { hub, id } = await withIdea();
		await hub.setBacking(id, sam, true);
		expect(await hub.setBacking(id, sam, false)).toBe('done');
		expect(hub.list()[0]?.backers).toEqual([]);
		expect(backend.votes.get(501)).toBe(0);
	});

	it('counts each person once, and sends nothing when nothing changed', async () => {
		const { hub, id } = await withIdea();
		await hub.setBacking(id, sam, true);
		await hub.setBacking(id, sam, true);
		await hub.setBacking(id, leo, false);
		expect(hub.list()[0]?.backers).toEqual([sam]);
		expect(backend.puts()).toHaveLength(1);
	});

	it('won’t let the sender back their own idea', async () => {
		const { hub, id } = await withIdea();
		expect(await hub.setBacking(id, { member: 'maya', name: 'Maya' }, true)).toBe('own');
		expect(hub.list()[0]?.backers).toEqual([]);
		expect(backend.puts()).toEqual([]);
	});

	it('stops once an idea is being built, keeping who backed it', async () => {
		const { hub, id } = await withIdea();
		await hub.setBacking(id, sam, true);
		backend.board.set(501, { column: 'Active', state_changed_at: '2026-10-28T09:00:00Z' });
		await hub.check();
		expect(await hub.setBacking(id, leo, true)).toBe('closed');
		expect(await hub.setBacking(id, sam, false)).toBe('closed');
		expect(hub.list()[0]?.backers).toEqual([sam]);
	});

	it('can be added in Planned, but not before an idea has reached the board', async () => {
		const { hub, id } = await withIdea();
		backend.board.set(501, { column: 'Refined', state_changed_at: '2026-10-28T09:00:00Z' });
		await hub.check();
		expect(await hub.setBacking(id, sam, true)).toBe('done');

		backend.goDown();
		await hub.send(idea({ text: 'not sent yet' }));
		const waiting = hub.list().find((i) => i.cardId === null)!;
		expect(await hub.setBacking(waiting.id, sam, true)).toBe('closed');
	});

	it('says so for an idea that isn’t there', async () => {
		const { hub } = await withIdea();
		expect(await hub.setBacking(999, sam, true)).toBe('unknown');
	});

	it('lists the most backed first, then the newest', async () => {
		const hub = ideas();
		await hub.send(idea({ text: 'first' }));
		now = new Date('2026-10-28T08:20:00Z');
		await hub.send(idea({ text: 'second' }));
		const first = hub.list().find((i) => i.text === 'first')!;
		await hub.setBacking(first.id, sam, true);
		expect(hub.list().map((i) => i.text)).toEqual(['first', 'second']);
	});

	it('keeps the count while the backend is down, and sends only the latest once it’s back', async () => {
		const { hub, id } = await withIdea();
		backend.goDown();
		expect(await hub.setBacking(id, sam, true)).toBe('done');
		expect(await hub.setBacking(id, leo, true)).toBe('done');
		expect(await hub.setBacking(id, sam, false)).toBe('done');
		expect(hub.list()[0]?.backers).toEqual([leo]);

		backend.comeBack();
		backend.calls.length = 0;
		await hub.sendWaiting();
		await hub.sendWaiting();
		expect(backend.puts()).toEqual([{ method: 'PUT', path: '/ideas/501/votes', body: { count: 1 } }]);
	});

	it('sends a count that waited each time it reads where ideas are', async () => {
		const { hub, id } = await withIdea();
		backend.goDown();
		await hub.setBacking(id, sam, true);
		backend.comeBack();
		await hub.tick({ from: '22:00', until: '06:30' });
		expect(backend.votes.get(501)).toBe(1);
	});

	it('gives up on a count for a card that’s gone, rather than trying for ever', async () => {
		const { hub, id } = await withIdea();
		backend.cardGone();
		await hub.setBacking(id, sam, true);
		backend.calls.length = 0;
		await hub.sendWaiting();
		expect(backend.puts()).toEqual([]);
	});

	it('forgets who backed an idea once it drops off the list', async () => {
		const db = openHubDatabase(':memory:');
		const hub = createIdeas({ db, api: () => backend.request, clock });
		await hub.send(idea());
		const id = hub.list()[0]!.id;
		await hub.setBacking(id, sam, true);
		backend.board.set(501, { column: 'Removed', state_changed_at: '2026-10-28T09:00:00Z' });
		await hub.check();
		now = new Date('2026-11-04T09:00:00Z');
		expect(hub.list()).toEqual([]);
		expect(db.prepare('SELECT * FROM idea_backers').all()).toEqual([]);
	});
});
