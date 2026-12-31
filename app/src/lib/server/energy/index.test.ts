import type { BillingPeriod, ReportedDay } from '#lib/bill.ts';
import type { CarRange, Charge, Live, Slot } from '#lib/energy.ts';
import { unknownCar, type CarClimateState, type CarPage } from '#lib/car.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Minute } from './myenergi.ts';
import { UnsupportedTariff, type Tariff } from './octopus.ts';
import { RetryLater } from '../sync.ts';
import { sampleTariff } from './sample.ts';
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
		answer: { percent: 53, miles: 128, at: '2026-10-28T08:03:44.000Z' } as CarRange | Error,
		climate: 'off' as CarClimateState,
		key: { expiresAt: '2027-06-28T10:29:00.000Z', refused: false } as KeyState,
		asked: 0,
		sent: [] as string[],
		async read() {
			skoda.asked++;
			if (skoda.answer instanceof Error) throw skoda.answer;
			const charging = { ...unknownCar.charging, state: 'unplugged' as const, ...skoda.answer };
			const climate = { ...unknownCar.climate, state: skoda.climate };
			return { reading: { ...unknownCar, charging, climate }, pictureUrl: null };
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
		} = {}
	) {
		return createEnergy({
			octopus: sources.octopus === undefined ? octopus : sources.octopus,
			zappi: sources.zappi === undefined ? zappi : sources.zappi,
			skoda: sources.skoda ?? null,
			picture: createCarPicture({ files, clock }),
			openStore: () => sources.store ?? openUsageStore(':memory:'),
			files,
			clock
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
				return { reading: { ...unknownCar, mileage: { at, miles } }, pictureUrl: null };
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
