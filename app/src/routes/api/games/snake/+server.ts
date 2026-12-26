import { error, json } from '@sveltejs/kit';
import { gamesSetup } from '#lib/server/games/index.ts';
import { keepScore } from '#lib/server/games/snake.ts';
import type { RequestHandler } from './$types';

// A Member's score at Snake, sent when a game ends or its page is left (AB#203), with how many milliseconds ago the
// game started. One that doesn't count changes nothing, and says why.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (typeof body?.member !== 'string' || typeof body.score !== 'number' || typeof body.ms !== 'number') {
		error(400, 'Not a score');
	}
	const result = keepScore(await gamesSetup(), body.member, body.score, body.ms);
	return json(result, { status: result.ok ? 200 : result.problem === 'not a score' ? 400 : 409 });
};
