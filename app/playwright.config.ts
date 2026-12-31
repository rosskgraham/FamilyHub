import { defineConfig, devices } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Screenshots differ slightly between operating systems, so they're only ever taken in the
// Playwright Linux image: in CI, and locally through `npm run test:screenshots`.
const PORT = 4173;
/** A second Hub, with Google's client and the Nest's project but no Nest sign-in. */
export const NO_NEST_URL = 'http://localhost:4174';
/**
 * A third Hub with sample data, whose heating the tests change, so the other tests always see the sample's own. It
 * also offers Check for updates as a release would, and the tests play the Pi's updater (AB#105).
 */
export const HEATING_URL = 'http://localhost:4175';
/** A fourth Hub, signed in to a pretend Google that never answers, as when Google is slow (AB#61). */
export const SLOW_GOOGLE_URL = 'http://localhost:4176';
/** A fifth Hub with sample data, whose kitchen timers the tests start and stop (AB#151), apart from the others' headers. */
export const TIMERS_URL = 'http://localhost:4177';
/** A sixth Hub with sample data, whose Shopping list, timers and Sleep hours the Alexa conversation tests change (AB#164). */
export const VOICE_URL = 'http://localhost:4178';
/** A seventh Hub, set up for an Octopus account it can never reach, so the Energy Section shows Octopus down (AB#174). */
export const NO_OCTOPUS_URL = 'http://localhost:4179';
/** An eighth Hub, whose pretend Octopus has billed only gas, so This bill has no last-bill figure (AB#175). */
export const PRETEND_OCTOPUS_URL = 'http://localhost:4180';
/** A ninth Hub, whose pretend car isn't plugged in, and whose pretend Škoda key runs out in 8 days (AB#221). */
export const PRETEND_CAR_URL = 'http://localhost:4181';
/** A tenth Hub, like the ninth, whose pretend car the tests pre-heat (AB#220). */
export const PRETEND_CAR_CLIMATE_URL = 'http://localhost:4182';
/** An eleventh Hub, like the ninth, whose pretend map server never answers (AB#225). */
export const PRETEND_CAR_NO_MAP_URL = 'http://localhost:4183';

// Empty config and data folders for each run, so the Hub under test never reads or writes the Household's own
// household.json, chores.json or data/. Workers load this file too, and reuse the main process's folder.
const HOME = (process.env.FAMILYHUB_E2E_HOME ??= mkdtempSync(join(tmpdir(), 'familyhub-e2e-')));

/** Wednesday 28 October 2026, 08:15 in the UK: a school day with Events before and after. */
export const NOW = '2026-10-28T08:15:00Z';

// A Pi at 52.5 °C, so Settings shows the same temperature on every machine, with or without one of its own.
const THERMAL_ZONE = join(HOME, 'thermal_zone0_temp');
writeFileSync(THERMAL_ZONE, '52500\n');

// ...on the home Wi-Fi, so Settings shows the same network on every machine too.
const NETWORK = join(HOME, 'network.json');
writeFileSync(NETWORK, JSON.stringify({ kind: 'wifi', name: 'Home Wi-Fi', signal: 72, address: '192.168.0.240' }));

// Where the third Hub reads what the pretend updater says, and writes its request to check for updates. The others
// read a status file that's never written, so they never see a real Pi's.
export const UPDATE_STATUS = join(HOME, 'heating', 'update-status.json');
export const UPDATE_REQUESTED = join(HOME, 'heating', 'data', 'update-requested');
const NO_UPDATE_STATUS = join(HOME, 'no-update-status.json');

// Where the tenth Hub's pretend Škoda writes each command it's sent, one line of JSON each.
export const PRETEND_CAR_COMMANDS = join(HOME, 'pretend-car-commands.jsonl');

// The fourth Hub's sign-in: a refresh token Google never sees, as e2e/slow-google.mjs keeps every request from it.
const SLOW_GOOGLE_DATA = join(HOME, 'slow-google', 'data');
mkdirSync(SLOW_GOOGLE_DATA, { recursive: true });
writeFileSync(join(SLOW_GOOGLE_DATA, 'google-token.json'), JSON.stringify({ refreshToken: 'e2e-pretend' }));

