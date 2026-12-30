import { describe, expect, it } from 'vitest';
import {
	carStateLine,
	chargingText,
	climateText,
	leaseText,
	mileageText,
	statusText,
	unknownCar,
	updatedText,
	type CarCharging,
	type CarStatus
} from './car.ts';
import type { LeaseMileage } from './lease.ts';

// Wednesday 28 October 2026, 08:15 in the UK.
const now = new Date('2026-10-28T08:15:00Z');
const at = '2026-10-28T07:52:00.000Z';

describe('updatedText', () => {
	it('says when a reading is from, with the day if it isn’t today', () => {
		expect(updatedText(at, now)).toBe('Updated 07:52');
		expect(updatedText('2026-10-27T21:05:00.000Z', now)).toBe('Updated 27 Oct, 21:05');
		expect(updatedText('2026-10-27T21:05:00.000Z', now, '12h')).toBe('Updated 27 Oct, 9:05 pm');
		expect(updatedText(null, now)).toBe('Time not known');
	});

	it('goes by the day in the UK', () => {
		// 00:30 on 1 July in the UK, still 30 June in UTC.
		expect(updatedText('2026-06-30T23:30:00Z', new Date('2026-07-01T08:00:00Z'))).toBe('Updated 00:30');
	});
});

describe('the charging', () => {
	const charging = (is: Partial<CarCharging>): CarCharging => ({ ...unknownCar.charging, at, ...is });
	const busy = charging({
		state: 'charging',
		kw: 7.2,
		limit: 80,
		milesAnHour: 18,
		fullAt: '2026-10-29T06:40:00.000Z'
	});
	const slot = { from: '2026-10-28T08:00:00Z', to: '2026-10-28T09:00:00Z' };

	it('says the power, when it’s full and the miles an hour', () => {
		expect(chargingText(busy, [], now)).toEqual({
			value: '7.2 kW',
			lines: ['Full to 80% by 06:40', 'About 18 miles an hour'],
			foot: 'Octopus plans the charging',
			cheap: false
		});
	});

	it('is in the cheap colours during a Smart-charging slot, and only while charging', () => {
		expect(chargingText(busy, [slot], now)).toMatchObject({ foot: 'In a Smart-charging slot', cheap: true });
		expect(chargingText(busy, [slot], new Date(slot.to)).cheap).toBe(false);
		expect(chargingText(charging({ state: 'plugged' }), [slot], now).cheap).toBe(false);
	});

	it('gives the day of a finish more than a day away', () => {
		const slow = { ...busy, fullAt: '2026-10-30T06:40:00.000Z' };
		expect(chargingText(slow, [], now).lines[0]).toBe('Full to 80% by 30 Oct, 06:40');
	});

	it('says which figure isn’t known, and still says the others', () => {
		expect(chargingText({ ...busy, kw: null }, [], now)).toMatchObject({
			value: 'Power not known',
			lines: ['Full to 80% by 06:40', 'About 18 miles an hour']
		});
		expect(chargingText({ ...busy, fullAt: null }, [], now).lines[0]).toBe('Finish time not known');
		expect(chargingText({ ...busy, limit: null }, [], now).lines[0]).toBe('Full by 06:40');
		expect(chargingText({ ...busy, milesAnHour: null }, [], now).lines[1]).toBe('Miles an hour not known');
	});

	it.each([
		['error', 'Charging problem', 'Charging problem at Home · updated 07:52'],
		['plugged', 'Plugged in', 'Plugged in at Home · updated 07:52'],
		// Even if the Zappi says the car is there: the two were read at different times.
		['unplugged', 'Not plugged in', 'Not plugged in · updated 07:52'],
		[null, 'Not known', 'Updated 07:52']
	] as const)('says %s as “%s”', (state, tile, line) => {
		expect(chargingText(charging({ state }), [], now)).toMatchObject({ value: tile, lines: [] });
		expect(carStateLine(charging({ state }), true, now)).toBe(line);
	});

	it('is at Home only when the Zappi says so', () => {
		expect(carStateLine(busy, true, now)).toBe('Charging at Home · updated 07:52');
		expect(carStateLine(busy, false, now)).toBe('Charging · updated 07:52');
	});
});

