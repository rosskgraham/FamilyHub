import { error, json } from '@sveltejs/kit';

/** The longest text an item can have. */
export const MAX_TEXT = 200;

/** A Quick action's answer: 200 once the backend has the change, and 202 while it waits to be sent. */
export async function applyChange<C>(
	feed: { apply(change: C): Promise<200 | 202> },
	change: C | null,
	name: string
): Promise<Response> {
	if (!change) error(400, `Not a ${name} change`);
	return json({ ok: true }, { status: await feed.apply(change) });
}
