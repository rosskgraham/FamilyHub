import { error, json } from '@sveltejs/kit';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import type { RequestHandler } from './$types';

// Stop on a ringing alarm (AB#153): a repeating one waits for its next day, a once alarm switches itself off.
export const POST: RequestHandler = ({ params }) => {
	const alarm = hubAlarms().stop(Number(params.id));
	if (!alarm) error(404, 'No such alarm');
	return json(alarm);
};
