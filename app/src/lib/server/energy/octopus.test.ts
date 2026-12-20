import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	Octopus,
	toBilling,
	toCharge,
	toReportedDays,
	toSlots,
	toTariff,
	UnsupportedTariff,
	type AgreementsResponse,
	type BillingResponse,
	type MeasurementsResponse,
	type VehicleResponse
} from './octopus.ts';

// Recorded from the GraphQL API, with made-up rates and the account removed.
const agreement = (productCode: string, values: number[], standing: number | null = 50.3): AgreementsResponse => ({
	account: {
		electricityAgreements: [
			{
				tariff: {
					displayName: productCode.startsWith('IOG') ? 'Intelligent Octopus Go 12M Fixed' : 'Octopus 12M Fixed',
					productCode,
					unitRates: values.map((value) => ({ value })),
					preVatStandingCharge: standing
				}
			}
		]
	}
});

describe('toTariff', () => {
	it('takes the lower of the two rates as Off-peak', () => {
		expect(toTariff(agreement('IOG-FIX-12M-26-10-01', [7.5, 27.4, 7.5, 27.4]))).toEqual({
			name: 'Intelligent Octopus Go 12M Fixed',
			rates: { offPeak: 7.5, peak: 27.4 },
			standingCharge: 50.3
		});
	});

	it('has no standing charge when Octopus doesn’t give one', () => {
		expect(toTariff(agreement('IOG-FIX-12M-26-10-01', [7.5, 27.4], null)).standingCharge).toBeNull();
	});

	it('turns down a tariff that isn’t Intelligent Octopus Go', () => {
		expect(() => toTariff(agreement('OE-FIX-12M-26-10-01', [24.5]))).toThrow(UnsupportedTariff);
	});

	it('won’t guess with other than two rates', () => {
		expect(() => toTariff(agreement('IOG-FIX-12M-26-10-01', [7.5, 20, 27.4]))).toThrow('Expected two rates, got 3');
	});

	it('needs a current agreement', () => {
		expect(() => toTariff({ account: { electricityAgreements: [] } })).toThrow('No current electricity agreement');
	});
});

describe('toCharge', () => {
	// The shape Octopus answered for the Household's car on 15 November 2026, with the IDs left out.
	const vehicle = (status: VehicleResponse['devices'][number]['status']): VehicleResponse => ({
		devices: [{ deviceType: 'ELECTRIC_VEHICLES', status }]
	});

	it("reads the car's charge and where charging stops, turning Octopus's strings into numbers", () => {
		expect(
			toCharge(
				vehicle({
					stateOfCharge: { value: '78.00', timestamp: '2026-11-15T23:01:54+00:00' },
					stateOfChargeLimit: { upperSocLimit: 80 }
				})
			)
		).toEqual({ percent: 78, at: '2026-11-15T23:01:54.000Z', limit: 80 });
	});

	it("has no limit when Octopus doesn't say one", () => {
		expect(toCharge(vehicle({ stateOfCharge: { value: 64, timestamp: '2026-11-15T20:00:00Z' } }))?.limit).toBeNull();
	});

	it("is null when there's no car, or Octopus hasn't heard its charge", () => {
		expect(toCharge({ devices: [{ deviceType: 'BATTERIES', status: null }] })).toBeNull();
		expect(toCharge(vehicle(null))).toBeNull();
		expect(toCharge(vehicle({ stateOfCharge: null }))).toBeNull();
		expect(toCharge(vehicle({ stateOfCharge: { value: null, timestamp: '2026-11-15T20:00:00Z' } }))).toBeNull();
		expect(toCharge(vehicle({ stateOfCharge: { value: '78.00', timestamp: null } }))).toBeNull();
	});
});

describe('toSlots', () => {
	it('puts planned and past slots together in time order, once each', () => {
		const past = {
			start: '2026-10-28T05:30:00+00:00',
			end: '2026-10-28T06:00:00+00:00'
		};
		const planned = {
			start: '2026-10-28T13:00:00+00:00',
			end: '2026-10-28T14:30:00+00:00'
		};
		expect(toSlots([planned, past], [past])).toEqual([
			{ from: '2026-10-28T05:30:00.000Z', to: '2026-10-28T06:00:00.000Z' },
			{ from: '2026-10-28T13:00:00.000Z', to: '2026-10-28T14:30:00.000Z' }
		]);
	});
});

