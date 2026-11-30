import { applyChange } from '#lib/server/lists/route.ts';
import { parseTodoChange } from '#lib/server/todos/change.ts';
import { todos } from '#lib/server/todos/index.ts';
import type { RequestHandler } from './$types';

// Quick actions on To-dos: add a To-do, with a date and a repeat (AB#122), edit one, tick off or untick, remove, and
// for a repeating To-do, Skip this one or Stop repeating. While the backend can't be reached they wait in a queue, and
// the answer is 202.
export const POST: RequestHandler = async ({ request }) =>
	applyChange(todos, parseTodoChange(await request.json().catch(() => null)), 'To-dos');
