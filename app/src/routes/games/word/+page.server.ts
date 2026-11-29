import { gamesSetup, playerCards } from '#lib/server/games/index.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// Word of the day's Who's playing (AB#68), at its own address since the front page took /games (AB#113).
export const load: PageServerLoad = async () => {
	const setup = await gamesSetup();
	return { cards: playerCards(setup, dayKey(now())), owners: setup.household };
};
