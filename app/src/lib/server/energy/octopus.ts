// The Household's Intelligent Octopus Go rates and Smart-charging slots, the car's charge, and the billing period with
// Octopus's costed daily readings, from Octopus's GraphQL API (ADR 0007).
import { daysFrom, type BillingPeriod, type ReportedDay, type Statement } from '#lib/bill.ts';
import type { Charge, Rates, Slot } from '#lib/energy.ts';
import { timedFetch } from '../timed-fetch.ts';

const GRAPHQL = 'https://api.octopus.energy/v1/graphql/';
// Octopus's tokens last an hour; ask for a new one a little before.
const TOKEN_MS = 55 * 60_000;

export interface Tariff {
	/** For example "Intelligent Octopus Go 12M Fixed". */
	name: string;
	rates: Rates;
	/**
	 * The daily standing charge in pence, before VAT, or null when Octopus doesn't give one. Optional, as a tariff kept
	 * on disk before AB#174 has none.
	 */
	standingCharge?: number | null;
}

/** The account's current tariff isn't one the Hub knows the times of. */
export class UnsupportedTariff extends Error {
	readonly tariff: string;

	constructor(tariff: string) {
		super(`Not Intelligent Octopus Go: ${tariff}`);
		this.tariff = tariff;
	}
}

export interface AgreementsResponse {
	account: {
		electricityAgreements: {
			tariff: {
				displayName: string;
				productCode: string;
				unitRates?: { value: number }[];
				preVatStandingCharge?: number | null;
			} | null;
		}[];
	} | null;
}

export interface DispatchesResponse {
	devices: { id: string; deviceType: string }[];
	completedDispatches: { start: string; end: string }[];
}

export interface PlannedResponse {
	flexPlannedDispatches: { start: string; end: string }[];
}

/** The car's status, as Octopus hears it from the car through Škoda's connection. */
export interface VehicleResponse {
	devices: {
		deviceType: string;
		status?: {
			stateOfCharge?: { value: string | number | null; timestamp: string | null } | null;
			stateOfChargeLimit?: { upperSocLimit: number | null } | null;
		} | null;
	}[];
}

/** The car's latest charge, or null when Octopus has no car or hasn't heard its charge. Octopus sends numbers as strings. */
export function toCharge(response: VehicleResponse): Charge | null {
	const status = response.devices.find((d) => d.deviceType === 'ELECTRIC_VEHICLES')?.status;
	const reading = status?.stateOfCharge;
	const percent = Number(reading?.value);
	if (!reading?.timestamp || reading.value === null || !Number.isFinite(percent)) return null;
	const limit = status?.stateOfChargeLimit?.upperSocLimit;
	return { percent, at: new Date(reading.timestamp).toISOString(), limit: typeof limit === 'number' ? limit : null };
}

/** Intelligent Octopus Go's products start `IOG-`, and the older Intelligent Octopus's `INTELLI-`. */
const INTELLIGENT = /^(IOG|INTELLI)-/;

export function toTariff(response: AgreementsResponse): Tariff {
	const tariff = response.account?.electricityAgreements.find((a) => a.tariff)?.tariff;
	if (!tariff) throw new Error('No current electricity agreement');
	if (!INTELLIGENT.test(tariff.productCode)) throw new UnsupportedTariff(tariff.displayName);
	// Octopus lists each rate more than once, without the times it applies.
	const values = [...new Set((tariff.unitRates ?? []).map((r) => r.value))].sort((a, b) => a - b);
	if (values.length !== 2) throw new Error(`Expected two rates, got ${values.length}`);
	return {
		name: tariff.displayName,
		rates: { offPeak: values[0]!, peak: values[1]! },
		standingCharge: typeof tariff.preVatStandingCharge === 'number' ? tariff.preVatStandingCharge : null
	};
}

export interface BillingResponse {
	account: {
		billingOptions: { currentBillingPeriodStartDate: string | null } | null;
		bills: {
			edges: {
				node: {
					billType: string | null;
					fromDate: string | null;
					toDate: string | null;
					transactions?: { edges: { node: Transaction | null }[] } | null;
				} | null;
			}[];
		} | null;
	};
}

/** One of a statement's Charges, Credits, Payments or Refunds. Only a Charge has isExport and consumption. */
export interface Transaction {
	__typename: string;
	title: string | null;
	isReversed: boolean | null;
	amounts: { grossDetails: { amountAsMinorUnits: number | null } | null } | null;
	isExport?: boolean | null;
	consumption?: { startDate: string | null; endDate: string | null } | null;
}

/** A first electricity bill can catch up on months; more than a period and a week of it isn't comparable. */
const CATCH_UP_DAYS = 7;

/**
 * The gross of a statement's electricity Charges, in pence with VAT: those titled "Electricity" (its gas ones are titled
 * "Gas"), not reversed and not export. Null when there are none, or when their usage covers more than the statement's
 * own days plus a week, a catch-up.
 */
