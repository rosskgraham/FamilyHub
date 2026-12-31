import {
	CALENDAR_SOURCE,
	CAR_LEASE_MILES_PER_YEAR,
	CAR_LEASE_START,
	CAR_LEASE_YEARS,
	CAR_MILEAGE_READINGS,
	HOME_LATITUDE,
	HOME_LONGITUDE,
	OCTOPUS_ACCOUNT,
	OCTOPUS_API_KEY,
	SKODA_API_KEY,
	SKODA_VIN,
	ZAPPI_GLO_API_KEY,
	ZAPPI_GLO_SN
} from '$app/env/private';
import { runningBill, type Bill, type BillingPeriod } from '#lib/bill.ts';
import { isPluggedIn, unknownCar, type CarMileage, type CarPage, type ClimateCommand } from '#lib/car.ts';
import type { CarPlace } from '#lib/car-place.ts';
import { leaseMileage, type LeaseMileage } from '#lib/lease.ts';
import {
	carKeyAt,
	type CarKey,
	type CarRange,
	type Charge,
	type ChargeReading,
	type HalfHourUse,
	type Live,
	type OctopusStatus,
	type Slot,
	type UsageStatus
} from '#lib/energy.ts';
import { addDays, dayKey, ukTime } from '#lib/time.ts';
import { orElse } from '../fallback.ts';
import { now } from '../now.ts';
import { dataPath } from '../paths.ts';
import { readJson, writeJson } from '../store.ts';
import { createSync, type Kept, type Snapshot, type Sync } from '../sync.ts';
import { createCarMap, type CarMapImages } from './car-map.ts';
import { createCarPicture, type CarPicture } from './car-picture.ts';
import { createMileageLog, leaseFromSettings, onceByName, type LeaseConfig } from './car-lease.ts';
import { createCarPlaces, positionFrom, type Position, type WhereItIs, type ZappiPlug } from './car-place.ts';
import { createClimateControl, type ClimateAnswer, type ClimateControl } from './climate.ts';
import { Myenergi, toHalfHours, utcDays } from './myenergi.ts';
import { merge, Octopus, UnsupportedTariff, type Tariff } from './octopus.ts';
import {
	sampleBill,
	sampleCar,
	sampleCharge,
	samplePlace,
	sampleRange,
	sampleSlots,
	sampleTariff,
	sampleUsage
} from './sample.ts';
import { Skoda, toRange, type SkodaAnswer } from './skoda.ts';
import { openUsageStore, type UsageStore } from './usage-store.ts';

export interface EnergyResult {
	/** Null when Octopus has never answered, or the account isn't on Intelligent Octopus Go. */
	tariff: Tariff | null;
	/** Smart-charging slots from the start of yesterday on, past and planned. */
	slots: Slot[];
	status: OctopusStatus;
	/** Today's Half-hours so far, and all of yesterday's. */
	today: HalfHourUse[];
	yesterday: HalfHourUse[];
	/** Null when the Zappi hasn't reported for a while. */
	live: Live | null;
	usageStatus: UsageStatus;
	/** The car's battery, as Octopus last heard it, or null when it hasn't. */
	charge: Charge | null;
	/** The car's battery and range from Škoda, shown instead of `charge`, or null when it can't be read. */
	range: CarRange | null;
	/** Set when Škoda's key runs out soon, or has. */
	carKey: CarKey | null;
	/** The Car page, from the same reading as `range` (AB#219). */
	car: CarPage;
	/** Today's charge readings, kept while the car was plugged in, for the line over the usage chart. */
	chargeToday: ChargeReading[];
	/** This bill so far, or null before Octopus has given the billing period. */
	bill: Bill | null;
	/** Where This bill came from: made up, from Octopus, or kept since Octopus last answered at `updatedAt`. */
	billStatus: BillStatus;
	/** When each sync started failing, once it's been failing for an hour. */
	needsRoss: { octopus: string | null; zappi: string | null };
}

export type BillStatus = UsageStatus;