describe('Octopus', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	/** Answers each request with the next of `answers`, and records what was asked. */
	function stubFetch(...answers: object[]) {
		const asked: { query: string; authorization?: string }[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: RequestInit) => {
				const headers = init.headers as Record<string, string>;
				asked.push({
					query: JSON.parse(init.body as string).query,
					authorization: headers.authorization
				});
				return new Response(JSON.stringify(answers.shift()));
			})
		);
		return asked;
	}
	const token = (value: string) => ({
		data: { obtainKrakenToken: { token: value } }
	});

	it('signs in once and reuses the token', async () => {
		const asked = stubFetch(
			token('t1'),
			{ data: agreement('IOG-FIX-12M-26-10-01', [7.5, 27.4]) },
			{ data: agreement('IOG-FIX-12M-26-10-01', [7.5, 27.4]) }
		);
		const octopus = new Octopus('A-TEST0000', 'sk_test');
		await octopus.tariff();
		await octopus.tariff();
		expect(asked.map((a) => a.authorization)).toEqual([undefined, 't1', 't1']);
	});

	it('signs in again when Octopus says the token has expired', async () => {
		const expired = {
			errors: [
				{
					message: 'Signature of the JWT has expired.',
					extensions: { errorCode: 'KT-CT-1124' }
				}
			]
		};
		const asked = stubFetch(token('t1'), expired, token('t2'), {
			data: agreement('IOG-FIX-12M-26-10-01', [7.5, 27.4])
		});
		await new Octopus('A-TEST0000', 'sk_test').tariff();
		expect(asked.map((a) => a.authorization)).toEqual([undefined, 't1', undefined, 't2']);
	});

	it('reports Octopus’s errors', async () => {
		stubFetch({
			errors: [{ message: 'Invalid data.', extensions: { errorCode: 'KT-CT-1139' } }]
		});
		await expect(new Octopus('A-TEST0000', 'sk_wrong').tariff()).rejects.toThrow('Octopus: Invalid data.');
	});

	it('asks for the car’s planned slots as well as past ones', async () => {
		const asked = stubFetch(
			token('t1'),
			{
				data: {
					devices: [{ id: 'car-1', deviceType: 'ELECTRIC_VEHICLES' }],
					completedDispatches: [
						{
							start: '2026-10-28T05:30:00+00:00',
							end: '2026-10-28T06:00:00+00:00'
						}
					]
				}
			},
			{
				data: {
					flexPlannedDispatches: [
						{
							start: '2026-10-28T13:00:00+00:00',
							end: '2026-10-28T14:30:00+00:00'
						}
					]
				}
			}
		);
		const slots = await new Octopus('A-TEST0000', 'sk_test').slots();
		expect(slots.map((s) => s.from)).toEqual(['2026-10-28T05:30:00.000Z', '2026-10-28T13:00:00.000Z']);
		expect(asked[2]!.query).toContain('flexPlannedDispatches');
	});

	it('has no planned slots without a car on the account', async () => {
		stubFetch(token('t1'), { data: { devices: [], completedDispatches: [] } });
		expect(await new Octopus('A-TEST0000', 'sk_test').slots()).toEqual([]);
	});

	it('asks for the costed daily readings of what was used, before VAT, from the period’s start', async () => {
		const asked = stubFetch(token('t1'), { data: { account: { properties: [{ measurements: { edges: [] } }] } } });
		const octopus = new Octopus('A-TEST0000', 'sk_test');
		expect(await octopus.days(new Date('2026-12-17T00:00:00Z'), new Date('2026-12-20T10:00:00Z'))).toEqual([]);
		expect(asked[1]!.query).toContain('readingFrequencyType: DAY_INTERVAL');
		expect(asked[1]!.query).toContain('readingDirection: CONSUMPTION');
		expect(asked[1]!.query).toContain('costExclTax');
	});

	it('asks for the billing period and the statements', async () => {
		const asked = stubFetch(token('t1'), {
			data: { account: { billingOptions: { currentBillingPeriodStartDate: '2026-12-17' }, bills: { edges: [] } } }
		});
		expect(await new Octopus('A-TEST0000', 'sk_test').billing()).toEqual({ start: '2026-12-17', lastBill: null });
		expect(asked[1]!.query).toContain('currentBillingPeriodStartDate');
		expect(asked[1]!.query).toMatch(/transactions\(first: \d+\)/);
		expect(asked[1]!.query).toContain('amountAsMinorUnits');
		expect(asked[1]!.query).toContain('isExport');
	});
});

