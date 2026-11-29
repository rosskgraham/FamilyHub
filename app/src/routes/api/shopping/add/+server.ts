import { error, json } from '@sveltejs/kit';
import { MOST_ADDED_AT_ONCE } from '#lib/shopping.ts';
import { shopping } from '#lib/server/shopping/index.ts';
import { MAX_TEXT } from '#lib/server/tasks/route.ts';
import type { RequestHandler } from './$types';

const trimmed = (text: unknown) => (typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '');

/** The names to add, each one with some text, and no more than a meal's ingredients; otherwise null. */
function parse(body: unknown): string[] | null {
	if (typeof body !== 'object' || body === null) return null;
	const { names } = body as Record<string, unknown>;
	if (!Array.isArray(names) || names.length === 0 || names.length > MOST_ADDED_AT_ONCE) return null;
	const kept = names.map(trimmed);
	return kept.every(Boolean) ? kept : null;
}

// Adds a meal's ingredients ticked in its list, each as its own Shopping item (AB#100). While the backend can't be
// reached they wait in the queue, and the answer is 202.
export const POST: RequestHandler = async ({ request }) => {
	const names = parse(await request.json().catch(() => null));
	if (!names) error(400, 'Not a list of names to add');
	return json({ ok: true }, { status: await shopping.addAll(names) });
};
