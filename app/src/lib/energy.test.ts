import { describe, expect, it } from 'vitest';
import {
	bandAt,
	cardProblem,
	carKeyAt,
	carLine,
	chargeLine,
	cheapNow,
	cheapTimes,
	formatKw,
	formatPence,
	formatPounds,
	halfHoursOf,
	rateAt,
	totals,
	type Slot
} from './energy.ts';

// 28 October 2026 is after the clocks went back, so UK time is UTC.
const at = (iso: string) => new Date(`2026-10-28T${iso}:00Z`);
const slot = (from: string, to: string): Slot => ({
	from: at(from).toISOString(),
	to: at(to).toISOString()
});
const afternoon = [slot('13:00', '14:30')];
const rates = { peak: 27.4, offPeak: 7.5 };

describe('bandAt', () => {
	it.each([
		['05:29', 'off-peak'],
		['05:30', 'peak'],
		['13:00', 'slot'],
		['14:29', 'slot'],
		['14:30', 'peak'],
		['23:29', 'peak'],
		['23:30', 'off-peak']
	])('at %s is %s', (time, band) => {
		expect(bandAt(at(time), afternoon)).toBe(band);
	});

	it('reads the Off-peak window in UK time, in summer time too', () => {
		// 23:30 BST is 22:30 UTC.
		expect(bandAt(new Date('2026-06-21T22:30:00Z'), [])).toBe('off-peak');
		expect(bandAt(new Date('2026-06-21T04:29:00Z'), [])).toBe('off-peak');
		expect(bandAt(new Date('2026-06-21T04:30:00Z'), [])).toBe('peak');
	});
});

describe('rateAt', () => {
	it('charges the Off-peak rate in a slot, and Peak otherwise', () => {
		expect(rateAt(at('13:30'), rates, afternoon)).toBe(7.5);
		expect(rateAt(at('15:00'), rates, afternoon)).toBe(27.4);
	});
});

describe('cheapTimes', () => {
	it('joins a slot that runs on from the Off-peak window', () => {
		const times = cheapTimes(at('00:00'), at('12:00'), [slot('05:30', '06:00')]);
		expect(times).toEqual([
			{
				from: '2026-10-27T23:30:00.000Z',
				to: '2026-10-28T06:00:00.000Z',
				slot: false
			}
		]);
	});

	it('keeps a slot on its own when it doesn’t touch the window', () => {
		const times = cheapTimes(at('08:15'), new Date('2026-10-29T12:00:00Z'), afternoon);
		expect(times).toEqual([
			{
				from: '2026-10-28T13:00:00.000Z',
				to: '2026-10-28T14:30:00.000Z',
				slot: true
			},
			{
				from: '2026-10-28T23:30:00.000Z',
				to: '2026-10-29T05:30:00.000Z',
				slot: false
			}
		]);
	});

	it('covers the night the clocks go back, an hour longer', () => {
		const [night] = cheapTimes(new Date('2026-10-25T00:00:00Z'), new Date('2026-10-25T01:00:00Z'), []);
		// 23:30 BST on the 24th to 05:30 GMT on the 25th: seven hours.
		expect(night).toEqual({
			from: '2026-10-24T22:30:00.000Z',
			to: '2026-10-25T05:30:00.000Z',
			slot: false
		});
	});
});

describe('cheapNow', () => {
	it('gives the next slot during Peak', () => {
		const { current, next, then } = cheapNow(at('08:15'), afternoon);
		expect(current).toBeNull();
		expect(next).toEqual({
			from: '2026-10-28T13:00:00.000Z',
			to: '2026-10-28T14:30:00.000Z',
			slot: true
		});
		expect(then.from).toBe('2026-10-28T23:30:00.000Z');
	});

	it('gives tonight’s window without a slot', () => {
		expect(cheapNow(at('08:15'), []).next.from).toBe('2026-10-28T23:30:00.000Z');
	});

	it('gives when the cheap time ends during it, and the one after', () => {
		const { current, next } = cheapNow(at('13:15'), afternoon);
		expect(current?.to).toBe('2026-10-28T14:30:00.000Z');
		expect(next.from).toBe('2026-10-28T23:30:00.000Z');
	});
});

