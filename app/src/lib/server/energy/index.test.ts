import type { BillingPeriod, ReportedDay } from '#lib/bill.ts';
import type { CarRange, Charge, Live, Slot } from '#lib/energy.ts';
import { unknownCar, type CarClimateState, type CarPage } from '#lib/car.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Minute } from './myenergi.ts';
import { UnsupportedTariff, type Tariff } from './octopus.ts';
import { RetryLater } from '../sync.ts';
import { sampleTariff } from './sample.ts';
import { MAP_KEEP_MS } from './car-map.ts';
import type { Position, SkodaPosition } from './car-place.ts';
import { createCarPicture } from './car-picture.ts';
import { Skoda, type KeyState } from './skoda.ts';
import { openUsageStore, type UsageStore } from './usage-store.ts';

vi.mock('$app/env/private', () => ({}));
const { createEnergy, DAYS_MS, HISTORY_MS, LIVE_STALE_MS, RANGE_MS, SLOTS_MS, SLOTS_UNPLUGGED_MS } =
	await import('./index.ts');

const MINUTE = 60_000;
/** Lets fetches started in the background finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An Octopus that answers with whatever the test sets, and counts what it's asked. */
function fakeOctopus() {
	const octopus = {
		tariffAnswer: sampleTariff as Tariff | Error,
		slotsAnswer: [] as Slot[] | Error,
		chargeAnswer: null as Charge | null | Error,
		billingAnswer: { start: '2026-10-26', lastBill: null } as BillingPeriod | Error,
		daysAnswer: [] as ReportedDay[] | Error,
		asked: { tariff: 0, slots: 0, charge: 0, billing: 0, days: 0 },
		async tariff() {
			octopus.asked.tariff++;
			if (octopus.tariffAnswer instanceof Error) throw octopus.tariffAnswer;
			return octopus.tariffAnswer;
		},
		async slots() {
			octopus.asked.slots++;
			if (octopus.slotsAnswer instanceof Error) throw octopus.slotsAnswer;
			return octopus.slotsAnswer;
		},
		async charge() {
			octopus.asked.charge++;
			if (octopus.chargeAnswer instanceof Error) throw octopus.chargeAnswer;
			return octopus.chargeAnswer;
		},
		async billing() {
			octopus.asked.billing++;
			if (octopus.billingAnswer instanceof Error) throw octopus.billingAnswer;
			return octopus.billingAnswer;
		},
		async days(from: Date, to: Date) {
			octopus.asked.days++;
			octopus.daysAsked = { from: from.toISOString(), to: to.toISOString() };
			if (octopus.daysAnswer instanceof Error) throw octopus.daysAnswer;
			return octopus.daysAnswer;
		},
		daysAsked: null as { from: string; to: string } | null
	};
	return octopus;
}

/** A Zappi that answers with whatever the test sets, and records which days' history it's asked for. */
function fakeZappi() {
	const zappi = {
		liveAnswer: { watts: 800, car: 'plugged' } as Live | Error,
		history: new Map<string, Minute[]>(),
		days: [] as string[],
		async live() {
			if (zappi.liveAnswer instanceof Error) throw zappi.liveAnswer;
			return zappi.liveAnswer;
		},
		async minutes(day: string) {
			zappi.days.push(day);
			return zappi.history.get(day) ?? [];
		}
	};
	return zappi;
}

/**
 * A car that answers with whatever the test sets, and counts how often it's asked. It's unplugged, with its climate
 * off, and takes every command it's sent (AB#220) without doing anything until the test says it reports it.
 */
function fakeSkoda() {
	const skoda = {
		/** Where it is (AB#222), and whether Škoda says it's plugged in. */
		position: null as SkodaPosition,
		plugged: false,
		answer: { percent: 53, miles: 128, at: '2026-10-28T08:03:44.000Z' } as CarRange | Error,
		climate: 'off' as CarClimateState,
		key: { expiresAt: '2027-06-28T10:29:00.000Z', refused: false } as KeyState,
		asked: 0,
		sent: [] as string[],
		async read() {
			skoda.asked++;
			if (skoda.answer instanceof Error) throw skoda.answer;
			const charging = {
				...unknownCar.charging,
				state: skoda.plugged ? ('plugged' as const) : ('unplugged' as const),
				...skoda.answer
			};
			const climate = { ...unknownCar.climate, state: skoda.climate };
			return { reading: { ...unknownCar, charging, climate }, pictureUrl: null, position: skoda.position };
		},
		async startClimate() {
			skoda.sent.push('start');
		},
		async stopClimate() {
			skoda.sent.push('stop');
		}
	};
	return skoda;
}

/** The data folder, in memory. */
function memoryFiles() {
	const saved = new Map<string, string>();
	return {
		saved,
		read: async <T>(name: string) => (saved.has(name) ? (JSON.parse(saved.get(name)!) as T) : null),
		write: async (name: string, value: unknown) => void saved.set(name, JSON.stringify(value))
	};
}

/** Two minutes' use at `at`: 0.5 kWh each from the grid, 0.3 of it to the Car. */
const used = (at: string): Minute[] => [
	{ at, imported: 1_800_000, car: 1_080_000 },
	{ at: new Date(Date.parse(at) + MINUTE).toISOString(), imported: 1_800_000, car: 1_080_000 }
];

