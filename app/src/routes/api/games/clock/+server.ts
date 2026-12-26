import { error, json } from '@sveltejs/kit';
import { makeTry } from '#lib/server/games/clock-play.ts';
import { gamesSetup } from '#lib/server/games/index.ts';
import type { RequestHandler } from './$types';

// A Member's try at Stop the clock, sent once it's over (AB#132): the day whose target time it was for, and how long
// the clock ran in hundredths of a second. One that doesn't count changes nothing, and says why.
export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (typeof body?.member !== 'string' || typeof body.day !== 'string' || typeof body.time !== 'number') {
		error(400, 'Not a try');
	}
	const result = makeTry(await gamesSetup(), body.member, body.day, body.time);
	return json(result, { status: result.ok ? 200 : result.problem === 'not a time' ? 400 : 409 });
};