function electricity(from: string, to: string, transactions: Transaction[]): number | null {
	const charges = transactions.filter(
		(t) => t.__typename === 'Charge' && !t.isReversed && !t.isExport && /electricity/i.test(t.title ?? '')
	);
	if (charges.length === 0) return null;
	const starts = charges.flatMap((c) => c.consumption?.startDate ?? []).sort();
	const ends = charges.flatMap((c) => c.consumption?.endDate ?? []).sort();
	const used = starts.length && ends.length ? daysFrom(starts[0]!, ends.at(-1)!) : 0;
	if (used > daysFrom(from, to) + CATCH_UP_DAYS) return null;
	return charges.reduce((sum, c) => sum + (c.amounts?.grossDetails?.amountAsMinorUnits ?? 0), 0);
}

/**
 * The current billing period's start, and the latest statement: the one covering the latest days, with its electricity
 * charges' total. Its dates are the billing cycle, whatever fuels it charges for.
 */
export function toBilling(response: BillingResponse): BillingPeriod {
	const start = response.account.billingOptions?.currentBillingPeriodStartDate;
	if (!start) throw new Error('No billing period');
	const statements: Statement[] = [];
	for (const { node } of response.account.bills?.edges ?? []) {
		if (node?.billType !== 'STATEMENT' || !node.fromDate || !node.toDate) continue;
		const transactions = (node.transactions?.edges ?? []).flatMap((e) => e.node ?? []);
		statements.push({
			from: node.fromDate,
			to: node.toDate,
			gross: electricity(node.fromDate, node.toDate, transactions)
		});
	}
	const lastBill = statements.sort((a, b) => b.to.localeCompare(a.to))[0] ?? null;
	return { start, lastBill };
}

export interface MeasurementsResponse {
	account: {
		properties: {
			measurements: {
				edges: {
					node: {
						startAt?: string;
						metaData: {
							statistics:
								| {
										type: string | null;
										label: string | null;
										value: string | null;
										costExclTax: { estimatedAmount: string } | null;
								  }[]
								| null;
						} | null;
					} | null;
				}[];
			} | null;
		}[];
	};
}

/**
 * Each day Octopus has costed: its Home buckets as House and its EV buckets as Car, kWh and pence, and the standing
 * charge. Octopus labels the costs GBP, but they're pence, and before VAT for this tariff.
 */
export function toReportedDays(response: MeasurementsResponse): ReportedDay[] {
	const days: ReportedDay[] = [];
	for (const property of response.account.properties) {
		for (const { node } of property.measurements?.edges ?? []) {
			const stats = node?.metaData?.statistics ?? [];
			if (!node?.startAt || !stats.some((s) => s.type === 'CONSUMPTION_COST')) continue;
			// Octopus starts each reading at UK midnight, written in UK time.
			const day: ReportedDay = {
				day: node.startAt.slice(0, 10),
				houseKwh: 0,
				houseCost: 0,
				carKwh: 0,
				carCost: 0,
				standing: 0
			};
			for (const s of stats) {
				const cost = Number(s.costExclTax?.estimatedAmount ?? 0);
				const kwh = Number(s.value ?? 0);
				if (s.type === 'STANDING_CHARGE_COST') day.standing += cost;
				else if (s.type !== 'CONSUMPTION_COST') continue;
				else if (s.label?.startsWith('EV ')) {
					day.carKwh += kwh;
					day.carCost += cost;
				} else {
					day.houseKwh += kwh;
					day.houseCost += cost;
				}
			}
			days.push(day);
		}
	}
	return days;
}