/** Where the energy comes from, so tests can stand in for Octopus, the Zappi, the disk and the clock. */
export interface EnergySources {
	/** The Household's Octopus account, or null for sample rates. */
	octopus: Pick<Octopus, 'tariff' | 'slots' | 'charge' | 'billing' | 'days'> | null;
	/** The Zappi, through myenergi, or null for sample usage. */
	zappi: Pick<Myenergi, 'live' | 'minutes'> | null;
	/** The car, through Škoda, or null for no range. */
	skoda: Pick<Skoda, 'read' | 'key' | 'startClimate' | 'stopClimate'> | null;
	/** Škoda's picture of the car, kept on disk. */
	picture: CarPicture;
	/** Where the usage is added up, opened the first time it's needed. */
	openStore: () => UsageStore;
	/** Files in the data folder. */
	files: { read: <T>(name: string) => Promise<T | null>; write: (name: string, value: unknown) => Promise<void> };
	/** Milliseconds since 1970. */
	clock: () => number;
	/** The car's lease, from the settings, or null (the default) for the Mileage tile as it was. */
	lease?: LeaseConfig | null;
	/** Roughly where home is, from the weather's settings, or null (the default) when they aren't set (AB#222). */
	near?: Position | null;
}

type Rates = Pick<EnergyResult, 'tariff' | 'slots' | 'status' | 'charge' | 'chargeToday' | 'bill' | 'billStatus'> & {
	needsRoss: string | null;
};
type Car = Pick<EnergyResult, 'range' | 'carKey'> & {
	/** What the Car page shows that comes from Škoda, or null without its key. */
	page: Pick<Extract<CarPage, { kind: 'car' }>, 'reading' | 'silentSince' | 'picture' | 'climateAsk' | 'lease'> | null;
};

/** The energy, and pre-heating the car (AB#220). */
export interface Energy {
	(): Promise<EnergyResult>;
	/** Starts or stops the car's climate, or null with no real car to send it to. Sample data never sends anything. */
	climate(command: ClimateCommand): Promise<ClimateAnswer | null>;
	/**
	 * Where the car is (AB#222), or null with no real car. Apart from the rest, which other pages are sent too: only the
	 * Car page may show it.
	 */
	place(): Promise<CarPlace | null>;
	/** Whether the images of the map in `place` are ready, fetching them if not, without waiting. */
	mapState: CarMapImages['state'];
	/** One of the images of the map in `place`, or null when there isn't one. */
	mapImage: CarMapImages['image'];
}
type Usage = Pick<EnergyResult, 'today' | 'yesterday' | 'live' | 'usageStatus'> & { needsRoss: string | null };

let energy: Energy | undefined;

/** Octopus's rates and slots, the Zappi's usage and the car's range, once they're set up. Otherwise samples. */
export function loadEnergy(): Promise<EnergyResult> {
	energy ??= createEnergy(fromSettings());
	return energy();
}

/** Starts or stops the car's climate, from the Car page (AB#220). Null with sample data, or no Škoda key. */
export function sendClimate(command: ClimateCommand): Promise<ClimateAnswer | null> {
	energy ??= createEnergy(fromSettings());
	return energy.climate(command);
}

/**
 * The Car page, and where the car is. `?car=charging`, `open` or `unknown` shows that state of the sample car, with
 * sample data only.
 */
export async function loadCarPage(preview: string | null): Promise<{ car: CarPage; place: CarPlace | null }> {
	if (CALENDAR_SOURCE === 'sample' && preview) return { car: sampleCar(now(), preview), place: samplePlace(preview) };
	energy ??= createEnergy(fromSettings());
	const [{ car }, place] = await Promise.all([energy(), energy.place()]);
	return { car, place };
}

/** Whether the images of the map on the Car page can be shown yet (AB#225), starting to fetch them if need be. */
export function loadCarMapState(key: string): ReturnType<CarMapImages['state']> {
	energy ??= createEnergy(fromSettings());
	return energy.mapState(key);
}

/** One of the images of the map on the Car page (AB#222), or null when there isn't one, as with sample data. */
export function loadCarMapImage(key: string, index: number): ReturnType<CarMapImages['image']> {
	energy ??= createEnergy(fromSettings());
	return energy.mapImage(key, index);
}

