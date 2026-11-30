import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchForecast, forecastParams, toWeather, type ForecastResponse } from './open-meteo.ts';

// 28 October 2026 is after the clocks went back, so home time is UTC. 08:xx now: the hours start at 08:00.
const hourTimes = Array.from({ length: 13 }, (_, i) => `2026-10-28T${String(8 + i).padStart(2, '0')}:00`);

const forecast = (code: number, isDay = 1, rain: (number | null)[] = [10, 40, 20]): ForecastResponse => ({
	current: { temperature_2m: 11.6, weather_code: code, is_day: isDay },
	hourly: {
		time: hourTimes,
		temperature_2m: hourTimes.map((_, i) => 10.5 + i),
		weather_code: hourTimes.map(() => code),
		precipitation_probability: hourTimes.map((_, i) => (i < rain.length ? rain[i]! : 5)),
		is_day: hourTimes.map((_, i) => (i < 9 ? 1 : 0))
	},
	daily: {
		time: ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03'],
		weather_code: [61, 2, 95, 81, 0, 3, 45],
		temperature_2m_max: [13.4, 14.5, 12, 11, 10, 11, 12],
		temperature_2m_min: [7.5, 7, 9, 6, 3, 5, 6],
		precipitation_probability_max: [70, null, 80, 60, 0, 20, 10]
	}
});

describe('toWeather', () => {
	it('rounds temperatures and takes the highest chance of rain in the next 3 hours', () => {
		expect(toWeather(forecast(61))).toMatchObject({
			temperature: 12,
			summary: 'Light rain',
			icon: 'rain',
			high: 13,
			low: 8,
			rainChance: 40
		});
	});

	it('leaves the header’s rain chance to the first 3 hours, not the 12 after', () => {
		expect(toWeather(forecast(61, 1, [10, 20, 30, 90, 90])).rainChance).toBe(30);
	});

	it('shows a moon on clear nights', () => {
		expect(toWeather(forecast(0, 1)).icon).toBe('sun');
		expect(toWeather(forecast(0, 0)).icon).toBe('moon');
	});

	it.each([
		[3, 'Cloudy', 'cloud'],
		[45, 'Fog', 'fog'],
		[73, 'Snow', 'snow'],
		[95, 'Thunderstorm', 'storm']
	])('describes WMO code %i as %s', (code, summary, icon) => {
		expect(toWeather(forecast(code))).toMatchObject({ summary, icon });
	});

	it('copes with unknown codes and missing rain chances', () => {
		const weather = toWeather(forecast(42, 1, [null, null, null]));
		expect(weather).toMatchObject({ summary: 'Unknown', icon: 'cloud', rainChance: 0 });
	});

	describe('the next 12 hours', () => {
		const { hours } = toWeather(forecast(0));

		it('start at the next full hour, in home time', () => {
			expect(hours).toHaveLength(12);
			expect(hours[0]!.at).toBe('2026-10-28T09:00:00.000Z');
			expect(hours[11]!.at).toBe('2026-10-28T20:00:00.000Z');
		});

		it('round temperatures', () => {
			expect(hours[0]!.temperature).toBe(12);
		});

		it('show the moon after dark and the sun by day', () => {
			expect(hours[7]!.icon).toBe('sun');
			expect(hours[8]!.icon).toBe('moon');
		});

		it('show a missing rain chance as 0%', () => {
			const missing = toWeather(forecast(0, 1, [null, null, null, null]));
			expect(missing.hours[0]!.rainChance).toBe(0);
			expect(missing.hours[3]!.rainChance).toBe(5);
		});
	});

	describe('the next 7 days', () => {
		const { days } = toWeather(forecast(0));

		it('start with today', () => {
			expect(days).toHaveLength(7);
			expect(days[0]).toEqual({
				day: '2026-10-28',
				icon: 'rain',
				summary: 'Light rain',
				high: 13,
				low: 8,
				rainChance: 70
			});
		});

		it('round, and show a missing rain chance as 0%', () => {
			expect(days[1]).toMatchObject({ high: 15, low: 7, rainChance: 0, summary: 'Partly cloudy', icon: 'partly' });
		});
	});
});

describe('the request to Open-Meteo', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('is one request, asking for no more than 11 variables, so it counts as about 1.1 calls', async () => {
		const fetched: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => {
			fetched.push(url);
			return new Response(JSON.stringify(forecast(61)));
		});
		await fetchForecast('51.5', '-0.1');
		expect(fetched).toHaveLength(1);
		const params = forecastParams('51.5', '-0.1');
		const variables = ['current', 'hourly', 'daily'].flatMap((group) => params.get(group)!.split(','));
		expect(variables.length).toBeLessThanOrEqual(11);
		expect(params.get('forecast_hours')).toBe('13');
		expect(params.get('forecast_days')).toBe('7');
		expect(fetched[0]).toContain('api.open-meteo.com/v1/forecast?');
	});
});
