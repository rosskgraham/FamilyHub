import { gamesSetup } from '#lib/server/games/index.ts';
import { gamesToday, leaderboard } from '#lib/server/games/leaderboard.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// The Games front page (AB#113): the Games tab always opens here. The screen loads it again every minute, so on Monday
// the table starts again and last week's winner changes without a reload.
export const load: PageServerLoad = async () => {
	const setup = await gamesSetup();
	const day = dayKey(now());
	return { games: gamesToday(setup, day), board: leaderboard(setup, day), owners: setup.household };
};
