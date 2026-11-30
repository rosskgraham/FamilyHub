import { redirect } from '@sveltejs/kit';
import { guestOwner, pickPracticeDay, practiceDayLabel } from '#lib/guest-game.ts';
import { drawFor } from '#lib/server/games/numbers.ts';
import { now, randomNumber } from '#lib/server/now.ts';
import { dayKey } from '#lib/time.ts';
import type { PageServerLoad } from './$types';

// A guest's practice numbers (AB#114): an earlier day picked at random each time the page opens. Nothing is read from
// or written to the Hub's database, and no way to the target is sent.
export const load: PageServerLoad = () => {
	const today = dayKey(now());
	const day = pickPracticeDay(today, randomNumber);
	if (!day) redirect(303, '/games/numbers');
	const { numbers, target } = drawFor(day);
	return {
		owner: guestOwner,
		guest: { day, label: practiceDayLabel(day, today) },
		game: { numbers, target, steps: [], state: 'new' as const, away: null }
	};
};
