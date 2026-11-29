import { gamesSetup } from '#lib/server/games/index.ts';
import { numberCards } from '#lib/server/games/number-play.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// Number of the day's Who's playing (AB#91).
export const load: PageServerLoad = async () => {
	const setup = await gamesSetup();
	return { cards: numberCards(setup, dayKey(now())), owners: setup.household };
};
