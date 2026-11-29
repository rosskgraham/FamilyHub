import { EVERYONE } from '#lib/household.ts';
import { mostWantedFirst } from '#lib/ideas.ts';
import { ideasSetup, manySampleIdeas } from '#lib/server/ideas/index.ts';
import { now } from '#lib/server/now.ts';
import type { PageServerLoad } from './$types';

// The Ideas tab (AB#116). The screen loads it again every minute, so where each idea is moves on without a reload.
export const load: PageServerLoad = async ({ url }) => {
	const { household, ideas, sample } = await ideasSetup();
	const at = now();
	// `?ideas=many` adds long sample ideas, with sample data only, to see the list cut them and scroll.
	const extra = sample && url.searchParams.get('ideas') === 'many' ? manySampleIdeas(at) : [];
	return {
		ideas: [...ideas.list(), ...extra].sort(mostWantedFirst),
		members: Object.values(household).filter((owner) => owner.id !== EVERYONE),
		owners: household,
		now: at.toISOString()
	};
};
