import { describe, expect, it, vi } from 'vitest';
import { backendHubPhotos, backendList, backendPhotos, backendTodos } from './api.ts';
import { Duplicate, HubFull, Missing, Refused } from './photos.svelte.ts';
import { Rejected, SignedOut } from './shopping.svelte.ts';

const API = 'https://api.example';
const answer = (status: number, body: unknown = {}) =>
	vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

describe("the backend's Shopping list", () => {
	it('sends operations with the token, as JSON', async () => {
		const fetchFn = answer(200, { results: [] });
		const operations = [{ id: 'op-1', type: 'tick' as const, item_id: 'item-1' }];

		await backendList(API, async () => 'token-1', fetchFn).send(operations);

		const [url, init] = fetchFn.mock.calls[0]!;
		expect(url).toBe('https://api.example/lists/shopping/operations');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer token-1' });
		expect(JSON.parse(init?.body as string)).toEqual({ operations });
	});

	it('asks GET /live for a live updates URL', async () => {
		const fetchFn = answer(200, { url: 'wss://live.example/client?access_token=t' });

		expect(await backendList(API, async () => 'token-1', fetchFn).liveUrl()).toBe(
			'wss://live.example/client?access_token=t'
		);
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/live');
		await expect(backendList(API, async () => 't', answer(401)).liveUrl()).rejects.toBeInstanceOf(SignedOut);
	});

	it('asks for the changes after a number', async () => {
		const fetchFn = answer(200, { items: [], seq: 7 });

		expect(await backendList(API, async () => 'token-1', fetchFn).changes(5)).toEqual({ items: [], seq: 7 });
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/lists/shopping/items?after=5');
	});

	it('asks GET /lists/shopping/regulars for the regulars, best first, as names (AB#111)', async () => {
		const fetchFn = answer(200, { regulars: [{ name: 'Milk' }, { name: 'Bread' }] });

		expect(await backendList(API, async () => 'token-1', fetchFn).regulars(20)).toEqual(['Milk', 'Bread']);
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/lists/shopping/regulars?limit=20');
	});

	it("is signed out when there's no token, or the backend says 401 or 403", async () => {
		await expect(backendList(API, async () => null, answer(200)).changes(0)).rejects.toBeInstanceOf(SignedOut);
		await expect(backendList(API, async () => 't', answer(401)).changes(0)).rejects.toBeInstanceOf(SignedOut);
		await expect(backendList(API, async () => 't', answer(403)).changes(0)).rejects.toBeInstanceOf(SignedOut);
	});

	it('is rejected on a 422, and a plain failure otherwise, to be tried again', async () => {
		await expect(backendList(API, async () => 't', answer(422)).send([])).rejects.toBeInstanceOf(Rejected);
		const failed = backendList(API, async () => 't', answer(503)).send([]);
		await expect(failed).rejects.toThrow('503');
		await expect(failed).rejects.not.toBeInstanceOf(SignedOut);
	});
});

describe("the backend's To-dos (AB#120)", () => {
	it('sends operations to /lists/todos/operations, with the token', async () => {
		const fetchFn = answer(200, { results: [] });
		const operations = [{ id: 'op-1', type: 'skip_occurrence' as const, todo_id: 'todo-1' }];

		await backendTodos(API, async () => 'token-1', fetchFn).send(operations);

		const [url, init] = fetchFn.mock.calls[0]!;
		expect(url).toBe('https://api.example/lists/todos/operations');
		expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer token-1' });
		expect(JSON.parse(init?.body as string)).toEqual({ operations });
	});

	it('asks /lists/todos/items for the changes after a number, and is signed out or rejected as Shopping is', async () => {
		const fetchFn = answer(200, { todos: [], seq: 3 });

		expect(await backendTodos(API, async () => 'token-1', fetchFn).changes(2)).toEqual({ todos: [], seq: 3 });
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/lists/todos/items?after=2');
		await expect(backendTodos(API, async () => 't', answer(401)).changes(0)).rejects.toBeInstanceOf(SignedOut);
		await expect(backendTodos(API, async () => 't', answer(422)).send([])).rejects.toBeInstanceOf(Rejected);
	});
});