const files = { read: readJson, write: writeJson };
const clock = () => now().getTime();
const carPicture = createCarPicture({ files, clock });
const skodaIsSetUp = () => CALENDAR_SOURCE !== 'sample' && !!SKODA_API_KEY && !!SKODA_VIN;

/** Škoda's picture of the car, or null when there isn't one kept. */
export async function loadCarPicture(): ReturnType<CarPicture['current']> {
	return skodaIsSetUp() ? carPicture.current() : null;
}

/**
 * Octopus once OCTOPUS_ACCOUNT and OCTOPUS_API_KEY are set, and the Zappi once ZAPPI_GLO_SN and ZAPPI_GLO_API_KEY are.
 * The car's range comes from Škoda once SKODA_API_KEY and SKODA_VIN are. CALENDAR_SOURCE=sample forces samples for all.
 */
function fromSettings(): EnergySources {
	const sample = CALENDAR_SOURCE === 'sample';
	return {
		octopus: !sample && OCTOPUS_ACCOUNT && OCTOPUS_API_KEY ? new Octopus(OCTOPUS_ACCOUNT, OCTOPUS_API_KEY) : null,
		zappi: !sample && ZAPPI_GLO_SN && ZAPPI_GLO_API_KEY ? new Myenergi(ZAPPI_GLO_SN, ZAPPI_GLO_API_KEY) : null,
		skoda: skodaIsSetUp() ? new Skoda(SKODA_VIN!, SKODA_API_KEY!) : null,
		picture: carPicture,
		openStore: () => openUsageStore(dataPath(DATABASE)),
		files,
		clock,
		near: positionFrom(HOME_LATITUDE, HOME_LONGITUDE),
		lease: sample
			? null
			: leaseFromSettings(
					{
						CAR_LEASE_START,
						CAR_LEASE_YEARS,
						CAR_LEASE_MILES_PER_YEAR,
						CAR_MILEAGE_READINGS
					},
					// By name only: a setting's value isn't logged.
					onceByName((name) => console.error(`${name} isn’t in the form the Hub reads, so the lease is left out`))
				)
	};
}

const noRates: Rates = {
	tariff: null,
	slots: [],
	status: { kind: 'stale', updatedAt: null },
	charge: null,
	chargeToday: [],
	bill: null,
	billStatus: { kind: 'stale', updatedAt: null },
	needsRoss: null
};
const noCar: Car = {
	range: null,
	carKey: null,
	page: { reading: unknownCar, silentSince: null, picture: null, climateAsk: null, lease: null }
};
const noUsage: Usage = {
	today: [],
	yesterday: [],
	live: null,
	usageStatus: { kind: 'stale', updatedAt: null },
	needsRoss: null
};

/** The earlier of two runs of failures that need Ross. */
function earlier(a: string | null, b: string | null): string | null {
	return a && b ? (a < b ? a : b) : (a ?? b);
}

// The rates are fixed for the tariff's term, so once a day is enough to notice a renewal.
const TARIFF_MS = 24 * 3600_000;
// Octopus reschedules slots through the day, but only while the car is plugged in; unplugged, hourly is enough.
export const SLOTS_MS = 10 * 60_000;
export const SLOTS_UNPLUGGED_MS = 60 * 60_000;
// Slots are kept a week, so a day Octopus is late costing is still priced with its slots on This bill.
const SLOTS_KEEP_DAYS = 7;
// Octopus costs each day about a day after it ends, so every few hours is enough to pick a new one up.
export const DAYS_MS = 3 * 3600_000;

// Live demand changes by the second, but once a minute is plenty for the wall.
const LIVE_MS = 60_000;
// After this long without hearing from the Zappi, Live demand isn't shown rather than shown out of date.
export const LIVE_STALE_MS = 5 * 60_000;
export const HISTORY_MS = 15 * 60_000;
// 4 of the 50 requests an hour Škoda allows for the car.
export const RANGE_MS = 15 * 60_000;
// The charge line only covers today, so a week of readings is plenty.
const CHARGE_KEEP_MS = 7 * 24 * 3600_000;
// myenergi takes a little while to finish a day's history.
export const SETTLED_MS = 60 * 60_000;
const DATABASE = 'energy.db';

