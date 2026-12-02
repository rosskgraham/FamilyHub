// Adding photos from the phone (AB#144, mockup boards T to Z): each photo shared or picked is checked, made smaller
// on the phone (photo-files.ts) and queued (photo-store.ts), then sent one at a time through the backend's photos
// API (#143): ask for an upload URL, PUT the display copy to it, and add it. The page shows a row per photo, dated
// by when it was taken, saying how it's going, until the app is closed or more photos are added.
//
// - A photo the Hub already has (by the original's SHA-256) isn't uploaded; a deleted one comes back instead.
// - HEIC and other types are never sent. JPEG, PNG and WebP only.
// - The Hub being full (the backend's 5,000) drops the photo from the queue: it isn't tried again.
// - With no signal, or when the backend can't be reached, photos wait in the queue and are tried again after 1
//   second, then twice as long each time up to a minute, and when the phone's back online or the app's opened.
//   Each is sent once: the photo's id and its add's id are made once and kept.
import {
	exifOf,
	fileDate,
	firstOf,
	kindOf,
	MOST_A_SHARE,
	PhotoStepFailed,
	sha256Hex,
	shrink,
	typeLabel,
	type DisplayCopy,
	type Step
} from './photo-files.ts';

export { PhotoStepFailed };
import type { PhotoQueue, Queued } from './photo-store.ts';
import { SignedOut, type Reach } from './synced.svelte.ts';

const RETRY_FIRST = 1_000;
const RETRY_MOST = 60_000;

/** The backend already has this photo's original (a 409). */
export class Duplicate extends Error {}
/** The backend keeps as many photos as it can (a 507), in its words. */
export class HubFull extends Error {}
/** The backend refused this photo (a 413 or 422), saying why. Sending it again wouldn't work. */
export class Refused extends Error {}
/** The add's 422 with the reason "missing": the blob isn't there, as when it was swept (#154) before the add
 * got through. Uploading the queued copy again works. */
export class Missing extends Refused {}

export interface UploadRequest {
	photo_id: string;
	sha256: string;
	size: number;
	taken_at: string | null;
}

export interface AddOperation {
	id: string;
	type: 'add';
	photo_id: string;
	sha256: string;
	taken_at: string | null;
	width: number;
	height: number;
}

/** The backend's photos API (backend/README.md, Photos). Each call throws SignedOut, Duplicate, HubFull or Refused. */
export interface PhotoApi {
	/** POST /photos/uploads: a URL to PUT the copy to, or, for a deleted photo now restored, none. */
	requestUpload(request: UploadRequest): Promise<{ url: string | null; restored: boolean }>;
	/** PUT the display copy to the upload URL. A blob that's already there counts as uploaded. */
	upload(url: string, jpeg: Blob, progress: (fraction: number) => void): Promise<void>;
	/** POST /photos/operations with the add. */
	add(operation: AddOperation): Promise<void>;
}

/** What a shared or picked file turned out to be: refused, or ready to send. */
export type Prepared =
	| { kind: 'refused'; reason: 'heic' | 'other'; label: string; takenAt: string | null }
	| { kind: 'ready'; sha256: string; takenAt: string | null; jpeg: Blob; width: number; height: number };

export type Prepare = (file: File) => Promise<Prepared>;

// A phone's decoder can fail once and work the next time (InvalidStateError on Ross's phone, AB#144), so a failed
// read, decode or encode is tried again after 200 ms, then 500 ms, before the photo is given up on.
const PAUSES = [200, 500];

/** Reads, hashes and shrinks files, with what it uses replaceable for tests. */
export function makePrepare({
	shrink: shrinkCopy = shrink,
	sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
}: {
	shrink?: (original: Blob, data?: Uint8Array) => Promise<DisplayCopy>;
	sleep?: (ms: number) => Promise<void>;
} = {}): Prepare {
	/** Runs a step, trying it again after each pause; throws PhotoStepFailed if every try fails. */
	async function tried<T>(step: Step, run: () => Promise<T>): Promise<T> {
		for (let attempt = 0; ; attempt++) {
			try {
				return await run();
			} catch (error) {
				const failed = error instanceof PhotoStepFailed ? error : new PhotoStepFailed(step, error);
				console.warn(`A photo failed to ${failed.step}, try ${attempt + 1}:`, error);
				if (attempt >= PAUSES.length) throw failed;
				await sleep(PAUSES[attempt]!);
			}
		}
	}

	return async (file) => {
		// The file is read once. On Android a picked or shared file is read through the photo app, and reading it
		// again, or twice at once, can fail, so everything after works from these bytes.
		const original = new Uint8Array(await tried('read', () => file.arrayBuffer()));
		const kind = kindOf(original);
		const exif = exifOf(original);
		const takenAt = exif.takenAt ?? fileDate(file.lastModified);
		if (kind === 'heic') return { kind: 'refused', reason: 'heic', label: 'HEIC', takenAt };
		if (kind === 'other') return { kind: 'refused', reason: 'other', label: typeLabel(file), takenAt };
		const sha256 = await sha256Hex(original);
		const bytes = new Blob([original as Uint8Array<ArrayBuffer>], { type: `image/${kind}` });
		const copy = await tried('decode', () => shrinkCopy(bytes, original));
		return { kind: 'ready', sha256, takenAt, ...copy };
	};
}

