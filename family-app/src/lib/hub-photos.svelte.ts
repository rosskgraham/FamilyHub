// The Hub's photos on the phone (AB#147, design/mockups/family-app boards AA to AF): the same photos as the wall's
// Photos tab (#146), from the backend's GET /photos and its read URLs, newest taken first. Anyone can delete one.
//
// - Delete asks nothing: the photo leaves the page and the delete is sent at once, as at the wall, not held until
//   its Undo has gone as Shopping's removes are, since the backend can restore a photo. Undo shows for 8 seconds:
//   after the delete was sent it sends restore; before, with no signal, the delete is dropped and nothing is sent.
// - Deletes and restores are operations with ids made here, queued and sent until the backend has them, as the lists'
//   changes are (synced.svelte.ts), and kept for the phone to save, so one made with no signal is sent once later.
// - Read URLs last an hour (#143), so coming back to the app after READ_URLS_LAST loads every photo afresh rather
//   than showing broken tiles. The phone keeps no copies of photos.
import { addDays, longDayTitle, todayOf } from './repeats.ts';
import { Synced, type Options, type SyncApi } from './synced.svelte.ts';

/** How long Undo shows after a photo's deleted, as at the wall (app/src/lib/photos.ts, UNDO_MS). */
export const UNDO_DELETE_FOR = 8_000;
/** How long the read URLs are trusted for: they last an hour, so a little less. */
export const READ_URLS_LAST = 50 * 60_000;

/** A photo as GET /photos has it (backend/README.md, Photos). */
export interface HubPhoto {
	id: string;
	sha256: string;
	/** As the phone read it from the photo, with no time zone, or null if it had none. */
	taken_at: string | null;
	width: number;
	height: number;
	/** A Member's id, or "hub". */
	added_by: string;
	added_at: string;
	deleted: boolean;
	deleted_at: string | null;
	purged: boolean;
	seq: number;
	/** Reads the photo for an hour. None for a deleted or purged one. */
	url: string | null;
}

export interface PhotosCaughtUp {
	photos: HubPhoto[];
	seq: number;
}

export interface PhotoOperation {
	id: string;
	type: 'delete' | 'restore';
	photo_id: string;
}

export interface HubPhotoApi extends SyncApi<PhotoOperation, PhotosCaughtUp> {
	/** GET /me's member_id: whose photos say "Added by you". */
	me(): Promise<string | null>;
}

/** The day a photo was taken, or added if it has no date: "Sunday 29 November", with the year if it isn't this one. */
export function photoDate(photo: Pick<HubPhoto, 'taken_at' | 'added_at'>, now: Date): string {
	// A date taken is the phone's own wall-clock time, so its day is as written.
	const day = photo.taken_at ? photo.taken_at.slice(0, 10) : todayOf(Date.parse(photo.added_at));
	const year = day.slice(0, 4) === todayOf(now.getTime()).slice(0, 4) ? '' : ` ${day.slice(0, 4)}`;
	return `${longDayTitle(day)}${year}`;
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * When it was added, and "by you" for this phone's Member: "Added by you · 3 days ago", or "Added 3 days ago" for
 * anyone else, as the backend knows Members by id, not name (Ross, 2 December 2026).
 */
export function addedLine(photo: Pick<HubPhoto, 'added_by' | 'added_at'>, me: string | null, now: Date): string {
	const day = todayOf(Date.parse(photo.added_at));
	const today = todayOf(now.getTime());
	const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / DAY_MS);
	const when =
		days <= 0
			? 'today'
			: day === addDays(today, -1)
				? 'yesterday'
				: days < 14
					? `${days} days ago`
					: days < 60
						? `${Math.floor(days / 7)} weeks ago`
						: `${Math.floor(days / 30)} months ago`;
	return me && photo.added_by === me ? `Added by you · ${when}` : `Added ${when}`;
}

