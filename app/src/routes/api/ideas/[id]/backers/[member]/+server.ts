import { error } from '@sveltejs/kit';
import { EVERYONE } from '#lib/household.ts';
import { ideasSetup } from '#lib/server/ideas/index.ts';
import type { RequestHandler } from './$types';

// Me too (AB#117): PUT backs someone else's idea, DELETE takes it back. 204 when done, and saying so again changes
// nothing. 404 for no such idea, 403 for the sender's own, and 409 once it can't be backed: being built, or not on the
// board yet.
const setBacking =
	(backing: boolean): RequestHandler =>
	async ({ params }) => {
		const { household, ideas } = await ideasSetup();
		const member = household[params.member];
		const id = Number(params.id);
		if (!member || member.id === EVERYONE || !Number.isInteger(id)) error(400, 'Not someone in the Household');
		const result = await ideas.setBacking(id, { member: member.id, name: member.name }, backing);
		if (result === 'unknown') error(404, 'No such idea');
		if (result === 'own') error(403, 'It’s their own idea');
		if (result === 'closed') error(409, 'It can’t be backed now');
		return new Response(null, { status: 204 });
	};

export const PUT = setBacking(true);
export const DELETE = setBacking(false);