describe('halfHoursOf', () => {
	it('has 48 Half-hours on a normal day, 50 when the clocks go back and 46 when they go forward', () => {
		expect(halfHoursOf('2026-10-28')).toHaveLength(48);
		expect(halfHoursOf('2026-10-25')).toHaveLength(50);
		expect(halfHoursOf('2026-03-29')).toHaveLength(46);
	});
});

describe('totals', () => {
	it('costs each Half-hour at its rate and says how much House use was off-peak', () => {
		const t = totals(
			[
				{ from: at('04:00').toISOString(), house: 0.2, car: 3.4 },
				{ from: at('13:00').toISOString(), house: 0.3, car: 0 },
				{ from: at('18:00').toISOString(), house: 0.5, car: 0 }
			],
			rates,
			afternoon
		);
		expect(t.house).toBeCloseTo(1);
		expect(t.car).toBeCloseTo(3.4);
		expect(t.houseCost).toBeCloseTo(0.5 * 7.5 + 0.5 * 27.4);
		expect(t.carCost).toBeCloseTo(3.4 * 7.5);
		expect(t.houseOffPeak).toBeCloseTo(0.5);
	});

	it('has nothing off-peak without House use', () => {
		expect(totals([], rates, []).houseOffPeak).toBe(0);
	});
});

describe('formatting', () => {
	it('formats prices, costs, and power', () => {
		expect(formatPence(19.6612)).toBe('19.7p');
		expect(formatPounds(112.4)).toBe('£1.12');
		expect(formatKw(812)).toBe('0.8 kW');
	});
});

describe('chargeLine', () => {
	const reading = (time: string, percent: number) => ({ at: at(time).toISOString(), percent });

	it('places readings across the day, from 0 at midnight', () => {
		expect(chargeLine([reading('00:00', 52), reading('00:30', 56)], '2026-10-28')).toEqual([
			[
				{ x: 0, percent: 52 },
				{ x: 1 / 48, percent: 56 }
			]
		]);
	});

	it('breaks the line where the car was unplugged for a while, and keeps a lone reading', () => {
		const runs = chargeLine([reading('01:00', 50), reading('01:10', 52), reading('18:00', 70)], '2026-10-28');
		expect(runs.map((r) => r.map((p) => p.percent))).toEqual([[50, 52], [70]]);
	});

	it('leaves out other days, sorts the readings, and keeps the charge within 0 to 100', () => {
		const runs = chargeLine(
			[reading('02:10', 104), { at: '2026-10-27T23:50:00Z', percent: 40 }, reading('02:00', 60)],
			'2026-10-28'
		);
		expect(runs.map((r) => r.map((p) => p.percent))).toEqual([[60, 100]]);
	});

	it('measures across the whole day when the clocks go back', () => {
		// 25 October 2026 is 25 hours long; 12:00 UTC is 13 hours in.
		const runs = chargeLine([{ at: '2026-10-25T12:00:00Z', percent: 50 }], '2026-10-25');
		expect(runs[0]?.[0]?.x).toBeCloseTo(13 / 25);
	});
});

