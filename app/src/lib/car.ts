// The Car page (AB#219): what one of Škoda's readings says about the car, and the words the page puts it in. Anything
// Škoda left out, or gave a value the Hub doesn't know for, is null, and reads as "Not known".
import { formatKw, type Slot } from './energy.ts';
import type { LeaseMileage } from './lease.ts';
import { dayKey, formatShortDate, formatTime, type ClockFormat } from './time.ts';

export type CarChargingState = 'charging' | 'error' | 'plugged' | 'unplugged';
export type CarClimateState = 'off' | 'heating' | 'cooling' | 'ventilating';
export type CarOpening = 'open' | 'shut';

/** Each part has its own `at`: when the car sent it, as an ISO instant. */
export interface CarCharging {
	at: string | null;
	/** 0 to 100. */
	percent: number | null;
	/** The Range, in whole miles. */
	miles: number | null;
	/** Where charging stops, 0 to 100. */
	limit: number | null;
	state: CarChargingState | null;
	kw: number | null;
	milesAnHour: number | null;
	/** When charging should finish, as an ISO instant. */
	fullAt: string | null;
}

export interface CarClimate {
	at: string | null;
	state: CarClimateState | null;
	/** Degrees Celsius. */
	target: number | null;
	windowHeating: boolean | null;
	/** When the car expects to reach its target temperature, as an ISO instant, while it heats or cools (AB#220). */
	readyAt: string | null;
}

export interface CarMileage {
	at: string | null;
	/** Whole miles. */
	miles: number | null;
}

export interface CarStatus {
	at: string | null;
	locked: boolean | null;
	doors: CarOpening | null;
	/** An open sunroof counts as a window. */
	windows: CarOpening | null;
	boot: CarOpening | null;
	bonnet: CarOpening | null;
	lights: 'on' | 'off' | null;
}

export interface CarReading {
	name: string | null;
	charging: CarCharging;
	climate: CarClimate;
	mileage: CarMileage;
	status: CarStatus;
}

/** The only two things the Hub can ask the car to do (AB#220, ADR 0022). */
export type ClimateCommand = 'start' | 'stop';

/** Why a command didn't work: Škoda refused it, said to wait, didn't answer, or the car never reported it. */
export type ClimateFailure = 'refused' | 'busy' | 'unreachable' | 'silent';

export type ClimateAsk =
	/** Škoda has been asked, and the Hub is waiting for the car to report it. */
	| { kind: 'asking'; command: ClimateCommand; since: string }
	| { kind: 'failed'; command: ClimateCommand; why: ClimateFailure; at: string };

/** Pre-heating is always to 21°. */
export const PREHEAT_CELSIUS = 21;
/** Not plugged in, it can run off the car's battery from this level up. */
export const PREHEAT_MIN_PERCENT = 20;

export type CarPage =
	/** Real data, but no Škoda key. */
	| { kind: 'not-set-up' }
	| {
			kind: 'car';
			reading: CarReading;
			/** When Škoda stopped answering, once it's been an hour; otherwise null. */
			silentSince: string | null;
			/** Whether the Zappi says the car is plugged in there. */
			atHome: boolean;
			/** Smart-charging slots, or none when they're not the real car's. */
			slots: Slot[];
			/** Where the Hub serves Škoda's picture of the car, or null for the plain drawing. */
			picture: string | null;
			/** What the Hub last asked the car to do with its climate, until the car reports it or a while after it fails. */
			climateAsk: ClimateAsk | null;
			/** Sample data: pre-heating plays out on the screen, and nothing is sent. */
			sample: boolean;
			/** The mileage against the lease (AB#223), or null without the lease's settings or after its end. */
			lease: LeaseMileage | null;
	  };

/** Before Škoda has ever answered. */
export const unknownCar: CarReading = {
	name: null,
	charging: {
		at: null,
		percent: null,
		miles: null,
		limit: null,
		state: null,
		kw: null,
		milesAnHour: null,
		fullAt: null
	},
	climate: { at: null, state: null, target: null, windowHeating: null, readyAt: null },
	mileage: { at: null, miles: null },
	status: { at: null, locked: null, doors: null, windows: null, boot: null, bonnet: null, lights: null }
};

const NOT_KNOWN = 'Not known';
const DAY_MS = 24 * 3600_000;

/** Whether Škoda says for certain that it's plugged in, charging or not. */
export function isPluggedIn({ state }: CarCharging): boolean {
	return state !== null && state !== 'unplugged';
}

/** Whether Škoda gave anything at all for a part. */
export function anyKnown(part: object): boolean {
	return Object.values(part).some((value) => value !== null);
}

/** For example "07:52", or "27 Oct, 07:52" when it isn't today. */
export function whenText(at: string, now: Date, format: ClockFormat = '24h'): string {
	const time = formatTime(new Date(at), format);
	const day = dayKey(new Date(at));
	return day === dayKey(now) ? time : `${formatShortDate(day)}, ${time}`;
}

