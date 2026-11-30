import { dayKey, formatTime, ukTime, type DayKey } from './time.ts';
import type { SunTimes } from './theme.ts';

export type WeatherIcon = 'sun' | 'moon' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';

/** One of the next hours in the Weather panel. */
export interface HourForecast {
	/** The start of the hour, as an ISO time. */
	at: string;
	/** °C, rounded. */
	temperature: number;
	icon: WeatherIcon;
	/** Percentage; 0 when Open-Meteo has no chance for the hour. */
	rainChance: number;
	/** The Sun sets in the hour before this one starts, so the panel marks it. */
	sunset: boolean;
}

/** One of the next days in the Weather panel, the first being today. */
export interface DayForecast {
	day: DayKey;
	icon: WeatherIcon;
	summary: string;
	high: number;
	low: number;
	rainChance: number;
}

/** The weather as Open-Meteo gives it, before the Hub adds when it was fetched and the Sun. */
export interface Forecast {
	/** °C, rounded. */
	temperature: number;
	summary: string;
	icon: WeatherIcon;
	high: number;
	low: number;
	/** The highest chance of rain in the next few hours, as a percentage. */
	rainChance: number;
	/** The next 12 hours, from the next full hour. */
	hours: HourForecast[];
	/** The next 7 days, starting with today. */
	days: DayForecast[];
}

export interface Weather extends Forecast {
	/** When the forecast was fetched from Open-Meteo, as an ISO time. */
	updatedAt: string;
	/** The next sunset by day, or sunrise by night, as an ISO time. */
	sun: { kind: 'sunset' | 'sunrise'; at: string };
}

/** How many hours ahead `rainChance` looks. */
export const RAIN_HOURS = 3;
/** How many hours the Weather panel shows, after the current one. */
export const FORECAST_HOURS = 12;
/** How many days the Weather panel shows. */
export const FORECAST_DAYS = 7;

/** Chances of rain from here up are shown in the rain colour. */
export const WET = 40;

const HOUR_MS = 3600_000;

/**
 * Adds the Hub's own Sun times, as the theme uses (not Open-Meteo's): the next sunset by day or sunrise by night for the
 * "now" line, and a mark on the hour that starts after sunset.
 */
export function withSun(forecast: Forecast, updatedAt: string, at: Date, sunOn: (day: DayKey) => SunTimes): Weather {
	const today = dayKey(at);
	const sun = sunOn(today);
	const time = formatTime(at);
	let next: Weather['sun'];
	if (time < sun.sunrise) next = { kind: 'sunrise', at: ukTime(today, sun.sunrise).toISOString() };
	else if (time < sun.sunset) next = { kind: 'sunset', at: ukTime(today, sun.sunset).toISOString() };
	else {
		const tomorrow = dayKey(new Date(at.getTime() + 24 * HOUR_MS));
		next = { kind: 'sunrise', at: ukTime(tomorrow, sunOn(tomorrow).sunrise).toISOString() };
	}
	const hours = forecast.hours.map((hour) => {
		const start = Date.parse(hour.at);
		const before = dayKey(new Date(start - HOUR_MS));
		const sunset = ukTime(before, sunOn(before).sunset).getTime();
		return { ...hour, sunset: sunset >= start - HOUR_MS && sunset < start };
	});
	return { ...forecast, hours, updatedAt, sun: next };
}
