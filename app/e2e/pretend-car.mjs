// Loaded into the e2e Hub set up for a pretend Zappi and a pretend car (PRETEND_CAR_URL in playwright.config.ts), before
// the Hub starts. It answers every request to myenergi and Škoda itself, with made-up figures: the car isn't plugged in,
// it's at 53% with 206 km (128 miles) left, and the key runs out on 5 November (AB#221). The Car page's other parts are
// made up too, and so is the picture, a single blue dot (AB#219). Nothing reaches either.
const PICTURE = 'https://pictures.example.test/car.png';
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNQCTv5HwAEKAJDqEqcbAAAAABJRU5ErkJggg==';
const realFetch = globalThis.fetch;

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
	if (url.hostname.endsWith('skoda-auto.cz')) {
		const battery = { remainingCruisingRangeInMeters: 206000, stateOfChargeInPercent: 53 };
		return Response.json(
			{
				vehicle: {
					name: 'Pretend car',
					licensePlate: 'ZZ99 ZZZ',
					renderUrl: PICTURE,
					odometer: { mileageInKm: 11729, carCapturedTimestamp: '2026-10-27T18:03:44Z' },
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
