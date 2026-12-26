import { error, redirect } from '@sveltejs/kit';
import { MAX_TRIES } from '#lib/clock-game.ts';
import { clockGame } from '#lib/server/games/clock-play.ts';
import { gamesSetup, players } from '#lib/server/games/index.ts';
import type { PageServerLoad } from './$types';

// A Member's Stop the clock (AB#132). A finished game's address goes back to Who's playing, as it can't be played
// again. Not when the open page asks for its data, as it does each minute, or that would close the ending early.
export const load: PageServerLoad = async ({ params, isDataRequest }) => {
	const setup = await gamesSetup();
	if (!players(setup.household).includes(params.member)) error(404, 'Not one of the Household');
	const game = clockGame(setup, params.member);
	if (game.tries.length >= MAX_TRIES && !isDataRequest) redirect(303, '/games/clock');
	return { member: params.member, owner: setup.household[params.member]!, owners: setup.household, game };
};
