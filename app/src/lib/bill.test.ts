import { describe, expect, it } from 'vitest';
import {
	billHeader,
	formatBillPounds,
	formatShortDate,
	formatWholePounds,
	runningBill,
	type BillInput,
	type ReportedDay
} from './bill.ts';
import { totals, type HalfHourUse } from './energy.ts';

// The sample rates, in pence per kWh before VAT, and a daily standing charge of 50p.
const rates = { peak: 27.4, offPeak: 7.5 };
const STANDING = 50;

/** A day Octopus has reported, with its costs in pence before VAT. */
const reported = (day: string, over: Partial<ReportedDay> = {}): ReportedDay => ({
	day,
	houseKwh: 10,
	houseCost: 200,
	carKwh: 20,
	carCost: 150,
	standing: STANDING,
	...over
});

/** One Half-hour of the Zappi's, in UK time on a day after the clocks went back, so UTC. */
const half = (day: string, time: string, house: number, car = 0): HalfHourUse => ({
	from: `${day}T${time}:00.000Z`,
	house,
	car
});

/** A bill period that started on 1 December, with no statement unless one's given. */
const input = (over: Partial<BillInput> = {}): BillInput => ({
	period: { start: '2026-12-01', lastBill: null },
	reported: [],
	use: [],
	rates,
	slots: [],
	standingCharge: STANDING,
	now: new Date('2026-12-03T10:00:00Z'),
	...over
});

describe('runningBill', () => {
	it('says which day of the period it is, from the period’s start', () => {
		const bill = runningBill(input());
		expect(bill.start).toBe('2026-12-01');
		expect(bill.day).toBe(3);
		expect(billHeader(bill)).toBe('Day 3 · from 1 Dec');
	});

	it('adds up the days Octopus has reported, at its own costs, plus 5% VAT', () => {
		const bill = runningBill(
			input({
				now: new Date('2026-12-02T23:00:00Z'),
				reported: [reported('2026-12-01'), reported('2026-12-02', { houseCost: 300, carCost: 50 })]
			})
		);
		expect(bill.house).toEqual({ kwh: 20, cost: 525 }); // (200 + 300) × 1.05
		expect(bill.car).toEqual({ kwh: 40, cost: 210 }); // (150 + 50) × 1.05
		expect(bill.standing).toEqual({ days: 2, cost: 105 }); // 2 × 50 × 1.05
		expect(bill.total).toBe(525 + 210 + 105);
	});

	it('prices the days Octopus hasn’t reported from the Zappi’s Half-hours, at their rates and slots', () => {
		const bill = runningBill(
			input({
				reported: [reported('2026-12-01')],
				use: [
					// Already reported by Octopus, so left out.
					half('2026-12-01', '12:00', 99, 99),
					// Peak.
					half('2026-12-02', '12:00', 1),
					// In a Smart-charging slot, so at the Off-peak rate.
					half('2026-12-02', '13:00', 0, 10),
					// The Off-peak window.
					half('2026-12-03', '02:00', 2, 4)
				],
				slots: [{ from: '2026-12-02T13:00:00.000Z', to: '2026-12-02T14:00:00.000Z' }]
			})
		);
		expect(bill.house.kwh).toBe(10 + 1 + 2);
		expect(bill.car.kwh).toBe(20 + 10 + 4);
		expect(bill.house.cost).toBe(Math.round((200 + 27.4 + 2 * 7.5) * 1.05));
		expect(bill.car.cost).toBe(Math.round((150 + 10 * 7.5 + 4 * 7.5) * 1.05));
		// Octopus's 50p for the 1st, and the agreement's 50p for the 2nd and today.
		expect(bill.standing).toEqual({ days: 3, cost: Math.round(150 * 1.05) });
	});

	it('takes each reported day’s own standing charge, and the agreement’s for the rest', () => {
		const bill = runningBill(input({ reported: [reported('2026-12-01', { standing: 40 })], standingCharge: 55 }));
		expect(bill.standing.cost).toBe(Math.round((40 + 55 + 55) * 1.05));
	});

	it('leaves out what Octopus reported before the period started', () => {
		const bill = runningBill(input({ reported: [reported('2026-11-30'), reported('2026-12-01')] }));
		expect(bill.house.kwh).toBe(10);
	});

	it('always has House, Car and Standing charge add up to the big number', () => {
		const bill = runningBill(
			input({
				reported: [reported('2026-12-01', { houseCost: 123.456, carCost: 78.9, standing: 49.87 })],
				use: [half('2026-12-02', '12:00', 0.333, 1.777), half('2026-12-03', '09:00', 0.21)]
			})
		);
		expect(bill.house.cost + bill.car.cost + bill.standing.cost).toBe(bill.total);
		for (const cost of [bill.house.cost, bill.car.cost, bill.standing.cost]) expect(Number.isInteger(cost)).toBe(true);
	});

	it('projects the bill so far over the last statement’s length, from the period’s start, to the pound', () => {
		// 30 days, 1 to 30 November.
		const lastBill = { from: '2026-11-01', to: '2026-11-30', gross: 15240 };
		const bill = runningBill(input({ period: { start: '2026-12-01', lastBill }, reported: [reported('2026-12-01')] }));
		// The average day so far, times 30 days, "by" the 1st plus 30 days.
		expect(bill.heading).toEqual({ total: Math.round(((bill.total / 3) * 30) / 100) * 100, by: '2026-12-31' });
		expect(bill.lastBill).toBe(15240);
	});

	it('still projects over the latest statement’s length when it has no last-bill figure', () => {
		const lastBill = { from: '2026-11-01', to: '2026-11-30', gross: null };
		const bill = runningBill(input({ period: { start: '2026-12-01', lastBill }, reported: [reported('2026-12-01')] }));
		expect(bill.heading).toEqual({ total: Math.round(((bill.total / 3) * 30) / 100) * 100, by: '2026-12-31' });
		expect(bill.lastBill).toBeNull();
	});

	it('shows neither the projection nor the last bill without a statement', () => {
		const bill = runningBill(input());
		expect(bill.heading).toBeNull();
		expect(bill.lastBill).toBeNull();
	});
});

describe('formatting', () => {
	it('formats the dates and pounds on the card', () => {
		expect(formatShortDate('2026-12-17')).toBe('17 Dec');
		expect(formatWholePounds(16049)).toBe('£160');
		expect(formatWholePounds(120400)).toBe('£1,204');
		expect(formatBillPounds(15240)).toBe('£152.40');
		expect(formatBillPounds(14189)).toBe('£141.89');
	});
});

describe('Today and Yesterday', () => {
	it('stay before VAT, at the rates as Octopus reports them', () => {
		const day = totals([half('2026-12-02', '12:00', 1, 2)], rates, []);
		expect(day.houseCost).toBe(27.4);
		expect(day.carCost).toBe(54.8);
	});
});
