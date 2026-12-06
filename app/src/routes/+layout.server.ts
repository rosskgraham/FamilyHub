import { HUB_CHANGES_STREAM } from '$app/env/private';
import { loadAttention } from '#lib/server/attention.ts';
import { loadCalendar } from '#lib/server/calendar/index.ts';
import { loadHeating } from '#lib/server/nest/index.ts';
import { loadWeather, sunTimes } from '#lib/server/weather/index.ts';
import { now } from '#lib/server/now.ts';
import { screenAsked } from '#lib/server/screen-asks.ts';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import { hubTimers } from '#lib/server/timers/index.ts';
import { shoppingIsLive } from '#lib/server/shopping/index.ts';
import { readClockFormat, readSleepHours, readThemeChoice } from '#lib/server/settings.ts';
import { chosenTheme, themes } from '#lib/theme.ts';
import { addDays, dayKey } from '#lib/time.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url }) => {
	// The screen runs this every minute; a gap in it is a stall to log (AB#78).
	screenAsked();
	const today = dayKey(now());
	// Sleep shows the next Event, which overnight is usually tomorrow's first.
	const [weather, heating, calendar, clockFormat, themeChoice, sleepHours, attention] = await Promise.all([
		// `?weather=none` shows the header with no weather, as after 3 hours without a forecast, with sample data only.
		loadWeather(url.searchParams.get('weather')),
		// `?heating=eco`, `off` or `not-reporting` shows that state of the sample heating, to try it on the PC.
		loadHeating(url.searchParams.get('heating')),
		loadCalendar(today, addDays(today, 2)),
		readClockFormat(),
		readThemeChoice(),
		readSleepHours(),
		// `?attention=sign-in`, `offline`, `drops` or `warm` shows a sample Needs attention list, with sample data only.
		loadAttention(url.searchParams.get('attention'))
	]);
	// `?theme=evening` or `?theme=day` shows that theme whatever the time, to try it on the PC.
	const asked = url.searchParams.get('theme');
	const theme = themes.find((t) => t === asked) ?? chosenTheme(themeChoice, now(), sunTimes(now()));
	return {
		weather,
		heating,
		// The kitchen timers, running or finished, kept by the Hub's server (AB#151).
		timers: hubTimers().list(),
		// Alarms at a time of day, kept the same way (AB#153).
		alarms: hubAlarms().list(),
		theme,
		themeChoice,
		clockFormat,
		sleepHours,
		calendarStatus: calendar.status,
		sleep: { events: calendar.events, owners: calendar.household },
		// Only then does the screen listen for changes made on phones, and for Alexa conversations (AB#164).
		liveUpdates: shoppingIsLive() || HUB_CHANGES_STREAM,
		// What needs Ross: the count on the Settings cog, and the first card in Settings (AB#71).
		attention
	};
};
