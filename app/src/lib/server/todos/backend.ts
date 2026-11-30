// The Hub's To-dos, from the family app's backend since the move from Google Tasks (AB#121), so the wall and the phones
// show one list: kept fresh in the background, shown from disk when the backend can't be reached, and changed at once
// or queued until it can be, as the Shopping list is.
import type { Todo, TodoChange } from '#lib/todos.ts';
import { dayKey } from '#lib/time.ts';
import type { BackendRequest } from '../backend/auth.ts';
import { orElse } from '../fallback.ts';
import { createBackendList, OFFLINE, statusOf } from '../lists/backend-list.ts';
import type { ListResult } from '../lists/list.ts';
import { now } from '../now.ts';
import { toOperation, toTodos, withOperations, type BackendTodo, type TodoOperation } from './from-backend.ts';

const NAME = 'To-dos';
// Files in the Hub's data folder, apart from the Google Tasks list's old ones, which nothing reads any more.
const CACHE_FILE = 'todos-backend-cache.json';
const QUEUE_FILE = 'todos-backend-queue.json';

export type TodosResult = ListResult<Todo>;

/** The sample To-dos, shown without the backend. */
export interface TodosSource {
	list(): Promise<Todo[]>;
	apply(change: TodoChange): Promise<void>;
}

export interface TodosFeedOptions {
	/** Calls the backend as the Hub, or null until the Hub has the backend's settings and its certificate. */
	api: () => BackendRequest | null;
	/** Shown until then, and whenever `sampleOnly`. */
	sample: TodosSource;
	/** CALENDAR_SOURCE=sample. */
	sampleOnly: boolean;
	/** Whether the live connection is open, so the To-dos can catch up less often. */
	live?: () => boolean;
	/** The data folder, for tests. */
	dir?: string;
	/** Milliseconds since 1970, for tests. */
	clock?: () => number;
	/** Told when changes that waited have all been sent, so the screen stops saying Offline. */
	sent?: () => void;
}

export interface TodosFeed {
	/** The To-dos, or a stale or empty list with a status saying why. */
	load(): Promise<TodosResult>;
	/** 200 once the backend has the change, 202 while it waits to be sent. */
	apply(change: TodoChange): Promise<200 | 202>;
	/** Asks the backend for the To-dos now, such as when a live update says they changed. */
	refresh(): Promise<void>;
	/** Sends any changes still waiting, such as when live updates reconnect. Asks for nothing if none are. */
	sendWaiting(): Promise<void>;
}

export function createTodosFeed(options: TodosFeedOptions): TodosFeed {
	const list = createBackendList<TodoOperation, BackendTodo[]>({
		...options,
		name: NAME,
		cacheFile: CACHE_FILE,
		queueFile: QUEUE_FILE,
		operationsPath: '/lists/todos/operations',
		describe: (op) => op.todo_id,
		fetch: async (request) => {
			const { todos } = await request<{ todos: BackendTodo[] }>('GET', '/lists/todos/items?after=0');
			return todos.filter((t) => !t.removed);
		},
		toFile: (todos) => ({ todos }),
		fromFile: (file) => file.todos as BackendTodo[]
	});
	// The time is the Hub's, or the test's: what's done shows for 10 minutes, and repeats count from today.
	const time = () => new Date(options.clock?.() ?? now().getTime());

	return {
		load: () =>
			orElse(
				NAME,
				async () => {
					const kept = await list.read();
					if (!kept) return { items: await options.sample.list(), status: { kind: 'sample', setUp: false } };
					const at = time();
					const today = dayKey(at);
					const todos = withOperations(kept.value ?? [], kept.waiting, today, at.toISOString());
					return { items: toTodos(todos, at, today), status: statusOf(kept) };
				},
				{ items: [], status: OFFLINE }
			),

		async apply(change) {
			// Behind any changes still waiting, so they reach the backend in the order they were made.
			const answer = await list.apply([toOperation(change)]);
			if (answer) return answer;
			await options.sample.apply(change);
			return 200;
		},

		refresh: () => list.refresh(),
		sendWaiting: () => list.sendWaiting()
	};
}
