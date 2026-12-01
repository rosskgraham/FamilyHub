import { error, json } from '@sveltejs/kit';
import { hubTimers } from '#lib/server/timers/index.ts';
import { cleanName, isMinutes } from '#lib/timers.ts';
import type { RequestHandler } from './$types';

// The kitchen timers (AB#151): GET lists them soonest first, POST starts one with its minutes and an optional name,
// and 409 says there are already 4.
export const GET: RequestHandler = () => json({ timers: hubTimers().list() });

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as { minutes?: unknown; name?: unknown } | null;
	if (!isMinutes(body?.minutes)) error(400, 'A timer is 1 to 180 whole minutes');
	const name = cleanName(body.name);
	if (typeof body.name === 'string' && body.name.trim() && !name) error(400, 'A name is 20 characters at most');
	const started = hubTimers().start(body.minutes, name);
	if (started === 'limit') error(409, 'There are already 4 timers');
	return json(started, { status: 201 });
};
