// The backend's lists (backend/README.md, The Shopping list and To-dos), called with the signed-in Member's token.
import { Rejected, SignedOut, type Changes, type ListApi, type Operation } from './shopping.svelte.ts';
import { Duplicate, HubFull, Missing, Refused, type PhotoApi } from './photos.svelte.ts';
import type { HubPhotoApi, PhotoOperation, PhotosCaughtUp } from './hub-photos.svelte.ts';
import type { RunningApi, RunningChanges, RunningOperation } from './running.svelte.ts';
import type { TodoApi, TodoChanges, TodoOperation } from './todos.svelte.ts';

/** An access token for the API, or null when the person must sign in again. */
export type Token = () => Promise<string | null>;

export interface BackendList extends ListApi {
	/** A Web PubSub URL for live updates, from GET /live (AB#59). */
	liveUrl(): Promise<string>;
}

type Call = (path: string, init?: RequestInit) => Promise<Response>;

function caller(apiUrl: string, token: Token, fetchFn: typeof fetch): Call {
	return async (path, init = {}) => {
		const bearer = await token();
		if (!bearer) throw new SignedOut();
		const response = await fetchFn(`${apiUrl}${path}`, {
			...init,
			headers: { ...init.headers, Authorization: `Bearer ${bearer}` }
		});
		// A 403 means the account's no longer the Household's: signing in again shows screen B.
		if (response.status === 401 || response.status === 403) throw new SignedOut();
		if (response.status === 422) throw new Rejected(await response.text());
		if (!response.ok) throw new Error(`The backend answered ${response.status}`);
		return response;
	};
}

/** Sends a list's operations, as POST /lists/<list>/operations. */
async function post(call: Call, list: string, operations: unknown[]): Promise<void> {
	await call(`/lists/${list}/operations`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ operations })
	});
}

export function backendList(apiUrl: string, token: Token, fetchFn: typeof fetch = fetch): BackendList {
	const call = caller(apiUrl, token, fetchFn);
	return {
		async liveUrl() {
			const { url } = (await (await call('/live')).json()) as { url: string };
			return url;
		},
		async send(operations: Operation[]) {
			await post(call, 'shopping', operations);
		},
		async changes(after: number): Promise<Changes> {
			return (await call(`/lists/shopping/items?after=${after}`)).json();
		},
		async regulars(limit: number): Promise<string[]> {
			const { regulars } = (await (await call(`/lists/shopping/regulars?limit=${limit}`)).json()) as {
				regulars: { name: string }[];
			};
			return regulars.map(({ name }) => name);
		}
	};
}

/** The backend's To-dos (AB#118, with repeats from AB#119). */
export function backendTodos(apiUrl: string, token: Token, fetchFn: typeof fetch = fetch): TodoApi {
	const call = caller(apiUrl, token, fetchFn);
	return {
		async send(operations: TodoOperation[]) {
			await post(call, 'todos', operations);
		},
		async changes(after: number): Promise<TodoChanges> {
			return (await call(`/lists/todos/items?after=${after}`)).json();
		}
	};
}

/** The backend's Running (AB#216): POST /running/operations, GET /running?after=n, and who is signed in. */
export function backendRunning(apiUrl: string, token: Token, fetchFn: typeof fetch = fetch): RunningApi {
	const call = caller(apiUrl, token, fetchFn);
	return {
		async send(operations: RunningOperation[]) {
			await call('/running/operations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ operations })
			});
		},
		async changes(after: number): Promise<RunningChanges> {
			return (await call(`/running?after=${after}`)).json();
		},
		async me() {
			const { member_id } = (await (await call('/me')).json()) as { member_id?: string | null };
			return member_id ?? null;
		}
	};
}

/** The Hub's photos (AB#147): GET /photos's catch-ups, deletes and restores, and whose photos say "by you". */
export function backendHubPhotos(apiUrl: string, token: Token, fetchFn: typeof fetch = fetch): HubPhotoApi {
	const call = caller(apiUrl, token, fetchFn);
	return {
		async send(operations: PhotoOperation[]) {
			await call('/photos/operations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ operations })
			});
		},
		async changes(after: number): Promise<PhotosCaughtUp> {
			return (await call(`/photos?after=${after}`)).json();
		},
		async me() {
			const { member_id } = (await (await call('/me')).json()) as { member_id?: string | null };
			return member_id ?? null;
		}
	};
}

/** PUTs a blob to a URL, saying how much has gone, and answers the status. Throws if it couldn't be sent. */
export type Put = (url: string, blob: Blob, progress: (fraction: number) => void) => Promise<number>;

/**
 * A PUT to Blob storage's upload URL, with XMLHttpRequest, as fetch can't say how much of an upload has gone.
 * x-ms-blob-type is what Blob storage needs to create a blob; the photos account's CORS allows it (infra).
 */
export const xhrPut: Put = (url, blob, progress) =>
	new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('PUT', url);
		xhr.setRequestHeader('x-ms-blob-type', 'BlockBlob');
		xhr.setRequestHeader('Content-Type', 'image/jpeg');
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable && event.total) progress(event.loaded / event.total);
		};
		xhr.onload = () => resolve(xhr.status);
		xhr.onerror = () => reject(new TypeError('The upload could not be sent'));
		xhr.ontimeout = xhr.onerror;
		xhr.send(blob);
	});

/** A refusal's words (FastAPI's detail, a string or { message }) and its reason code, if it has one. */
async function refusal(response: Response): Promise<{ message: string; reason?: string }> {
	try {
		const { detail } = (await response.json()) as {
			detail?: string | { message?: string; reason?: string };
		};
		const message =
			(typeof detail === 'string' ? detail : detail?.message) ?? `The backend answered ${response.status}`;
		return { message, reason: typeof detail === 'object' ? detail?.reason : undefined };
	} catch {
		return { message: `The backend answered ${response.status}` };
	}
}

/** The backend's photos (#143, backend/README.md, Photos), for adding them from the phone (AB#144). */
export function backendPhotos(
	apiUrl: string,
	token: Token,
	fetchFn: typeof fetch = fetch,
	put: Put = xhrPut
): PhotoApi {
	const post = async (path: string, body: unknown): Promise<Response> => {
		const bearer = await token();
		if (!bearer) throw new SignedOut();
		const response = await fetchFn(`${apiUrl}${path}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
			body: JSON.stringify(body)
		});
		if (response.status === 401 || response.status === 403) throw new SignedOut();
		if (response.status === 409) throw new Duplicate((await refusal(response)).message);
		if (response.status === 507) throw new HubFull((await refusal(response)).message);
		if (response.status === 413 || response.status === 422) {
			const { message, reason } = await refusal(response);
			throw reason === 'missing' ? new Missing(message) : new Refused(message);
		}
		if (!response.ok) throw new Error(`The backend answered ${response.status}`);
		return response;
	};
	return {
		async requestUpload(request) {
			const { url, restored } = (await (await post('/photos/uploads', request)).json()) as {
				url: string | null;
				restored: boolean;
			};
			return { url, restored };
		},
		async upload(url, jpeg, progress) {
			const status = await put(url, jpeg, progress);
			// 409: the blob is there already, as when the answer to an earlier PUT was lost on the way back.
			if (status === 409 || (status >= 200 && status < 300)) return;
			throw new Error(`Blob storage answered ${status}`);
		},
		async add(operation) {
			await post('/photos/operations', { operations: [operation] });
		}
	};
}
