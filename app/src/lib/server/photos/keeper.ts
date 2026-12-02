// The Hub's own copy of every photo (AB#145, ADR 0019), so the wall shows them with the internet down and never waits on
// a download. The Hub catches up with the backend's photos log, as it does the meals, reaching out as it always does
// (ADR 0002): on start, when a live update says the photos changed, and every 10 minutes as the safety net (every
// minute while the live connection is down). Each new photo is downloaded once, by the short-lived URL the backend
// gives, to the photos folder on the data partition (ADR 0004). The list of photos and the catch-up's counter are in
// hub.db; the files aren't backed up (ADR 0006), so a rebuilt Pi downloads them all again.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { BackendRequest } from '../backend/auth.ts';
import { createOperationQueue } from '../backend/operations.ts';
import { getSetting, setSetting } from '../hub-db.ts';
import { CATCH_UP_MS, REFRESH_MS, RETRY_MS } from '../lists/backend-list.ts';
import { dataPath } from '../paths.ts';
import { transaction } from '../sqlite.ts';
import { createSync, type Sync } from '../sync.ts';
import { timedFetch } from '../timed-fetch.ts';

const NAME = 'Photos';
const QUEUE_FILE = 'photos-backend-queue.json';
const FOLDER = 'photos';
const SEQ = 'photosSeq';

/** Below this much free space on the data partition, no download starts. */
export const LOW_DISK_BYTES = 2 * 1024 ** 3;
/** A display copy is at most 3 MB; this is long enough for one on a slow line. */
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** How often the Hub checks whether a catch-up is due. */
const TICK_MS = 60_000;
// Every JPEG starts with these (ADR 0019).
const JPEG_START = [0xff, 0xd8, 0xff];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A photo as GET /photos gives it (#143). Only one that isn't deleted has a URL, which reads it for an hour. */
export interface BackendPhoto {
	id: string;
	sha256: string;
	taken_at: string | null;
	width: number;
	height: number;
	added_by: string;
	added_at: string;
	deleted: boolean;
	deleted_at: string | null;
	purged: boolean;
	seq: number;
	url?: string | null;
}

/** Delete and restore, as POST /photos/operations takes them, with an id made at the Hub. */
export interface PhotoOperation {
	id: string;
	type: 'delete' | 'restore';
	photo_id: string;
}

/** A photo the Hub has a copy of, for the screen. */
export interface KeptPhoto {
	id: string;
	/** As the phone read it from the photo, with no time zone, or null if it had none. */
	takenAt: string | null;
	/** A Member's id, or hub. */
	addedBy: string;
	addedAt: string;
	width: number;
	height: number;
}

export interface PhotoChange {
	action: 'delete' | 'restore';
	id: string;
}

export interface PhotoKeeperOptions {
	/** The Hub's database. */
	db: () => DatabaseSync;
	/** Calls the backend as the Hub, or null until the Hub has the backend's settings and its certificate. */
	api: () => BackendRequest | null;
	/** CALENDAR_SOURCE=sample: there are no photos, and this never calls the backend. */
	sampleOnly: boolean;
	/** Whether the live connection is open, so the photos can catch up less often. */
	live?: () => boolean;
	/** The data folder, for tests. The photos go in its photos folder. */
	dir?: string;
	/** Milliseconds since 1970, for tests. */
	clock?: () => number;
	/** The fetch photos are downloaded with, for tests. */
	download?: typeof fetch;
	/** The free space on the data partition, in bytes, for tests. */
	freeBytes?: (dir: string) => Promise<number>;
	/** Called after a catch-up that changed the photos kept, so the screen can show them at once (AB#146). */
	changed?: () => void;
}

export interface PhotoKeeper {
	/** Catches up with the backend now, sending any changes still waiting first. */
	catchUp(): Promise<void>;
	/** Starts catching up on start and whenever one's due. Resolves to a function that stops it. */
	start(): () => void;
	/** The photos kept and not deleted, newest first. */
	list(): KeptPhoto[];
	/** The file of a kept photo that isn't deleted, or null. Never a path outside the photos folder. */
	file(id: string): string | null;
	/** Deletes or restores a photo at once, and sends it: 200 once the backend has it, 202 while it waits, 404 if unknown. */
	apply(change: PhotoChange): Promise<200 | 202 | 404>;
	/** Sends any changes still waiting, such as when live updates reconnect. Asks for nothing if none are. */
	sendWaiting(): Promise<void>;
}

interface Row {
	id: string;
	taken_at: string | null;
	added_by: string;
	added_at: string;
	width: number;
	height: number;
	deleted: number;
}

async function freeSpace(dir: string): Promise<number> {
	const { bavail, bsize } = await statfs(dir);
	return bavail * bsize;
}

/** Writes the bytes to a temporary file, makes sure they're on the disk, then gives the file its name. */
async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
	const part = `${path}.part`;
	const handle = await open(part, 'w');
	try {
		await handle.writeFile(bytes);
		await handle.sync();
	} finally {
		await handle.close();
	}
	await rename(part, path);
}

