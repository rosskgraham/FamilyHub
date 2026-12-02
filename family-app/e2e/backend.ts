// A pretend backend for the e2e tests: GET /me, the Shopping list (empty) and To-dos, merging as
// backend/familyhub_api/todos.py does, with repeats as AB#119 has them, and the photos API with its Blob storage
// (AB#144), as backend/familyhub_api/photos.py has them. GET /live is refused, so the app keeps
// trying to connect, and changes made "elsewhere" are seen through the catch-up after each send.
import type { Page, Route } from '@playwright/test';
import { API_URL } from '../playwright.config.ts';
import { nextDue, todayOf } from '../src/lib/repeats.ts';
import type { Operation, ServerItem, ServerShop } from '../src/lib/shopping.svelte.ts';
import type { ServerTodo, TodoOperation } from '../src/lib/todos.svelte.ts';

/** Where the pretend Blob storage takes uploads. */
export const BLOBS_URL = 'https://blobs.e2e.test';
/** The backend's words when it keeps 5,000 photos (backend/familyhub_api/photos.py, TooMany). */
export const TOO_MANY =
	"FamilyHub already keeps 5,000 photos, the most it can. Delete some to add more: a deleted photo counts until it's gone for good, 30 days later.";

export class Backend {
	todos = new Map<string, ServerTodo>();
	seq = 0;
	/** Every batch of To-do operations sent, in order. */
	sent: TodoOperation[][] = [];
	/** The Shopping list's items and Shops, as the app is given them, and every batch of its operations sent. */
	shoppingItems: ServerItem[] = [];
	shops: ServerShop[] = [];
	shoppingSent: Operation[][] = [];
	/** The photos, by the original's SHA-256, and the blobs uploaded, by name, as their bytes. */
	photos = new Map<string, { id: string; deleted: boolean; added: boolean }>();
	blobs = new Map<string, Buffer>();
	/** The next add finds its blob gone, as if the backend's sweep had deleted it first. */
	sweepBeforeNextAdd = false;
	/** Every POST /photos/uploads, PUT to Blob storage and add, in order. */
	uploadRequests: { photo_id: string; sha256: string; size: number; taken_at: string | null }[] = [];
	puts: string[] = [];
	photoAdds: { photo_id: string; sha256: string; width: number; height: number }[] = [];
	/** The Hub keeps 5,000 photos. */
	full = false;
	/** For screenshots: uploads after this many never finish, so a photo shows sending. */
	stallPutsAfter = Infinity;
	/** No signal: every call to the backend or Blob storage fails. */
	down = false;
	/** The time the backend takes as now, for a tick's 10 minutes and the Household's today. */
	now = () => Date.now();

	add(todo: { id: string; text: string; due?: string; repeat?: string }): void {
		this.apply({ id: crypto.randomUUID(), type: 'add_todo', todo_id: todo.id, ...todo } as TodoOperation);
	}

	apply(op: TodoOperation): void {
		const seq = ++this.seq;
		const todo = this.todos.get(op.todo_id);
		const at = new Date(this.now()).toISOString();
		const today = todayOf(this.now());
		if (op.type === 'add_todo') {
			if (!todo) {
				this.todos.set(op.todo_id, {
					id: op.todo_id,
					text: op.text,
					due: op.due ?? null,
					repeat: op.repeat ?? null,
					ticked_off: false,
					ticked_off_at: null,
					done_occurrence: null,
					done_at: null,
					removed: false,
					seq
				});
			}
			return;
		}
		if (!todo || todo.removed) return;
		const current = !('occurrence' in op) || op.occurrence === undefined || op.occurrence === todo.due;
		const moveOn = () => (todo.due = nextDue(todo.repeat!, todo.due!, today));
		switch (op.type) {
			case 'edit_todo':
				if (op.text !== undefined) todo.text = op.text;
				if (op.due !== undefined) todo.due = op.due;
				if (op.repeat !== undefined) todo.repeat = op.repeat;
				Object.assign(todo, { done_occurrence: null, done_at: null });
				break;
			case 'tick':
				if (!current) break;
				if (todo.repeat) {
					Object.assign(todo, { done_occurrence: todo.due, done_at: at });
					moveOn();
				} else Object.assign(todo, { ticked_off: true, ticked_off_at: at });
				break;
			case 'untick':
				if (todo.done_occurrence) {
					Object.assign(todo, { due: todo.done_occurrence, done_occurrence: null, done_at: null });
				} else Object.assign(todo, { ticked_off: false, ticked_off_at: null });
				break;
			case 'skip_occurrence':
				if (current && todo.repeat) moveOn();
				break;
			case 'remove':
			case 'stop_repeating':
				todo.removed = true;
				break;
		}
		todo.seq = seq;
	}