/** Reads, hashes and shrinks a file, in the browser. The original never leaves this function. */
export const prepareFile: Prepare = makePrepare();

export type RowState = 'waiting' | 'sending' | 'added' | 'already' | 'back' | 'heic' | 'other' | 'full' | 'failed';

/** A photo on the page. */
export interface Row {
	key: string;
	state: RowState;
	takenAt: string | null;
	/** The display copy, to show small. None for a file that couldn't be read. */
	thumb: string | null;
	/** The type of a file that can't be added: HEIC, GIF. */
	label: string;
	/** How much of the copy has been sent, 0 to 1, while sending. */
	progress: number;
	/** Why the backend refused it. */
	reason: string;
	photoId: string | null;
}

/** A line above the rows that sums them up: green when all went, blue if some were there already, orange if not. */
export interface Summary {
	tone: 'ok' | 'info' | 'warn';
	title: string;
	lines: string[];
	/** Say how to switch the camera off HEIC. */
	heicSteps?: boolean;
}

export interface Options {
	prepare?: Prepare;
	newId?: () => string;
	/** A URL to show a display copy small. */
	thumb?: (jpeg: Blob) => string;
	/** Lets go of a URL thumb made. */
	release?: (url: string) => void;
}

const SETTLED: RowState[] = ['added', 'already', 'back', 'heic', 'other', 'full', 'failed'];
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const photos = (n: number) => `${n} ${plural(n, 'photo', 'photos')}`;

export class PhotoUploads {
	#api: PhotoApi;
	#queue: PhotoQueue;
	#prepare: Prepare;
	#newId: () => string;
	#thumb: (jpeg: Blob) => string;
	#release: (url: string) => void;
	/** The photos waiting to be sent, oldest first, as kept in the phone's queue. */
	#queued: Queued[] = [];
	#keys = 0;
	#order = Date.now();
	#draining: Promise<void> | null = null;
	#retryIn = RETRY_FIRST;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	#stopped = false;

	rows: Row[] = $state([]);
	/** What the last try to reach the backend found. */
	reach: Reach = $state('ok');
	/** How many more a share brought than can be added at once. */
	over = $state(0);
	/** The backend's words when the Hub was full. */
	#full: string | null = $state(null);

	readonly busy: boolean = $derived(this.rows.some((row) => !SETTLED.includes(row.state)));
	/** How many photos are on their way, for the no-signal banner. */
	readonly waiting: number = $derived(this.rows.filter((row) => !SETTLED.includes(row.state)).length);
	readonly heicSteps: boolean = $derived(this.rows.some((row) => row.state === 'heic'));
	readonly onlyTypes: boolean = $derived(this.rows.some((row) => row.state === 'other'));

	/** "Adding 3 photos", "Added 2 of 3", "3 photos waiting": what's under the heading. Empty with no rows. */
	readonly counting: string = $derived.by(() => {
		const total = this.rows.length;
		if (!total) return '';
		if (this.busy) return this.reach === 'ok' ? `Adding ${photos(total)}` : `${photos(this.waiting)} waiting`;
		const added = this.#count('added');
		return added === total ? `Added ${photos(total)}` : `Added ${added} of ${total}`;
	});

