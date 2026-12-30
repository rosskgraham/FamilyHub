import { invalidateAll } from '$app/navigation';
import { PREHEAT_CELSIUS, type CarClimate, type ClimateAsk, type ClimateCommand } from './car.ts';

// Pre-heating on the Car page's Climate tile (AB#220): a start is held for a second, as "Hold to change" is in
// Settings, so a tap in passing sends nothing; Stop is one tap. With sample data it plays out here, and nothing is sent.

export const HOLD_MS = 1000;
/** How long the sample car takes to "report" a command. */
export const SAMPLE_MS = 3000;
/** How long the sample car takes to warm up. */
const SAMPLE_READY_MS = 15 * 60_000;

export interface Preheat {
	/** The climate and the command to show: the page's, or what's been asked since. */
	view(climate: CarClimate, ask: ClimateAsk | null): { climate: CarClimate; ask: ClimateAsk | null };
	/** Whether the start button is being held. */
	readonly holding: boolean;
	press(command: ClimateCommand, climate: CarClimate): void;
	letGo(): void;
	tap(command: ClimateCommand, climate: CarClimate): void;
}

export function createPreheat({ now, sample }: { now: () => Date; sample: () => boolean }): Preheat {
	// A command on its way to the Hub's server, shown as asking the car until the page has the server's answer.
	let sending = $state<ClimateCommand | null>(null);
	// The sample car's own state, once it's been asked something.
	let played = $state<{ climate: CarClimate; ask: ClimateAsk | null } | null>(null);
	let holding = $state(false);
	let holdTimer: ReturnType<typeof setTimeout> | undefined;

	function play(command: ClimateCommand, climate: CarClimate) {
		const asked = now();
		played = { climate, ask: { kind: 'asking', command, since: asked.toISOString() } };
		// Only ever read as text, so never needs to be reactive.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const later = (ms: number) => new Date(asked.getTime() + ms).toISOString();
		setTimeout(() => {
			const [at, ready] = [later(SAMPLE_MS), later(SAMPLE_READY_MS)];
			played = {
				climate:
					command === 'start'
						? { ...climate, at, state: 'heating', target: PREHEAT_CELSIUS, readyAt: ready }
						: { ...climate, at, state: 'off', readyAt: null },
				ask: null
			};
		}, SAMPLE_MS);
	}

	async function send(command: ClimateCommand, climate: CarClimate) {
		if (sample()) return play(command, climate);
		sending = command;
		try {
			await fetch('/api/car/climate', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ command })
			});
		} catch {
			// The page's data says what the server knows.
		} finally {
			await invalidateAll();
			sending = null;
		}
	}

	return {
		view(climate, ask) {
			if (sending) return { climate, ask: { kind: 'asking', command: sending, since: now().toISOString() } };
			return played ?? { climate, ask };
		},
		get holding() {
			return holding;
		},
		press(command, climate) {
			if (sending) return;
			holding = true;
			clearTimeout(holdTimer);
			holdTimer = setTimeout(() => {
				holding = false;
				void send(command, climate);
			}, HOLD_MS);
		},
		letGo() {
			holding = false;
			clearTimeout(holdTimer);
		},
		tap(command, climate) {
			if (!sending) void send(command, climate);
		}
	};
}