/** Newest taken first, as the wall has them: by when taken, or added if there's no date, then by id. */
const sortKey = (photo: HubPhoto) => photo.taken_at ?? photo.added_at;
function newestFirst(a: HubPhoto, b: HubPhoto): number {
	const [ka, kb] = [sortKey(a), sortKey(b)];
	if (ka !== kb) return ka < kb ? 1 : -1;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export class HubPhotos extends Synced<PhotoOperation, PhotosCaughtUp> {
	#api: HubPhotoApi;
	/** Every photo heard of that isn't purged, deleted ones too, so an Undo can show one again straight away. */
	#photos: Record<string, HubPhoto> = $state({});
	#loadedAt = 0;
	#undoTimer: ReturnType<typeof setTimeout> | undefined;
	#undoOp: string | null = null;

	/** Whether the photos have been heard from the backend yet. */
	loaded = $state(false);
	/** This phone's Member, from GET /me. */
	memberId: string | null = $state(null);
	/** The photo just deleted, while its Undo shows. */
	undoing: string | null = $state(null);

	/** The photos to show, newest taken first, with this phone's unsent deletes and restores on top. */
	readonly shown: HubPhoto[] = $derived.by(() => {
		// The last unsent change to a photo decides whether it shows.
		const decided: Record<string, boolean> = {};
		for (const { op } of this.queue) decided[op.photo_id] = op.type === 'restore';
		return Object.values(this.#photos)
			.filter((photo) => photo.url && (decided[photo.id] ?? !photo.deleted))
			.sort(newestFirst);
	});
	readonly count: number = $derived(this.shown.length);

	constructor(api: HubPhotoApi, options: Options = {}) {
		super(api, options);
		this.#api = api;
	}

	protected merge(changes: PhotosCaughtUp): void {
		for (const photo of changes.photos) {
			if (photo.purged) delete this.#photos[photo.id];
			// A deleted photo comes with no URL: the one it had is kept, for an Undo to show it again.
			else this.#photos[photo.id] = { ...photo, url: photo.url ?? this.#photos[photo.id]?.url ?? null };
		}
		this.seq = Math.max(this.seq, changes.seq);
		this.loaded = true;
	}

	protected forget(): void {
		this.#photos = {};
		this.seq = 0;
	}

	/** Every photo from the backend, with fresh read URLs, and who this phone's Member is. */
	override async load(): Promise<void> {
		void this.#whoAmI();
		await super.load();
		this.#loadedAt = Date.now();
	}

	async #whoAmI(): Promise<void> {
		if (this.memberId) return;
		this.memberId = await this.#api.me().catch(() => null);
	}

	/** Takes the photo off the page and sends its delete now. Undo shows for UNDO_DELETE_FOR. */
	delete(photoId: string): void {
		const op: PhotoOperation = { id: this.newId(), type: 'delete', photo_id: photoId };
		clearTimeout(this.#undoTimer);
		this.undoing = photoId;
		this.#undoOp = op.id;
		this.#undoTimer = setTimeout(() => this.#endUndo(), UNDO_DELETE_FOR);
		this.push(op);
	}

	/** Puts back the photo just deleted: drops its delete if it hasn't gone yet, or sends restore. */
	override undo(): void {
		const photoId = this.undoing;
		const opId = this.#undoOp;
		this.#endUndo();
		if (!photoId || !opId) return;
		if (this.queue.some((pending) => pending.op.id === opId) && !this.sending.includes(opId)) {
			this.queue = this.queue.filter((pending) => pending.op.id !== opId);
			this.onchange();
			return;
		}
		this.push({ id: this.newId(), type: 'restore', photo_id: photoId });
	}

	#endUndo(): void {
		clearTimeout(this.#undoTimer);
		this.undoing = null;
		this.#undoOp = null;
	}

	/** The app's back in front: once the read URLs are nearly out, every photo afresh; else a catch-up. */
	override async visible(): Promise<void> {
		this.now = Date.now();
		if (this.loaded && Date.now() - this.#loadedAt < READ_URLS_LAST) return this.refresh();
		try {
			await this.load();
		} catch {
			// Kept as it was: the catch-up below finds there's no signal, and keeps trying.
		}
		await this.refresh();
	}

	/** The deletes and restores not yet sent, for the phone to keep. */
	pending(): PhotoOperation[] {
		return this.queue.map((pending) => pending.op);
	}

	/** Takes back what the phone kept, as when the app opens. Sent with the next refresh. */
	restorePending(ops: PhotoOperation[]): void {
		const known = this.queue.map((pending) => pending.op.id);
		for (const op of ops) if (!known.includes(op.id)) this.queue.push({ op, at: Date.now() });
	}

	override stop(): void {
		super.stop();
		this.#endUndo();
	}
}
