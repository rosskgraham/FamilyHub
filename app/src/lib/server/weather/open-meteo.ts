import {
	FORECAST_DAYS,
	FORECAST_HOURS,
	RAIN_HOURS,
	type DayForecast,
	type Forecast,
	type HourForecast,
	type WeatherIcon
} from '#lib/weather.ts';
import { TIME_ZONE, ukTime } from '#lib/time.ts';
import { timedFetch } from '../timed-fetch.ts';

const API = 'https://api.open-meteo.com/v1/forecast';

export interface ForecastResponse {
	current: { temperature_2m: number; weather_code: number; is_day: number };
	hourly: {
		/** Home time, "2026-10-28T09:00". */
		time: string[];
		temperature_2m: number[];
		weather_code: number[];
		precipitation_probability: (number | null)[];
		is_day: number[];
	};
	daily: {
		/** "2026-10-28". */
		time: string[];
		weather_code: number[];
		temperature_2m_max: number[];
		temperature_2m_min: number[];
		precipitation_probability_max: (number | null)[];
	};
}

// Open-Meteo counts a request with more than 10 variables as more than one call, so this stays at 11 (about 1.1 calls)
// and the Weather panel (AB#129) is fed by the same one request as the header.
const CURRENT = ['temperature_2m', 'weather_code', 'is_day'];
const HOURLY = ['temperature_2m', 'weather_code', 'precipitation_probability', 'is_day'];
const DAILY = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'];

export function forecastParams(latitude: string, longitude: string): URLSearchParams {
	return new URLSearchParams({
		latitude,
		longitude,
		current: CURRENT.join(','),
		hourly: HOURLY.join(','),
		// The current hour, then the next 12.
		forecast_hours: String(1 + FORECAST_HOURS),
		daily: DAILY.join(','),
		forecast_days: String(FORECAST_DAYS),
		timezone: TIME_ZONE
	});
}

export async function fetchForecast(latitude: string, longitude: string): Promise<Forecast> {
	const response = await timedFetch(`${API}?${forecastParams(latitude, longitude)}`);
	if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
	return toWeather((await response.json()) as ForecastResponse);
}

export function toWeather(forecast: ForecastResponse): Forecast {
	const { current, hourly, daily } = forecast;
	const [summary, icon] = describe(current.weather_code, current.is_day === 1);
	const hours = hourly.time.map((time, i): HourForecast => {
		const [, hourIcon] = describe(hourly.weather_code[i]!, hourly.is_day[i] === 1);
		return {
			at: ukTime(time.slice(0, 10), time.slice(11, 16)).toISOString(),
			temperature: Math.round(hourly.temperature_2m[i]!),
			icon: hourIcon,
			rainChance: hourly.precipitation_probability[i] ?? 0,
			sunset: false
		};
	});
	const days = daily.time.map((day, i): DayForecast => {
		const [daySummary, dayIcon] = describe(daily.weather_code[i]!, true);
		return {
			day,
			icon: dayIcon,
			summary: daySummary,
			high: Math.round(daily.temperature_2m_max[i]!),
			low: Math.round(daily.temperature_2m_min[i]!),
			rainChance: daily.precipitation_probability_max[i] ?? 0
		};
	});
	return {
		temperature: Math.round(current.temperature_2m),
		summary,
		icon,
		high: Math.round(daily.temperature_2m_max[0]!),
		low: Math.round(daily.temperature_2m_min[0]!),
		// The first hour is the current one: it counts for the header's rain, but the panel starts at the next.
		rainChance: Math.max(0, ...hours.slice(0, RAIN_HOURS).map((h) => h.rainChance)),
		hours: hours.slice(1),
		days
	};
}
// WMO weather codes, as Open-Meteo documents them.
function describe(code: number, isDay: boolean): [string, WeatherIcon] {
	const clear: WeatherIcon = isDay ? 'sun' : 'moon';
	switch (code) {
		case 0:
			return ['Clear', clear];
		case 1:
			return ['Mostly clear', clear];
		case 2:
			return ['Partly cloudy', isDay ? 'partly' : 'cloud'];
		case 3:
			return ['Cloudy', 'cloud'];
		case 45:
		case 48:
			return ['Fog', 'fog'];
		case 51:
			return ['Light drizzle', 'rain'];
		case 53:
			return ['Drizzle', 'rain'];
		case 55:
			return ['Heavy drizzle', 'rain'];
		case 56:
		case 57:
			return ['Freezing drizzle', 'rain'];
		case 61:
			return ['Light rain', 'rain'];
		case 63:
			return ['Rain', 'rain'];
		case 65:
			return ['Heavy rain', 'rain'];
		case 66:
		case 67:
			return ['Freezing rain', 'rain'];
		case 71:
			return ['Light snow', 'snow'];
		case 73:
			return ['Snow', 'snow'];
		case 75:
			return ['Heavy snow', 'snow'];
		case 77:
			return ['Snow grains', 'snow'];
		case 80:
			return ['Light showers', 'rain'];
		case 81:
			return ['Showers', 'rain'];
		case 82:
			return ['Heavy showers', 'rain'];
		case 85:
			return ['Light snow showers', 'snow'];
		case 86:
			return ['Snow showers', 'snow'];
		case 95:
			return ['Thunderstorm', 'storm'];
		case 96:
		case 99:
			return ['Thunderstorm with hail', 'storm'];
		default:
			return ['Unknown', 'cloud'];
	}
}
