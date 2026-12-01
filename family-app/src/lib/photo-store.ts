// Photos kept on the phone (AB#144), in a database of their own so the lists' copy (copy.ts) is untouched:
// - the share inbox: the files a share brought, kept by the service worker until the app takes them;
// - the queue: display copies made from them, waiting to be sent, so they carry on when the signal's back or the
//   app's opened again. Only the display copy is kept, never the original, so nothing here has EXIF or GPS.
// Both are cleared by Sign out, with the lists' copy.
// The service worker uses this file too, so it uses nothing a worker doesn't have.

/** A photo waiting to be sent: its display copy, and how far it got. */
export interface Queued {
	/** The id made on the phone, which the backend keeps (POST /photos/uploads). */
	photoId: string;
	/** The add operation's id, made once, so sending it again is safe. */
	addId: string;
	sha256: string;
	takenAt: string | null;
	jpeg: Blob;
	width: number;
	height: number;
	/** The blob is uploaded: only the add is left. */
	uploaded: boolean;
	/** Oldest first. */
	order: number;
}

export interface PhotoQueue {
	all(): Promise<Queued[]>;
	put(queued: Queued): Promise<void>;
	remove(photoId: string): Promise<void>;
	clear(): Promise<void>;
}

export interface ShareInbox {
	/** Adds a share's files to what's waiting for the app. */
	keep(files: File[]): Promise<void>;
	/** What's waiting, which then isn't. */
	take(): Promise<File[]>;
	clear(): Promise<void>;
}

const DATABASE = 'familyhub-photos';
const QUEUE = 'queue';
const INBOX = 'shared';
const SHARED = 'files';

function opened(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DATABASE, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(QUEUE, { keyPath: 'photoId' });
			request.result.createObjectStore(INBOX);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

function done<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

let database: Promise<IDBDatabase> | null = null;
async function store(name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
	return (await (database ??= opened())).transaction(name, mode).objectStore(name);
}

export function indexedDbQueue(): PhotoQueue {
	return {
		async all() {
			const all = (await done((await store(QUEUE, 'readonly')).getAll())) as Queued[];
			return all.sort((a, b) => a.order - b.order);
		},
		async put(queued) {
			await done((await store(QUEUE, 'readwrite')).put(queued));
		},
		async remove(photoId) {
			await done((await store(QUEUE, 'readwrite')).delete(photoId));
		},
		async clear() {
			await done((await store(QUEUE, 'readwrite')).clear());
		}
	};
}

export function indexedDbInbox(): ShareInbox {
	return {
		async keep(files) {
			const inbox = (await (database ??= opened())).transaction(INBOX, 'readwrite').objectStore(INBOX);
			const waiting = ((await done(inbox.get(SHARED))) as File[] | undefined) ?? [];
			await done(inbox.put([...waiting, ...files], SHARED));
		},
		async take() {
			const inbox = (await (database ??= opened())).transaction(INBOX, 'readwrite').objectStore(INBOX);
			const waiting = ((await done(inbox.get(SHARED))) as File[] | undefined) ?? [];
			await done(inbox.delete(SHARED));
			return waiting;
		},
		async clear() {
			await done((await store(INBOX, 'readwrite')).delete(SHARED));
		}
	};
}

/** The queue in memory, for tests. */
export function memoryQueue(): PhotoQueue {
	const kept = new Map<string, Queued>();
	return {
		async all() {
			return [...kept.values()].sort((a, b) => a.order - b.order).map((q) => ({ ...q }));
		},
		async put(queued) {
			kept.set(queued.photoId, { ...queued });
		},
		async remove(photoId) {
			kept.delete(photoId);
		},
		async clear() {
			kept.clear();
		}
	};
}

/** The inbox in memory, for tests. */
export function memoryInbox(): ShareInbox {
	let waiting: File[] = [];
	return {
		async keep(files) {
			waiting = [...waiting, ...files];
		},
		async take() {
			const taken = waiting;
			waiting = [];
			return taken;
		},
		async clear() {
			waiting = [];
		}
	};
}