export default defineConfig({
	testDir: 'e2e',
	snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		...devices['Desktop Chrome'],
		baseURL: `http://localhost:${PORT}`,
		viewport: { width: 1920, height: 1080 },
		locale: 'en-GB',
		timezoneId: 'Europe/London'
	},
	expect: { toHaveScreenshot: { maxDiffPixels: 0 } },
	webServer: [
		{
			command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
			port: PORT,
			reuseExistingServer: false,
			timeout: 180_000,
			// Sample data only, whatever is in app/.env.
			env: {
				CALENDAR_SOURCE: 'sample',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'config'),
				HUB_DATA_DIR: join(HOME, 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build, started once the first server is up. Set up for Google and the Nest, but signed in to
			// neither, so it never calls them: everything else is sample data, as on a Pi before signing in.
			command: 'npm run preview -- --port 4174 --strictPort',
			url: NO_NEST_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: 'e2e-client.apps.googleusercontent.com',
				GOOGLE_CLIENT_SECRET: 'e2e-secret',
				NEST_PROJECT_ID: 'e2e-project',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'no-nest', 'config'),
				HUB_DATA_DIR: join(HOME, 'no-nest', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build again, with sample data and no Google client, so a change of target can only reach the
			// sample, never a Nest.
			command: 'npm run preview -- --port 4175 --strictPort',
			url: HEATING_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				CALENDAR_SOURCE: 'sample',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'heating', 'config'),
				HUB_DATA_DIR: join(HOME, 'heating', 'data'),
				HUB_UPDATE_STATUS: UPDATE_STATUS,
				HUB_UPDATES_AS_RELEASE: 'true'
			}
		},
		{
			// The same build again, with Google's client and a sign-in, but every request to Google held until the Hub
			// gives up on it. No Calendars are chosen, so only Settings asks Google for anything.
			command: 'npm run preview -- --port 4176 --strictPort',
			url: SLOW_GOOGLE_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'slow-google.mjs')).href}`,
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: 'e2e-client.apps.googleusercontent.com',
				GOOGLE_CLIENT_SECRET: 'e2e-secret',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'slow-google', 'config'),
				HUB_DATA_DIR: SLOW_GOOGLE_DATA,
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build again, with sample data and a database of its own, for the kitchen timers the tests start.
			command: 'npm run preview -- --port 4177 --strictPort',
			url: TIMERS_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				CALENDAR_SOURCE: 'sample',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'timers', 'config'),
				HUB_DATA_DIR: join(HOME, 'timers', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build again, with sample data and a database of its own. The screen listens to /api/changes, into
			// which the tests play the backend's Alexa messages (AB#164).
			command: 'npm run preview -- --port 4178 --strictPort',
			url: VOICE_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				CALENDAR_SOURCE: 'sample',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'voice', 'config'),
				HUB_DATA_DIR: join(HOME, 'voice', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS,
				HUB_CHANGES_STREAM: 'true'
			}
		},
		{
			// The same build again, set up for Octopus with a pretend account, but every request to Octopus refused, as
			// when it's down. Everything else is sample data, as on the second Hub.
			command: 'npm run preview -- --port 4179 --strictPort',
			url: NO_OCTOPUS_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'no-octopus.mjs')).href}`,
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: 'A-E2E00000',
				OCTOPUS_API_KEY: 'e2e-pretend',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'no-octopus', 'config'),
				HUB_DATA_DIR: join(HOME, 'no-octopus', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build again, with a pretend Octopus that answers every request itself: a latest statement with only
			// a Gas charge. Everything else is sample data, as on the second Hub.
			command: 'npm run preview -- --port 4180 --strictPort',
			url: PRETEND_OCTOPUS_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'pretend-octopus.mjs')).href}`,
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: 'A-E2E00000',
				OCTOPUS_API_KEY: 'e2e-pretend',
				ZAPPI_GLO_SN: '',
				ZAPPI_GLO_API_KEY: '',
				SKODA_API_KEY: '',
				SKODA_VIN: '',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'pretend-octopus', 'config'),
				HUB_DATA_DIR: join(HOME, 'pretend-octopus', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The same build again, with a pretend Zappi and Škoda that answer every request themselves: the car unplugged,
			// at 53% and 128 miles, and a key that runs out soon. Everything else is sample data, as on the second Hub.
			command: 'npm run preview -- --port 4181 --strictPort',
			url: PRETEND_CAR_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'pretend-car.mjs')).href}`,
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '10000001',
				ZAPPI_GLO_API_KEY: 'e2e-pretend',
				SKODA_API_KEY: 'e2e-pretend',
				SKODA_VIN: 'E2EPRETEND0000000',
				CAR_LEASE_START: '',
				CAR_LEASE_YEARS: '',
				CAR_LEASE_MILES_PER_YEAR: '',
				CAR_MILEAGE_READINGS: '',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'pretend-car', 'config'),
				HUB_DATA_DIR: join(HOME, 'pretend-car', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The ninth Hub again, apart, as its tests send the pretend car commands (AB#220): its climate is off until
			// it's started, and each command it's sent goes in PRETEND_CAR_COMMANDS.
			command: 'npm run preview -- --port 4182 --strictPort',
			url: PRETEND_CAR_CLIMATE_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'pretend-car.mjs')).href}`,
				PRETEND_CAR_COMMANDS,
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '10000001',
				ZAPPI_GLO_API_KEY: 'e2e-pretend',
				SKODA_API_KEY: 'e2e-pretend',
				SKODA_VIN: 'E2EPRETEND0000000',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'pretend-car-climate', 'config'),
				HUB_DATA_DIR: join(HOME, 'pretend-car-climate', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		},
		{
			// The ninth Hub again, with a map server that never answers (AB#225).
			command: 'npm run preview -- --port 4183 --strictPort',
			url: PRETEND_CAR_NO_MAP_URL,
			reuseExistingServer: false,
			timeout: 180_000,
			env: {
				NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'e2e', 'pretend-car.mjs')).href}`,
				PRETEND_CAR_MAP: 'never',
				CALENDAR_SOURCE: '',
				GOOGLE_CLIENT_ID: '',
				GOOGLE_CLIENT_SECRET: '',
				NEST_PROJECT_ID: '',
				HOME_LATITUDE: '',
				HOME_LONGITUDE: '',
				OCTOPUS_ACCOUNT: '',
				OCTOPUS_API_KEY: '',
				ZAPPI_GLO_SN: '10000001',
				ZAPPI_GLO_API_KEY: 'e2e-pretend',
				SKODA_API_KEY: 'e2e-pretend',
				SKODA_VIN: 'E2EPRETEND0000000',
				// Without its certificate, the Hub never signs in to the backend.
				HUB_CERTIFICATE: '',
				HUB_NOW: NOW,
				HUB_THERMAL_ZONE: THERMAL_ZONE,
				HUB_NETWORK_FILE: NETWORK,
				HUB_CONFIG_DIR: join(HOME, 'pretend-car-no-map', 'config'),
				HUB_DATA_DIR: join(HOME, 'pretend-car-no-map', 'data'),
				HUB_UPDATE_STATUS: NO_UPDATE_STATUS
			}
		}
	]
});
