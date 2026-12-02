import { error, json } from '@sveltejs/kit';
import { hubTimers } from '#lib/server/timers/index.ts';
import type { RequestHandler } from './$types';

// +1 min on a timer (AB#151).
export const POST: RequestHandler = ({ params }) => {
	const timer = hubTimers().addMinute(Number(params.id));
	if (!timer) error(404, 'No such timer');
	return json(timer);
};