export function createPhotoKeeper(options: PhotoKeeperOptions): PhotoKeeper {
	const dir = options.dir ?? dataPath();
	const folder = join(dir, FOLDER);
	const pathOf = (id: string) => join(folder, `${id}.jpg`);
	const freeBytes = options.freeBytes ?? freeSpace;
	const queue = createOperationQueue<PhotoOperation>(
		QUEUE_FILE,
		{ path: '/photos/operations', name: NAME, describe: (op) => op.photo_id },
		options.dir
	);
	let sync: Sync<number> | undefined;
	let retry: ReturnType<typeof setTimeout> | null = null;
	let checked = false;
	let lowDisk = false;
	// Photos deleted or restored at the wall since the current catch-up began. What it was given about them may be from
	// before the change, so it leaves them as the wall has them; the next catch-up brings the backend's (AB#146).
	const changedHere = new Set<string>();

	const db = () => options.db();
	const row = (id: string) => db().prepare('SELECT * FROM photos WHERE id = ?').get(id) as Row | undefined;

	/** Once a run: drops half-written files, and forgets photos whose files are gone, so they're downloaded again. */
	async function checkFolder(): Promise<void> {
		await mkdir(folder, { recursive: true });
		if (checked) return;
		checked = true;
		for (const name of await readdir(folder)) {
			if (name.endsWith('.part')) await rm(join(folder, name), { force: true });
		}
		const rows = db().prepare('SELECT id FROM photos').all() as { id: string }[];
		const lost = rows.filter(({ id }) => !existsSync(pathOf(id)));
		if (lost.length === 0) return;
		console.info(`${NAME}: ${lost.length} kept photos have no file, so they're all asked for again`);
		transaction(db(), () => {
			for (const { id } of lost) db().prepare('DELETE FROM photos WHERE id = ?').run(id);
			setSetting(db(), SEQ, 0);
		});
	}

	async function roomToDownload(): Promise<boolean> {
		const free = await freeBytes(folder);
		if (free < LOW_DISK_BYTES) {
			if (!lowDisk)
				console.warn(
					`${NAME}: not downloading, the data partition has less than 2 GB free (${(free / 1024 ** 3).toFixed(1)} GB)`
				);
			lowDisk = true;
			return false;
		}
		if (lowDisk) console.info(`${NAME}: downloading again, the data partition has room`);
		lowDisk = false;
		return true;
	}

	/** Downloads a photo to its file: true if it's kept, false if it isn't a JPEG. Throws if the download fails. */
	async function download(photo: BackendPhoto): Promise<boolean> {
		const response = await timedFetch(
			photo.url!,
			{},
			{ timeoutMs: DOWNLOAD_TIMEOUT_MS, fetch: options.download ?? fetch }
		);
		if (!response.ok) throw new Error(`Photo ${photo.id}: download answered ${response.status}`);
		// A cut-off download throws here, before anything is written.
		const bytes = new Uint8Array(await response.arrayBuffer());
		if (!JPEG_START.every((b, i) => bytes[i] === b)) {
			console.error(`${NAME}: photo ${photo.id} isn't a JPEG, so it isn't kept`);
			return false;
		}
		await writeWhole(pathOf(photo.id), bytes);
		return true;
	}

	function keep(photo: BackendPhoto): void {
		db()
			.prepare(
				`INSERT INTO photos (id, taken_at, added_by, added_at, width, height, deleted) VALUES (?, ?, ?, ?, ?, ?, 0)
				ON CONFLICT (id) DO UPDATE SET taken_at = excluded.taken_at, added_by = excluded.added_by,
					added_at = excluded.added_at, width = excluded.width, height = excluded.height, deleted = 0`
			)
			.run(photo.id, photo.taken_at, photo.added_by, photo.added_at, photo.width, photo.height);
	}

	async function forget(id: string): Promise<void> {
		db().prepare('DELETE FROM photos WHERE id = ?').run(id);
		await rm(pathOf(id), { force: true });
	}

	/** What the screen shows of the photos kept, to tell whether a catch-up changed it. */
	const onScreen = () => JSON.stringify(keeper.list());

	async function catchUpOnce(request: BackendRequest): Promise<number> {
		const before = onScreen();
		try {
			return await catchUpFrom(request);
		} finally {
			if (onScreen() !== before) options.changed?.();
		}
	}

	async function catchUpFrom(request: BackendRequest): Promise<number> {
		changedHere.clear();
		// Changes made at the wall go first, so what comes back includes them. Nothing more while any still wait.
		const left = await send(request);
		if (left.length > 0) throw new Error(`${left.length} changes still waiting to be sent`);
		await checkFolder();
		const after = getSetting<number>(db(), SEQ) ?? 0;
		const { photos, seq } = await request<{ photos: BackendPhoto[]; seq: number }>('GET', `/photos?after=${after}`);
		let failed = 0;
		let skipped = false;
		for (const photo of photos) {
			if (!UUID.test(photo.id)) continue;
			if (photo.purged) await forget(photo.id);
			else if (changedHere.has(photo.id)) continue;
			else if (photo.deleted) db().prepare('UPDATE photos SET deleted = 1 WHERE id = ?').run(photo.id);
			else if (row(photo.id) && existsSync(pathOf(photo.id))) keep(photo);
			else if (!photo.url) continue;
			else if (!(await roomToDownload())) skipped = true;
			else {
				try {
					if (await download(photo)) keep(photo);
				} catch (e) {
					failed++;
					console.error(`${NAME}: couldn't download photo ${photo.id}:`, e instanceof Error ? e.message : e);
				}
			}
		}
		if (after === 0) {
			// Everything not deleted came back, so any other photo kept here was deleted or purged meanwhile.
			const shown = new Set(photos.map((p) => p.id));
			const rows = db().prepare('SELECT id FROM photos').all() as { id: string }[];
			for (const { id } of rows) if (!shown.has(id) && !changedHere.has(id)) await forget(id);
		}
		// Asked for again next time, with fresh URLs, until every photo is kept.
		if (failed > 0) throw new Error(`${failed} photos couldn't be downloaded`);
		if (!skipped) setSetting(db(), SEQ, seq);
		return seq;
	}

	async function send(request: BackendRequest, more?: PhotoOperation[]): Promise<PhotoOperation[]> {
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
		retry.unref();
	}

	function current(): { request: BackendRequest; sync: Sync<number> } | null {
		const request = options.sampleOnly ? null : options.api();
		if (!request) return null;
		sync ??= createSync({
			name: NAME,
			fetch: () => catchUpOnce(request),
			everyMs: () => (options.live?.() ? CATCH_UP_MS : REFRESH_MS),
			clock: options.clock
		});
		return { request, sync };
	}

	async function sendWaiting(): Promise<void> {
		const live = current();
		if (!live || (await queue.read()).length === 0) return;
		await live.sync.refresh({ fresh: true });
	}

	const keeper: PhotoKeeper = {
		async catchUp() {
			await current()?.sync.refresh({ fresh: true });
		},

		start() {
			void this.catchUp();
			const timer = setInterval(() => void current()?.sync.read(), TICK_MS);
			// So it never keeps Node running after the server has closed (AB#41).
			timer.unref();
			return () => clearInterval(timer);
		},

		list() {
			const rows = db()
				.prepare('SELECT * FROM photos WHERE deleted = 0 ORDER BY COALESCE(taken_at, added_at) DESC, id')
				.all() as unknown as Row[];
			return rows.map((r) => ({
				id: r.id,
				takenAt: r.taken_at,
				addedBy: r.added_by,
				addedAt: r.added_at,
				width: r.width,
				height: r.height
			}));
		},

		file(id) {
			if (!UUID.test(id)) return null;
			const found = row(id);
			if (!found || found.deleted) return null;
			const path = pathOf(id);
			return existsSync(path) ? path : null;
		},

		async apply({ action, id }) {
			const live = current();
			if (!live || !UUID.test(id) || !row(id)) return 404;
			// Hidden or back at once; the file stays either way, so Undo works offline.
			changedHere.add(id);
			db()
				.prepare('UPDATE photos SET deleted = ? WHERE id = ?')
				.run(action === 'delete' ? 1 : 0, id);
			const left = await send(live.request, [{ id: randomUUID(), type: action, photo_id: id }]);
			return left.length > 0 ? 202 : 200;
		},

		sendWaiting
	};
	return keeper;
}
