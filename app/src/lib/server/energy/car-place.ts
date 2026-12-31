// Where the car is (AB#222, ADR 0007): the last place it was parked, and home, learned from the charger. Only those two
// are kept, in the data folder, each replaced by the next. No position or address is ever logged.
import type { CarSeen } from '#lib/car-place.ts';

const FILE = 'car-place.json';
/** The car's at home this close to where it last charged there. */
export const HOME_METRES = 150;
/** Further than this from the weather's location, which is rounded, a charge isn't at home: the Zappi has a visitor. */
export const HOME_LIMIT_METRES = 2000;
/** How far apart Škoda's and the Zappi's answers may be, and still be about the same moment. */
export const TOGETHER_MS = 5 * 60_000;

export interface Position {
	latitude: number;
	longitude: number;
}

export interface ParkedPlace extends Position {
	/** The street and town only. */
	address: string | null;
}

/** What one of Škoda's answers says about where the car is, or null when it leaves it out. */
export type SkodaPosition = ({ kind: 'parked' } & ParkedPlace) | { kind: 'moving' } | null;

/** The Zappi's last status, or null when it isn't reporting. */
export type ZappiPlug = { plugged: boolean; at: string } | null;

/** Where the car is, with its position, which stays on the server. */
export type WhereItIs =
	| { kind: 'unknown'; moving: boolean }
	| { kind: 'home'; seen: CarSeen }
	| { kind: 'away'; seen: CarSeen; place: ParkedPlace };

export interface CarPlaces {
	/** Takes in one of Škoda's answers, as it arrives. */
	heard(position: SkodaPosition, plugged: boolean): Promise<void>;
	/**
	 * Where the car is, after learning home if it's just been seen charging there. When Škoda is `silent`, not having
	 * answered for an hour, its last answer is too old to go by, so it's only where the car was last seen (AB#225).
	 */
	where(zappi: ZappiPlug, silent: boolean): Promise<WhereItIs>;
}

export interface PlaceSources {
	files: { read: <T>(name: string) => Promise<T | null>; write: (name: string, value: unknown) => Promise<void> };
	clock: () => number;
	/** HOME_LATITUDE and HOME_LONGITUDE, or null when they aren't set. */
	near: Position | null;
}

interface KeptPlaces {
	last: ParkedPlace | null;
	home: Position | null;
}

/** Metres between two places, near enough for the distances here. */
export function metresBetween(a: Position, b: Position): number {
	const radians = (degrees: number) => (degrees * Math.PI) / 180;
	const [lat, lon] = [radians(b.latitude - a.latitude), radians(b.longitude - a.longitude)];
	const h =
		Math.sin(lat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(lon / 2) ** 2;
	return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** The weather's location from the settings, or null when either isn't a number. */
export function positionFrom(latitude: string | undefined, longitude: string | undefined): Position | null {
	const position = { latitude: Number(latitude?.trim() || NaN), longitude: Number(longitude?.trim() || NaN) };
	return Number.isFinite(position.latitude) && Number.isFinite(position.longitude) ? position : null;
}

export function createCarPlaces({ files, clock, near }: PlaceSources): CarPlaces {
	let kept: KeptPlaces = { last: null, home: null };
	let loaded: Promise<void> | null = null;
	let writing: Promise<void> = Promise.resolve();
	/** Škoda's last answer since the Hub started. */
	let latest: { position: SkodaPosition; plugged: boolean; at: number } | null = null;
	/** Whether it was at home by both being plugged in, when Škoda last wasn't silent: its position may be left out then. */
	let pluggedAtHome = false;

	const load = () =>
		(loaded ??= files.read<Partial<KeptPlaces>>(FILE).then(
			(file) => void (kept = { last: file?.last ?? null, home: file?.home ?? null }),
			(e: unknown) => console.error('Could not read where the car was from disk:', e)
		));

	async function keep(next: KeptPlaces): Promise<void> {
		if (JSON.stringify(next) === JSON.stringify(kept)) return;
		kept = next;
		// One write at a time, in order, so an older place never replaces a newer one.
		writing = writing
			.then(() => files.write(FILE, next))
			.catch((e: unknown) => console.error('Could not keep where the car is on disk:', e));
		await writing;
	}

	const tooFar = (position: Position) => near !== null && metresBetween(position, near) > HOME_LIMIT_METRES;

	return {
		async heard(position, plugged) {
			await load();
			latest = { position, plugged, at: clock() };
			if (position?.kind !== 'parked') return;
			const { latitude, longitude, address } = position;
			await keep({ ...kept, last: { latitude, longitude, address } });
		},
		async where(zappi, silent) {
			await load();
			if (silent && pluggedAtHome) return { kind: 'home', seen: 'last-seen' };
			const answer = silent ? null : latest;
			const position = answer?.position ?? null;
			const parked = position?.kind === 'parked' ? position : null;
			const charging = answer !== null && answer.plugged && zappi !== null && zappi.plugged;
			if (charging && parked && !tooFar(parked) && Math.abs(Date.parse(zappi.at) - answer.at) <= TOGETHER_MS)
				await keep({ ...kept, home: { latitude: parked.latitude, longitude: parked.longitude } });

			const { last, home } = kept;
			// Both plugged in is home even without a position, but not when Škoda says it's far away.
			pluggedAtHome = charging && !(parked && tooFar(parked));
			if (pluggedAtHome) return { kind: 'home', seen: 'parked' };
			const seen = parked ? 'parked' : position?.kind === 'moving' ? 'moving' : 'last-seen';
			if (!last) return { kind: 'unknown', moving: seen === 'moving' };
			if (home && metresBetween(last, home) <= HOME_METRES) return { kind: 'home', seen };
			return { kind: 'away', seen, place: last };
		}
	};
}
