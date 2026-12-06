import { error, json } from '@sveltejs/kit';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import type { RequestHandler } from './$types';

// +5 min on a ringing alarm (AB#153).
export const POST: RequestHandler = ({ params }) => {
	const alarm = hubAlarms().snooze(Number(params.id));
	if (!alarm) error(404, 'No such alarm');
	return json(alarm);
};
