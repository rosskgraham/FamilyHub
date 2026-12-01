import { error, json } from '@sveltejs/kit';
import { guestGo } from '#lib/server/games/guest.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { RequestHandler } from './$types';

// A guest has a go at a practice word from an earlier day (AB#114). The goes so far come with the request, as nothing
// is kept, and nothing is written. Today's word, or any word that isn't from an earlier day, can't be asked for.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (typeof body?.word !== 'string') error(400, 'Not a go');
	const result = guestGo(body.day, dayKey(now()), body.goes ?? [], body.word);
	if (!result.ok && (result.problem === 'bad day' || result.problem === 'bad goes' || result.problem === 'finished')) {
		error(
			result.problem === 'finished' ? 409 : 400,
			result.problem === 'finished' ? 'That game’s finished' : 'Not a go'
		);
	}
	return json(result, { status: result.ok ? 200 : 422 });
};
