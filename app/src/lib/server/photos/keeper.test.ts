import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackendRequest } from '../backend/auth.ts';
import { getSetting, openHubDatabase } from '../hub-db.ts';
import { forgetSyncs } from '../sync.ts';
import { createPhotoKeeper, LOW_DISK_BYTES, type PhotoKeeperOptions } from './keeper.ts';
import type { BackendPhoto, PhotoOperation } from './keeper.ts';

// Everything here is pretend: a temporary data folder, an in-memory database, a backend kept in memory and a fake
// Blob storage. Nothing reaches the Household's photos, in the backend or on the Pi.
vi.mock('$app/env/private', () => ({}));

const JPEG = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, n, n, 0xff, 0xd9]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The backend's photos log (#143), applying operations as the real one does, and Blob storage behind its URLs. */
function fakeBackend() {
	const photos = new Map<string, BackendPhoto>();
	const blobs = new Map<string, Uint8Array>();
	const applied = new Set<string>();
	let seq = 0;
	const state = {
		gets: [] as string[],
		posts: [] as PhotoOperation[][],
		downloads: [] as string[],
		/** Thrown by every backend request while set, such as a failed fetch. */
		down: null as Error | null,
		/** Photo ids whose next download is cut off partway. */
		cutOff: new Set<string>(),
		/** A phone adds a photo. */
		add(n: number, bytes: Uint8Array = JPEG(n)) {
			seq++;
			const id = ID(n);
			photos.set(id, {
				id,
				sha256: 'a'.repeat(64),
				taken_at: '2026-11-30T14:05:00',
				width: 1920,
				height: 1440,
				added_by: 'member-1',
				added_at: '2026-12-01T10:00:00Z',
				deleted: false,
				deleted_at: null,
				purged: false,
				seq
			});
			blobs.set(id, bytes);
			return id;
		},
		/** Deleted elsewhere, such as at the wall before a restart. */
		delete(id: string) {
			seq++;
			Object.assign(photos.get(id)!, { deleted: true, deleted_at: '2026-12-01T11:00:00Z', seq });
		},
		/** Restored elsewhere, such as a phone sharing a deleted photo again. */
		restore(id: string) {
			seq++;
			Object.assign(photos.get(id)!, { deleted: false, deleted_at: null, seq });
		},
		/** The daily timer, 30 days after a delete. */
		purge(id: string) {
			seq++;
			Object.assign(photos.get(id)!, { purged: true, seq });
			blobs.delete(id);
		},
		photo: (id: string) => photos.get(id)
	};

	const request: BackendRequest = async <T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
		if (state.down) throw state.down;
		if (method === 'GET') {
			state.gets.push(path);
			const after = Number(new URL(path, 'http://backend').searchParams.get('after'));
			expect(path).toBe(`/photos?after=${after}`);
			const found = [...photos.values()]
				.filter((p) => p.seq > after && (after > 0 || !p.deleted))
				.sort((a, b) => a.seq - b.seq)
				.map((p) => (p.deleted || p.purged ? p : { ...p, url: `https://blob.test/photos/${p.id}.jpg?sig=x` }));
			return { photos: found, seq } as T;
		}
		expect(path).toBe('/photos/operations');
		const { operations } = body as { operations: PhotoOperation[] };
		state.posts.push(operations);
		const results = operations.map((op) => {
			if (applied.has(op.id)) return { id: op.id, seq, changed: false };
			applied.add(op.id);
			const photo = photos.get(op.photo_id);
			const changed = !!photo && !photo.purged && photo.deleted === (op.type === 'restore');
			if (changed) {
				seq++;
				Object.assign(photo, {
					deleted: op.type === 'delete',
					deleted_at: op.type === 'delete' ? '2026-12-01T12:00:00Z' : null,
					seq
				});
			}
			return { id: op.id, seq, changed };
		});
		return { results } as T;
	};

	const download = (async (url: string | URL | Request) => {
		const id = /photos\/([^/.]+)\.jpg/.exec(String(url))![1]!;
		state.downloads.push(id);
		const bytes = blobs.get(id);
		if (!bytes) return new Response('Not found', { status: 404 });
		if (state.cutOff.delete(id)) {
			const body = new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(bytes.slice(0, 4));
					controller.error(new TypeError('terminated'));
				}
			});
			return new Response(body, { status: 200 });
		}
		return new Response(bytes.slice(), { status: 200 });
	}) as typeof fetch;

	return { backend: state, request, download };
}

let dataDir: string;
let db: DatabaseSync;
let time: number;
let free: number;
let fake: ReturnType<typeof fakeBackend>;
let warnings: unknown[][];

function keeper(overrides: Partial<PhotoKeeperOptions> = {}) {
	return createPhotoKeeper({
		db: () => db,
		api: () => fake.request,
		sampleOnly: false,
		dir: dataDir,
		clock: () => time,
		download: fake.download,
		freeBytes: async () => free,
		...overrides
	});
}