describe("the backend's photos (AB#144)", () => {
	const request = { photo_id: 'p-1', sha256: 'a'.repeat(64), size: 1234, taken_at: '2026-11-28T14:12:00' };
	const photosApi = (fetchFn: typeof fetch, put = vi.fn(async () => 201)) =>
		backendPhotos(API, async () => 'token-1', fetchFn, put);

	it('asks POST /photos/uploads for an upload URL, with the token', async () => {
		const fetchFn = answer(200, { photo_id: 'p-1', url: 'https://blobs/p-1.jpg?sig', restored: false });

		expect(await photosApi(fetchFn).requestUpload(request)).toEqual({
			url: 'https://blobs/p-1.jpg?sig',
			restored: false
		});
		const [url, init] = fetchFn.mock.calls[0]!;
		expect(url).toBe('https://api.example/photos/uploads');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer token-1' });
		expect(JSON.parse(init?.body as string)).toEqual(request);
	});

	it('takes a 409 as already there, a 507 as full in its words, and a 413 or 422 as refused', async () => {
		const detail = { detail: { message: 'That photo is already in FamilyHub, as p-0.', photo_id: 'p-0' } };
		await expect(photosApi(answer(409, detail)).requestUpload(request)).rejects.toBeInstanceOf(Duplicate);
		const full = photosApi(answer(507, { detail: 'FamilyHub already keeps 5,000 photos, the most it can.' }));
		await expect(full.requestUpload(request)).rejects.toEqual(
			new HubFull('FamilyHub already keeps 5,000 photos, the most it can.')
		);
		const big = { detail: { message: "Photo p-1 can't be added: it's over 3 MB.", photo_id: 'p-1' } };
		await expect(photosApi(answer(413, big)).requestUpload(request)).rejects.toEqual(
			new Refused("Photo p-1 can't be added: it's over 3 MB.")
		);
		await expect(photosApi(answer(422, big)).add({} as never)).rejects.toBeInstanceOf(Refused);
		const missing = {
			detail: { message: "Photo p-1 can't be added: it's missing.", photo_id: 'p-1', reason: 'missing' }
		};
		await expect(photosApi(answer(422, missing)).add({} as never)).rejects.toBeInstanceOf(Missing);
		await expect(photosApi(answer(401)).requestUpload(request)).rejects.toBeInstanceOf(SignedOut);
		const down = photosApi(answer(503)).requestUpload(request);
		await expect(down).rejects.toThrow('503');
	});

	it('sends the add to POST /photos/operations', async () => {
		const fetchFn = answer(200, { results: [] });
		const op = {
			id: 'op-1',
			type: 'add' as const,
			photo_id: 'p-1',
			sha256: 'a'.repeat(64),
			taken_at: null,
			width: 1920,
			height: 1440
		};

		await photosApi(fetchFn).add(op);

		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/photos/operations');
		expect(JSON.parse(fetchFn.mock.calls[0]![1]?.body as string)).toEqual({ operations: [op] });
	});

	it('PUTs the copy to the upload URL, taking a blob already there as uploaded', async () => {
		const jpeg = new Blob(['x'], { type: 'image/jpeg' });
		const put = vi.fn(async () => 201);
		const progress = () => {};

		await photosApi(answer(200), put).upload('https://blobs/p-1.jpg?sig', jpeg, progress);
		expect(put).toHaveBeenCalledWith('https://blobs/p-1.jpg?sig', jpeg, progress);
		await expect(
			photosApi(
				answer(200),
				vi.fn(async () => 409)
			).upload('u', jpeg, progress)
		).resolves.toBeUndefined();
		await expect(
			photosApi(
				answer(200),
				vi.fn(async () => 403)
			).upload('u', jpeg, progress)
		).rejects.toThrow('403');
	});
});

describe("the Hub's photos (AB#147)", () => {
	it('sends deletes and restores to POST /photos/operations, with the token, as JSON', async () => {
		const fetchFn = answer(200, { results: [] });
		const operations = [{ id: 'op-1', type: 'delete' as const, photo_id: 'photo-1' }];

		await backendHubPhotos(API, async () => 'token-1', fetchFn).send(operations);

		const [url, init] = fetchFn.mock.calls[0]!;
		expect(url).toBe('https://api.example/photos/operations');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer token-1' });
		expect(JSON.parse(init?.body as string)).toEqual({ operations });
	});

	it('asks GET /photos for the changes after a number', async () => {
		const fetchFn = answer(200, { photos: [], seq: 4 });

		expect(await backendHubPhotos(API, async () => 't', fetchFn).changes(3)).toEqual({ photos: [], seq: 4 });
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/photos?after=3');
		await expect(backendHubPhotos(API, async () => 't', answer(401)).changes(0)).rejects.toBeInstanceOf(SignedOut);
	});

	it('asks GET /me for the Member’s id', async () => {
		const fetchFn = answer(200, { kind: 'member', member_id: 'member-1' });

		expect(await backendHubPhotos(API, async () => 't', fetchFn).me()).toBe('member-1');
		expect(fetchFn.mock.calls[0]![0]).toBe('https://api.example/me');
	});
});