/** Planned and past slots together, in time order, without repeats. */
export function toSlots(
	planned: { start: string; end: string }[],
	completed: { start: string; end: string }[]
): Slot[] {
	const slots = new Map<string, Slot>();
	for (const d of [...completed, ...planned]) {
		const slot = {
			from: new Date(d.start).toISOString(),
			to: new Date(d.end).toISOString()
		};
		slots.set(slot.from, slot);
	}
	return [...slots.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** Signs in to Octopus with the account's API key, and asks it things. */
export class Octopus {
	readonly account: string;
	readonly #apiKey: string;
	#token: { value: string; until: number } | null = null;

	constructor(account: string, apiKey: string) {
		this.account = account;
		this.#apiKey = apiKey;
	}

	async tariff(): Promise<Tariff> {
		const data = await this.#query<AgreementsResponse>(
			`query ($account: String!) {
				account(accountNumber: $account) {
					electricityAgreements(active: true) {
						tariff {
							... on TariffType { displayName productCode }
							... on HalfHourlyTariff { unitRates { value } preVatStandingCharge }
						}
					}
				}
			}`,
			{ account: this.account }
		);
		return toTariff(data);
	}

	async slots(): Promise<Slot[]> {
		const data = await this.#query<DispatchesResponse>(
			`query ($account: String!) {
				devices(accountNumber: $account) { id deviceType }
				completedDispatches(accountNumber: $account) { start end }
			}`,
			{ account: this.account }
		);
		const car = data.devices.find((d) => d.deviceType === 'ELECTRIC_VEHICLES');
		const planned = car
			? await this.#query<PlannedResponse>(
					`query ($device: String!) { flexPlannedDispatches(deviceId: $device) { start end } }`,
					{ device: car.id }
				)
			: { flexPlannedDispatches: [] };
		return toSlots(planned.flexPlannedDispatches, data.completedDispatches);
	}

	/** The car's battery, from the same device list as the slots. */
	async charge(): Promise<Charge | null> {
		const data = await this.#query<VehicleResponse>(
			`query ($account: String!) {
				devices(accountNumber: $account) {
					deviceType
					... on SmartFlexVehicle {
						status {
							... on SmartFlexVehicleStatus {
								stateOfCharge { value timestamp }
								stateOfChargeLimit { upperSocLimit }
							}
						}
					}
				}
			}`,
			{ account: this.account }
		);
		return toCharge(data);
	}

	/** The current billing period's start, and the latest statements with their transactions. */
	async billing(): Promise<BillingPeriod> {
		const data = await this.#query<BillingResponse>(
			`query ($account: String!) {
				account(accountNumber: $account) {
					billingOptions { currentBillingPeriodStartDate }
					bills(first: 3, orderBy: FROM_DATE_DESC) {
						edges {
							node {
								billType
								fromDate
								toDate
								... on StatementType {
									transactions(first: 100) {
										edges {
											node {
												__typename
												title
												isReversed
												amounts { grossDetails { amountAsMinorUnits } }
												... on Charge { isExport consumption { startDate endDate } }
											}
										}
									}
								}
							}
						}
					}
				}
			}`,
			{ account: this.account }
		);
		return toBilling(data);
	}

	/**
	 * The days from `from` to `to` that Octopus has costed, a day or so behind. A billing period is a month or two, so
	 * 100 readings is plenty.
	 */
	async days(from: Date, to: Date): Promise<ReportedDay[]> {
		const data = await this.#query<MeasurementsResponse>(
			`query ($account: String!, $from: DateTime!, $to: DateTime!) {
				account(accountNumber: $account) {
					properties {
						measurements(
							startAt: $from
							endAt: $to
							first: 100
							timezone: "Europe/London"
							utilityFilters: [
								{ electricityFilters: { readingFrequencyType: DAY_INTERVAL, readingDirection: CONSUMPTION } }
							]
						) {
							edges {
								node {
									... on IntervalMeasurementType { startAt }
									metaData { statistics { type label value costExclTax { estimatedAmount } } }
								}
							}
						}
					}
				}
			}`,
			{ account: this.account, from: from.toISOString(), to: to.toISOString() }
		);
		return toReportedDays(data);
	}

	async #query<T>(query: string, variables: Record<string, string>, retried = false): Promise<T> {
		const token = await this.#signIn();
		try {
			return await post<T>(query, variables, token);
		} catch (e) {
			// A token Octopus has already expired: sign in again, once.
			if (retried || !(e instanceof GraphQLError) || !e.codes.includes('KT-CT-1124')) throw e;
			this.#token = null;
			return this.#query(query, variables, true);
		}
	}

	async #signIn(): Promise<string> {
		if (this.#token && Date.now() < this.#token.until) return this.#token.value;
		const data = await post<{ obtainKrakenToken: { token: string } }>(
			`mutation ($key: String!) { obtainKrakenToken(input: { APIKey: $key }) { token } }`,
			{ key: this.#apiKey }
		);
		this.#token = {
			value: data.obtainKrakenToken.token,
			until: Date.now() + TOKEN_MS
		};
		return this.#token.value;
	}
}

/** Octopus answered, with errors instead of data. */
export class GraphQLError extends Error {
	/** Octopus's own codes, such as KT-CT-1124 for an expired token. */
	readonly codes: string[];

	constructor(message: string, codes: string[]) {
		super(message);
		this.codes = codes;
	}
}

interface GraphQLResponse<T> {
	data?: T | null;
	errors?: { message: string; extensions?: { errorCode?: string } }[];
}

async function post<T>(query: string, variables: Record<string, string>, token?: string): Promise<T> {
	const response = await timedFetch(GRAPHQL, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			...(token ? { authorization: token } : {})
		},
		body: JSON.stringify({ query, variables })
	});
	if (!response.ok) throw new Error(`Octopus answered ${response.status}`);
	const body = (await response.json()) as GraphQLResponse<T>;
	if (body.errors?.length) {
		throw new GraphQLError(
			`Octopus: ${body.errors.map((e) => e.message).join('; ')}`,
			body.errors.flatMap((e) => (e.extensions?.errorCode ? [e.extensions.errorCode] : []))
		);
	}
	if (!body.data) throw new Error('Octopus sent no data');
	return body.data;
}

/**
 * What Octopus sent now, plus slots kept from before that are over and that it no longer lists. Planned slots it has
 * dropped are gone: Octopus has moved them.
 */
export function merge(kept: Slot[], fetched: Slot[], at: Date): Slot[] {
	const overlaps = (a: Slot) => fetched.some((b) => a.from < b.to && b.from < a.to);
	const past = kept.filter((s) => new Date(s.to) <= at && !overlaps(s));
	return [...past, ...fetched].sort((a, b) => a.from.localeCompare(b.from));
}