/** When a reading is from: "Updated 07:52". */
export function updatedText(at: string | null, now: Date, format: ClockFormat = '24h'): string {
	return at ? `Updated ${whenText(at, now, format)}` : 'Time not known';
}

const chargingWords: Record<CarChargingState, string> = {
	charging: 'Charging',
	error: 'Charging problem',
	plugged: 'Plugged in',
	unplugged: 'Not plugged in'
};

/** The line under the car's name: "Charging at Home · updated 08:10". */
export function carStateLine(charging: CarCharging, atHome: boolean, now: Date, format: ClockFormat = '24h'): string {
	const updated = updatedText(charging.at, now, format);
	if (charging.state === null) return updated;
	const home = atHome && charging.state !== 'unplugged' ? ' at Home' : '';
	return `${chargingWords[charging.state]}${home} · ${updated[0]!.toLowerCase()}${updated.slice(1)}`;
}

export interface ChargingText {
	value: string;
	lines: string[];
	foot: string;
	/** Drawn in the cheap colours. */
	cheap: boolean;
}

/** The Charging tile. */
export function chargingText(
	charging: CarCharging,
	slots: Slot[],
	now: Date,
	format: ClockFormat = '24h'
): ChargingText {
	const foot = 'Octopus plans the charging';
	if (charging.state !== 'charging')
		return { value: charging.state ? chargingWords[charging.state] : NOT_KNOWN, lines: [], foot, cheap: false };
	const cheap = slots.some((s) => Date.parse(s.from) <= now.getTime() && now.getTime() < Date.parse(s.to));
	const { kw, limit, fullAt, milesAnHour } = charging;
	const full = limit === null ? 'Full' : `Full to ${Math.round(limit)}%`;
	return {
		value: kw === null ? 'Power not known' : formatKw(kw * 1000),
		lines: [
			fullAt === null ? 'Finish time not known' : `${full} by ${finishText(fullAt, now, format)}`,
			milesAnHour === null ? 'Miles an hour not known' : `About ${milesAnHour} miles an hour`
		],
		foot: cheap ? 'In a Smart-charging slot' : foot,
		cheap
	};
}

/** A finish time tomorrow morning needs no day, as "by 06:40" can only be the next one. */
function finishText(at: string, now: Date, format: ClockFormat): string {
	const ahead = Date.parse(at) - now.getTime();
	return ahead >= 0 && ahead < DAY_MS ? formatTime(new Date(at), format) : whenText(at, now, format);
}

const climateWords: Record<CarClimateState, string> = {
	off: 'Off',
	heating: 'Heating',
	cooling: 'Cooling',
	ventilating: 'Ventilating'
};

/** The Climate tile. */
export function climateText(climate: CarClimate): { value: string; lines: string[] } {
	const { state, target, windowHeating } = climate;
	return {
		value: state ? climateWords[state] : NOT_KNOWN,
		lines: anyKnown(climate)
			? [
					target === null ? 'Temperature not known' : `Set to ${Math.round(target * 2) / 2}°`,
					windowHeating === null ? 'Window heating not known' : `Window heating ${windowHeating ? 'on' : 'off'}`
				]
			: []
	};
}

/**
 * Why the car can't be pre-heated, or null when it can: under 20% off the battery is too low, and without knowing both
 * the plug and the battery it isn't known to be safe. Plugged in, any level will do. The screen and the server both ask.
 */
export function heatBlocked({ state, percent }: CarCharging): 'low' | 'unknown' | null {
	if (state === null) return 'unknown';
	if (state !== 'unplugged') return null;
	if (percent === null) return 'unknown';
	return percent < PREHEAT_MIN_PERCENT ? 'low' : null;
}

export interface ClimateTile {
	value: string;
	lines: string[];
	/** Held for a second to start, tapped to stop; or none. */
	button: { label: string; command: ClimateCommand } | null;
	/** In the warm colours, while it heats. */
	warm: boolean;
	/** Whether to say when the reading's from, which only the tiles without pre-heating have room for. */
	updated: boolean;
}

const failureWords: Record<ClimateFailure, string> = {
	refused: 'Škoda said no',
	busy: 'Škoda is busy, so try later',
	unreachable: 'Škoda didn’t answer',
	silent: 'The car didn’t answer'
};

const degrees = (target: number) => `${Math.round(target * 2) / 2}°`;

/** "Ready about 08:30", from when the car expects to reach its temperature. */
function readyText(readyAt: string | null, now: Date, format: ClockFormat): string {
	if (readyAt === null) return 'Ready time not known';
	return Date.parse(readyAt) <= now.getTime()
		? 'Should be ready by now'
		: `Ready about ${formatTime(new Date(readyAt), format)}`;
}