	readonly summaries: Summary[] = $derived.by(() => {
		if (!this.rows.length || this.busy) return [];
		const warn: Summary[] = [];
		if (this.#full) warn.push({ tone: 'warn', title: 'The Hub is full', lines: [this.#full] });
		const heic = this.#count('heic');
		if (heic) {
			const title = plural(
				heic,
				"1 couldn't be added: it's a HEIC photo",
				`${heic} couldn't be added: they're HEIC photos`
			);
			warn.push({ tone: 'warn', title, lines: [], heicSteps: true });
		}
		if (this.over) {
			warn.push({
				tone: 'warn',
				title: `${this.over} more ${plural(this.over, "wasn't", "weren't")} added: up to ${MOST_A_SHARE} can be added at a time`,
				lines: [plural(this.over, 'Share it again.', 'Share them again.')]
			});
		}
		if (warn.length) return warn;
		const added = this.#count('added');
		const already = this.#count('already');
		const back = this.#count('back');
		if (already || back) {
			const lines = [];
			if (already) lines.push(`${already} ${plural(already, 'was', 'were')} already on the Hub.`);
			if (back) lines.push(`${back} had been deleted, and ${plural(back, 'is', 'are')} back.`);
			return [{ tone: 'info', title: `${added} added`, lines }];
		}
		if (added === this.rows.length) {
			const title = added === 1 ? 'Added' : `All ${added} added`;
			const wall = `${plural(added, "It'll", "They'll")} be on the wall's Photos tab within a minute.`;
			return [{ tone: 'ok', title, lines: [wall] }];
		}
		return [];
	});

	constructor(api: PhotoApi, queue: PhotoQueue, options: Options = {}) {
		this.#api = api;
		this.#queue = queue;
		this.#prepare = options.prepare ?? prepareFile;
		this.#newId = options.newId ?? (() => crypto.randomUUID());
		this.#thumb = options.thumb ?? ((jpeg) => URL.createObjectURL(jpeg));
		this.#release = options.release ?? ((url) => URL.revokeObjectURL(url));
	}

	/** Shows what's waiting in the phone's queue, as when the app opens, and sends it. */
	async restore(): Promise<void> {
		const kept = await this.#queue.all().catch(() => []);
		const known = this.#queued.map((q) => q.photoId);
		for (const queued of kept) {
			if (known.includes(queued.photoId)) continue;
			this.#queued.push(queued);
			this.rows.push(
				this.#row({
					state: 'waiting',
					takenAt: queued.takenAt,
					thumb: this.#thumb(queued.jpeg),
					photoId: queued.photoId
				})
			);
		}
		await this.#drain();
	}

	/**
	 * Adds a share's or a pick's files: the first 30, each checked and made smaller, then queued and sent. The rows
	 * of photos already settled go, so the page shows these.
	 */
	async add(files: File[]): Promise<void> {
		const settled = this.rows.filter((row) => SETTLED.includes(row.state));
		for (const row of settled) if (row.thumb) this.#release(row.thumb);
		this.rows = this.rows.filter((row) => !SETTLED.includes(row.state));
		this.#full = null;
		const { first, rest } = firstOf(files);
		this.over = rest;
		const rows = first.map(() => this.#row({ state: 'waiting' }));
		this.rows.push(...rows);
		for (const [i, file] of first.entries()) {
			const key = rows[i]!.key;
			let prepared: Prepared;
			try {
				prepared = await this.#prepare(file);
			} catch (error) {
				// Said on the page and logged, so a failure on a phone says what happened (AB#144).
				console.error("A photo couldn't be read:", error);
				const name = error instanceof Error || error instanceof DOMException ? error.name : 'Error';
				const said = error instanceof PhotoStepFailed ? `${name}, ${error.step}` : name;
				this.#update(key, { state: 'failed', reason: `It couldn't be read (${said}).` });
				continue;
			}
			if (prepared.kind === 'refused') {
				this.#update(key, { state: prepared.reason, label: prepared.label, takenAt: prepared.takenAt });
				continue;
			}
			const queued: Queued = {
				photoId: this.#newId(),
				addId: this.#newId(),
				sha256: prepared.sha256,
				takenAt: prepared.takenAt,
				jpeg: prepared.jpeg,
				width: prepared.width,
				height: prepared.height,
				uploaded: false,
				order: this.#order++
			};
			await this.#queue.put(queued).catch(() => {});
			this.#queued.push(queued);
			this.#update(key, { takenAt: queued.takenAt, thumb: this.#thumb(queued.jpeg), photoId: queued.photoId });
			void this.#drain();
		}
		await this.#drain();
	}

	/** The phone's back online, or the app's back in front: try what's waiting now. */
	async online(): Promise<void> {
		if (this.reach === 'offline') this.reach = 'ok';
		clearTimeout(this.#retryTimer);
		this.#retryIn = RETRY_FIRST;
		await this.#drain();
	}

	/** Stops trying. What's queued stays in the phone's queue. */
	stop(): void {
		this.#stopped = true;
		clearTimeout(this.#retryTimer);
	}

	#count(state: RowState): number {
		return this.rows.filter((row) => row.state === state).length;
	}

	#row(fields: Partial<Row>): Row {
		return {
			key: `row-${++this.#keys}`,
			state: 'waiting',
			takenAt: null,
			thumb: null,
			label: '',
			progress: 0,
			reason: '',
			photoId: null,
			...fields
		};
	}

	#update(key: string, fields: Partial<Row>): void {
		const row = this.rows.find((r) => r.key === key);
		if (row) Object.assign(row, fields);
	}

	#settle(queued: Queued, fields: Partial<Row>): void {
		this.#queued = this.#queued.filter((q) => q.photoId !== queued.photoId);
		void this.#queue.remove(queued.photoId).catch(() => {});
		this.#updatePhoto(queued.photoId, fields);
	}

	#updatePhoto(photoId: string, fields: Partial<Row>): void {
		const row = this.rows.find((r) => r.photoId === photoId);
		if (row) Object.assign(row, fields);
	}

	/** Sends what's queued, one at a time, until it's all sent or the backend can't be reached. */
	#drain(): Promise<void> {
		if (this.#draining) return this.#draining;
		// Never finishes synchronously, so #draining is set below before the finally clears it.
		const sending: Promise<void> = (async () => {
			await Promise.resolve();
			try {
				while (!this.#stopped && this.reach !== 'signed-out' && this.#queued.length) {
					if (!(await this.#send(this.#queued[0]!))) return;
				}
			} finally {
				this.#draining = null;
			}
		})();
		this.#draining = sending;
		return sending;
	}

	/** Sends one photo. False if it has to wait. */
	async #send(queued: Queued): Promise<boolean> {
		this.#updatePhoto(queued.photoId, { state: 'sending', progress: 0 });
		let uploadedAgain = false;
		for (;;) {
			try {
				return await this.#sendOnce(queued);
			} catch (error) {
				// The blob was swept before the add got through: upload the queued copy again, once.
				if (!(error instanceof Missing) || uploadedAgain) return this.#sendFailed(queued, error);
				uploadedAgain = true;
				queued.uploaded = false;
				this.#updatePhoto(queued.photoId, { state: 'sending', progress: 0 });
			}
		}
	}

	async #sendOnce(queued: Queued): Promise<boolean> {
		{
			if (!queued.uploaded) {
				const upload = await this.#api.requestUpload({
					photo_id: queued.photoId,
					sha256: queued.sha256,
					size: queued.jpeg.size,
					taken_at: queued.takenAt
				});
				if (upload.restored || !upload.url) {
					this.#settle(queued, { state: 'back' });
					return this.#reached();
				}
				await this.#api.upload(upload.url, queued.jpeg, (progress) => this.#updatePhoto(queued.photoId, { progress }));
				queued.uploaded = true;
				await this.#queue.put({ ...queued }).catch(() => {});
			}
			await this.#api.add({
				id: queued.addId,
				type: 'add',
				photo_id: queued.photoId,
				sha256: queued.sha256,
				taken_at: queued.takenAt,
				width: queued.width,
				height: queued.height
			});
			this.#settle(queued, { state: 'added', progress: 1 });
			return this.#reached();
		}
	}

	#sendFailed(queued: Queued, error: unknown): boolean {
		{
			if (error instanceof Duplicate) this.#settle(queued, { state: 'already' });
			else if (error instanceof HubFull) {
				this.#full = error.message;
				this.#settle(queued, { state: 'full' });
			} else if (error instanceof Refused) this.#settle(queued, { state: 'failed', reason: error.message });
			else {
				this.#updatePhoto(queued.photoId, { state: 'waiting', progress: 0 });
				this.#failed(error);
				return false;
			}
			return this.#reached();
		}
	}

	#reached(): true {
		this.#retryIn = RETRY_FIRST;
		if (this.reach === 'offline') this.reach = 'ok';
		return true;
	}

	#failed(error: unknown): void {
		if (error instanceof SignedOut) {
			this.reach = 'signed-out';
			return;
		}
		this.reach = 'offline';
		clearTimeout(this.#retryTimer);
		this.#retryTimer = setTimeout(() => void this.#drain(), this.#retryIn);
		this.#retryIn = Math.min(this.#retryIn * 2, RETRY_MOST);
	}
}
