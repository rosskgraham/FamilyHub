import { redirect } from '@sveltejs/kit';
import { guestOwner, practiceDayLabel } from '#lib/guest-game.ts';
import { guestClockGame } from '#lib/server/games/guest-clock.ts';
import { now, randomNumber } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// A guest's practice (AB#132): an earlier day's target time, picked each time the page opens. Nothing is read from or
// written to the Hub's database.
export const load: PageServerLoad = () => {
	const today = dayKey(now());
	const game = guestClockGame(today, randomNumber);
	if (!game) redirect(303, '/games/clock');
	return { owner: guestOwner, guest: { label: practiceDayLabel(game.day, today) }, game };
};
