import { dayKey } from '#lib/time.ts';
import { loadMeals } from '#lib/server/meals/index.ts';
import { now } from '#lib/server/now.ts';
import { loadShopping } from '#lib/server/shopping/index.ts';
import type { PageServerLoad } from './$types';

// The Shopping list too, so a meal's ingredients can say which are on it already (AB#100).
export const load: PageServerLoad = async () => {
	const [meals, shopping] = await Promise.all([loadMeals(), loadShopping()]);
	return { meals, shopping: shopping.items, today: dayKey(now()) };
};
