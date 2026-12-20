import { describe, expect, it } from 'vitest';
import { openUsageStore } from './usage-store.ts';

const half = (from: string, house: number, minutes = 30) => ({
	from: `2026-10-28T${from}:00.000Z`,
	house,
	car: 0,
	minutes
});

describe('openUsageStore', () => {
	it('gives back the Half-hours in a range, in time order', () => {
		const store = openUsageStore(':memory:');
		store.save([half('08:00', 0.4), half('07:30', 0.3), half('09:00', 0.5)]);
		expect(store.between(new Date('2026-10-28T07:30:00Z'), new Date('2026-10-28T09:00:00Z'))).toEqual([
			{ from: '2026-10-28T07:30:00.000Z', house: 0.3, car: 0 },
			{ from: '2026-10-28T08:00:00.000Z', house: 0.4, car: 0 }
		]);
		store.close();
	});

	it('replaces a Half-hour as it fills up, but never with less of it', () => {
		const store = openUsageStore(':memory:');
		store.save([half('08:00', 0.1, 10)]);
		store.save([half('08:00', 0.4, 30)]);
		store.save([half('08:00', 0.2, 12)]);
		expect(store.between(new Date('2026-10-28T08:00:00Z'), new Date('2026-10-28T08:30:00Z'))[0]!.house).toBe(0.4);
		store.close();
	});

	it('saves none of a batch that fails partway, and keeps saving afterwards', () => {
		const store = openUsageStore(':memory:');
		const broken = { ...half('08:30', 0.2), house: undefined as unknown as number };
		expect(() => store.save([half('08:00', 0.4), broken])).toThrow();
		store.save([half('09:00', 0.5)]);
		expect(store.between(new Date('2026-10-28T08:00:00Z'), new Date('2026-10-28T10:00:00Z'))).toEqual([
			{ from: '2026-10-28T09:00:00.000Z', house: 0.5, car: 0 }
		]);
		store.close();
	});

	it("keeps the car's charge readings once each, and forgets ones older than it's told", () => {
		const store = openUsageStore(':memory:');
		const at = (time: string) => `2026-10-28T${time}:00.000Z`;
		const keepFrom = new Date(at('00:00'));
		store.saveCharge({ at: '2026-10-20T08:00:00.000Z', percent: 30 }, new Date('2026-10-01T00:00:00Z'));
		store.saveCharge({ at: at('01:10'), percent: 55 }, keepFrom);
		store.saveCharge({ at: at('01:00'), percent: 52 }, keepFrom);
		store.saveCharge({ at: at('01:00'), percent: 99 }, keepFrom);
		expect(store.chargeBetween(new Date('2026-10-01T00:00:00Z'), new Date(at('23:00')))).toEqual([
			{ at: at('01:00'), percent: 52 },
			{ at: at('01:10'), percent: 55 }
		]);
		store.close();
	});

	it('keeps each day Octopus has reported, replacing it when Octopus reports it again', () => {
		const store = openUsageStore(':memory:');
		const day = (key: string, houseCost: number) => ({
			day: key,
			houseKwh: 8.5,
			houseCost,
			carKwh: 21,
			carCost: 177.4,
			standing: 50.3
		});
		store.saveDays([day('2026-12-18', 190), day('2026-12-17', 180), day('2026-12-16', 170)]);
		store.saveDays([day('2026-12-18', 193.1)]);
		expect(store.daysBetween('2026-12-17', '2026-12-20')).toEqual([day('2026-12-17', 180), day('2026-12-18', 193.1)]);
		store.close();
	});
});
