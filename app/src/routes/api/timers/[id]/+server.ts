import { error, json } from '@sveltejs/kit';
import { hubTimers } from '#lib/server/timers/index.ts';
import type { RequestHandler } from './$types';

// Stops a timer (AB#151), finished or not.
export const DELETE: RequestHandler = ({ params }) => {
	if (!hubTimers().stop(Number(params.id))) error(404, 'No such timer');
	return json({});
};
