// Loaded into the e2e Hub set up for a pretend Zappi and a pretend car (PRETEND_CAR_URL in playwright.config.ts), before
// the Hub starts. It answers every request to myenergi and Škoda itself, with made-up figures: the car isn't plugged in,
// it's at 53% with 206 km (128 miles) left, and the key runs out on 5 November (AB#221). The Car page's other parts are
// made up too, and so is the picture, a single blue dot (AB#219). It's parked in the sea, with a made-up address, and
// each of the map's images is the same dot (AB#222). Nothing reaches any of them.
//
// With PRETEND_CAR_COMMANDS set (AB#220), the car's climate is off, and each command the Hub sends is added to that file
// as a line of JSON, answered with Škoda's 202. After a start, the car reports heating, ready at 08:30.
// The map's images can't be fetched there.
//
// With PRETEND_CAR_MAP=never (AB#225), the map server never answers.
import { appendFileSync } from 'node:fs';

const PICTURE = 'https://pictures.example.test/car.png';
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNQCTv5HwAEKAJDqEqcbAAAAABJRU5ErkJggg==';
const COMMANDS = process.env.PRETEND_CAR_COMMANDS;
const realFetch = globalThis.fetch;
/** The car's climate, once it's been sent a command. */
let climate = 'OFF';

/** @type {typeof fetch} */
globalThis.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.hostname.endsWith('myenergi.net')) {
		const body =
			url.pathname === '/cgi-jstatus-Z' ? { zappi: [{ sno: 10000001, grd: 800, pst: 'A' }] } : { U10000001: [] };
		return Response.json(body, { headers: { 'x_myenergi-asn': 's18.myenergi.net' } });
	}
	if (url.href === PICTURE)
		return new Response(Buffer.from(DOT, 'base64'), { headers: { 'content-type': 'image/png' } });
	if (url.hostname === 'tile.openstreetmap.org') {
		if (process.env.PRETEND_CAR_MAP === 'never')
			return new Promise((_, reject) => {
				init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
			});
		// As OpenStreetMap does without an app's name.
		if (COMMANDS || !new Headers(init?.headers).get('user-agent')) return new Response(null, { status: 403 });
		return new Response(Buffer.from(DOT, 'base64'), { headers: { 'content-type': 'image/png' } });
	}
	if (url.hostname.endsWith('skoda-auto.cz') && init?.method === 'POST') {
		if (!COMMANDS) return new Response(null, { status: 403 });
		const command = url.pathname.split('/').slice(-2).join('/');
		appendFileSync(
			COMMANDS,
			`${JSON.stringify({ command, body: init.body ? JSON.parse(String(init.body)) : null })}\n`
		);
		if (command === 'air-conditioning/start') climate = 'HEATING';
		if (command === 'air-conditioning/stop') climate = 'OFF';
		return new Response(null, { status: 202 });
	}
	if (url.hostname.endsWith('skoda-auto.cz')) {
		const battery = { remainingCruisingRangeInMeters: 206000, stateOfChargeInPercent: 53 };
		const airConditioning = COMMANDS
			? {
					state: climate,
					targetTemperature: { value: climate === 'OFF' ? 18 : 21, unit: 'CELSIUS' },
					windowHeating: { front: 'OFF', rear: 'OFF' },
					...(climate === 'OFF' ? {} : { estimatedReachOfTargetTemperatureAt: '2026-10-28T08:30:00Z' }),
					carCapturedTimestamp: '2026-10-28T08:10:00Z'
				}
			: undefined;
		return Response.json(
			{
				vehicle: {
					name: 'Pretend car',
					licensePlate: 'ZZ99 ZZZ',
					renderUrl: PICTURE,
					odometer: { mileageInKm: 11729, carCapturedTimestamp: '2026-10-27T18:03:44Z' },
					airConditioning,
					parkingPosition: {
						state: 'PARKED',
						gpsCoordinates: { latitude: 50.3, longitude: -3.4 },
						formattedAddress: 'Orchard Way 987Q, ZZ1 1ZZ Sampleton, United Kingdom'
					},
					charging: {
						isVehicleInSavedLocation: false,
						status: { state: 'CONNECT_CABLE', battery },
						// Hours old, as a parked car's is, so the screen shows it says no time while unplugged.
						carCapturedTimestamp: '2026-10-28T03:03:44Z'
					}
				}
			},
			{ headers: { 'X-API-Key-Expires-At': '2026-11-05T10:29:00Z' } }
		);
	}
	return realFetch(input, init);
};
