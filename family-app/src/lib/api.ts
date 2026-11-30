// The backend's lists (backend/README.md, The Shopping list and To-dos), called with the signed-in Member's token.
import { Rejected, SignedOut, type Changes, type ListApi, type Operation } from './shopping.svelte.ts';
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
