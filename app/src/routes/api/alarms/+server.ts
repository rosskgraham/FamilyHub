import { error, json } from '@sveltejs/kit';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import { MAX_ALARMS, cleanDays, cleanName, isTime } from '#lib/alarms.ts';
import type { RequestHandler } from './$types';

// Alarms (AB#153): GET lists them by time of day, POST adds one with its time (HH:mm, UK time), the days it repeats on
// (0 Monday to 6 Sunday; none means once) and an optional name. 409 says there are already 20.
export const GET: RequestHandler = () => json({ alarms: hubAlarms().list() });

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as { time?: unknown; days?: unknown; name?: unknown } | null;
	if (!isTime(body?.time)) error(400, 'An alarm needs a time, as HH:mm');
	const days = cleanDays(body.days ?? []);
	if (!days) error(400, 'Days are 0 (Monday) to 6 (Sunday)');
	const name = cleanName(body.name);
	if (typeof body.name === 'string' && body.name.trim() && !name) error(400, 'A name is 20 characters at most');
	const created = hubAlarms().create({ time: body.time, days, name });
	if (created === 'limit') error(409, `There are already ${MAX_ALARMS} alarms`);
	return json(created, { status: 201 });
};
