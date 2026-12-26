import { clockCards } from '#lib/server/games/clock-play.ts';
import { targetTimeFor } from '#lib/server/games/clock.ts';
import { gamesSetup } from '#lib/server/games/index.ts';
import { now } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// Stop the clock's Who's playing (AB#132).
export const load: PageServerLoad = async () => {
	const setup = await gamesSetup();
	const day = dayKey(now());
	return { cards: clockCards(setup, day), target: targetTimeFor(day), owners: setup.household };
};
