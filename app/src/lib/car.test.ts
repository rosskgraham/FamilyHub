import { describe, expect, it } from 'vitest';
import {
	carStateLine,
	chargingText,
	climateText,
	climateTile,
	heatBlocked,
	leaseText,
	mileageText,
	statusText,
	unknownCar,
	updatedText,
	type CarCharging,
	type CarClimate,
	type CarStatus,
	type ClimateAsk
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
		expect(climateText({ at, state: 'ventilating', target: 21.5, windowHeating: true, readyAt: null })).toEqual({
			value: 'Ventilating',
			lines: ['Set to 21.5°', 'Window heating on']
		});
	});

	it('says what isn’t known, once if it’s everything', () => {
		expect(climateText({ at, state: null, target: 18, windowHeating: null, readyAt: null })).toEqual({
			value: 'Not known',
			lines: ['Set to 18°', 'Window heating not known']
		});
		expect(climateText(unknownCar.climate)).toEqual({ value: 'Not known', lines: [] });
	});
});

// AB#220.
describe('heatBlocked', () => {
	const car = (state: CarCharging['state'], percent: number | null) => ({ ...unknownCar.charging, state, percent });

	it('lets it heat from 20% up off the battery, and at any level plugged in', () => {
		expect(heatBlocked(car('unplugged', 20))).toBeNull();
		expect(heatBlocked(car('unplugged', 100))).toBeNull();
		for (const state of ['plugged', 'charging', 'error'] as const) {
			expect(heatBlocked(car(state, 3))).toBeNull();
			expect(heatBlocked(car(state, null))).toBeNull();
		}
	});

	it('stops it under 20% off the battery, and when the plug or battery isn’t known', () => {
		expect(heatBlocked(car('unplugged', 19.9))).toBe('low');
		expect(heatBlocked(car('unplugged', 0))).toBe('low');
		expect(heatBlocked(car('unplugged', null))).toBe('unknown');
		expect(heatBlocked(car(null, 80))).toBe('unknown');
		expect(heatBlocked(unknownCar.charging)).toBe('unknown');
	});
});

