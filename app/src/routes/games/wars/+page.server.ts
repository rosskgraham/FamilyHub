import { gamesSetup } from '#lib/server/games/index.ts';
import type { PageServerLoad } from './$types';

// Family Wars (AB#198) needs only who's in the Household. The game is all in the browser, and nothing is kept.
export const load: PageServerLoad = async () => ({ owners: (await gamesSetup()).household });
