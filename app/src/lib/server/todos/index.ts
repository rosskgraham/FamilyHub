import { CALENDAR_SOURCE } from '$app/env/private';
import { backend } from '../backend/index.ts';
import { liveConnected } from '../backend/live.ts';
import { announceListChanged } from '../changes.ts';
import { createTodosFeed, type TodosResult } from './backend.ts';
import { fakeTodos } from './fake.ts';

export type { TodosResult } from './backend.ts';

/** The Household's To-dos: the backend's, once the Hub has its settings and certificate, otherwise sample ones (AB#121). */
export const todos = createTodosFeed({
	api: () => backend()?.request ?? null,
	sample: fakeTodos,
	sampleOnly: CALENDAR_SOURCE === 'sample',
	live: liveConnected,
	sent: () => announceListChanged('todos')
});

export const loadTodos = (): Promise<TodosResult> => todos.load();

/** A live update from the backend saying the To-dos changed: they're fetched, then the screen is told. Others are ignored. */
export async function onTodosMessage(list: string): Promise<void> {
	if (list !== 'todos' || CALENDAR_SOURCE === 'sample' || backend() === null) return;
	await todos.refresh();
	announceListChanged('todos');
}

/** Live updates reconnected, such as after the internet was out, so To-dos changed meanwhile go now. */
export function onTodosConnected(): void {
	todos
		.sendWaiting()
		.catch((e) => console.error('To-dos: couldn’t send what was waiting:', e instanceof Error ? e.message : e));
}
