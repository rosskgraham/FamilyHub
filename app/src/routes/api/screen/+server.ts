import { json } from '@sveltejs/kit';
import { hubAlarms } from '#lib/server/alarms/index.ts';
import { litForAlarm } from '#lib/alarms.ts';
import { now } from '#lib/server/now.ts';
import { screenTouched, screenTouches } from '#lib/server/screen.ts';
import { readSleepHours } from '#lib/server/settings.ts';
import { hubTimers } from '#lib/server/timers/index.ts';
import { inLightsOut } from '#lib/sleep.ts';
import { keepsScreenLit } from '#lib/timers.ts';
import type { RequestHandler } from './$types';

// The Pi's screen service asks this every half a minute, and darkens the screen in Lights out hours once it's been
// left alone for two minutes. The touches are the service's to count, as it sees them while the screen is dark, and the
// page asks for them while it's asleep.
// A timer or an alarm lights the screen a minute before it rings, and a timer keeps it lit while it rings, as sound stops
// when the HDMI is dark (AB#152, AB#153, AB#211).
export const GET: RequestHandler = async () => {
	const at = now();
	const lightsOut =
		inLightsOut(at, await readSleepHours()) &&
		!keepsScreenLit(hubTimers().list(), at) &&
		!litForAlarm(hubAlarms().list(), at);
	return json({ lightsOut, touches: screenTouches() });
};

// The screen service lit the screen for a touch, so the Hub should wake as if Chromium had seen it.
export const POST: RequestHandler = () => {
	screenTouched();
	return new Response(null, { status: 204 });
};