describe('toBilling', () => {
	// The shape Octopus answered for the Household's account on 20 December 2026, with made-up amounts. Its charges were
	// all titled "Gas"; an electricity charge's title is taken to contain "Electricity" (AB#175).
	type Transaction = Record<string, unknown>;
	const charge = (title: string, pence: number, startDate: string, endDate: string, more: Transaction = {}) => ({
		__typename: 'Charge',
		title,
		isReversed: false,
		isExport: false,
		amounts: { grossDetails: { amountAsMinorUnits: pence } },
		consumption: { startDate, endDate },
		...more
	});
	const other = (__typename: string, title: string, pence: number) => ({
		__typename,
		title,
		isReversed: false,
		amounts: { grossDetails: { amountAsMinorUnits: pence } }
	});
	const statement = (fromDate: string, toDate: string, transactions: Transaction[] = []) => ({
		node: {
			billType: 'STATEMENT',
			fromDate,
			toDate,
			issuedDate: toDate,
			totalCharges: { grossTotal: 99999 },
			transactions: { edges: transactions.map((node) => ({ node })) }
		}
	});
	const billing = (start: string | null, edges: unknown[]) =>
		({ account: { billingOptions: { currentBillingPeriodStartDate: start }, bills: { edges } } }) as BillingResponse;

	it('takes the period’s start, and the latest statement’s electricity charges with VAT', () => {
		expect(
			toBilling(
				billing('2026-12-17', [
					statement('2026-09-13', '2026-10-29', [charge('Electricity', 9000, '2026-09-13', '2026-10-28')]),
					statement('2026-10-30', '2026-12-16', [
						charge('Electricity', 15000, '2026-10-30', '2026-12-15'),
						charge('ELECTRICITY standing charge', 240, '2026-10-30', '2026-12-15')
					])
				])
			)
		).toEqual({ start: '2026-12-17', lastBill: { from: '2026-10-30', to: '2026-12-16', gross: 15240 } });
	});

	it('leaves out gas, credits, payments, reversed charges and export charges', () => {
		const { lastBill } = toBilling(
			billing('2026-12-17', [
				statement('2026-10-30', '2026-12-16', [
					charge('Gas', 50000, '2026-10-26', '2026-12-15'),
					charge('Electricity', 15240, '2026-10-30', '2026-12-15'),
					charge('Electricity', 7000, '2026-10-30', '2026-12-15', { isReversed: true }),
					charge('Electricity export', 3000, '2026-10-30', '2026-12-15', { isExport: true }),
					other('Credit', 'Electricity referral reward', 5000),
					other('Payment', 'Direct debit', 20000)
				])
			])
		);
		expect(lastBill?.gross).toBe(15240);
	});

	it('has no last-bill figure when the latest statement has no electricity charge, even if an older one has', () => {
		expect(
			toBilling(
				billing('2026-12-17', [
					statement('2026-09-13', '2026-10-29', [charge('Electricity', 9000, '2026-09-13', '2026-10-28')]),
					statement('2026-10-30', '2026-12-16', [
						charge('Gas', 50000, '2026-10-26', '2026-12-15'),
						other('Payment', 'Direct debit', 20000)
					])
				])
			).lastBill
		).toEqual({ from: '2026-10-30', to: '2026-12-16', gross: null });
	});

	it('has no last-bill figure for a catch-up, electricity over more than the statement plus 7 days', () => {
		// 30 October to 16 December is 48 days, so up to 55 days of electricity counts.
		const lastBill = (startDate: string) =>
			toBilling(
				billing('2026-12-17', [
					statement('2026-10-30', '2026-12-16', [
						charge('Electricity', 9000, startDate, '2026-11-30'),
						charge('Electricity', 6240, '2026-12-01', '2026-12-16')
					])
				])
			).lastBill;
		// 23 October to 16 December is 55 days.
		expect(lastBill('2026-10-23')?.gross).toBe(15240);
		// From 22 October it's 56.
		expect(lastBill('2026-10-22')).toEqual({ from: '2026-10-30', to: '2026-12-16', gross: null });
	});

	it('has no last bill before the first statement, and leaves out other kinds of bill', () => {
		const invoice = { node: { billType: 'INVOICE', fromDate: '2026-12-01', toDate: '2026-12-01', issuedDate: null } };
		expect(toBilling(billing('2026-12-17', [invoice, { node: null }])).lastBill).toBeNull();
	});

	it('needs the period’s start', () => {
		expect(() => toBilling(billing(null, []))).toThrow('No billing period');
	});
});

describe('toReportedDays', () => {
	// One day's costed reading as Octopus answered on 20 December 2026: costs in pence before VAT, labelled GBP, and
	// numbers as strings. The kWh and costs here are made up.
	const reading = (startAt: string, stats: [type: string, label: string, kwh: string, pence: string][]) => ({
		node: {
			value: '0',
			startAt,
			endAt: startAt,
			metaData: {
				statistics: stats.map(([type, label, value, amount]) => ({
					type,
					label,
					value,
					costExclTax: { estimatedAmount: amount }
				}))
			}
		}
	});
	const day = (startAt: string) =>
		reading(startAt, [
			['CONSUMPTION_COST', 'Home Standard Rate', '6.5', '178.10'],
			['CONSUMPTION_COST', 'Home Low Rate', '2.0', '15.00'],
			['CONSUMPTION_COST', 'EV Low Rate', '20.0', '150.00'],
			['CONSUMPTION_COST', 'EV Standard Rate', '1.0', '27.40'],
			['STANDING_CHARGE_COST', 'STANDING_CHARGE_STANDARD_N', '0', '50.30']
		]);
	const measurements = (edges: unknown[]): MeasurementsResponse =>
		({ account: { properties: [{ measurements: { edges } }] } }) as MeasurementsResponse;

	it('splits each day into House and Car from Octopus’s Home and EV buckets', () => {
		expect(toReportedDays(measurements([day('2026-12-18T00:00:00+00:00')]))).toEqual([
			{ day: '2026-12-18', houseKwh: 8.5, houseCost: 193.1, carKwh: 21, carCost: 177.4, standing: 50.3 }
		]);
	});

	it('takes the UK day from the reading’s start, in summer too', () => {
		expect(toReportedDays(measurements([day('2026-07-01T00:00:00+01:00')]))[0]!.day).toBe('2026-07-01');
	});

	it('leaves out a reading Octopus hasn’t costed yet', () => {
		expect(toReportedDays(measurements([reading('2026-12-19T00:00:00+00:00', [])]))).toEqual([]);
	});
});