describe('carLine', () => {
	const charge = { percent: 64.4, at: at('08:10').toISOString(), limit: 80 };

	it('gives the charge, and where charging stops while it charges', () => {
		expect(carLine('charging', charge, at('08:15'))).toBe('Charging · 64%, up to 80%');
		expect(carLine('plugged', charge, at('08:15'))).toBe('Plugged in · 64%');
	});

	it('says when an old reading is from, leaving out where it stops to keep to one line', () => {
		expect(carLine('plugged', charge, at('09:00'))).toBe('Plugged in · 64% at 08:10');
		expect(carLine('charging', charge, at('09:00'))).toBe('Charging · 64% at 08:10');
	});

	it("says just the car's state when it's unplugged, or there's no reading", () => {
		expect(carLine('unplugged', charge, at('08:15'))).toBe('Car not plugged in');
		expect(carLine('charging', null, at('08:15'))).toBe('Car charging');
		expect(carLine('plugged', null, at('08:15'))).toBe('Car plugged in, not charging');
	});

	it("doesn't say where it stops once it's there", () => {
		expect(carLine('charging', { ...charge, percent: 80 }, at('08:15'))).toBe('Charging · 80%');
	});

	describe('with Škoda’s reading (AB#221)', () => {
		const range = (percent: number, miles: number, time = '08:10') => ({ percent, miles, at: at(time).toISOString() });

		it.each([
			['plugged', range(80, 194), 'Plugged in · 80% · 194 mi'],
			['unplugged', range(53, 128), 'Not plugged in · 53% · 128 mi'],
			['charging', range(62, 150), 'Charging · 62% · 150 mi']
		] as const)('gives its battery and range instead of Octopus’s, %s', (car, reading, line) => {
			expect(carLine(car, charge, at('08:15'), '24h', reading)).toBe(line);
			expect(carLine(car, null, at('08:15'), '24h', reading)).toBe(line);
		});

		it('says when a reading over 30 minutes old is from, only while plugged in', () => {
			const old = range(80, 194, '06:40');
			expect(carLine('plugged', null, at('07:10'), '24h', old)).toBe('Plugged in · 80% · 194 mi');
			expect(carLine('plugged', null, at('07:11'), '24h', old)).toBe('Plugged in · 80% · 194 mi at 06:40');
			expect(carLine('charging', null, at('07:11'), '24h', old)).toBe('Charging · 80% · 194 mi at 06:40');
			expect(carLine('unplugged', null, at('23:00'), '24h', old)).toBe('Not plugged in · 80% · 194 mi');
		});

		it('says no time when Škoda didn’t give one', () => {
			expect(carLine('plugged', null, at('08:15'), '24h', { ...range(80, 194), at: null })).toBe(
				'Plugged in · 80% · 194 mi'
			);
		});
	});
});

// AB#221.
describe('Škoda’s key on the Energy card', () => {
	const expires = '2027-06-28T10:29:00Z';
	const time = (iso: string) => iso.slice(11, 16);
	const none = { octopus: null, zappi: null };

	it('is mentioned from 14 days before it runs out', () => {
		expect(carKeyAt(new Date('2027-06-14T10:28:00Z'), expires, false)).toBeNull();
		const ending = carKeyAt(new Date('2027-06-14T10:29:00Z'), expires, false);
		expect(cardProblem(none, ending, time)).toBe('Car key runs out 28 Jun');
	});

	it('has run out once Škoda refuses it, or its time has passed', () => {
		const now = new Date('2027-06-01T08:00:00Z');
		expect(cardProblem(none, carKeyAt(now, null, true), time)).toBe('Car key has run out');
		expect(cardProblem(none, carKeyAt(now, expires, true), time)).toBe('Car key has run out');
		expect(carKeyAt(new Date(expires), expires, false)).toEqual({ kind: 'ended' });
	});

	it('isn’t mentioned before Škoda has said when it runs out', () => {
		expect(carKeyAt(at('08:15'), null, false)).toBeNull();
		expect(cardProblem(none, null, time)).toBeNull();
	});

	it.each([
		[{ octopus: '2026-10-28T06:00:00Z', zappi: '2026-10-28T05:00:00Z' }, 'Energy not updating since 05:00'],
		[{ octopus: '2026-10-28T06:00:00Z', zappi: null }, 'Prices not updating since 06:00'],
		[{ octopus: null, zappi: '2026-10-28T05:00:00Z' }, 'Car charger quiet since 05:00']
	])('comes after a sync that isn’t updating: %j', (needsRoss, line) => {
		expect(cardProblem(needsRoss, { kind: 'ended' }, time)).toBe(line);
		expect(cardProblem(needsRoss, { kind: 'ending', at: expires }, time)).toBe(line);
	});
});
