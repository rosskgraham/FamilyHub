import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryInbox, memoryQueue } from './photo-store.ts';
import {
	Duplicate,
	HubFull,
	PhotoUploads,
	Missing,
	Refused,
	type AddOperation,
	type PhotoApi,
	type Prepare,
	type UploadRequest
} from './photos.svelte.ts';
import { SignedOut } from './synced.svelte.ts';

const WALL = "They'll be on the wall's Photos tab within a minute.";
const FULL = 'FamilyHub already keeps 5,000 photos, the most it can. Delete some to add more.';

/** The backend's photos in memory, as backend/familyhub_api/photos.py has them, with its blobs. */
class FakePhotos implements PhotoApi {
	requests: UploadRequest[] = [];
	uploads: string[] = [];
	adds: AddOperation[] = [];
	/** Originals already on the Hub, by SHA-256, and whether each is deleted. */
	held = new Map<string, { deleted: boolean }>();
	blobs = new Set<string>();
	down = false;
	signedOut = false;
	full = false;
	/** The next add finds its blob gone, as if the backend's sweep had deleted it first. */
	sweepBeforeNextAdd = false;

	#gate() {
		if (this.signedOut) throw new SignedOut();
		if (this.down) throw new TypeError('Failed to fetch');
	}

	async requestUpload(request: UploadRequest) {
		this.#gate();
		this.requests.push(request);
		const same = this.held.get(request.sha256);
		if (same && !same.deleted) throw new Duplicate();
		if (same) {
			same.deleted = false;
			return { url: null, restored: true };
		}
		if (this.full) throw new HubFull(FULL);
		return { url: `https://blobs.test/photos/${request.photo_id}.jpg?sig`, restored: false };
	}

	async upload(url: string, _jpeg: Blob, progress: (fraction: number) => void) {
		this.#gate();
		const name = new URL(url).pathname;
		this.uploads.push(name);
		progress(1);
		this.blobs.add(name);
	}

	async add(op: AddOperation) {
		this.#gate();
		this.adds.push(op);
		if (this.sweepBeforeNextAdd) {
			this.sweepBeforeNextAdd = false;
			this.blobs.delete(`/photos/${op.photo_id}.jpg`);
		}
		if (!this.blobs.has(`/photos/${op.photo_id}.jpg`)) throw new Missing("it's missing: upload it first");
		if (this.held.has(op.sha256)) return;
		this.held.set(op.sha256, { deleted: false });
	}
}

// A share's files: made-up names, with the kind each one is read as.
function file(name: string): File {
	return new File([name], name, { lastModified: 0 });
}

const prepare: Prepare = async (shared) => {
	const name = shared.name;
	if (name.endsWith('.heic')) return { kind: 'refused', reason: 'heic', label: 'HEIC', takenAt: '2026-11-28T15:02:00' };
	if (name.endsWith('.gif')) return { kind: 'refused', reason: 'other', label: 'GIF', takenAt: null };
	return {
		kind: 'ready',
		sha256: `sha-of-${name}`,
		takenAt: '2026-11-28T14:12:00',
		jpeg: new Blob(['jpeg of ' + name], { type: 'image/jpeg' }),
		width: 1920,
		height: 1440
	};
};

let backend: FakePhotos;
let queue: ReturnType<typeof memoryQueue>;
let ids: number;
let uploads: PhotoUploads;

function make() {
	return new PhotoUploads(backend, queue, {
		prepare,
		newId: () => `id-${++ids}`,
		thumb: () => 'blob:thumb'
	});
}

const states = () => uploads.rows.map((row) => row.state);

beforeEach(() => {
	vi.useFakeTimers();
	backend = new FakePhotos();
	queue = memoryQueue();
	ids = 0;
	uploads = make();
});

afterEach(() => {
	uploads.stop();
	vi.useRealTimers();
});