const photoFile = (id: string) => join(dataDir, 'photos', `${id}.jpg`);
const listed = (k: ReturnType<typeof keeper>) => k.list().map((p) => p.id);

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), 'hub-photos-'));
	db = openHubDatabase(':memory:');
	time = Date.parse('2026-12-01T12:00:00Z');
	free = 20 * 1024 ** 3;
	fake = fakeBackend();
	warnings = [];
	forgetSyncs();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'info').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args));
});
afterEach(async () => {
	vi.restoreAllMocks();
	db.close();
	await rm(dataDir, { recursive: true, force: true });
});

describe('the photos keeper (AB#145)', () => {
	it('downloads each new photo once, to the photos folder in its data folder, and records the counter', async () => {
		const a = fake.backend.add(1);
		const b = fake.backend.add(2);
		const k = keeper();

		await k.catchUp();

		expect(fake.backend.gets).toEqual(['/photos?after=0']);
		expect(new Uint8Array(await readFile(photoFile(a)))).toEqual(JPEG(1));
		expect(new Uint8Array(await readFile(photoFile(b)))).toEqual(JPEG(2));
		expect(getSetting(db, 'photosSeq')).toBe(2);
		expect(listed(k).sort()).toEqual([a, b].sort());
		expect(k.list()[0]).toMatchObject({ takenAt: '2026-11-30T14:05:00', width: 1920, height: 1440 });

		const c = fake.backend.add(3);
		await k.catchUp();

		expect(fake.backend.gets).toEqual(['/photos?after=0', '/photos?after=2']);
		expect(fake.backend.downloads).toEqual([a, b, c]);
		expect(getSetting(db, 'photosSeq')).toBe(3);
	});

	it('leaves no file under a photo’s name when its download is cut off, and fetches it next time', async () => {
		const a = fake.backend.add(1);
		fake.backend.cutOff.add(a);
		const k = keeper();

		await k.catchUp();

		expect(existsSync(photoFile(a))).toBe(false);
		expect(await readdir(join(dataDir, 'photos'))).toEqual([]);
		expect(listed(k)).toEqual([]);
		// Not counted as caught up, so the next catch-up asks for it again, with a fresh URL.
		expect(getSetting(db, 'photosSeq') ?? 0).toBe(0);

		await k.catchUp();

		expect(new Uint8Array(await readFile(photoFile(a)))).toEqual(JPEG(1));
		expect(listed(k)).toEqual([a]);
		expect(getSetting(db, 'photosSeq')).toBe(1);
	});

	it('doesn’t keep a file that isn’t a JPEG, nor ask for it again', async () => {
		const bad = fake.backend.add(1, PNG);
		const good = fake.backend.add(2);
		const k = keeper();

		await k.catchUp();
		await k.catchUp();

		expect(existsSync(photoFile(bad))).toBe(false);
		expect(listed(k)).toEqual([good]);
		expect(fake.backend.downloads.filter((id) => id === bad)).toHaveLength(1);
		expect(getSetting(db, 'photosSeq')).toBe(2);
	});

	it('hides a deleted photo at once and keeps its file; restores it with no download; removes a purged one', async () => {
		const a = fake.backend.add(1);
		const b = fake.backend.add(2);
		const k = keeper();
		await k.catchUp();

		expect(await k.apply({ action: 'delete', id: a })).toBe(200);
		expect(listed(k)).toEqual([b]);
		expect(k.file(a)).toBeNull();
		expect(existsSync(photoFile(a))).toBe(true);

		expect(await k.apply({ action: 'restore', id: a })).toBe(200);
		expect(listed(k).sort()).toEqual([a, b].sort());
		await k.catchUp();
		expect(fake.backend.downloads).toEqual([a, b]);

		// Deleted elsewhere: hidden by the next catch-up, file kept. Then purged by the backend's timer.
		fake.backend.delete(b);
		await k.catchUp();
		expect(listed(k)).toEqual([a]);
		expect(existsSync(photoFile(b))).toBe(true);

		fake.backend.purge(b);
		await k.catchUp();
		expect(existsSync(photoFile(b))).toBe(false);
		expect(db.prepare('SELECT id FROM photos').all()).toEqual([{ id: a }]);
	});

	it('restores a photo deleted elsewhere with no download, since its file was kept', async () => {
		const a = fake.backend.add(1);
		const k = keeper();
		await k.catchUp();
		fake.backend.delete(a);
		await k.catchUp();
		expect(listed(k)).toEqual([]);

		expect(await k.apply({ action: 'restore', id: a })).toBe(200);
		await k.catchUp();

		expect(listed(k)).toEqual([a]);
		expect(fake.backend.downloads).toEqual([a]);
	});

	it('sends a delete and a restore made offline once the backend can be reached, and hides it meanwhile', async () => {
		const a = fake.backend.add(1);
		const b = fake.backend.add(2);
		const k = keeper();
		await k.catchUp();

		fake.backend.down = new TypeError('fetch failed');
		expect(await k.apply({ action: 'delete', id: a })).toBe(202);
		expect(await k.apply({ action: 'delete', id: b })).toBe(202);
		expect(await k.apply({ action: 'restore', id: b })).toBe(202);
		expect(listed(k)).toEqual([b]);
		// A catch-up while offline changes nothing at the Hub.
		await k.catchUp();
		expect(listed(k)).toEqual([b]);
		expect(fake.backend.posts).toEqual([]);

		fake.backend.down = null;
		await k.sendWaiting();

		expect(fake.backend.posts.flat().map((op) => [op.type, op.photo_id])).toEqual([
			['delete', a],
			['delete', b],
			['restore', b]
		]);
		expect(fake.backend.photo(a)!.deleted).toBe(true);
		expect(fake.backend.photo(b)!.deleted).toBe(false);
		expect(listed(k)).toEqual([b]);
		// Sent once: nothing waits now.
		await k.sendWaiting();
		expect(fake.backend.posts.flat()).toHaveLength(3);
		expect(existsSync(photoFile(a))).toBe(true);
	});

	it('answers 404 for a photo it doesn’t have, and sends nothing', async () => {
		const k = keeper();
		expect(await k.apply({ action: 'delete', id: ID(9) })).toBe(404);
		expect(fake.backend.posts).toEqual([]);
	});

	it('starts no download with under 2 GB free, logs a warning, and fetches them once there’s room', async () => {
		const a = fake.backend.add(1);
		free = LOW_DISK_BYTES - 1;
		const k = keeper();

		await k.catchUp();

		expect(fake.backend.downloads).toEqual([]);
		expect(listed(k)).toEqual([]);
		expect(warnings.flat().join(' ')).toMatch(/less than 2 GB free/);
		await k.catchUp();
		// Once for the run, not every catch-up.
		expect(warnings).toHaveLength(1);

		free = LOW_DISK_BYTES * 5;
		await k.catchUp();
		expect(listed(k)).toEqual([a]);
		expect(LOW_DISK_BYTES).toBe(2 * 1024 ** 3);
	});

	it('downloads them all again when the data folder has lost its photos, such as a rebuilt Pi given hub.db back', async () => {
		const a = fake.backend.add(1);
		const b = fake.backend.add(2);
		await keeper().catchUp();
		await rm(join(dataDir, 'photos'), { recursive: true });
		// Half a download left by a power cut.
		await mkdir(join(dataDir, 'photos'), { recursive: true });
		await writeFile(join(dataDir, 'photos', `${a}.jpg.part`), JPEG(1).slice(0, 3));
		forgetSyncs();

		const k = keeper();
		await k.catchUp();

		expect(fake.backend.gets.at(-1)).toBe('/photos?after=0');
		expect(new Uint8Array(await readFile(photoFile(a)))).toEqual(JPEG(1));
		expect(new Uint8Array(await readFile(photoFile(b)))).toEqual(JPEG(2));
		expect((await readdir(join(dataDir, 'photos'))).sort()).toEqual([`${a}.jpg`, `${b}.jpg`].sort());
	});

	it('never calls the backend while the feeds show samples', async () => {
		fake.backend.add(1);
		const k = keeper({ sampleOnly: true });
		await k.catchUp();
		expect(fake.backend.gets).toEqual([]);
		expect(k.list()).toEqual([]);
	});

	it('gives a kept photo’s file, and nothing for an unknown, deleted or malformed id', async () => {
		const a = fake.backend.add(1);
		const b = fake.backend.add(2);
		const k = keeper();
		await k.catchUp();
		await k.apply({ action: 'delete', id: b });

		expect(k.file(a)).toBe(photoFile(a));
		expect(k.file(b)).toBeNull();
		expect(k.file(ID(9))).toBeNull();
		expect(k.file('../hub.db')).toBeNull();
		expect(k.file(`${a}/../../hub`)).toBeNull();
	});

	it('keeps a photo deleted at the wall while a catch-up is under way hidden (AB#146)', async () => {
		// Something to do while the next download is under way.
		let during: (() => Promise<unknown>) | null = null;
		const download = (async (url: string | URL | Request) => {
			const now = during;
			during = null;
			await now?.();
			return fake.download(url);
		}) as typeof fetch;
		const a = fake.backend.add(1);
		const k = keeper({ download });
		await k.catchUp();
		// The next catch-up brings a new photo, then a, not deleted, as the backend had it when it answered.
		const c = fake.backend.add(3);
		fake.backend.delete(a);
		fake.backend.restore(a);
		during = () => k.apply({ action: 'delete', id: a });

		await k.catchUp();

		expect(listed(k)).toEqual([c]);
		expect(fake.backend.photo(a)!.deleted).toBe(true);
		expect(k.file(a)).toBeNull();
	});

	it('tells the screen when a catch-up changes the photos, and not when it changes nothing (AB#146)', async () => {
		const changed = vi.fn();
		const a = fake.backend.add(1);
		const k = keeper({ changed });

		await k.catchUp();
		expect(changed).toHaveBeenCalledTimes(1);

		await k.catchUp();
		expect(changed).toHaveBeenCalledTimes(1);

		fake.backend.delete(a);
		await k.catchUp();
		expect(changed).toHaveBeenCalledTimes(2);
	});
});
