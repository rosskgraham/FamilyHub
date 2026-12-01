import { error, json } from '@sveltejs/kit';
import { guestNumberMove } from '#lib/server/games/guest.ts';
import { parseNumberMove } from '#lib/server/games/number-play.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { RequestHandler } from './$types';

// A guest makes a move in a practice game of Number of the day from an earlier day (AB#114). The steps so far come with
// the request, as nothing is kept, and nothing is written. Today's numbers and way can't be asked for.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const move = body ? parseNumberMove(body) : null;
	if (!move) error(400, 'Not a move');
	const result = guestNumberMove(body!.day, dayKey(now()), body!.steps ?? [], move);
	if (!result.ok && (result.problem === 'bad day' || result.problem === 'bad steps')) error(400, 'Not a move');
	if (!result.ok && result.problem === 'finished') error(409, 'That game’s finished');
	return json(result, { status: result.ok ? 200 : 422 });
};
