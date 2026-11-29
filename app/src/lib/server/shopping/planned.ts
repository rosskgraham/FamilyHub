// The Regulars panel's "For planned meals" group (AB#107), worked out on the Hub from its own copies of the plan, the
// meals and the Shopping list, so it's offered offline too.
import { dinnerOn, weekFrom, type MealsResult } from '#lib/meals.ts';
import {
	matchName,
	onTheList,
	type PlannedIngredient,
	type Regulars,
	type ShoppingItem,
	type Suggestions
} from '#lib/shopping.ts';
import { formatWeekday, type DayKey } from '#lib/time.ts';

/**
 * The ingredients of the dinners planned for today and the next 6 days that aren't on the list: by day, then in the
 * meal's order, each once with its soonest day. Give it the list as the Hub has it: what's still to get, what was
 * ticked off in the last 10 minutes, and adds still waiting to be sent. All of those count as on the list, as they do
 * for the regulars, so something just bought isn't offered again.
 */
export function forPlannedMeals(
	today: DayKey,
	plan: MealsResult['plan'],
	meals: MealsResult['meals'],
	items: readonly { text: string; tickedOff: boolean }[]
): PlannedIngredient[] {
	const listed = onTheList(items.map((i) => ({ text: i.text, tickedOff: false })));
	const seen = new Set<string>();
	return weekFrom(today).flatMap((day, i) => {
		const meal = dinnerOn(day.date, plan, meals);
		if (!meal) return [];
		// "Tonight" and "Tomorrow", then "Sun", as the Meals Section's days but short enough for a tile.
		const when = i < 2 ? day.label : formatWeekday(day.date, 'short');
		return meal.ingredients.flatMap((name) => {
			const key = matchName(name);
			if (key === '' || seen.has(key) || listed(name)) return [];
			seen.add(key);
			return [{ name, for: `${when} · ${meal.name}` }];
		});
	});
}

/** What the panel offers: the planned ingredients, then the regulars, leaving out any that are planned ingredients. */
export async function suggestions(
	shopping: { regulars(): Promise<Regulars>; load(): Promise<{ items: ShoppingItem[] }> },
	meals: { load(): Promise<Pick<MealsResult, 'meals' | 'plan'>> },
	today: DayKey
): Promise<Suggestions> {
	const [regulars, list, saved] = await Promise.all([shopping.regulars(), shopping.load(), meals.load()]);
	const planned = forPlannedMeals(today, saved.plan, saved.meals, list.items);
	const inPlanned = new Set(planned.map((p) => matchName(p.name)));
	return {
		planned,
		names: regulars.names.filter((name) => !inPlanned.has(matchName(name))),
		offline: regulars.offline
	};
}