describe('adding photos', () => {
	it('asks for an upload URL with the original’s hash and date, uploads the copy, then adds it', async () => {
		await uploads.add([file('a.jpg')]);

		expect(backend.requests).toEqual([
			{ photo_id: 'id-1', sha256: 'sha-of-a.jpg', size: 'jpeg of a.jpg'.length, taken_at: '2026-11-28T14:12:00' }
		]);
		expect(backend.uploads).toEqual(['/photos/id-1.jpg']);
		expect(backend.adds).toEqual([
			{
				id: 'id-2',
				type: 'add',
				photo_id: 'id-1',
				sha256: 'sha-of-a.jpg',
				taken_at: '2026-11-28T14:12:00',
				width: 1920,
				height: 1440
			}
		]);
		expect(states()).toEqual(['added']);
		expect(uploads.counting).toBe('Added 1 photo');
		expect(await queue.all()).toEqual([]);
	});

	it('says how it’s going while they send, then that all went', async () => {
		let release!: () => void;
		const slow = backend.upload.bind(backend);
		backend.upload = (url, jpeg, progress) =>
			new Promise((resolve) => (release = () => resolve(slow(url, jpeg, progress))));

		const adding = uploads.add([file('a.jpg'), file('b.jpg'), file('c.jpg')]);
		await vi.waitFor(() => expect(states()).toEqual(['sending', 'waiting', 'waiting']));
		expect(uploads.counting).toBe('Adding 3 photos');
		expect(uploads.busy).toBe(true);
		backend.upload = slow;
		release();
		await adding;

		expect(states()).toEqual(['added', 'added', 'added']);
		expect(uploads.counting).toBe('Added 3 photos');
		expect(uploads.summaries).toEqual([{ tone: 'ok', title: 'All 3 added', lines: [WALL] }]);
		expect(uploads.busy).toBe(false);
	});

	it('sends photos added after opening with an empty queue', async () => {
		await uploads.restore();

		await uploads.add([file('a.jpg')]);

		expect(states()).toEqual(['added']);
	});

	it(`adds the first 30 of 31 and says one wasn't`, async () => {
		await uploads.add(Array.from({ length: 31 }, (_, i) => file(`p${i}.jpg`)));

		expect(backend.adds).toHaveLength(30);
		expect(uploads.rows).toHaveLength(30);
		expect(uploads.over).toBe(1);
		expect(uploads.counting).toBe('Added 30 photos');
		expect(uploads.summaries[0]?.tone).toBe('warn');
		expect(uploads.summaries[0]?.title).toBe("1 more wasn't added: up to 30 can be added at a time");
	});

	it('keeps the results until more photos are added, which start a new list', async () => {
		await uploads.add([file('a.jpg'), file('b.jpg')]);
		await uploads.add([file('c.jpg')]);

		expect(uploads.rows.map((row) => row.state)).toEqual(['added']);
		expect(uploads.counting).toBe('Added 1 photo');
	});
});

describe('photos that are already there', () => {
	it('says one is already on the Hub, and uploads nothing', async () => {
		backend.held.set('sha-of-a.jpg', { deleted: false });

		await uploads.add([file('a.jpg'), file('b.jpg')]);

		expect(backend.uploads).toEqual(['/photos/id-3.jpg']);
		expect(states()).toEqual(['already', 'added']);
		expect(uploads.counting).toBe('Added 1 of 2');
		expect(uploads.summaries).toEqual([{ tone: 'info', title: '1 added', lines: ['1 was already on the Hub.'] }]);
		expect(await queue.all()).toEqual([]);
	});

	it('says a deleted one is back, as the backend restores it', async () => {
		backend.held.set('sha-of-a.jpg', { deleted: true });

		await uploads.add([file('a.jpg')]);

		expect(backend.uploads).toEqual([]);
		expect(backend.adds).toEqual([]);
		expect(states()).toEqual(['back']);
		expect(uploads.summaries).toEqual([
			{ tone: 'info', title: '0 added', lines: ['1 had been deleted, and is back.'] }
		]);
	});

	it('takes a duplicate found only at add as already there', async () => {
		const add = backend.add.bind(backend);
		backend.add = async (op) => {
			await add(op);
			throw new Duplicate();
		};

		await uploads.add([file('a.jpg')]);

		expect(states()).toEqual(['already']);
		expect(await queue.all()).toEqual([]);
	});
});

