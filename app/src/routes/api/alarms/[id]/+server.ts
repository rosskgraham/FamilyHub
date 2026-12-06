import { error, json } from '@sveltejs/kit';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import { cleanDays, cleanName, isTime } from '#lib/alarms.ts';
import type { RequestHandler } from './$types';

// Changes an alarm (AB#153): any of time, days, name and enabled (the switch). DELETE removes it.
export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) error(400, 'Nothing to change');
	const changes: Parameters<ReturnType<typeof hubAlarms>['update']>[1] = {};
	if ('time' in body) {
		if (!isTime(body.time)) error(400, 'An alarm needs a time, as HH:mm');
		changes.time = body.time;
	}
	if ('days' in body) {
		const days = cleanDays(body.days);
		if (!days) error(400, 'Days are 0 (Monday) to 6 (Sunday)');
		changes.days = days;
	}
	if ('name' in body) {
		const name = cleanName(body.name);
		if (typeof body.name === 'string' && body.name.trim() && !name) error(400, 'A name is 20 characters at most');
		changes.name = name;
	}
	if ('enabled' in body) {
		if (typeof body.enabled !== 'boolean') error(400, 'enabled is true or false');
		changes.enabled = body.enabled;
	}
	const alarm = hubAlarms().update(Number(params.id), changes);
	if (!alarm) error(404, 'No such alarm');
	return json(alarm);
};

export const DELETE: RequestHandler = ({ params }) => {
	if (!hubAlarms().remove(Number(params.id))) error(404, 'No such alarm');
	return json({});
};
