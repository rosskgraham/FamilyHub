// The Hub's saved meals and dinner plan, from the backend (AB#98, ADR 0017): kept fresh in the background, shown from
// disk when the backend can't be reached, and changed at once or queued until it can be, as the Shopping list is.
import type { Meal, MealChange, MealsResult, PlanDay } from '#lib/meals.ts';
import type { BackendRequest } from '../backend/auth.ts';
import { orElse } from '../fallback.ts';
import { createBackendList, OFFLINE, statusOf } from '../lists/backend-list.ts';
import type { MealsSource } from './fake.ts';
import {
	fromBackend,
	toOperations,
	withOperations,
	type BackendMeal,
	type BackendPlanDay,
	type MealOperation
} from './from-backend.ts';

const NAME = 'Meals';
const CACHE_FILE = 'meals-backend-cache.json';
const QUEUE_FILE = 'meals-backend-queue.json';

type Saved = { meals: Meal[]; plan: PlanDay[] };

export interface MealsFeedOptions {
	/** Calls the backend as the Hub, or null until the Hub has the backend's settings and its certificate. */
	api: () => BackendRequest | null;
	/** Shown until then, and whenever `sampleOnly`. */
	sample: MealsSource;
	/** CALENDAR_SOURCE=sample. */
	sampleOnly: boolean;
	/** Whether the live connection is open, so the meals can catch up less often. */
	live?: () => boolean;
	/** The data folder, for tests. */
	dir?: string;
	/** Milliseconds since 1970, for tests. */
	clock?: () => number;
	/** Told when changes that waited have all been sent, so the screen stops saying Saving. */
	sent?: () => void;
}

export interface MealsFeed {
	load(): Promise<MealsResult>;
	/** 200 once the backend has the change, 202 while it waits to be sent. */
	apply(change: MealChange): Promise<200 | 202>;
	/** Asks the backend for the meals now, such as when a live update says they changed. */
	refresh(): Promise<void>;
	/** Sends any changes still waiting, such as when live updates reconnect. Asks for nothing if none are. */
	sendWaiting(): Promise<void>;
}

export function createMealsFeed(options: MealsFeedOptions): MealsFeed {
	const list = createBackendList<MealOperation, Saved>({
		...options,
		name: NAME,
		cacheFile: CACHE_FILE,
		queueFile: QUEUE_FILE,
		operationsPath: '/meals/operations',
		describe: (op) => ('meal_id' in op ? op.meal_id : op.date),
		fetch: async (request) => {
			const { meals, plan } = await request<{ meals: BackendMeal[]; plan: BackendPlanDay[] }>('GET', '/meals?after=0');
			return fromBackend(meals, plan);
		},
		toFile: (saved) => saved,
		fromFile: (file) => ({ meals: file.meals as Meal[], plan: file.plan as PlanDay[] })
	});

	return {
		load: () =>
			orElse(
				NAME,
				async (): Promise<MealsResult> => {
					const kept = await list.read();
					if (!kept) return { ...(await options.sample.list()), status: { kind: 'sample', setUp: false } };
					const saved = { meals: kept.value?.meals ?? [], plan: kept.value?.plan ?? [] };
					return { ...withOperations(saved, kept.waiting), status: statusOf(kept) };
				},
				{ meals: [], plan: [], status: OFFLINE }
			),

		async apply(change) {
			// Behind any changes still waiting, so they reach the backend in the order they were made.
			const answer = await list.apply(toOperations(change));
			if (answer) return answer;
			await options.sample.apply(change);
			return 200;
		},

		refresh: () => list.refresh(),
		sendWaiting: () => list.sendWaiting()
	};
}