describe('photos that can’t be added', () => {
	it('sends nothing for a HEIC, and says how to switch the camera off it', async () => {
		await uploads.add([file('a.jpg'), file('b.heic')]);

		expect(backend.requests).toHaveLength(1);
		expect(states()).toEqual(['added', 'heic']);
		expect(uploads.rows[1]!.label).toBe('HEIC');
		expect(uploads.counting).toBe('Added 1 of 2');
		expect(uploads.summaries[0]?.tone).toBe('warn');
		expect(uploads.summaries[0]?.title).toBe("1 couldn't be added: it's a HEIC photo");
		expect(uploads.heicSteps).toBe(true);
	});

	it('sends nothing for another type, with one line and no box', async () => {
		await uploads.add([file('a.jpg'), file('party.gif')]);

		expect(backend.requests).toHaveLength(1);
		expect(states()).toEqual(['added', 'other']);
		expect(uploads.summaries).toEqual([]);
		expect(uploads.onlyTypes).toBe(true);
	});

	it('drops the photos from the queue when the Hub is full, in the backend’s words', async () => {
		await uploads.add([file('a.jpg')]);
		backend.full = true;

		await uploads.add([file('b.jpg'), file('c.jpg')]);

		expect(states()).toEqual(['full', 'full']);
		expect(uploads.counting).toBe('Added 0 of 2');
		expect(uploads.summaries).toEqual([{ tone: 'warn', title: 'The Hub is full', lines: [FULL] }]);
		expect(await queue.all()).toEqual([]);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(backend.requests).toHaveLength(3);
	});

	it("says why a photo couldn't be read, and logs it", async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const failing = new PhotoUploads(backend, queue, {
			prepare: async () => {
				throw new DOMException('The source image could not be decoded.', 'EncodingError');
			}
		});

		await failing.add([file('a.jpg')]);

		expect(failing.rows.map((row) => [row.state, row.reason])).toEqual([
			['failed', "It couldn't be read (EncodingError)."]
		]);
		expect(backend.requests).toEqual([]);
		expect(String(logged.mock.calls[0])).toContain('EncodingError');
		failing.stop();
	});

	it('uploads the queued copy again, once, when the add says its blob is missing, and ends as added', async () => {
		backend.sweepBeforeNextAdd = true;

		await uploads.add([file('a.jpg')]);

		expect(states()).toEqual(['added']);
		expect(backend.uploads).toHaveLength(2);
		expect(backend.requests).toHaveLength(2);
		expect(backend.adds).toHaveLength(2);
		expect(await queue.all()).toEqual([]);
	});

	it('gives up if the blob is missing again after uploading it again', async () => {
		backend.add = async () => {
			throw new Missing("it's missing: upload it first");
		};

		await uploads.add([file('a.jpg')]);

		expect(states()).toEqual(['failed']);
		expect(backend.uploads).toHaveLength(2);
	});

	it('gives up on a photo the backend refuses, saying why', async () => {
		backend.add = async () => {
			throw new Refused("Photo x can't be added: it's not a JPEG.");
		};

		await uploads.add([file('a.jpg')]);

		expect(states()).toEqual(['failed']);
		expect(uploads.rows[0]!.reason).toBe("Photo x can't be added: it's not a JPEG.");
		expect(await queue.all()).toEqual([]);
	});
});

describe('with no signal', () => {
	it('keeps them queued, already made smaller, and sends each once when the signal is back', async () => {
		backend.down = true;
		await uploads.add([file('a.jpg'), file('b.jpg')]);

		expect(states()).toEqual(['waiting', 'waiting']);
		expect(uploads.reach).toBe('offline');
		expect(uploads.waiting).toBe(2);
		expect(uploads.counting).toBe('2 photos waiting');
		expect((await queue.all()).map((q) => q.sha256)).toEqual(['sha-of-a.jpg', 'sha-of-b.jpg']);

		backend.down = false;
		await uploads.online();

		expect(states()).toEqual(['added', 'added']);
		expect(backend.uploads).toEqual(['/photos/id-1.jpg', '/photos/id-3.jpg']);
		expect(backend.adds.map((op) => op.photo_id)).toEqual(['id-1', 'id-3']);
		expect(uploads.reach).toBe('ok');
	});

	it('tries again by itself, after a second, then longer', async () => {
		backend.down = true;
		await uploads.add([file('a.jpg')]);
		backend.down = false;

		await vi.advanceTimersByTimeAsync(1_000);

		expect(states()).toEqual(['added']);
	});

	it('carries on from the phone’s queue when the app opens again, without uploading twice', async () => {
		const add = backend.add.bind(backend);
		backend.add = async () => {
			throw new TypeError('Failed to fetch');
		};
		await uploads.add([file('a.jpg')]);
		expect(backend.uploads).toHaveLength(1);
		uploads.stop();

		backend.add = add;
		uploads = make();
		await uploads.restore();

		expect(states()).toEqual(['added']);
		expect(backend.uploads).toHaveLength(1);
		expect(backend.adds.map((op) => op.photo_id)).toEqual(['id-1']);
	});

	it('keeps them until signing in again, with the banner', async () => {
		backend.signedOut = true;
		await uploads.add([file('a.jpg')]);

		expect(uploads.reach).toBe('signed-out');
		expect(states()).toEqual(['waiting']);
		expect(await queue.all()).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(backend.requests).toHaveLength(0);
	});
});

describe('the share inbox', () => {
	it('hands over what was shared once, then is empty', async () => {
		const inbox = memoryInbox();
		await inbox.keep([file('a.jpg'), file('b.jpg')]);

		expect((await inbox.take()).map((f) => f.name)).toEqual(['a.jpg', 'b.jpg']);
		expect(await inbox.take()).toEqual([]);
	});
});