/** The Climate tile, with pre-heating (AB#220): board D of design/mockups/energy/car-page.html. */
export function climateTile(
	climate: CarClimate,
	charging: CarCharging,
	ask: ClimateAsk | null,
	now: Date,
	format: ClockFormat = '24h'
): ClimateTile {
	const tile = { lines: [], button: null, warm: false, updated: false };
	if (ask?.kind === 'asking') return { ...tile, value: 'Asking the car…', lines: ['This can take a minute'] };
	const failed = ask?.kind === 'failed' ? ask : null;
	const { state, target } = climate;
	if (state === 'heating' || state === 'cooling' || state === 'ventilating') {
		const stop = { label: 'Stop', command: 'stop' } as const;
		if (failed?.command === 'stop')
			return { ...tile, value: 'Didn’t stop', lines: [failureWords[failed.why]], button: stop };
		if (state === 'ventilating') return { ...tile, value: 'Ventilating', button: stop };
		const to = target === null ? '' : ` to ${degrees(target)}`;
		return {
			...tile,
			value: `${state === 'heating' ? 'Heating' : 'Cooling'}${to}`,
			lines: [readyText(climate.readyAt, now, format)],
			button: stop,
			warm: state === 'heating'
		};
	}
	if (state === null) return { ...tile, ...climateText(climate), updated: true };
	const didnt = failed?.command === 'start';
	const value = didnt ? 'Didn’t start' : 'Off';
	const why = didnt ? [failureWords[failed.why]] : [];
	const blocked = heatBlocked(charging);
	if (blocked === 'low') return { ...tile, value, lines: [...why, 'Battery under 20%, so plug it in to heat'] };
	const windows = climate.windowHeating;
	const lines = didnt
		? why
		: [windows === null ? 'Window heating not known' : `Window heating ${windows ? 'on' : 'off'}`];
	if (blocked === 'unknown') return { ...tile, value, lines, updated: true };
	const label = didnt ? 'Hold to try again' : `Hold to heat to ${PREHEAT_CELSIUS}°`;
	return { ...tile, value, lines, button: { label, command: 'start' } };
}

/** The Mileage tile: "7,350 miles". */
export function mileageText(mileage: CarMileage): string {
	return mileage.miles === null ? NOT_KNOWN : `${mileage.miles.toLocaleString('en-GB')} miles`;
}

export interface LeaseText {
	/** Miles so far out of the allowance, and where an even pace would be today, as percentages of the bar. */
	barPercent: number;
	pacePercent: number;
	/** "2,550 under pace". */
	pace: string;
	over: boolean;
	/** "Heading for 46,400 of 60,000" and "by Mar 2030", or "Heading for: from 11 Nov". */
	heading: string[];
}

const wholeMiles = (n: number) => Math.abs(n).toLocaleString('en-GB');

/** The Mileage tile's lease lines (AB#223). */
export function leaseText(lease: LeaseMileage, odometer: number): LeaseText {
	const percent = (n: number) => Math.min(100, Math.max(0, (n / lease.allowance) * 100));
	const { heading, over } = lease;
	const endMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(
		new Date(`${lease.end}T12:00:00Z`)
	);
	return {
		barPercent: percent(odometer),
		pacePercent: percent(lease.pace),
		pace: over === 0 ? 'On pace' : `${wholeMiles(over)} ${over > 0 ? 'over' : 'under'} pace`,
		over: over > 0,
		heading:
			heading.kind === 'projected'
				? [`Heading for ${wholeMiles(heading.miles)} of ${wholeMiles(lease.allowance)}`, `by ${endMonth}`]
				: [`Heading for: from ${formatShortDate(heading.day)}`]
	};
}

export interface StatusChip {
	text: string;
	/** In the warning colours. */
	warn: boolean;
}

/**
 * Whether the car's locked, and what needs noticing: a chip for each thing that's open, on or not known, or one line in
 * their place when there's nothing to notice, or nothing is known (AB#222).
 */
export function statusText(status: CarStatus): { lock: StatusChip; chips: StatusChip[]; line: string | null } {
	const { locked, doors, windows, boot, bonnet, lights } = status;
	const parts = { Doors: doors, Windows: windows, Boot: boot, Bonnet: bonnet, Lights: lights };
	const chips = Object.entries(parts)
		.filter(([, state]) => state !== 'shut' && state !== 'off')
		.map(([label, state]) => ({ text: `${label} ${state ?? 'not known'}`, warn: state === 'open' }));
	const lock = {
		text: locked === null ? 'Lock not known' : locked ? 'Locked' : 'Unlocked',
		warn: locked === false
	};
	if (chips.length === 0) return { lock, chips, line: 'Everything’s shut, lights off' };
	if (Object.values(parts).every((state) => state === null))
		return { lock, chips: [], line: 'Doors and windows not known' };
	return { lock, chips, line: null };
}
