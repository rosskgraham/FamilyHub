import { error, json } from '@sveltejs/kit';
import { gamesSetup } from '#lib/server/games/index.ts';
import { makeNumberMove, parseNumberMove } from '#lib/server/games/number-play.ts';
import type { RequestHandler } from './$types';

// A Member makes a move in Number of the day. A step that isn't allowed changes nothing, and says why.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const move = body && typeof body.member === 'string' ? parseNumberMove(body) : null;
	if (!move) error(400, 'Not a move');
	const result = makeNumberMove(await gamesSetup(), body!.member as string, move);
	if (!result.ok && (result.problem === 'not a player' || result.problem === 'finished')) {
		error(409, result.problem === 'finished' ? 'That game’s finished' : 'Not one of the Household');
	}
	return json(result, { status: result.ok ? 200 : 422 });
};
