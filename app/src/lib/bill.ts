// This bill: what the current billing period has cost so far, usage and the standing charge, with VAT, so it heads
// towards the figure on Octopus's bill (AB#174). Octopus's own daily costs for the days it has reported, and the
// Zappi's Half-hours for the days it hasn't yet.
import { rateAt, type HalfHourUse, type Rates, type Slot } from './energy.ts';
import { addDays, dayKey, type DayKey } from './time.ts';

/** Octopus's figures for this tariff are before VAT; the bill adds 5%. */
export const VAT = 0.05;

/** A day Octopus has reported, from its costed daily meter reading. Costs are in pence, before VAT. */
export interface ReportedDay {
	day: DayKey;
	houseKwh: number;
	houseCost: number;
	carKwh: number;
	carCost: number;
	/** The day's standing charge. */
	standing: number;
}

/**
 * A bill Octopus has issued: the days it covers, and its electricity charges' total in pence, VAT included (AB#175). The
 * total is null when the statement has no electricity charge, or when they're a catch-up over more than one period.
 */
export interface Statement {
	from: DayKey;
	to: DayKey;
	gross: number | null;
}

/** The account's current billing period, and its latest statement, if there's been one. */
export interface BillingPeriod {
	start: DayKey;
	lastBill: Statement | null;
}

/** The bill so far, in pence with VAT. House, Car and Standing charge always add up to the total. */
export interface Bill {
	start: DayKey;
	/** Which day of the period today is, from 1. */
	day: number;
	house: { kwh: number; cost: number };
	car: { kwh: number; cost: number };
	standing: { days: number; cost: number };
	total: number;
	/** Where the period is heading at its average so far, to the pound, or null without a statement to go by. */
	heading: { total: number; by: DayKey } | null;
	/** The latest statement's electricity total, or null without one. */
	lastBill: number | null;
}

export interface BillInput {
	period: BillingPeriod;
	/** What Octopus has reported, any days. Only the period's are counted. */
	reported: ReportedDay[];
	/** The Zappi's Half-hours from the period's start to now. Days Octopus has reported are left out. */
	use: HalfHourUse[];
	rates: Rates;
	slots: Slot[];
	/** The agreement's daily standing charge, in pence before VAT, for the days Octopus hasn't reported. */
	standingCharge: number;
	now: Date;
}

/** Whole days from one day to another. */
export function daysFrom(from: DayKey, to: DayKey): number {
	return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / (24 * 3600_000));
}

export function runningBill({ period, reported, use, rates, slots, standingCharge, now }: BillInput): Bill {
	const { start } = period;
	const today = dayKey(now);
	const day = Math.max(1, daysFrom(start, today) + 1);
	const octopus = new Map(reported.filter((r) => r.day >= start && r.day <= today).map((r) => [r.day, r]));

	let houseKwh = 0;
	let houseCost = 0;
	let carKwh = 0;
	let carCost = 0;
	let standing = 0;
	for (const r of octopus.values()) {
		houseKwh += r.houseKwh;
		houseCost += r.houseCost;
		carKwh += r.carKwh;
		carCost += r.carCost;
		standing += r.standing;
	}
	standing += (day - octopus.size) * standingCharge;
	for (const h of use) {
		const at = new Date(h.from);
		const key = dayKey(at);
		if (key < start || key > today || octopus.has(key)) continue;
		const rate = rateAt(at, rates, slots);
		houseKwh += h.house;
		houseCost += h.house * rate;
		carKwh += h.car;
		carCost += h.car * rate;
	}

	// Each row is rounded to the penny first, so the rows add up to the total shown.
	const withVat = (pence: number) => Math.round(pence * (1 + VAT));
	const house = { kwh: houseKwh, cost: withVat(houseCost) };
	const car = { kwh: carKwh, cost: withVat(carCost) };
	const standingRow = { days: day, cost: withVat(standing) };
	const total = house.cost + car.cost + standingRow.cost;

	const last = period.lastBill;
	const length = last ? daysFrom(last.from, last.to) + 1 : 0;
	const heading =
		last && length > 0 ? { total: Math.round(((total / day) * length) / 100) * 100, by: addDays(start, length) } : null;
	return { start, day, house, car, standing: standingRow, total, heading, lastBill: last?.gross ?? null };
}

const shortDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** For example "1 Dec". */
export function formatShortDate(key: DayKey): string {
	return shortDate.format(new Date(`${key}T12:00:00Z`));
}

/** The card's header: "Day 3 · from 1 Dec". Billing is flexible, so the period has no end to show. */
export function billHeader(bill: Bill): string {
	return `Day ${bill.day} · from ${formatShortDate(bill.start)}`;
}

/** For example "£161", or "£1,204". */
export function formatWholePounds(pence: number): string {
	return `£${Math.round(pence / 100).toLocaleString('en-GB')}`;
}

/** For example "£152.40". */
export function formatBillPounds(pence: number): string {
	return `£${(pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