	/** Answers the app's calls to the backend, and signs it in. */
	async serve(page: Page): Promise<void> {
		await page.addInitScript(() => {
			const account = { id: 'ross-e2e', username: 'ross@example.com', givenName: 'Ross' };
			if (!localStorage.getItem('familyhub.session')) {
				localStorage.setItem('familyhub.session', JSON.stringify({ token: 'e2e-session', account }));
			}
		});
		await page.route(`${API_URL}/**`, (route) => this.#answer(route));
		await page.route(`${BLOBS_URL}/**`, (route) => this.#blob(route));
	}

	/** Blob storage: a PUT to an upload URL creates the blob, once. */
	async #blob(route: Route): Promise<void> {
		if (this.down) return route.abort('internetdisconnected');
		const request = route.request();
		const headers = {
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Headers': '*',
			'Access-Control-Allow-Methods': 'PUT'
		};
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
		const name = new URL(request.url()).pathname;
		this.puts.push(name);
		if (this.puts.length > this.stallPutsAfter) return;
		if (request.headers()['x-ms-blob-type'] !== 'BlockBlob') return route.fulfill({ status: 400, headers });
		if (this.blobs.has(name)) return route.fulfill({ status: 409, headers });
		this.blobs.set(name, request.postDataBuffer()!);
		return route.fulfill({ status: 201, headers });
	}

	async #answer(route: Route): Promise<void> {
		const request = route.request();
		const url = new URL(request.url());
		const json = (body: unknown, status = 200) =>
			route.fulfill({
				status,
				contentType: 'application/json',
				headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
				body: JSON.stringify(body)
			});
		if (request.method() === 'OPTIONS') return json({});
		if (this.down) return route.abort('internetdisconnected');
		switch (`${request.method()} ${url.pathname}`) {
			case 'GET /me':
				return json({ kind: 'member', member_id: 'ross' });
			case 'GET /lists/shopping/items':
				return json({ items: this.shoppingItems, shops: this.shops, seq: 1 });
			case 'POST /lists/shopping/operations':
				this.shoppingSent.push((request.postDataJSON() as { operations: Operation[] }).operations);
				return json({ results: [] });
			case 'GET /lists/todos/items': {
				const after = Number(url.searchParams.get('after'));
				const todos = [...this.todos.values()].filter((todo) => todo.seq > after && (after > 0 || !todo.removed));
				return json({ todos, seq: this.seq });
			}
			case 'POST /lists/todos/operations': {
				const { operations } = request.postDataJSON() as { operations: TodoOperation[] };
				this.sent.push(operations);
				for (const op of operations) this.apply(op);
				return json({ results: [] });
			}
			case 'POST /photos/uploads': {
				const upload = request.postDataJSON() as Backend['uploadRequests'][number];
				this.uploadRequests.push(upload);
				const same = this.photos.get(upload.sha256);
				if (same && !same.deleted) {
					return json({ detail: { message: 'That photo is already in FamilyHub.', photo_id: same.id } }, 409);
				}
				if (same) {
					same.deleted = false;
					return json({ photo_id: same.id, url: null, expires_at: null, restored: true });
				}
				if (this.full) return json({ detail: TOO_MANY }, 507);
				const url = `${BLOBS_URL}/photos/${upload.photo_id}.jpg?sig=e2e`;
				return json({ photo_id: upload.photo_id, url, expires_at: null, restored: false });
			}
			case 'POST /photos/operations': {
				const { operations } = request.postDataJSON() as { operations: Backend['photoAdds'] };
				for (const op of operations) {
					this.photoAdds.push(op);
					if (this.sweepBeforeNextAdd) {
						this.sweepBeforeNextAdd = false;
						this.blobs.delete(`/photos/${op.photo_id}.jpg`);
					}
					const blob = this.blobs.get(`/photos/${op.photo_id}.jpg`);
					if (!blob) {
						const message = "It's missing: upload it first.";
						return json({ detail: { message, photo_id: op.photo_id, reason: 'missing' } }, 422);
					}
					if (blob[0] !== 0xff || blob[1] !== 0xd8) {
						return json({ detail: { message: "It's not a JPEG.", photo_id: op.photo_id } }, 422);
					}
					if (!this.photos.has(op.sha256)) this.photos.set(op.sha256, { id: op.photo_id, deleted: false, added: true });
				}
				return json({ results: [] });
			}
			default:
				return json({ detail: 'Not here' }, 503);
		}
	}
}