describe('createEnergy', () => {
	// Wednesday 28 October 2026, 08:15, after the clocks went back, so UK time is UTC.
	let now = Date.parse('2026-10-28T08:15:00Z');
	const clock = () => now;
	let octopus: ReturnType<typeof fakeOctopus>;
	let zappi: ReturnType<typeof fakeZappi>;
	let files: ReturnType<typeof memoryFiles>;

	function energy(
		sources: {
			octopus?: typeof octopus | null;
			zappi?: typeof zappi | null;
			skoda?: ReturnType<typeof fakeSkoda> | Skoda;
			store?: UsageStore;
			near?: Position;
		} = {}
	) {
		return createEnergy({
			octopus: sources.octopus === undefined ? octopus : sources.octopus,
			zappi: sources.zappi === undefined ? zappi : sources.zappi,
			skoda: sources.skoda ?? null,
			picture: createCarPicture({ files, clock }),
			openStore: () => sources.store ?? openUsageStore(':memory:'),
			files,
			clock,
			near: sources.near
		});
	}

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:15:00Z');
		octopus = fakeOctopus();
		zappi = fakeZappi();
		files = memoryFiles();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('shows samples for whatever isn’t set up', async () => {
		const result = await energy({ octopus: null, zappi: null })();
		expect(result.status).toEqual({ kind: 'sample' });
		expect(result.usageStatus).toEqual({ kind: 'sample' });
		expect(result.charge).toEqual({ at: '2026-10-28T08:10:00.000Z', percent: 80, limit: 80 });
		expect(result.chargeToday).toHaveLength(50);
		expect(result.billStatus).toEqual({ kind: 'sample' });
		expect(result.bill).toMatchObject({ start: '2026-10-01', day: 28, lastBill: 15240 });
	});

	describe('This bill', () => {
		// The period started on Monday; Octopus has reported Monday and Tuesday, and the Zappi has today.
		const day = (key: string): ReportedDay => ({
			day: key,
			houseKwh: 10,
			houseCost: 200,
			carKwh: 20,
			carCost: 150,
			standing: 50
		});
		const lastBill = { from: '2026-09-26', to: '2026-10-25', gross: 15240 };

		beforeEach(() => {
			octopus.tariffAnswer = { ...sampleTariff, standingCharge: 50 };
			octopus.billingAnswer = { start: '2026-10-26', lastBill };
			octopus.daysAnswer = [day('2026-10-26'), day('2026-10-27')];
			// 0.4 kWh of House and 0.6 of Car at 07:30, Peak.
			zappi.history.set('2026-10-28', used('2026-10-28T07:30:00.000Z'));
		});

		it('adds Octopus’s costed days to the Zappi’s for the days it hasn’t reported, and the standing charge, with VAT', async () => {
			const result = await energy()();
			expect(octopus.daysAsked).toEqual({ from: '2026-10-26T00:00:00.000Z', to: '2026-10-28T08:15:00.000Z' });
			expect(result.bill).toMatchObject({
				start: '2026-10-26',
				day: 3,
				house: { kwh: expect.closeTo(20.4), cost: Math.round((400 + 0.4 * 27.4) * 1.05) },
				car: { kwh: expect.closeTo(40.6), cost: Math.round((300 + 0.6 * 27.4) * 1.05) },
				standing: { days: 3, cost: Math.round(150 * 1.05) },
				lastBill: 15240
			});
			expect(result.billStatus).toEqual({ kind: 'live', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('keeps Smart-charging slots for 7 days, so a day Octopus hasn’t reported is still priced with them', async () => {
			const store = openUsageStore(':memory:');
			// 10 kWh into the car in a slot on Thursday afternoon, which would otherwise be Peak.
			store.save([{ from: '2026-10-22T13:00:00.000Z', house: 0, car: 10, minutes: 30 }]);
			octopus.billingAnswer = { start: '2026-10-22', lastBill: null };
			octopus.daysAnswer = [];
			octopus.slotsAnswer = [{ from: '2026-10-22T13:00:00.000Z', to: '2026-10-22T14:00:00.000Z' }];
			zappi.history.clear();
			const result = await energy({ store })();
			expect(result.bill!.car.cost).toBe(Math.round(10 * 7.5 * 1.05));
			// The Section's own slots still start yesterday.
			expect(result.slots).toEqual([]);
		});

		it('gets the costed days while the billing period’s first fetch is still under way (AB#178)', async () => {
			// Octopus is slow to give the billing period, so its fetch is under way when the costed days ask for it.
			let answerBilling!: () => void;
			const billingAnswered = new Promise<void>((resolve) => (answerBilling = resolve));
			const billing = octopus.billing;
			octopus.billing = async () => {
				await billingAnswered;
				return billing();
			};
			const load = energy();
			const loading = load();
			await settle();
			answerBilling();
			const result = await loading;
			expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('costed days'), expect.anything());
			expect(octopus.asked.days).toBe(1);
			expect(result.bill).toMatchObject({ start: '2026-10-26', house: { kwh: expect.closeTo(20.4) } });
			expect(result.billStatus).toEqual({ kind: 'live', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('asks for the costed days every few hours, as Octopus reports them about a day late', async () => {
			const load = energy();
			await load();
			now += DAYS_MS - MINUTE;
			await load();
			expect(octopus.asked.days).toBe(1);
			now += MINUTE;
			await load();
			await settle();
			expect(octopus.asked.days).toBe(2);
		});

		it('keeps its last answer when Octopus can’t be reached, and says when that was', async () => {
			const load = energy();
			const first = await load();
			octopus.billingAnswer = new TypeError('fetch failed');
			octopus.daysAnswer = new TypeError('fetch failed');
			now += 25 * 3600_000;
			await load();
			await settle();
			const result = await load();
			expect(result.bill).toMatchObject({ start: '2026-10-26', lastBill: 15240 });
			expect(result.bill!.house.cost).toBeGreaterThanOrEqual(first.bill!.house.cost);
			expect(result.billStatus).toEqual({ kind: 'stale', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('is not known before Octopus has answered, leaving the rest of the Section alone', async () => {
			octopus.billingAnswer = new TypeError('fetch failed');
			const result = await energy()();
			expect(result.bill).toBeNull();
			expect(result.billStatus).toEqual({ kind: 'stale', updatedAt: null });
			expect(result.status.kind).toBe('live');
			expect(result.today).toHaveLength(1);
		});

		it('uses the last costed day’s standing charge until the tariff kept on disk has one', async () => {
			octopus.tariffAnswer = { name: sampleTariff.name, rates: sampleTariff.rates };
			const result = await energy()();
			expect(result.bill!.standing.cost).toBe(Math.round(150 * 1.05));
		});
	});

	describe('the car’s charge', () => {
		const reading = (time: string, percent: number): Charge => ({
			at: `2026-10-28T${time}:00.000Z`,
			percent,
			limit: 80
		});

		it('keeps a reading for the line while the Zappi says the car’s plugged in, and shows the latest', async () => {
			const load = energy();
			octopus.chargeAnswer = reading('08:14', 60);
			// The first reading races the Zappi's first answer, so whether it's kept isn't the point here.
			await load();
			octopus.chargeAnswer = reading('08:24', 62);
			now += SLOTS_MS;
			await load();
			await settle();
			const result = await load();
			expect(result.charge).toEqual(reading('08:24', 62));
			expect(result.chargeToday.at(-1)).toEqual({ at: '2026-10-28T08:24:00.000Z', percent: 62 });
		});

		it('keeps no readings while the car’s unplugged, and asks hourly', async () => {
			zappi.liveAnswer = { watts: 300, car: 'unplugged' };
			const load = energy();
			octopus.chargeAnswer = reading('08:14', 60);
			await load();
			now += SLOTS_MS;
			await load();
			await settle();
			expect(octopus.asked.charge).toBe(1);
			now += SLOTS_UNPLUGGED_MS;
			await load();
			await settle();
			expect(octopus.asked.charge).toBe(2);
			expect((await load()).chargeToday).toEqual([]);
		});

		it('leaves the rest of the Section alone when the charge can’t be read', async () => {
			octopus.chargeAnswer = new TypeError('fetch failed');
			const result = await energy()();
			expect(result.charge).toBeNull();
			expect(result.status).toEqual({ kind: 'live', updatedAt: '2026-10-28T08:15:00.000Z' });
		});
	});

	describe('Octopus', () => {
		const lastNight: Slot = { from: '2026-10-28T02:00:00.000Z', to: '2026-10-28T03:00:00.000Z' };
		const tonight: Slot = { from: '2026-10-28T23:00:00.000Z', to: '2026-10-29T01:00:00.000Z' };

		it('shows the tariff and slots, live', async () => {
			octopus.slotsAnswer = [lastNight, tonight];
			const result = await energy()();
			expect(result.tariff).toEqual(sampleTariff);
			expect(result.slots).toEqual([lastNight, tonight]);
			expect(result.status).toEqual({ kind: 'live', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('keeps a slot that’s over after Octopus stops listing it, so its Half-hours still cost the Off-peak rate', async () => {
			const load = energy();
			octopus.slotsAnswer = [lastNight, tonight];
			await load();
			octopus.slotsAnswer = [tonight];
			now += SLOTS_MS;
			await load();
			await settle();
			expect((await load()).slots).toEqual([lastNight, tonight]);
		});

		it('lets a planned slot go when Octopus moves it', async () => {
			const load = energy();
			const moved: Slot = { from: '2026-10-29T02:00:00.000Z', to: '2026-10-29T03:00:00.000Z' };
			octopus.slotsAnswer = [tonight];
			await load();
			octopus.slotsAnswer = [moved];
			now += SLOTS_MS;
			await load();
			await settle();
			expect((await load()).slots).toEqual([moved]);
		});

		it('drops slots from before yesterday', async () => {
			const load = energy();
			octopus.slotsAnswer = [lastNight];
			await load();
			octopus.slotsAnswer = [];
			now = Date.parse('2026-10-30T08:15:00Z');
			await load();
			await settle();
			expect((await load()).slots).toEqual([]);
		});

		it('still has yesterday’s slots after a restart with no internet', async () => {
			octopus.slotsAnswer = [lastNight];
			await energy()();
			octopus.slotsAnswer = new TypeError('fetch failed');
			octopus.tariffAnswer = new TypeError('fetch failed');
			const restarted = energy();
			// What was kept shows at once, while Octopus is asked again behind the scenes.
			await restarted();
			await settle();
			const result = await restarted();
			expect(result.slots).toEqual([lastNight]);
			expect(result.tariff).toEqual(sampleTariff);
			expect(result.status).toEqual({ kind: 'stale', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('says it’s stale since the older answer when only the slots fail', async () => {
			const load = energy();
			await load();
			octopus.slotsAnswer = new TypeError('fetch failed');
			now += SLOTS_MS;
			await load();
			await settle();
			expect((await load()).status).toEqual({ kind: 'stale', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('says so when the account isn’t on Intelligent Octopus Go, rather than guessing its times', async () => {
			octopus.tariffAnswer = new UnsupportedTariff('Flexible Octopus');
			const result = await energy()();
			expect(result.status).toEqual({ kind: 'unsupported', tariff: 'Flexible Octopus' });
			expect(result.tariff).toBeNull();
			expect(result.slots).toEqual([]);
		});

		it.each([
			['plugged in', 'plugged', SLOTS_MS],
			['unplugged', 'unplugged', SLOTS_UNPLUGGED_MS]
		] as const)('asks for slots every %s minutes while the car is %s', async (_, car, every) => {
			zappi.liveAnswer = { watts: 500, car };
			const load = energy();
			await load();
			expect(octopus.asked.slots).toBe(1);
			now += every - MINUTE;
			await load();
			expect(octopus.asked.slots).toBe(1);
			now += MINUTE;
			await load();
			expect(octopus.asked.slots).toBe(2);
		});
	});

	describe('the Zappi', () => {
		it('adds up today’s and yesterday’s Half-hours', async () => {
			zappi.history.set('2026-10-27', used('2026-10-27T19:00:00.000Z'));
			zappi.history.set('2026-10-28', used('2026-10-28T07:30:00.000Z'));
			const result = await energy()();
			expect(result.yesterday).toEqual([
				{ from: '2026-10-27T19:00:00.000Z', house: expect.closeTo(0.4), car: expect.closeTo(0.6) }
			]);
			expect(result.today).toEqual([
				{ from: '2026-10-28T07:30:00.000Z', house: expect.closeTo(0.4), car: expect.closeTo(0.6) }
			]);
			expect(result.live).toEqual({ watts: 800, car: 'plugged' });
			expect(result.usageStatus).toEqual({ kind: 'live', updatedAt: '2026-10-28T08:15:00.000Z' });
		});

		it('stops asking for a day’s history once the day is over and myenergi has finished it', async () => {
			const load = energy();
			await load();
			expect(zappi.days).toEqual(['2026-10-27', '2026-10-28']);
			now += HISTORY_MS;
			await load();
			await settle();
			// Yesterday finished more than an hour before, so only today is asked for again.
			expect(zappi.days).toEqual(['2026-10-27', '2026-10-28', '2026-10-28']);
		});

		it('hides Live demand when the Zappi’s been quiet for a while, rather than showing it out of date', async () => {
			const load = energy();
			await load();
			zappi.liveAnswer = new TypeError('fetch failed');
			now += LIVE_STALE_MS;
			await load();
			await settle();
			const result = await load();
			expect(result.live).toBeNull();
			expect(result.usageStatus).toEqual({ kind: 'stale', updatedAt: '2026-10-28T08:15:00.000Z' });
		});
	});

	// AB#221.
	describe('the car’s range, from Škoda', () => {
		const reading: CarRange = { percent: 53, miles: 128, at: '2026-10-28T08:03:44.000Z' };
		const octopusCharge: Charge = { at: '2026-10-28T08:14:00.000Z', percent: 60, limit: 80 };

		it('is read every 15 minutes, plugged in or not', async () => {
			zappi.liveAnswer = { watts: 300, car: 'unplugged' };
			const skoda = fakeSkoda();
			const load = energy({ skoda });
			const result = await load();
			expect(result.range).toEqual(reading);
			expect(result.carKey).toBeNull();
			now += RANGE_MS - 1;
			await load();
			expect(skoda.asked).toBe(1);
			now += 1;
			await load();
			expect(skoda.asked).toBe(2);
			expect(RANGE_MS).toBe(15 * MINUTE);
		});

		it('leaves the chart’s line and Octopus’s charge as they were', async () => {
			octopus.chargeAnswer = octopusCharge;
			const load = energy({ skoda: fakeSkoda() });
			await load();
			octopus.chargeAnswer = { ...octopusCharge, at: '2026-10-28T08:24:00.000Z', percent: 62 };
			now += SLOTS_MS;
			await load();
			await settle();
			const result = await load();
			expect(result.charge).toMatchObject({ percent: 62 });
			expect(result.chargeToday.at(-1)).toEqual({ at: '2026-10-28T08:24:00.000Z', percent: 62 });
		});

		it('is left out when Škoda fails, without the rest, and logged once for the run', async () => {
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			octopus.chargeAnswer = octopusCharge;
			const skoda = fakeSkoda();
			const load = energy({ skoda });
			await load();
			skoda.answer = new Error('Škoda answered 503');
			for (let i = 0; i < 8; i++) {
				now += RANGE_MS;
				await load();
				await settle();
			}
			const result = await load();
			expect(skoda.asked).toBe(9);
			expect(result.range).toBeNull();
			expect(result.charge).toEqual(octopusCharge);
			expect(result.status.kind).toBe('live');
			expect(result.live).not.toBeNull();
			// Not one of the card's "not updating" problems.
			expect(result.needsRoss).toEqual({ octopus: null, zappi: null });
			expect(vi.mocked(console.error).mock.calls).toEqual([
				['Škoda sync failing, since 2026-10-28T08:30:00.000Z:', 'Škoda answered 503']
			]);

			skoda.answer = reading;
			now += RANGE_MS;
			await load();
			await settle();
			expect((await load()).range).toEqual(reading);
			expect(info).toHaveBeenCalledTimes(1);
		});

		it('waits for a 429’s Retry-After', async () => {
			const skoda = fakeSkoda();
			skoda.answer = new RetryLater('Škoda answered 429', 30 * MINUTE);
			const load = energy({ skoda });
			expect((await load()).range).toBeNull();
			now += 30 * MINUTE - 1;
			await load();
			expect(skoda.asked).toBe(1);
			skoda.answer = reading;
			now += 1;
			expect((await load()).range).toEqual(reading);
			expect(skoda.asked).toBe(2);
		});

		it('says when the key runs out soon, and when it has', async () => {
			const skoda = fakeSkoda();
			skoda.key.expiresAt = '2026-11-05T10:29:00.000Z';
			const load = energy({ skoda });
			expect((await load()).carKey).toEqual({ kind: 'ending', at: '2026-11-05T10:29:00.000Z' });
			skoda.key.refused = true;
			skoda.answer = new Error('Škoda answered 401');
			now += RANGE_MS;
			await load();
			await settle();
			expect(await load()).toMatchObject({ range: null, carKey: { kind: 'ended' } });
		});

		it('is the sample’s only when nothing is set up, never beside a real car', async () => {
			expect((await energy({ octopus: null, zappi: null })()).range).toMatchObject({ percent: 80, miles: 194 });
			expect((await energy()()).range).toBeNull();
			expect((await energy({ zappi: null })()).range).toBeNull();
			expect((await energy({ octopus: null })()).range).toBeNull();
		});
	});

	// AB#219.
	describe('the Car page', () => {
		const slot: Slot = { from: '2026-10-28T08:00:00.000Z', to: '2026-10-28T09:00:00.000Z' };
		type Shown = Extract<CarPage, { kind: 'car' }>;

		it('says the car isn’t set up with real data and no Škoda key, and is the sample’s with none', async () => {
			expect((await energy()()).car).toEqual({ kind: 'not-set-up' });
			expect((await energy({ zappi: null })()).car).toEqual({ kind: 'not-set-up' });
			expect((await energy({ octopus: null, zappi: null })()).car).toMatchObject({
				kind: 'car',
				picture: null,
				reading: { name: 'Family car', charging: { percent: 53, miles: 128 }, mileage: { miles: 7350 } }
			});
		});

		it('says the car’s at Home only when the real Zappi says it’s plugged in, and has only real slots', async () => {
			octopus.slotsAnswer = [slot];
			expect((await energy({ skoda: fakeSkoda() })()).car).toMatchObject({ atHome: true, slots: [slot] });
			// The sample Zappi's car is plugged in, and the sample Octopus has a slot.
			expect((await energy({ skoda: fakeSkoda(), zappi: null })()).car).toMatchObject({ atHome: false });
			expect((await energy({ skoda: fakeSkoda(), octopus: null })()).car).toMatchObject({ slots: [] });
			zappi.liveAnswer = { watts: 300, car: 'unplugged' };
			expect((await energy({ skoda: fakeSkoda() })()).car).toMatchObject({ atHome: false });
			zappi.liveAnswer = new Error('myenergi answered 503');
			expect((await energy({ skoda: fakeSkoda() })()).car).toMatchObject({ atHome: false });
		});

		it('keeps the last reading when Škoda stops answering, and says since when after an hour', async () => {
			vi.spyOn(console, 'info').mockImplementation(() => {});
			const skoda = fakeSkoda();
			const load = energy({ skoda });
			await load();
			skoda.answer = new Error('Škoda answered 503');
			const after = async (ms: number) => {
				now += ms;
				await load();
				await settle();
				return (await load()).car as Shown;
			};
			// It stops answering at 08:30.
			expect((await after(RANGE_MS)).silentSince).toBeNull();
			expect((await after(59 * MINUTE)).silentSince).toBeNull();
			const car = await after(MINUTE);
			expect(car.silentSince).toBe('2026-10-28T08:30:00.000Z');
			expect(car.reading.charging).toMatchObject({ percent: 53, miles: 128, at: '2026-10-28T08:03:44.000Z' });
			skoda.answer = { percent: 60, miles: 140, at: null };
			expect(await after(RANGE_MS)).toMatchObject({ silentSince: null, reading: { charging: { percent: 60 } } });
		});

		it('is all not known before Škoda has ever answered', async () => {
			const skoda = fakeSkoda();
			skoda.answer = new Error('Škoda answered 503');
			expect((await energy({ skoda })()).car).toMatchObject({ kind: 'car', reading: unknownCar, silentSince: null });
		});

		it('never lets the key, VIN, number plate or picture’s address reach the screen, the disk or the log', async () => {
			const [vin, key, plate] = ['TMBTESTVIN0000001', 'pretend-key-123', 'ZZ99 ZZZ'];
			const url = `https://pictures.example.test/${vin}/car.png`;
			const fetcher = vi.fn(async (asked: string, _init?: RequestInit) =>
				asked === url
					? new Response('a picture', { headers: { 'content-type': 'image/png' } })
					: Response.json({
							vehicle: { vin, name: 'Test car', licensePlate: plate, renderUrl: url, odometer: { mileageInKm: 11729 } },
							errors: [{ type: 'CHARGING_UNAVAILABLE', description: `${vin} ${plate}` }]
						})
			);
			vi.stubGlobal('fetch', fetcher);
			try {
				const load = energy({ skoda: new Skoda(vin, key) });
				await load();
				await settle();
				const result = await load();
				expect(result.car).toMatchObject({
					reading: { mileage: { miles: 7288 } },
					picture: '/api/car/picture?at=2026-10-28T08%3A15%3A00.000Z'
				});
				expect([...files.saved.keys()]).toContain('car-picture.json');
				const logged = vi.mocked(console.error).mock.calls.flat().map(String).join(' ');
				expect(logged).toContain('CHARGING_UNAVAILABLE');
				for (const place of [JSON.stringify(result), [...files.saved.values()].join(' '), logged])
					for (const secret of [vin, key, plate, 'pictures.example']) expect(place).not.toContain(secret);
				// One request for the car, and one for the picture, without the key.
				expect(fetcher).toHaveBeenCalledTimes(2);
				expect(JSON.stringify(fetcher.mock.calls.find(([asked]) => asked === url))).not.toContain(key);
			} finally {
				vi.unstubAllGlobals();
			}
		});
	});

	// AB#222. Made-up places in the sea.
	describe('where the car is', () => {
		const HOME: Position = { latitude: 50.1, longitude: -3.1 };
		const AWAY: Position = { latitude: 50.3, longitude: -3.4 };
		const parked = (at: Position, address: string | null = 'Orchard Way, Sampleton'): SkodaPosition => ({
			kind: 'parked',
			...at,
			address
		});
		const north = (from: Position, metres: number): Position => ({
			...from,
			latitude: from.latitude + metres / 111_195
		});
		let skoda: ReturnType<typeof fakeSkoda>;
		const osm = vi.fn(async (_url: string, _init?: RequestInit) => {
			return new Response('an image', { headers: { 'content-type': 'image/png' } });
		});

		beforeEach(() => {
			skoda = fakeSkoda();
			zappi.liveAnswer = { watts: 300, car: 'unplugged' };
			osm.mockClear();
			vi.stubGlobal('fetch', osm);
		});
		afterEach(() => {
			vi.unstubAllGlobals();
		});

		/** The next of Škoda's readings, with the Zappi's of the same time. */
		async function next(load: ReturnType<typeof energy>) {
			now += RANGE_MS;
			await load();
			await settle();
			return load.place();
		}
		/** Charges the car somewhere, as both Škoda and the Zappi see it. */
		async function chargeAt(load: ReturnType<typeof energy>, position: SkodaPosition) {
			Object.assign(skoda, { position, plugged: true });
			zappi.liveAnswer = { watts: 7000, car: 'charging' };
			return next(load);
		}
		/** The map's first image, once the Hub has fetched them, as the page asks for it. */
		async function mapImage(load: ReturnType<typeof energy>, key: string) {
			await vi.waitFor(async () => expect(await load.mapState(key)).not.toBe('waiting'));
			return load.mapImage(key, 0);
		}
		/** Leaves it parked and unplugged. */
		async function parkAt(load: ReturnType<typeof energy>, position: SkodaPosition) {
			Object.assign(skoda, { position, plugged: false });
			zappi.liveAnswer = { watts: 300, car: 'unplugged' };
			return next(load);
		}

		it('shows the street, town and map before home is learned, even at home', async () => {
			skoda.position = parked(HOME);
			expect(await energy({ skoda }).place()).toMatchObject({
				kind: 'away',
				seen: 'parked',
				address: 'Orchard Way, Sampleton',
				map: { kind: 'images' }
			});
		});

		it('learns home from a charge both see, over a restart, and is at home within 150 m of it', async () => {
			const load = energy({ skoda });
			expect(await chargeAt(load, parked(HOME))).toEqual({ kind: 'home', seen: 'parked' });
			expect(await parkAt(load, parked(north(HOME, 145)))).toEqual({ kind: 'home', seen: 'parked' });
			const restarted = energy({ skoda });
			expect(await restarted.place()).toEqual({ kind: 'home', seen: 'parked' });
			expect(await parkAt(restarted, parked(north(HOME, 155)))).toMatchObject({ kind: 'away' });
		});

		it('replaces home with a later charge there', async () => {
			const load = energy({ skoda });
			await chargeAt(load, parked(HOME));
			await chargeAt(load, parked(north(HOME, 1000)));
			expect(await parkAt(load, parked(HOME))).toMatchObject({ kind: 'away' });
			expect(await parkAt(load, parked(north(HOME, 1000)))).toMatchObject({ kind: 'home' });
		});

		it.each<[string, () => void]>([
			['Škoda says it isn’t plugged in', () => (skoda.plugged = false)],
			['the Zappi says it isn’t plugged in', () => (zappi.liveAnswer = { watts: 300, car: 'unplugged' })],
			['the Zappi isn’t reporting', () => (zappi.liveAnswer = new Error('myenergi answered 503'))]
		])('doesn’t learn home when %s', async (_, change) => {
			skoda.position = parked(HOME);
			skoda.plugged = true;
			zappi.liveAnswer = { watts: 7000, car: 'charging' };
			change();
			expect(await energy({ skoda }).place()).toMatchObject({ kind: 'away' });
		});

		it('doesn’t learn home from the sample Zappi, or without a parked position', async () => {
			skoda.plugged = true;
			skoda.position = parked(HOME);
			expect(await energy({ skoda, zappi: null }).place()).toMatchObject({ kind: 'away' });

			const load = energy({ skoda });
			await parkAt(load, parked(AWAY));
			// Both say it's plugged in, so it's at home, but not where that is.
			for (const position of [null, { kind: 'moving' }] as const)
				expect(await chargeAt(load, position)).toEqual({ kind: 'home', seen: 'parked' });
			expect(await parkAt(load, parked(AWAY))).toMatchObject({ kind: 'away' });
		});

		it('doesn’t learn home from a Škoda reading older than the Zappi’s car', async () => {
			const load = energy({ skoda });
			Object.assign(skoda, { position: parked(AWAY), plugged: true });
			await next(load);
			// Something's plugged in to the Zappi 10 minutes later, before Škoda's next reading.
			zappi.liveAnswer = { watts: 7000, car: 'charging' };
			now += 10 * MINUTE;
			await load();
			await settle();
			await load();
			expect(await parkAt(load, parked(AWAY))).toMatchObject({ kind: 'away' });
		});

		it('ignores a charge over 2 km from the weather’s location, when that’s set', async () => {
			const load = energy({ skoda, near: north(HOME, 700) });
			// A visitor's car is on the Zappi.
			expect(await chargeAt(load, parked(AWAY))).toMatchObject({ kind: 'away', seen: 'parked' });
			expect(await parkAt(load, parked(AWAY))).toMatchObject({ kind: 'away' });
			await chargeAt(load, parked(HOME));
			expect(await parkAt(load, parked(HOME))).toMatchObject({ kind: 'home' });
			// It doesn't replace the home that was learned, either.
			await chargeAt(load, parked(AWAY));
			expect(await parkAt(load, parked(HOME))).toMatchObject({ kind: 'home' });
		});

		it('is on the move from the last place, or from home', async () => {
			const load = energy({ skoda });
			expect(await parkAt(load, { kind: 'moving' })).toEqual({ kind: 'unknown', moving: true });
			await parkAt(load, parked(AWAY));
			expect(await parkAt(load, { kind: 'moving' })).toMatchObject({
				kind: 'away',
				seen: 'moving',
				address: null,
				map: { kind: 'images' }
			});
			await chargeAt(load, parked(HOME));
			expect(await parkAt(load, { kind: 'moving' })).toEqual({ kind: 'home', seen: 'moving' });
		});

		it('keeps the last place as last seen when Škoda leaves it out, over a restart too, with the rest of the page', async () => {
			expect(await energy({ skoda }).place()).toEqual({ kind: 'unknown', moving: false });
			const load = energy({ skoda });
			await parkAt(load, parked(AWAY));
			const lastSeen = { kind: 'away', seen: 'last-seen', address: 'Orchard Way, Sampleton' };
			expect(await parkAt(load, null)).toMatchObject(lastSeen);
			expect((await load()).car).toMatchObject({ reading: { charging: { percent: 53, miles: 128 } } });
			skoda.answer = new Error('Škoda answered 503');
			expect(await energy({ skoda }).place()).toMatchObject(lastSeen);
		});

		// AB#225. Škoda's last answer is at `now`, and every one after it fails.
		describe('when Škoda stops answering', () => {
			const silentSince = async (load: ReturnType<typeof energy>) =>
				((await load()).car as { silentSince: string | null }).silentSince;
			/** Goes on until just before the page says Škoda isn't answering, then until it does, reading each minute. */
			async function stopAnswering(load: ReturnType<typeof energy>) {
				skoda.answer = new Error('Škoda answered 503');
				const started = now;
				let before = await load.place();
				while ((await silentSince(load)) === null) {
					before = await load.place();
					now += MINUTE;
					await load();
					await settle();
				}
				expect(now - started).toBeGreaterThanOrEqual(60 * MINUTE);
				expect(now - started).toBeLessThanOrEqual(60 * MINUTE + RANGE_MS + MINUTE);
				return { before, after: await load.place() };
			}
			/** Its next answer. */
			async function answerAgain(load: ReturnType<typeof energy>) {
				skoda.answer = { percent: 53, miles: 128, at: '2026-10-28T08:03:44.000Z' };
				return next(load);
			}

			it('is last seen where it was parked after an hour, and parked again with the next answer', async () => {
				const load = energy({ skoda });
				await parkAt(load, parked(AWAY));
				const { before, after } = await stopAnswering(load);
				const place = { kind: 'away', address: 'Orchard Way, Sampleton', map: { kind: 'images' } };
				expect(before).toMatchObject({ ...place, seen: 'parked' });
				expect(after).toMatchObject({ ...place, seen: 'last-seen' });
				expect(await answerAgain(load)).toMatchObject({ ...place, seen: 'parked' });
			});

			it('is last seen where it was last parked, once it was on the move', async () => {
				const load = energy({ skoda });
				await parkAt(load, parked(AWAY));
				await parkAt(load, { kind: 'moving' });
				const { before, after } = await stopAnswering(load);
				expect(before).toMatchObject({ kind: 'away', seen: 'moving' });
				expect(after).toMatchObject({ kind: 'away', seen: 'last-seen', address: 'Orchard Way, Sampleton' });
				expect(await answerAgain(load)).toMatchObject({ kind: 'away', seen: 'moving' });
			});

			it.each<[string, SkodaPosition]>([
				['parked there', parked(HOME)],
				['plugged in, with its position left out', null]
			])('is last seen at home, once it was %s', async (_, position) => {
				const load = energy({ skoda });
				await parkAt(load, parked(AWAY));
				await chargeAt(load, position);
				const { before, after } = await stopAnswering(load);
				expect(before).toEqual({ kind: 'home', seen: 'parked' });
				expect(after).toEqual({ kind: 'home', seen: 'last-seen' });
				expect(await answerAgain(load)).toEqual({ kind: 'home', seen: 'parked' });
			});

			it('doesn’t count an old “plugged in” as being at home, or learn home from it', async () => {
				const load = energy({ skoda });
				// Plugged in somewhere else, with nothing on the Zappi.
				Object.assign(skoda, { position: parked(AWAY), plugged: true });
				await next(load);
				await stopAnswering(load);
				// Then a visitor's car is on the Zappi.
				zappi.liveAnswer = { watts: 7000, car: 'charging' };
				now += MINUTE;
				await load();
				await settle();
				expect(await load.place()).toMatchObject({ kind: 'away', seen: 'last-seen' });
				expect(JSON.parse(files.saved.get('car-place.json')!)).toMatchObject({ home: null });
			});
		});

		it('works out the place on the other pages too, learning home and deleting the old place’s images', async () => {
			const load = energy({ skoda });
			await parkAt(load, parked(AWAY));
			await mapImage(load, ((await load.place()) as { map: { key: string } }).map.key);
			expect(JSON.parse(files.saved.get('car-map.json')!).images).not.toEqual([]);

			// Only the Today view or Energy is open from here, so nothing asks for the place.
			Object.assign(skoda, { position: parked(HOME), plugged: true });
			zappi.liveAnswer = { watts: 7000, car: 'charging' };
			now += RANGE_MS;
			for (let i = 0; i < 2; i++) {
				await load();
				await settle();
			}
			expect(JSON.parse(files.saved.get('car-place.json')!)).toMatchObject({ home: HOME });
			expect(JSON.parse(files.saved.get('car-map.json')!)).toEqual({ images: [] });
		});

		it('asks Škoda no more often than before', async () => {
			const load = energy({ skoda });
			skoda.position = parked(AWAY);
			for (let minute = 0; minute < 60; minute++) {
				await Promise.all([load(), load.place()]);
				await settle();
				now += MINUTE;
			}
			expect(skoda.asked).toBe(4);
		});

		it('sends the place to the Car page only, and at home sends no position or address and asks for no map', async () => {
			const secrets = [String(HOME.latitude), String(HOME.longitude), 'Orchard', 'Sampleton', '/api/car/map'];
			const load = energy({ skoda });
			await parkAt(load, parked(HOME));
			for (const secret of secrets) expect(JSON.stringify(await load())).not.toContain(secret);
			const place = await load.place();
			for (const secret of secrets.slice(0, 2)) expect(JSON.stringify(place)).not.toContain(secret);
			const key = (place as { map: { key: string } }).map.key;

			const home = await chargeAt(load, parked(HOME));
			for (const secret of secrets) expect(JSON.stringify([home, await load()])).not.toContain(secret);
			expect(await load.mapImage(key, 0)).toBeNull();
			expect(osm).not.toHaveBeenCalled();
		});

		it('fetches the map only when the page asks for it, and keeps only the last place’s', async () => {
			const load = energy({ skoda });
			const mapKey = async () => ((await load.place()) as { map: { key: string } }).map.key;
			await parkAt(load, parked(AWAY));
			await load();
			expect(osm).not.toHaveBeenCalled();
			expect(await mapImage(load, await mapKey())).toMatchObject({ type: 'image/png' });
			const first = files.saved.get('car-map.json')!;
			expect(JSON.parse(first).images.length).toBeGreaterThan(5);

			// Parked somewhere else, with only the Today view open.
			await parkAt(load, parked(north(AWAY, 5000), 'Mill Lane, Otherton'));
			expect(JSON.parse(files.saved.get('car-map.json')!)).toEqual({ images: [] });
			await mapImage(load, await mapKey());
			const kept = [...files.saved.values()].join(' ');
			expect(kept).toContain('Mill Lane');
			expect(kept).not.toContain('Orchard');
			expect(JSON.parse(files.saved.get('car-place.json')!)).toEqual({
				last: { ...north(AWAY, 5000), address: 'Mill Lane, Otherton' },
				home: null
			});

			await chargeAt(load, parked(HOME));
			expect(JSON.parse(files.saved.get('car-map.json')!)).toEqual({ images: [] });
		});

		it('never logs the position, address or an image’s address', async () => {
			const load = energy({ skoda });
			await parkAt(load, parked(AWAY));
			osm.mockImplementation(async (url: string) => {
				throw new TypeError('fetch failed', { cause: new Error(`connect ${url}`) });
			});
			const { map } = (await load.place()) as { map: { key: string } };
			expect(await mapImage(load, map.key)).toBeNull();
			expect(await load.place()).toMatchObject({ address: 'Orchard Way, Sampleton', map: null });
			vi.spyOn(files, 'write').mockRejectedValue(new Error('disk full'));
			await parkAt(load, parked(HOME, 'Mill Lane, Otherton'));
			now += MAP_KEEP_MS;
			const logged = vi.mocked(console.error).mock.calls.flat().map(String).join(' ');
			expect(logged).toContain('map');
			expect(logged).toContain('disk full');
			for (const secret of ['50.', '3.4', 'Orchard', 'Mill', '/16/', '.png']) expect(logged).not.toContain(secret);
		});

		it('is the sample’s with no real car, and nothing when the car isn’t set up', async () => {
			const sample = energy({ octopus: null, zappi: null });
			expect(await sample.place()).toEqual({
				kind: 'away',
				seen: 'parked',
				address: 'Orchard Way, Sampleton',
				map: { kind: 'drawn' }
			});
			expect(await sample.mapImage('', 0)).toBeNull();
			expect(osm).not.toHaveBeenCalled();
			expect(await energy().place()).toBeNull();
		});
	});

	// AB#220.
	describe('pre-heating the car', () => {
		type Shown = Extract<CarPage, { kind: 'car' }>;
		beforeEach(() => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
			vi.spyOn(console, 'info').mockImplementation(() => {});
		});
		afterEach(() => {
			vi.useRealTimers();
		});
		/** The clock and the Hub's timers, moved on together. */
		const wait = async (ms: number) => {
			now += ms;
			await vi.advanceTimersByTimeAsync(ms);
		};

		it('reads the car every 30 seconds after a command until it reports it, then every 15 minutes', async () => {
			const skoda = fakeSkoda();
			const load = energy({ skoda });
			await load();
			expect(await load.climate('start')).toMatchObject({ kind: 'asked', ask: { kind: 'asking', command: 'start' } });
			expect(skoda.sent).toEqual(['start']);
			expect(((await load()).car as Shown).climateAsk).toMatchObject({ kind: 'asking' });
			await wait(30_000);
			await wait(30_000);
			expect(skoda.asked).toBe(3);
			skoda.climate = 'heating';
			await wait(30_000);
			expect(skoda.asked).toBe(4);
			const car = (await load()).car as Shown;
			expect(car.climateAsk).toBeNull();
			expect(car.reading.climate.state).toBe('heating');
			await wait(30_000);
			expect(skoda.asked).toBe(4);
			await wait(RANGE_MS - 30_000 - 1);
			await load();
			expect(skoda.asked).toBe(4);
			await wait(1);
			await load();
			expect(skoda.asked).toBe(5);
			expect(skoda.sent).toEqual(['start']);
		});

		it('says it didn’t start when the car hasn’t reported it in 5 minutes, and never sends it again itself', async () => {
			const skoda = fakeSkoda();
			const load = energy({ skoda });
			await load();
			await load.climate('start');
			for (let i = 0; i < 10; i++) await wait(30_000);
			expect(skoda.asked).toBe(11);
			expect(((await load()).car as Shown).climateAsk).toMatchObject({ kind: 'failed', why: 'silent' });
			for (let i = 0; i < 8; i++) {
				await wait(RANGE_MS);
				await load();
			}
			expect(skoda.sent).toEqual(['start']);
			expect(skoda.asked).toBe(19);
		});

		it('refuses a start under 20% off the battery, and sends nothing', async () => {
			const skoda = fakeSkoda();
			skoda.answer = { percent: 19, miles: 40, at: null };
			const load = energy({ skoda });
			expect(await load.climate('start')).toEqual({ kind: 'not-allowed', why: 'low' });
			expect(await load.climate('stop')).toMatchObject({ kind: 'asked' });
			expect(skoda.sent).toEqual(['stop']);
			skoda.sent = [];
			const unknown = fakeSkoda();
			unknown.answer = new Error('Škoda answered 503');
			expect(await energy({ skoda: unknown }).climate('start')).toEqual({ kind: 'not-allowed', why: 'unknown' });
			expect(skoda.sent).toEqual([]);
			expect(unknown.sent).toEqual([]);
		});

		it('sends nothing with sample data, or without a Škoda key', async () => {
			const sample = energy({ octopus: null, zappi: null });
			expect(await sample.climate('start')).toBeNull();
			expect((await sample()).car).toMatchObject({ kind: 'car', sample: true, climateAsk: null });
			expect(await energy().climate('start')).toBeNull();
			expect(((await energy({ skoda: fakeSkoda() })()).car as Shown).sample).toBe(false);
		});

		it('never lets the key or VIN reach the screen or the log when it sends a command', async () => {
			const [vin, key] = ['TMBTESTVIN0000001', 'pretend-key-123'];
			const fetcher = vi.fn(async (asked: string, init?: RequestInit) => {
				if (asked.endsWith('/air-conditioning/start')) return new Response(null, { status: 202 });
				if (asked.endsWith('/air-conditioning/stop')) return new Response(`${vin} ${key}`, { status: 503 });
				if (init?.method) throw new Error(`Not a request the Hub sends: ${init.method} ${asked}`);
				return Response.json({
					vehicle: {
						vin,
						charging: { status: { state: 'CONNECT_CABLE', battery: { stateOfChargeInPercent: 53 } } },
						airConditioning: { state: 'OFF' }
					}
				});
			});
			vi.stubGlobal('fetch', fetcher);
			try {
				const load = energy({ skoda: new Skoda(vin, key) });
				await load();
				expect(await load.climate('start')).toMatchObject({ ask: { kind: 'asking' } });
				expect(await load.climate('stop')).toMatchObject({ ask: { kind: 'failed', why: 'unreachable' } });
				await wait(30_000);
				const result = await load();
				const logged = [console.error, console.info]
					.flatMap((log) => vi.mocked(log).mock.calls.flat())
					.map(String)
					.join(' ');
				expect(logged).toContain('Škoda climate stop failed: Škoda answered 503');
				for (const place of [JSON.stringify(result), logged])
					for (const secret of [vin, key]) expect(place).not.toContain(secret);
				const posts = fetcher.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url);
				expect(posts.map((url) => url.split('/').slice(-2).join('/'))).toEqual([
					'air-conditioning/start',
					'air-conditioning/stop'
				]);
			} finally {
				vi.unstubAllGlobals();
			}
		});
	});

	it('still shows Octopus when the Zappi breaks', async () => {
		const result = await createEnergy({
			octopus,
			zappi,
			skoda: null,
			picture: createCarPicture({ files, clock }),
			openStore: () => {
				throw new Error('database is locked');
			},
			files,
			clock
		})();
		expect(result.status.kind).toBe('live');
		expect(result.usageStatus).toEqual({ kind: 'stale', updatedAt: null });
	});

	// AB#223: the mileage against the lease. A made-up lease: 4 years from 1 March 2026 at 15,000 miles a year.
	describe('the car’s mileage against its lease', () => {
		const lease = {
			lease: { start: '2026-03-01', years: 4, milesPerYear: 15_000 },
			known: [{ day: '2026-09-28', miles: 5000 }]
		};
		const at = '2026-10-28T07:52:00.000Z';
		const car = (miles: number | null) => ({
			async read() {
				return { reading: { ...unknownCar, mileage: { at, miles } }, pictureUrl: null, position: null };
			},
			key: { expiresAt: '2027-06-28T10:29:00.000Z', refused: false } as KeyState,
			// AB#220: never sent anything here.
			startClimate: () => Promise.reject(new Error('Not sent in these tests')),
			stopClimate: () => Promise.reject(new Error('Not sent in these tests'))
		});
		const page = async (sources: Parameters<typeof createEnergy>[0]) => {
			const result = await createEnergy(sources)();
			return result.car.kind === 'car' ? result.car : null;
		};
		const sources = (
			miles: number | null,
			withLease: typeof lease | null = lease
		): Parameters<typeof createEnergy>[0] => ({
			octopus: null,
			zappi: null,
			skoda: car(miles),
			picture: createCarPicture({ files, clock }),
			openStore: () => openUsageStore(':memory:'),
			files,
			clock,
			lease: withLease
		});

		it('works the pace and the heading out from the known readings and today’s', async () => {
			const result = await page(sources(7350));
			// 241 days in: 9,897 at an even pace. 2,350 miles in 30 days: 78 a day over 1,220 days to 1 March 2030.
			expect(result?.lease).toMatchObject({ allowance: 60_000, over: -2550, heading: { kind: 'projected' } });
			expect(result?.lease?.heading).toEqual({
				kind: 'projected',
				miles: Math.round((7350 + (2350 / 30) * 1220) / 100) * 100
			});
		});

		it('keeps the first reading of the day, and nothing else, in car-mileage.json', async () => {
			await page(sources(7350));
			expect(JSON.parse(files.saved.get('car-mileage.json')!)).toEqual({ '2026-10-28': 7350 });
		});

		it('is left out without the lease’s settings, or a reading', async () => {
			expect((await page(sources(7350, null)))?.lease).toBeNull();
			expect((await page(sources(null)))?.lease).toBeNull();
		});

		it('is left out after the lease’s end', async () => {
			now = Date.parse('2030-03-05T08:15:00Z');
			expect((await page(sources(59_000)))?.lease).toBeNull();
		});
	});
});
