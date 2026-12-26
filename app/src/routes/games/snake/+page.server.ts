import { gamesSetup } from '#lib/server/games/index.ts';
import { snakeBests } from '#lib/server/games/snake.ts';
import type { PageServerLoad } from './$types';

// Snake (AB#203): who's in the Household, and their best scores today. The game is all in the browser.
export const load: PageServerLoad = async () => {
	const { household, store } = await gamesSetup();
	return { owners: household, bests: snakeBests(store) };
};