// AB#220: board D of design/mockups/energy/car-page.html.
describe('climateTile', () => {
	const off: CarClimate = { at, state: 'off', target: 18, windowHeating: false, readyAt: null };
	const battery: CarCharging = { ...unknownCar.charging, state: 'unplugged', percent: 53 };
	const asking: ClimateAsk = { kind: 'asking', command: 'start', since: at };
	const failed = (why: Extract<ClimateAsk, { kind: 'failed' }>['why'], command: 'start' | 'stop' = 'start') =>
		({ kind: 'failed', command, why, at }) as ClimateAsk;
	const tile = (climate: Partial<CarClimate>, ask: ClimateAsk | null = null, charging = battery) =>
		climateTile({ ...off, ...climate }, charging, ask, now);

	it('is held to heat to 21° when it’s off', () => {
		expect(tile({})).toEqual({
			value: 'Off',
			lines: ['Window heating off'],
			button: { label: 'Hold to heat to 21°', command: 'start' },
			warm: false,
			updated: false
		});
	});

	it('says it’s asking the car, with no button, until the car reports it', () => {
		for (const command of ['start', 'stop'] as const)
			expect(tile({ state: command === 'start' ? 'off' : 'heating' }, { ...asking, command })).toEqual({
				value: 'Asking the car…',
				lines: ['This can take a minute'],
				button: null,
				warm: false,
				updated: false
			});
	});

	it('says what it’s heating to and when it’ll be ready, in the warm colours, with a Stop', () => {
		const ready = '2026-10-28T08:30:00.000Z';
		expect(tile({ state: 'heating', target: 21, readyAt: ready })).toEqual({
			value: 'Heating to 21°',
			lines: ['Ready about 08:30'],
			button: { label: 'Stop', command: 'stop' },
			warm: true,
			updated: false
		});
		const afternoon = { ...off, state: 'heating', target: 21, readyAt: '2026-10-28T13:30:00.000Z' } as const;
		expect(climateTile(afternoon, battery, null, now, '12h').lines).toEqual(['Ready about 1:30 pm']);
		expect(tile({ state: 'heating', target: 21, readyAt: null }).lines).toEqual(['Ready time not known']);
		expect(tile({ state: 'heating', target: 21, readyAt: '2026-10-28T08:10:00.000Z' }).lines).toEqual([
			'Should be ready by now'
		]);
	});

	it('says so when the car cools to 21° instead, on a warm day', () => {
		const cooling = tile({ state: 'cooling', target: 21, readyAt: '2026-10-28T08:30:00.000Z' });
		expect(cooling).toMatchObject({ value: 'Cooling to 21°', button: { command: 'stop' }, warm: false });
		expect(tile({ state: 'ventilating' })).toMatchObject({
			value: 'Ventilating',
			lines: [],
			button: { label: 'Stop' }
		});
	});

	it('says the battery’s too low with no button, under 20% off the battery', () => {
		expect(tile({}, null, { ...battery, percent: 19 })).toEqual({
			value: 'Off',
			lines: ['Battery under 20%, so plug it in to heat'],
			button: null,
			warm: false,
			updated: false
		});
		expect(tile({}, failed('silent'), { ...battery, percent: 19 })).toMatchObject({ button: null });
	});

	it('has no button when the plug, the battery or the climate isn’t known', () => {
		expect(tile({}, null, { ...battery, state: null })).toMatchObject({ value: 'Off', button: null, updated: true });
		expect(tile({}, null, { ...battery, percent: null })).toMatchObject({ button: null });
		expect(tile({ state: null })).toMatchObject({ value: 'Not known', button: null, updated: true });
	});

	it('says it didn’t start, and why, with a hold to try again', () => {
		expect(tile({}, failed('silent'))).toEqual({
			value: 'Didn’t start',
			lines: ['The car didn’t answer'],
			button: { label: 'Hold to try again', command: 'start' },
			warm: false,
			updated: false
		});
		expect(tile({}, failed('refused')).lines).toEqual(['Škoda said no']);
		expect(tile({}, failed('busy')).lines).toEqual(['Škoda is busy, so try later']);
		expect(tile({}, failed('unreachable')).lines).toEqual(['Škoda didn’t answer']);
	});

	it('says it didn’t stop, with Stop to tap again, and shows the car’s own state over an old failure', () => {
		expect(tile({ state: 'heating', target: 21 }, failed('unreachable', 'stop'))).toMatchObject({
			value: 'Didn’t stop',
			lines: ['Škoda didn’t answer'],
			button: { label: 'Stop', command: 'stop' },
			warm: false
		});
		// Started some other way, such as from MyŠkoda, after the Hub's didn't.
		expect(tile({ state: 'heating', target: 21 }, failed('silent'))).toMatchObject({ value: 'Heating to 21°' });
		// Stopped after all.
		expect(tile({}, failed('silent', 'stop'))).toMatchObject({ value: 'Off', button: { command: 'start' } });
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
	const unknown = unknownCar.status;

	it('says it’s locked, and in one line that everything’s shut', () => {
		expect(statusText(shut)).toEqual({
			lock: { text: 'Locked', warn: false },
			chips: [],
			line: 'Everything’s shut, lights off'
		});
	});

	it('lists only what’s open or on, and warns of what’s open or unlocked', () => {
		const all = { ...shut, locked: false, doors: 'open', windows: 'open', boot: 'open', bonnet: 'open' } as const;
		expect(statusText({ ...all, lights: 'on' })).toEqual({
			lock: { text: 'Unlocked', warn: true },
			chips: [
				{ text: 'Doors open', warn: true },
				{ text: 'Windows open', warn: true },
				{ text: 'Boot open', warn: true },
				{ text: 'Bonnet open', warn: true },
				{ text: 'Lights on', warn: false }
			],
			line: null
		});
		expect(statusText({ ...shut, windows: 'open' })).toMatchObject({
			chips: [{ text: 'Windows open', warn: true }],
			line: null
		});
	});

	it('lists what isn’t known, without a warning, never as shut', () => {
		expect(statusText({ ...unknown, lights: 'off' })).toEqual({
			lock: { text: 'Lock not known', warn: false },
			chips: ['Doors', 'Windows', 'Boot', 'Bonnet'].map((label) => ({ text: `${label} not known`, warn: false })),
			line: null
		});
		expect(statusText({ ...shut, lights: null }).chips).toEqual([{ text: 'Lights not known', warn: false }]);
	});

	it('says it once when none of the five are known', () => {
		expect(statusText(unknown)).toMatchObject({ chips: [], line: 'Doors and windows not known' });
	});
});
