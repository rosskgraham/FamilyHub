import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Meal, PlanDay } from '#lib/meals.ts';
import { createMealsFeed } from '../meals/backend.ts';
import { createBackendFeed } from './backend.ts';
import { forPlannedMeals, suggestions } from './planned.ts';

// The data folder is a temporary one; this only keeps the store's import of the Hub's settings from failing.
vi.mock('$app/env/private', () => ({}));

// Wednesday 28 October 2026, so the plan's days are Tonight, Tomorrow, Fri, Sat, Sun, Mon and Tue (3 November).
const TODAY = '2026-10-28';

const meal = (id: string, name: string, ingredients: string[]): Meal => ({ id, name, ingredients, saving: false });
const MEALS = [
	meal('fajitas', 'Fajitas', ['chicken breasts', 'peppers', 'onions', 'wraps']),
	meal('takeaway', 'Takeaway', []),
	meal('chilli', 'Chilli con carne', ['beef mince', 'onions', 'peppers', 'rice']),
	meal('roast', 'Roast chicken', ['whole chicken', 'potatoes']),
	meal('pie', 'Fish pie', ['fish pie mix', 'potatoes', 'peas'])
];
const day = (date: string, mealId: string | null): PlanDay => ({ date, mealId });
const item = (text: string, tickedOff = false) => ({ id: text, text, tickedOff });

describe('forPlannedMeals', () => {
	it('lists the planned dinners’ ingredients by day, then the meal’s order, labelled as the Meals Section labels days', () => {
		const plan = [day('2026-10-28', 'fajitas'), day('2026-10-29', 'takeaway'), day('2026-11-01', 'roast')];
		expect(forPlannedMeals(TODAY, plan, MEALS, [])).toEqual([
			{ name: 'chicken breasts', for: 'Tonight · Fajitas' },
			{ name: 'peppers', for: 'Tonight · Fajitas' },
			{ name: 'onions', for: 'Tonight · Fajitas' },
			{ name: 'wraps', for: 'Tonight · Fajitas' },
			{ name: 'whole chicken', for: 'Sun · Roast chicken' },
			{ name: 'potatoes', for: 'Sun · Roast chicken' }
		]);
		expect(forPlannedMeals(TODAY, [day('2026-10-29', 'roast')], MEALS, [])[0]!.for).toBe('Tomorrow · Roast chicken');
	});

	it('leaves out what’s on the list still to get, ticked off in the last 10 minutes, or waiting to be added, however it’s spelled', () => {
		// The Hub's list has only items ticked off in the last 10 minutes, and adds still waiting are on it.
		const list = [item(' Peppers.'), item('ONIONS', true), item('wraps')];
		expect(forPlannedMeals(TODAY, [day(TODAY, 'fajitas')], MEALS, list).map((p) => p.name)).toEqual([
			'chicken breasts'
		]);
	});

	it('shows an ingredient in two planned meals once, with the sooner day', () => {
		// Planned out of order, the plan as the backend might give it.
		const plan = [
			day('2026-11-02', 'pie'),
			day('2026-10-30', 'chilli'),
			day('2026-11-01', 'roast'),
			day(TODAY, 'fajitas')
		];
		const planned = forPlannedMeals(TODAY, plan, MEALS, []);
		expect(planned.filter((p) => p.name === 'potatoes')).toEqual([{ name: 'potatoes', for: 'Sun · Roast chicken' }]);
		expect(planned.filter((p) => p.name === 'onions')).toEqual([{ name: 'onions', for: 'Tonight · Fajitas' }]);
		expect(planned.map((p) => p.name)).toEqual([
			'chicken breasts',
			'peppers',
			'onions',
			'wraps',
			'beef mince',
			'rice',
			'whole chicken',
			'potatoes',
			'fish pie mix',
			'peas'
		]);
	});

	it('counts only today and the next 6 days, and a day whose meal has been removed as nothing planned', () => {
		const plan = [
			day('2026-10-27', 'fajitas'),
			day('2026-11-03', 'roast'),
			day('2026-11-04', 'pie'),
			day('2026-10-30', 'removed-meal'),
			day('2026-10-31', null)
		];
		expect(forPlannedMeals(TODAY, plan, MEALS, [])).toEqual([
			{ name: 'whole chicken', for: 'Tue · Roast chicken' },
			{ name: 'potatoes', for: 'Tue · Roast chicken' }
		]);
	});

	it('moves on at midnight: yesterday’s dinner goes, and tomorrow’s is tonight’s', () => {
		const plan = [day(TODAY, 'fajitas'), day('2026-10-29', 'roast')];
		expect(forPlannedMeals('2026-10-29', plan, MEALS, [])).toEqual([
			{ name: 'whole chicken', for: 'Tonight · Roast chicken' },
			{ name: 'potatoes', for: 'Tonight · Roast chicken' }
		]);
	});

	it('is empty with nothing planned', () => {
		expect(forPlannedMeals(TODAY, [], MEALS, [])).toEqual([]);
	});
});

describe('suggestions', () => {
	const fakeFeeds = (regulars: string[], list: ReturnType<typeof item>[], plan: PlanDay[]) => ({
		shopping: {
			regulars: async () => ({ names: regulars, offline: false }),
			load: async () => ({ items: list })
		},
		meals: { load: async () => ({ meals: MEALS, plan }) }
	});

	it('puts the planned ingredients first, and a regular that’s also one only there', async () => {
		const feeds = fakeFeeds(['Bread', 'Potatoes', 'Milk', 'Peas.'], [], [day(TODAY, 'pie')]);
		expect(await suggestions(feeds.shopping, feeds.meals, TODAY)).toEqual({
			planned: [
				{ name: 'fish pie mix', for: 'Tonight · Fish pie' },
				{ name: 'potatoes', for: 'Tonight · Fish pie' },
				{ name: 'peas', for: 'Tonight · Fish pie' }
			],
			names: ['Bread', 'Milk'],
			offline: false
		});
	});

	describe('with the backend unreachable', () => {
		let dir: string;
		beforeEach(async () => {
			dir = await mkdtemp(join(tmpdir(), 'familyhub-planned-'));
			vi.spyOn(console, 'error').mockImplementation(() => {});
		});
		afterEach(async () => {
			vi.restoreAllMocks();
			await rm(dir, { recursive: true, force: true });
		});

		it('offers the group from the Hub’s cached plan, meals and list', async () => {
			const at = '2026-10-28T07:00:00.000Z';
			await writeFile(
				join(dir, 'meals-backend-cache.json'),
				JSON.stringify({ meals: MEALS, plan: [day(TODAY, 'fajitas')], at })
			);
			await writeFile(
				join(dir, 'shopping-backend-cache.json'),
				JSON.stringify({ items: [item('Wraps'), item('Onions', true)], at })
			);
			await writeFile(join(dir, 'shopping-backend-regulars.json'), JSON.stringify(['Bread', 'Peppers']));
			const down = (async () => {
				throw new TypeError('fetch failed');
			}) as never;
			const shopping = createBackendFeed({ api: () => down, sample: {} as never, sampleOnly: false, dir });
			const meals = createMealsFeed({ api: () => down, sample: {} as never, sampleOnly: false, dir });

			expect(await suggestions(shopping, meals, TODAY)).toEqual({
				planned: [
					{ name: 'chicken breasts', for: 'Tonight · Fajitas' },
					{ name: 'peppers', for: 'Tonight · Fajitas' }
				],
				names: ['Bread'],
				offline: true
			});
		});
	});
});
