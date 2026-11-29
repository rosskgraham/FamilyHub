import { error, json } from '@sveltejs/kit';
import { EVERYONE } from '#lib/household.ts';
import { IDEA_PARTS, MAX_IDEA } from '#lib/ideas.ts';
import { ideasSetup } from '#lib/server/ideas/index.ts';
import type { RequestHandler } from './$types';

// Sends an idea or a bug from the Ideas tab (AB#116). 201 once it's on the board, 202 while it waits to be sent, and
// 429 when that person has sent 3 today.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const { household, ideas } = await ideasSetup();
	const sender = typeof body?.sender === 'string' ? household[body.sender] : undefined;
	const kind = body?.kind;
	const text = typeof body?.text === 'string' ? body.text.trim() : '';
	const part = kind === 'bug' && typeof body?.part === 'string' && IDEA_PARTS.includes(body.part) ? body.part : null;
	if (!sender || sender.id === EVERYONE || (kind !== 'idea' && kind !== 'bug') || !text || text.length > MAX_IDEA)
		error(400, 'Not an idea');
	if (kind === 'bug' && !part) error(400, 'A bug says which part');
	const result = await ideas.send({ sender: sender.id, senderName: sender.name, kind, part, text });
	return json({ result }, { status: result === 'sent' ? 201 : result === 'waiting' ? 202 : 429 });
};
