import { describe, expect, it } from 'vitest';
import { sampleSun } from './theme.ts';
import type { Forecast } from './weather.ts';
import { withSun } from './weather.ts';

// 28 October 2026, home time is UTC. Sunrise 07:05, sunset 16:40 (the sample Sun).
const hour = (time: string) => ({
	at: `2026-10-28T${time}:00.000Z`,
	temperature: 10,
	icon: 'cloud' as const,
	rainChance: 0,
	sunset: false
});
const forecast: Forecast = {
	temperature: 11,
	summary: 'Cloudy',
	icon: 'cloud',
	high: 13,
	low: 8,
	rainChance: 0,
	hours: ['15:00', '16:00', '17:00', '18:00'].map(hour),
	days: []
};
const sun = () => sampleSun;

describe('withSun', () => {
	it('marks the first hour that starts after sunset', () => {
		const { hours } = withSun(forecast, 'x', new Date('2026-10-28T14:15:00Z'), sun);
		expect(hours.map((h) => h.sunset)).toEqual([false, false, true, false]);
	});

	it('shows the next sunset by day', () => {
		const weather = withSun(forecast, '2026-10-28T14:10:00.000Z', new Date('2026-10-28T14:15:00Z'), sun);
		expect(weather.sun).toEqual({ kind: 'sunset', at: '2026-10-28T16:40:00.000Z' });
		expect(weather.updatedAt).toBe('2026-10-28T14:10:00.000Z');
	});

	it('shows sunrise after dark, tomorrow’s once today’s has gone', () => {
		expect(withSun(forecast, 'x', new Date('2026-10-28T18:00:00Z'), sun).sun).toEqual({
			kind: 'sunrise',
			at: '2026-10-29T07:05:00.000Z'
		});
		expect(withSun(forecast, 'x', new Date('2026-10-28T05:00:00Z'), sun).sun).toEqual({
			kind: 'sunrise',
			at: '2026-10-28T07:05:00.000Z'
		});
	});
});