/**
 * Loads Octopus's rates and slots, the Zappi's usage, and the car's range, each in the background. Each falls back on
 * its own, so one failing leaves the others.
 */
export function createEnergy({
	octopus,
	zappi,
	skoda,
	picture,
	openStore,
	files,
	clock,
	lease = null,
	near = null
}: EnergySources): Energy {
	const places = createCarPlaces({ files, clock, near });
	const carMap = createCarMap({ files, clock });
	const mileageLog = createMileageLog({ files, clock });
	const at = () => new Date(clock());
	// The Zappi's last status, which also says how often to ask Octopus for slots and the car's charge.
	let lastLive: Snapshot<Live> | null = null;
	// Opened the first time either the Zappi's usage or the car's charge needs it.
	let store: UsageStore | undefined;
	const usageStore = () => (store ??= openStore());
	// Until the Zappi has said, assume the car might be plugged in.
	const carEveryMs = () => (lastLive?.value?.car === 'unplugged' ? SLOTS_UNPLUGGED_MS : SLOTS_MS);

	/** Today's charge readings, or none if the database can't be opened: the line is extra, and never costs the prices. */
	function chargeReadings(when: Date): ChargeReading[] {
		try {
			return usageStore().chargeBetween(ukTime(dayKey(when), '00:00'), when);
		} catch {
			return [];
		}
	}

	/** A file in the data folder, read and written in the shape the sync keeps. */
	function onDisk<T>(file: string) {
		return { load: () => files.read<Kept<T>>(file), save: (k: Kept<T>) => files.write(file, k) };
	}

	let octopusSyncs:
		| {
				tariff: Sync<Tariff>;
				slots: Sync<Slot[]>;
				charge: Sync<Charge | null>;
				billing: Sync<BillingPeriod>;
				days: Sync<true>;
		  }
		| undefined;

	/** The background syncs for the tariff and slots, both kept on disk so past slots still cost yesterday after a restart. */
	function startOctopus(client: NonNullable<EnergySources['octopus']>) {
		const tariff = createSync({
			name: 'Octopus tariff',
			source: 'Octopus',
			fetch: () => client.tariff(),
			everyMs: TARIFF_MS,
			clock,
			...onDisk<Tariff>('energy-tariff.json')
		});
		// Past slots Octopus no longer lists are kept, so a Half-hour is still costed at the Off-peak rate after its slot.
		let kept: Slot[] = [];
		const slotsFile = onDisk<Slot[]>('energy-slots.json');
		const slots = createSync({
			name: 'Octopus slots',
			source: 'Octopus',
			fetch: async () => {
				const since = ukTime(addDays(dayKey(at()), -SLOTS_KEEP_DAYS), '00:00');
				kept = merge(kept, await client.slots(), at()).filter((s) => new Date(s.to) > since);
				return kept;
			},
			everyMs: carEveryMs,
			clock,
			load: async () => {
				const k = await slotsFile.load();
				kept = k?.value ?? [];
				return k;
			},
			save: slotsFile.save
		});
		// A reading is kept only while the Zappi says the car's plugged in, so the line covers just those times.
		const charge = createSync({
			name: 'Octopus car charge',
			source: 'Octopus',
			fetch: async () => {
				const reading = await client.charge();
				const plugged = lastLive?.value != null && lastLive.value.car !== 'unplugged';
				if (reading && plugged) {
					try {
						usageStore().saveCharge({ at: reading.at, percent: reading.percent }, new Date(clock() - CHARGE_KEEP_MS));
					} catch (e) {
						// The reading still shows; only the line misses it.
						console.error('Could not keep the car’s charge for the line:', e);
					}
				}
				return reading;
			},
			everyMs: carEveryMs,
			clock
		});
		// The billing period and the latest statement, which change once a bill.
		const billing = createSync({
			name: 'Octopus billing',
			source: 'Octopus',
			fetch: () => client.billing(),
			everyMs: TARIFF_MS,
			clock,
			...onDisk<BillingPeriod>('energy-billing.json')
		});
		// The period's costed days, kept in the database; the file only says when Octopus last gave them.
		const days = createSync({
			name: 'Octopus costed days',
			source: 'Octopus',
			fetch: async () => {
				const period = (await billing.read()).value;
				if (!period) throw new Error('No billing period yet');
				usageStore().saveDays(await client.days(ukTime(period.start, '00:00'), at()));
				return true as const;
			},
			everyMs: DAYS_MS,
			clock,
			...onDisk<true>('energy-days.json')
		});
		return { tariff, slots, charge, billing, days };
	}

	/**
	 * This bill from the period's start: Octopus's costed days, and the Zappi's Half-hours for the days it hasn't costed
	 * yet, at the rates and the week of slots kept.
	 */
	function bill(when: Date, tariff: Tariff | null, slots: Slot[], period: BillingPeriod | null): Bill | null {
		if (!tariff || !period) return null;
		const today = dayKey(when);
		const reported = usageStore().daysBetween(period.start, today);
		// A tariff kept on disk from before This bill has no standing charge until it's next fetched.
		const standingCharge = tariff.standingCharge ?? reported.at(-1)?.standing;
		if (standingCharge == null) return null;
		const use = zappi ? usageStore().between(ukTime(period.start, '00:00'), when) : [];
		return runningBill({ period, reported, use, rates: tariff.rates, slots, standingCharge, now: when });
	}

	async function loadRates(when: Date): Promise<Rates> {
		if (!octopus)
			return {
				tariff: sampleTariff,
				slots: sampleSlots(when),
				status: { kind: 'sample' },
				...sampleCharge(when),
				bill: sampleBill(when),
				billStatus: { kind: 'sample' },
				needsRoss: null
			};
		octopusSyncs ??= startOctopus(octopus);
		const [tariff, slots, charge, billing, days] = await Promise.all([
			octopusSyncs.tariff.read(),
			octopusSyncs.slots.read(),
			octopusSyncs.charge.read(),
			octopusSyncs.billing.read(),
			octopusSyncs.days.read()
		]);
		// The charge is extra: when it can't be read, the rest of the Section carries on as before.
		const chargeToday = chargeReadings(when);
		const needsRoss = [billing.needsRoss, days.needsRoss].reduce(earlier, earlier(tariff.needsRoss, slots.needsRoss));
		if (tariff.error instanceof UnsupportedTariff) {
			const status: OctopusStatus = { kind: 'unsupported', tariff: tariff.error.tariff };
			const billStatus: BillStatus = { kind: 'stale', updatedAt: null };
			return { ...noRates, status, charge: charge.value, chargeToday, billStatus, needsRoss };
		}
		const since = ukTime(addDays(dayKey(when), -1), '00:00');
		const recent = (slots.value ?? []).filter((s) => new Date(s.to) > since);
		// The older of the two, so the Hub never claims to be fresher than it is.
		const updatedAt = [tariff.at, slots.at].filter((t) => t !== null).sort()[0] ?? null;
		const status: OctopusStatus =
			tariff.error || slots.error || !updatedAt ? { kind: 'stale', updatedAt } : { kind: 'live', updatedAt };
		// This bill is extra: when it can't be worked out, the rest of the Section carries on as before.
		let thisBill: Bill | null = null;
		try {
			thisBill = bill(when, tariff.value, slots.value ?? [], billing.value);
		} catch (e) {
			console.error('Could not work out This bill:', e);
		}
		const billAt = [billing.at, days.at].filter((t) => t !== null).sort()[0] ?? null;
		const billStatus: BillStatus =
			billing.error || days.error || !billAt || !thisBill
				? { kind: 'stale', updatedAt: billAt }
				: { kind: 'live', updatedAt: billAt };
		return {
			tariff: tariff.value,
			slots: recent,
			status,
			charge: charge.value,
			chargeToday,
			bill: thisBill,
			billStatus,
			needsRoss
		};
	}

	let zappiSyncs: { live: Sync<Live>; history: Sync<true>; store: UsageStore } | undefined;

	/** The background syncs for the Zappi's status and history, with the history added up into the usage store. */
	function startZappi(client: NonNullable<EnergySources['zappi']>) {
		const store = usageStore();
		// UTC days whose whole history is already in the store.
		const settled = new Set<string>();
		const live = createSync({
			name: 'Zappi status',
			source: 'Zappi',
			fetch: () => client.live(),
			everyMs: LIVE_MS,
			clock
		});
		const history = createSync({
			name: 'Zappi history',
			source: 'Zappi',
			fetch: async () => {
				const since = ukTime(addDays(dayKey(at()), -1), '00:00');
				for (const day of utcDays(since, at()).filter((d) => !settled.has(d))) {
					store.save(toHalfHours(await client.minutes(day)));
					if (clock() > Date.parse(`${day}T00:00:00Z`) + 24 * 3600_000 + SETTLED_MS) settled.add(day);
				}
				return true as const;
			},
			everyMs: HISTORY_MS,
			clock
		});
		return { live, history, store };
	}

	async function loadUsage(when: Date): Promise<Usage> {
		if (!zappi) return { ...sampleUsage(when), usageStatus: { kind: 'sample' }, needsRoss: null };
		zappiSyncs ??= startZappi(zappi);
		const [live, history] = await Promise.all([zappiSyncs.live.read(), zappiSyncs.history.read()]);
		lastLive = live;
		const midnight = ukTime(dayKey(when), '00:00');
		const since = ukTime(addDays(dayKey(when), -1), '00:00');
		const fresh = live.value !== null && live.at !== null && clock() - Date.parse(live.at) < LIVE_STALE_MS;
		return {
			today: zappiSyncs.store.between(midnight, when),
			yesterday: zappiSyncs.store.between(since, midnight),
			live: fresh ? live.value : null,
			usageStatus: fresh ? { kind: 'live', updatedAt: live.at! } : { kind: 'stale', updatedAt: live.at },
			needsRoss: earlier(live.needsRoss, history.needsRoss)
		};
	}

	let skodaCar: { sync: Sync<SkodaAnswer>; control: ClimateControl } | undefined;

	/** The mileage against the lease (AB#223): null without its settings, a reading, or once the lease has ended. */
	async function leaseNow(when: Date, mileage: CarMileage | null): Promise<LeaseMileage | null> {
		if (!lease || mileage?.miles == null) return null;
		const day = dayKey(mileage.at ? new Date(mileage.at) : when);
		const kept = await mileageLog.readings();
		// The ones set by hand first, so the Hub's own reading wins for the same day.
		return leaseMileage(lease.lease, [...lease.known, ...kept], { day, miles: mileage.miles }, dayKey(when));
	}

	/** The car's reading every 15 minutes, and its climate, which reads it more often after a command (AB#220). */
	function startCar(client: NonNullable<EnergySources['skoda']>) {
		let latest: SkodaAnswer | null = null;
		const sync = createSync({
			name: 'Škoda',
			fetch: async () => {
				latest = await client.read();
				await places.heard(latest.position, isPluggedIn(latest.reading.charging));
				control.observe(latest.reading);
				return latest;
			},
			everyMs: RANGE_MS,
			clock,
			logOnce: true
		});
		const control = createClimateControl({
			send: (command) => (command === 'start' ? client.startClimate() : client.stopClimate()),
			read: () => sync.refresh({ fresh: true }),
			latest: () => latest?.reading ?? null,
			clock
		});
		return { sync, control };
	}

	async function loadCar(when: Date): Promise<Car> {
		// The sample range goes only with a sample car: beside a real one it would look real.
		if (!skoda) return { range: octopus || zappi ? null : sampleRange(when), carKey: null, page: null };
		skodaCar ??= startCar(skoda);
		const { value, error, needsRoss } = await skodaCar.sync.read();
		// Never waited for: the page shows its drawing until there's a picture.
		void picture.fetch(value?.pictureUrl ?? null);
		const kept = await picture.current();
		const mileage = value?.reading.mileage ?? null;
		await mileageLog.record(mileage?.at ?? null, mileage?.miles ?? null);
		return {
			// The range is extra: when it can't be read, it's left out, and the battery is Octopus's.
			range: error === null && value ? toRange(value.reading) : null,
			carKey: carKeyAt(when, skoda.key.expiresAt, skoda.key.refused),
			// The Car page keeps the last reading, and says when each part is from.
			page: {
				reading: value?.reading ?? unknownCar,
				silentSince: needsRoss,
				picture: kept && `/api/car/picture?at=${encodeURIComponent(kept.at)}`,
				climateAsk: skodaCar.control.ask(),
				lease: await leaseNow(when, mileage)
			}
		};
	}

	/** The Car page, with what Octopus and the Zappi add to it. Their samples never go with a real car. */
	function carPage(when: Date, { page }: Car, rates: Rates, usage: Usage): CarPage {
		if (!page) return octopus || zappi ? { kind: 'not-set-up' } : sampleCar(when);
		return {
			kind: 'car',
			...page,
			atHome: zappi !== null && usage.live !== null && usage.live.car !== 'unplugged',
			slots: octopus ? rates.slots : [],
			sample: false
		};
	}

	/** A command for the car, checked against its latest reading, which is waited for if there's none yet. */
	async function climate(command: ClimateCommand): Promise<ClimateAnswer | null> {
		if (!skoda) return null;
		skodaCar ??= startCar(skoda);
		await skodaCar.sync.read();
		return skodaCar.control.command(command);
	}

	/** What the Zappi says now, if it's a real one that's reporting. */
	const zappiPlug = ({ live, usageStatus }: Usage): ZappiPlug =>
		zappi && live && usageStatus.kind === 'live'
			? { plugged: live.car !== 'unplugged', at: usageStatus.updatedAt }
			: null;

	/** Where the car is. Every page works it out, so home is learned and an old place's images go whichever is open. */
	async function whereItIs(usage: Usage, car: Car): Promise<WhereItIs> {
		// Old from when the page says "Škoda not answering since…".
		const silent = car.page !== null && car.page.silentSince !== null;
		const where = await places.where(zappiPlug(usage), silent);
		await carMap.place(where.kind === 'away' ? where.place : null);
		return where;
	}

	async function place(): Promise<CarPlace | null> {
		if (!skoda) return octopus || zappi ? null : samplePlace();
		const when = at();
		const [usage, car] = await Promise.all([
			orElse('Zappi', () => loadUsage(when), noUsage),
			orElse('Škoda', () => loadCar(when), noCar)
		]);
		const where = await whereItIs(usage, car);
		if (where.kind !== 'away') return where;
		// While it's being driven the page doesn't say the address, so it isn't sent.
		const address = where.seen === 'moving' ? null : where.place.address;
		return { kind: 'away', seen: where.seen, address, map: carMap.map() };
	}

	const load = async (): Promise<EnergyResult> => {
		const when = at();
		const [rates, usage, car] = await Promise.all([
			orElse('Octopus', () => loadRates(when), noRates),
			orElse('Zappi', () => loadUsage(when), noUsage),
			orElse('Škoda', () => loadCar(when), noCar)
		]);
		if (skoda) await whereItIs(usage, car);
		return {
			tariff: rates.tariff,
			slots: rates.slots,
			status: rates.status,
			charge: rates.charge,
			range: car.range,
			carKey: car.carKey,
			car: carPage(when, car, rates, usage),
			chargeToday: rates.chargeToday,
			bill: rates.bill,
			billStatus: rates.billStatus,
			today: usage.today,
			yesterday: usage.yesterday,
			live: usage.live,
			usageStatus: usage.usageStatus,
			needsRoss: { octopus: rates.needsRoss, zappi: usage.needsRoss }
		};
	};
	return Object.assign(load, { climate, place, mapState: carMap.state, mapImage: carMap.image });
}
