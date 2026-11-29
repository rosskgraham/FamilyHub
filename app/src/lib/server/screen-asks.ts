// When the screen last asked the Hub for data, to log the times it stops (AB#78). The screen loads the layout again
// every minute (AB#41), and only the screen reaches the Hub, which listens on the Pi alone. Over 3 minutes without an
// ask, one line says since when; when it asks again, one line says how long the gap was. The clock starts with the
// Hub, so a screen that never asks after a release's restart is caught too.
import { howLong } from './logs.ts';

/** Past this with no ask, the screen has stalled: three of its minutely asks missed. */
export const STALL_MS = 3 * 60_000;
const CHECK_MS = 15_000;

export interface ScreenWatch {
	/** The screen asked for data. */
	asked(): void;
	/** Logs a stall once it's gone on long enough. Called every few seconds. */
	check(): void;
}

export function createScreenWatch(options: { clock?: () => number; log?: (line: string) => void } = {}): ScreenWatch {
	const clock = options.clock ?? Date.now;
	const log = options.log ?? ((line) => console.warn(line));
	let last = clock();
	let everAsked = false;
	let stalled = false;

	return {
		asked() {
			const now = clock();
			if (stalled) {
				log(
					everAsked
						? `The screen asked again after ${howLong(now - last)}`
						: `The screen first asked ${howLong(now - last)} after the Hub started`
				);
			}
			last = now;
			everAsked = true;
			stalled = false;
		},
		check() {
			if (stalled || clock() - last <= STALL_MS) return;
			stalled = true;
			const since = new Date(last).toISOString();
			log(`The screen hasn’t asked the Hub for data since ${everAsked ? since : `the Hub started, at ${since}`}`);
		}
	};
}

const watch = createScreenWatch();

/** Called by the layout's load, which the screen runs every minute. */
export const screenAsked = watch.asked;

/** From the Hub's start, checking every 15 seconds. */
export function startScreenWatch(): void {
	// Never what keeps the Hub running, so it can stop when it's told to, such as for a new release.
	const timer = setInterval(watch.check, CHECK_MS).unref();
	process.once('sveltekit:shutdown', () => clearInterval(timer));
}