describe('climateText', () => {
	it('says the state, the target and the window heating', () => {
		expect(climateText({ at, state: 'ventilating', target: 21.5, windowHeating: true })).toEqual({
			value: 'Ventilating',
			lines: ['Set to 21.5°', 'Window heating on']
		});
	});

	it('says what isn’t known, once if it’s everything', () => {
		expect(climateText({ at, state: null, target: 18, windowHeating: null })).toEqual({
			value: 'Not known',
			lines: ['Set to 18°', 'Window heating not known']
		});
		expect(climateText(unknownCar.climate)).toEqual({ value: 'Not known', lines: [] });
	});
});

describe('mileageText', () => {
	it('is in whole miles', () => {
		expect(mileageText({ at, miles: 7288 })).toBe('7,288 miles');
		expect(mileageText({ at, miles: null })).toBe('Not known');
	});
});

describe('leaseText', () => {
	const lease: LeaseMileage = {
		allowance: 60_000,
		pace: 9900,
		over: -2550,
		end: '2030-03-01',
		heading: { kind: 'projected', miles: 46_400 }
	};

	it('says how far under pace, with the bar and the pace mark', () => {
		expect(leaseText(lease, 7350)).toEqual({
			barPercent: 12.25,
			pacePercent: 16.5,
			pace: '2,550 under pace',
			over: false,
			heading: ['Heading for 46,400 of 60,000', 'by Mar 2030']
		});
	});

	it('says how far over pace', () => {
		const text = leaseText({ ...lease, over: 700 }, 10_600);
		expect(text).toMatchObject({ pace: '700 over pace', over: true });
		expect(leaseText({ ...lease, over: 0 }, 9900)).toMatchObject({ pace: 'On pace', over: false });
	});

	it('says when it will start when it’s too early to say where it’s heading', () => {
		expect(leaseText({ ...lease, heading: { kind: 'from', day: '2026-11-11' } }, 7350).heading).toEqual([
			'Heading for: from 11 Nov'
		]);
	});

	it('keeps the bar within its track', () => {
		expect(leaseText(lease, 70_000).barPercent).toBe(100);
	});
});

describe('statusText', () => {
	const shut: CarStatus = {
		at,
		locked: true,
		doors: 'shut',
		windows: 'shut',
		boot: 'shut',
		bonnet: 'shut',
		lights: 'off'
	};
	const warnings = (status: CarStatus) =>
		statusText(status)
			.rows.filter((row) => row.warn)
			.map((row) => row.label);

	it('says it’s locked and everything’s shut, with no warnings', () => {
		const { lock, rows } = statusText(shut);
		expect(lock).toEqual({ value: 'Locked', warn: false });
		expect(rows.map((row) => `${row.label} ${row.value}`)).toEqual([
			'Doors Shut',
			'Windows Shut',
			'Boot Shut',
			'Bonnet Shut',
			'Lights Off'
		]);
		expect(warnings(shut)).toEqual([]);
	});

	it('warns when it’s unlocked, and for each thing open', () => {
		expect(statusText({ ...shut, locked: false }).lock).toEqual({ value: 'Unlocked', warn: true });
		expect(warnings({ ...shut, doors: 'open' })).toEqual(['Doors']);
		expect(warnings({ ...shut, windows: 'open' })).toEqual(['Windows']);
		expect(warnings({ ...shut, boot: 'open' })).toEqual(['Boot']);
		expect(warnings({ ...shut, bonnet: 'open' })).toEqual(['Bonnet']);
		expect(warnings({ ...shut, lights: 'on' })).toEqual([]);
	});

	it('says each is not known, without a warning', () => {
		const { lock, rows } = statusText(unknownCar.status);
		expect([lock, ...rows].every((row) => row.value === 'Not known' && !row.warn)).toBe(true);
	});
});
