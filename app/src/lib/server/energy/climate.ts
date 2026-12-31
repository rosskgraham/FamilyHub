// Pre-heating the car (AB#220, ADR 0022): the only commands the Hub sends it, start and stop the air conditioning. Each
// is asked for by someone at the wall, sent once and never again by itself, and one at a time. Škoda's 202 only means
// it's been asked, so the Hub then reads the car every 30 seconds until it reports the change, for up to 5 minutes.
import {
	heatBlocked,
	unknownCar,
	type CarReading,
	type ClimateAsk,
	type ClimateCommand,
	type ClimateFailure
} from '#lib/car.ts';
import { whyFailed } from '../logs.ts';
import { CommandFailed } from './skoda.ts';

/** How often the car is read while the Hub waits for it to report a command. */
export const FAST_MS = 30_000;
/** How long the Hub waits for the car to report a command before saying it didn't work. */
export const ASKING_MS = 5 * 60_000;
/** Of the 50 requests an hour Škoda allows, the most the quick reads after commands take. */
export const FAST_READS_AN_HOUR = 10;
/** How long "Didn't start" shows, unless someone tries again first. */
export const FAILED_SHOWS_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;

export interface ClimateControlOptions {
	/** Sends one command to Škoda, throwing CommandFailed when it isn't taken. */
	send: (command: ClimateCommand) => Promise<void>;
	/** Reads the car now. Whatever reads it passes the reading to `observe`. */
	read: () => Promise<void>;
	/** The car's latest reading, or null before Škoda has answered. */
	latest: () => CarReading | null;
	/** Milliseconds since 1970. */
	clock: () => number;
}

export type ClimateAnswer =
	/** Sent, or failed to send: `ask` says which. */
	| { kind: 'asked'; ask: ClimateAsk }
	/** A start the battery rule doesn't allow, so nothing was sent. */
	| { kind: 'not-allowed'; why: 'low' | 'unknown' };

export interface ClimateControl {
	/** Sends a command once the one before it has been answered. */
	command(command: ClimateCommand): Promise<ClimateAnswer>;
	/** What the Hub last asked, while it waits for the car and a while after it fails. */
	ask(): ClimateAsk | null;
	/** Each reading of the car, to see whether it has done what it was asked. */
	observe(reading: CarReading): void;
}

/** Whether the car reports having done what it was asked. On a warm day, a start may cool to 21° instead. */
function done(command: ClimateCommand, { climate }: CarReading): boolean {
	return command === 'start' ? climate.state !== null && climate.state !== 'off' : climate.state === 'off';
}

export function createClimateControl({ send, read, latest, clock }: ClimateControlOptions): ClimateControl {
	const iso = () => new Date(clock()).toISOString();
	let ask: ClimateAsk | null = null;
	let askedAt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Each command waits for the one before it to be answered.
	let queue: Promise<unknown> = Promise.resolve();
	// When each quick read was, over the last hour.
	const fastReads: number[] = [];

	function fail(command: ClimateCommand, why: ClimateFailure) {
		ask = { kind: 'failed', command, why, at: iso() };
	}

	function stopReading() {
		clearTimeout(timer);
		timer = undefined;
	}

	function readSoon() {
		timer = setTimeout(() => void tick(), FAST_MS);
		// The Hub's server never waits on this to stop.
		timer.unref?.();
	}

	/** A quick read, if the hour has any to spare, then another or giving up. */
	async function tick() {
		timer = undefined;
		const waiting = ask;
		if (waiting?.kind !== 'asking') return;
		while (fastReads.length > 0 && fastReads[0]! <= clock() - HOUR_MS) fastReads.shift();
		if (fastReads.length < FAST_READS_AN_HOUR) {
			fastReads.push(clock());
			await read().catch(() => {});
		}
		// Reported, or another command since.
		if (ask !== waiting) return;
		if (clock() - askedAt >= ASKING_MS) {
			console.error(`Škoda climate ${waiting.command}: the car didn’t report it within 5 min`);
			fail(waiting.command, 'silent');
			return;
		}
		readSoon();
	}

	async function sendOne(command: ClimateCommand): Promise<ClimateAnswer> {
		// The same again, such as a second hold, is the one already under way.
		if (ask?.kind === 'asking' && ask.command === command) return { kind: 'asked', ask };
		if (command === 'start') {
			const blocked = heatBlocked((latest() ?? unknownCar).charging);
			if (blocked) return { kind: 'not-allowed', why: blocked };
		}
		stopReading();
		ask = { kind: 'asking', command, since: iso() };
		askedAt = clock();
		const mine = ask;
		try {
			await send(command);
		} catch (e) {
			console.error(`Škoda climate ${command} failed:`, whyFailed(e));
			fail(command, e instanceof CommandFailed ? e.why : 'unreachable');
			return { kind: 'asked', ask: ask! };
		}
		console.info(`Škoda climate ${command} sent; waiting for the car to report it`);
		if (ask === mine) readSoon();
		return { kind: 'asked', ask: ask! };
	}

	return {
		command(command) {
			const run = queue.then(() => sendOne(command));
			queue = run.catch(() => {});
			return run;
		},
		ask() {
			if (ask?.kind === 'failed' && clock() - Date.parse(ask.at) >= FAILED_SHOWS_MS) ask = null;
			return ask;
		},
		observe(reading) {
			if (ask?.kind !== 'asking' || !done(ask.command, reading)) return;
			console.info(`Škoda climate ${ask.command}: the car reports it`);
			ask = null;
			stopReading();
		}
	};
}
