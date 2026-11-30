import { CALENDAR_SOURCE, HOME_LATITUDE, HOME_LONGITUDE } from '$app/env/private';
import { sunTimesOn } from '#lib/sun.ts';
import { sampleSun, type SunTimes } from '#lib/theme.ts';
import { addDays, dayKey, type DayKey } from '#lib/time.ts';
import { withSun, type Forecast, type Weather, type WeatherIcon } from '#lib/weather.ts';
import { orElse } from '../fallback.ts';
import { createSync, type Sync } from '../sync.ts';
import { now } from '../now.ts';
import { fetchForecast } from './open-meteo.ts';

// The sample forecast, as in mockup A: 12 hours from the next full hour, then 7 days from today.
const sampleHours: [WeatherIcon, number, number][] = [
	['rain', 11, 70],
	['rain', 12, 60],
	['cloud', 12, 30],
	['partly', 13, 10],
	['partly', 13, 10],
	['cloud', 13, 20],
	['cloud', 12, 20],
	['cloud', 11, 30],
	['cloud', 10, 40],
	['rain', 10, 60],
	['rain', 9, 50],
	['moon', 8, 10]
];
const sampleDays: [WeatherIcon, string, number, number, number][] = [
	['rain', 'Light rain', 13, 8, 70],
	['partly', 'Partly cloudy', 14, 7, 10],
	['storm', 'Thunderstorm', 12, 9, 80],
	['rain', 'Showers', 11, 6, 60],
	['sun', 'Clear', 10, 3, 0],
	['cloud', 'Cloudy', 11, 5, 20],
	['partly', 'Partly cloudy', 12, 6, 10]
];

export function sampleWeather(at: Date): Weather {
	const firstHour = Math.floor(at.getTime() / HOUR_MS) * HOUR_MS + HOUR_MS;
	const today = dayKey(at);
	return withSun(
		{
			temperature: 11,
			summary: 'Light rain',
			icon: 'rain',
			high: 13,
			low: 8,
			rainChance: 70,
			hours: sampleHours.map(([icon, temperature, rainChance], i) => ({
				at: new Date(firstHour + i * HOUR_MS).toISOString(),
				temperature,
				icon,
				rainChance,
				sunset: false
			})),
			days: sampleDays.map(([icon, summary, high, low, rainChance], i) => ({
				day: addDays(today, i),
				icon,
				summary,
				high,
				low,
				rainChance
			}))
		},
		at.toISOString(),
		at,
		sunTimesFor
	);
}

// Open-Meteo updates every 15 minutes, so there's no point asking more often than this.
const REFRESH_MS = 10 * 60_000;
// Past this, an old forecast is more misleading than none.
const GIVE_UP_MS = 3 * 60 * 60_000;

const HOUR_MS = 3600_000;

let forecast: Sync<Forecast> | undefined;

/**
 * The weather at home from Open-Meteo once HOME_LATITUDE and HOME_LONGITUDE are set, otherwise sample weather.
 * CALENDAR_SOURCE=sample forces sample weather too. Null when there's been no forecast for a while.
 */
export function loadWeather(preview: string | null = null): Promise<Weather | null> {
	return orElse('Weather', () => loadForecast(preview), null);
}

async function loadForecast(preview: string | null): Promise<Weather | null> {
	if (CALENDAR_SOURCE === 'sample' && preview === 'none') return null;
	if (CALENDAR_SOURCE === 'sample' || !HOME_LATITUDE || !HOME_LONGITUDE) return sampleWeather(now());
	forecast ??= createSync({
		name: 'Weather',
		fetch: () => fetchForecast(HOME_LATITUDE!, HOME_LONGITUDE!),
		everyMs: REFRESH_MS
	});
	const { value, at } = await forecast.read();
	if (!value || !at) return null;
	return Date.now() - Date.parse(at) < GIVE_UP_MS ? withSun(value, at, now(), sunTimesFor) : null;
}

/**
 * Sunrise and sunset at home on the day of `at`, worked out from where home is, so the theme is right even after a
 * restart with no internet. Sample times when home isn't set, or with CALENDAR_SOURCE=sample.
 */
export function sunTimes(at: Date): SunTimes {
	return sunTimesFor(dayKey(at));
}

function sunTimesFor(day: DayKey): SunTimes {
	if (CALENDAR_SOURCE === 'sample' || !HOME_LATITUDE || !HOME_LONGITUDE) return sampleSun;
	return sunTimesOn(day, Number(HOME_LATITUDE), Number(HOME_LONGITUDE));
}
