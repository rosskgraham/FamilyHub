// Running on the phone (AB#216, design mockup boards A to D): the PB board for one athlete at a time. The backend
// keeps athletes, events and results (backend/README.md, Running, ADR 0021); the phone's own changes show on top
// straight away, queued, sent and kept as the To-dos' are (synced.svelte.ts). A personal best is never sent or kept:
// it's worked out here from the results every time (pbs.ts), so it can't be out of step with them.
//
// This file is the glue. The sums are in pbs.ts and the reading of marks in marks.ts, each with its own tests.

import { SvelteSet } from 'svelte/reactivity';
import { parseMark } from './marks.ts';
import { athleteSummary, boardFor, lastAgeGroup, pbWords, type PbCard, type RunEvent, type RunResult } from './pbs.ts';
import { shortDate, todayOf } from './repeats.ts';
import { Synced, validText, type Options, type SyncApi } from './synced.svelte.ts';

/** An athlete as GET /running gives them. */
export interface ServerAthlete {
	id: string;
	name: string;
	/** The Member's id, for an athlete with an account (ADR 0014). */
	member_id: string | null;
	seq: number;
}

/** An event as GET /running gives it. */
export interface ServerEvent {
	id: string;
	name: string;
	kind: 'time' | 'distance';
	spec: string | null;
	place: 'outdoor' | 'indoor' | 'road';
	seq: number;
}

/** A result as GET /running gives it. A removed one is a marker: devices drop it. */
export interface ServerResult {
	id: string;
	athlete_id: string;
	event_id: string;
	mark: number;
	date: string;
	meeting: string | null;
	age_group: string | null;
	removed: boolean;
	seq: number;
}

/** What GET /running?after=n answers: everything that changed after n, and the number to ask after next time. */
export interface RunningChanges {
	athletes: ServerAthlete[];
	events: ServerEvent[];
	results: ServerResult[];
	seq: number;
}

/** What this screen sends to POST /running/operations. Adding events, and changing or removing results, come with #217. */
export type RunningOperation =
	| { id: string; type: 'add_athlete'; athlete_id: string; name: string; member_id?: string }
	| {
			id: string;
			type: 'add_result';
			result_id: string;
			athlete_id: string;
			event_id: string;
			mark: number;
			date: string;
			meeting?: string;
			age_group?: string;
	  };

/** The backend's Running, and who is signed in (GET /me), to open on their athlete. */
export interface RunningApi extends SyncApi<RunningOperation, RunningChanges> {
	me(): Promise<string | null>;
}

/** An athlete as the pill's list shows them. */
export interface ShownAthlete {
	id: string;
	name: string;
	/** How many events they have results at: "6 events". */
	events: number;
}

/** What the form types in, for one result. The athlete is the one showing. */
export interface ResultFields {
	eventId: string;
	/** Seconds or metres: what parseMark gives. */
	mark: number;
	date: string;
	meeting: string;
	ageGroup: string;
}

interface KnownAthlete {
	id: string;
	name: string;
	memberId: string | null;
	seq: number;
}

type KnownEvent = RunEvent & { seq: number };
type KnownResult = RunResult & { seq: number };

/** What the phone keeps of Running between openings: what it last heard, what it hasn't sent, and who it showed. */
export interface SavedRunning {
	seq: number;
	athletes: Record<string, KnownAthlete>;
	events: Record<string, KnownEvent>;
	results: Record<string, KnownResult>;
	queue: { op: RunningOperation; at: number }[];
	/** Removed results, so an answer that arrives late can't bring one back. */
	gone: string[];
	/** The athlete last picked on this phone. */
	picked: string | null;
	/** The signed-in Member's id, as GET /me last said, so the board opens on their athlete with no signal. */
	memberId: string | null;
}

/** The "Winter Open" or "U16" on the form, trimmed; null if left empty. */
function optionalText(text: string): string | null {
	return text.trim() ? validText(text) : null;
}

/** Whether text is a real date written YYYY-MM-DD, as the backend wants. */
function isDate(text: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T12:00:00Z`).toISOString().slice(0, 10) === text;
}

export class RunningBoard extends Synced<RunningOperation, RunningChanges> {
	#api: RunningApi;
	#athletes: Record<string, KnownAthlete> = $state({});
	#events: Record<string, KnownEvent> = $state({});
	#results: Record<string, KnownResult> = $state({});
	#gone = new SvelteSet<string>();
	/** The athlete last picked on this phone, kept in the phone's copy. */
	#picked: string | null = $state(null);
	/** The athlete picked since the app opened, which wins over the Member's own until it closes. */
	#pickedNow: string | null = $state(null);
	/** The signed-in Member's id, to open on their athlete. */
	#memberId: string | null = $state(null);

	/** The phone's date, which moves on with the list's clock. */
	readonly today: string = $derived(todayOf(this.now));
	readonly #shownAthletes: KnownAthlete[] = $derived.by(() => Object.values(this.#replayed().athletes));
	readonly #shownResults: KnownResult[] = $derived.by(() => Object.values(this.#replayed().results));
	/** Every athlete, by name, with how many events they have results at (the pill's list, board B). */
	readonly athletes: ShownAthlete[] = $derived(
		this.#shownAthletes
			.toSorted((a, b) => a.name.localeCompare(b.name, 'en-GB'))
			.map(({ id, name }) => ({ id, name, events: athleteSummary(id, this.#shownResults).events }))
	);
	/**
	 * The athlete showing. Opening picks the signed-in Member's athlete if they are one, else the last picked on this
	 * phone, else the first by name; picking another in the app wins from then on.
	 */
	readonly current: ShownAthlete | null = $derived.by(() => {
		const byId = (id: string | null) => this.athletes.find((athlete) => athlete.id === id);
		const members = this.#shownAthletes.find((athlete) => this.#memberId && athlete.memberId === this.#memberId);
		return byId(this.#pickedNow) ?? byId(members?.id ?? null) ?? byId(this.#picked) ?? this.athletes[0] ?? null;
	});
	/** The athlete's events as cards, newest result first (board A). Empty for an athlete with no results (board C). */
	readonly cards: PbCard[] = $derived(
		this.current ? boardFor(this.current.id, this.#shownEvents(), this.#shownResults, this.today) : []
	);
	/** The line under PBs: "6 events · last result 5 Dec", or "No results yet". */
	readonly subtitle: string = $derived.by(() => {
		const { events, lastDate } = this.current
			? athleteSummary(this.current.id, this.#shownResults)
			: { events: 0, lastDate: null };
		if (!lastDate) return 'No results yet';
		return `${events} ${events === 1 ? 'event' : 'events'} · last result ${shortDate(lastDate)}`;
	});
	/** The age group the form starts with: the athlete's last. */
	readonly lastAgeGroup: string | null = $derived(
		this.current ? lastAgeGroup(this.current.id, this.#shownResults) : null
	);
	/** The events to pick from: those the athlete has results at, newest first, then the rest by name. */
	readonly eventsToPick: RunEvent[] = $derived.by(() => {
		const events = this.#shownEvents();
		// The date of the athlete's newest result at each event they have one at.
		const newest: Record<string, string> = {};
		for (const result of this.#shownResults) {
			if (result.athleteId === this.current?.id && result.date > (newest[result.eventId] ?? '')) {
				newest[result.eventId] = result.date;
			}
		}
		const byName = (a: RunEvent, b: RunEvent) => a.name.localeCompare(b.name, 'en-GB');
		return [
			...events.filter((event) => event.id in newest).sort((a, b) => newest[b.id]!.localeCompare(newest[a.id]!)),
			...events.filter((event) => !(event.id in newest)).sort(byName)
		];
	});

	constructor(api: RunningApi, options?: Options) {
		super(api, options);
		this.#api = api;
	}

	/**
	 * Starts from the phone's copy, with no wait for the backend, or from nothing. refresh() then catches up and
	 * sends.
	 */
	restore(saved: SavedRunning | undefined): void {
		this.startClock();
		if (!saved) return;
		this.#athletes = structuredClone(saved.athletes);
		this.#events = structuredClone(saved.events);
		this.#results = structuredClone(saved.results);
		this.queue = structuredClone(saved.queue);
		this.#gone.clear();
		for (const id of saved.gone) this.#gone.add(id);
		this.#picked = saved.picked;
		this.#memberId = saved.memberId;
		this.seq = saved.seq;
	}

	/** What to keep on the phone. */
	snapshot(): SavedRunning {
		return {
			seq: this.seq,
			athletes: $state.snapshot(this.#athletes),
			events: $state.snapshot(this.#events),
			results: $state.snapshot(this.#results),
			queue: $state.snapshot(this.queue),
			gone: [...this.#gone],
			picked: this.#picked,
			memberId: this.#memberId
		};
	}

	/** As every list does, and finds who is signed in too, once, to open on their athlete. */
	override async refresh(): Promise<void> {
		await Promise.all([super.refresh(), this.#findMember()]);
	}

	async #findMember(): Promise<void> {
		if (this.#memberId) return;
		try {
			this.#memberId = await this.#api.me();
			this.onchange();
		} catch {
			// No signal, or signing in again: asked again with the next refresh.
		}
	}

	/** Shows another athlete (screen B), and remembers it for the next time the app opens. */
	select(athleteId: string): void {
		if (!this.athletes.some((athlete) => athlete.id === athleteId)) return;
		this.#pickedNow = athleteId;
		this.#picked = athleteId;
		this.onchange();
	}

	/**
	 * Adds an athlete by name and shows them. A name already there (any capitals) shows that athlete instead of adding
	 * a twin. An empty or too-long name does nothing.
	 */
	addAthlete(name: string): boolean {
		const valid = validText(name);
		if (!valid) return false;
		const same = this.athletes.find((athlete) => athlete.name.toLowerCase() === valid.toLowerCase());
		if (same) {
			this.select(same.id);
			return true;
		}
		const athleteId = this.newId();
		this.push({ id: this.newId(), type: 'add_athlete', athlete_id: athleteId, name: valid });
		this.select(athleteId);
		return true;
	}

	/**
	 * Adds a result for the athlete showing, which shows on the board straight away, and sends it. A mark that isn't
	 * above nothing, a date that isn't YYYY-MM-DD, or an event the phone doesn't know adds nothing.
	 */
	addResult(fields: ResultFields): boolean {
		const athlete = this.current;
		const meeting = optionalText(fields.meeting);
		const ageGroup = optionalText(fields.ageGroup);
		const invalid =
			!athlete ||
			!this.#shownEvents().some((event) => event.id === fields.eventId) ||
			!(fields.mark > 0) ||
			!isDate(fields.date) ||
			(fields.meeting.trim() !== '' && !meeting) ||
			(fields.ageGroup.trim() !== '' && !ageGroup);
		if (invalid) return false;
		this.push({
			id: this.newId(),
			type: 'add_result',
			result_id: this.newId(),
			athlete_id: athlete.id,
			event_id: fields.eventId,
			mark: fields.mark,
			date: fields.date,
			...(meeting ? { meeting } : {}),
			...(ageGroup ? { age_group: ageGroup } : {})
		});
		return true;
	}

	/** An event by its id, for the form. */
	event(id: string): RunEvent | undefined {
		return this.#shownEvents().find((event) => event.id === id);
	}

	/** What the form says as a mark is typed, for the athlete showing at that event (pbs.ts, pbWords). */
	pbWords(eventId: string, mark: number): string | null {
		const event = this.event(eventId);
		if (!event || !this.current) return null;
		const mine = this.#shownResults.filter(
			(result) => result.athleteId === this.current!.id && result.eventId === eventId
		);
		return pbWords(event.kind, mark, mine);
	}

	/** Reads what was typed for an event, as seconds or metres, or null if it isn't a mark (marks.ts). */
	readMark(eventId: string, typed: string): number | null {
		const event = this.event(eventId);
		return event ? parseMark(typed, event.kind) : null;
	}

	protected forget(): void {
		this.#athletes = {};
		this.#events = {};
		this.#results = {};
	}

	protected merge(changes: RunningChanges): void {
		for (const athlete of changes.athletes) {
			const known = this.#athletes[athlete.id];
			if (!known || athlete.seq >= known.seq) {
				this.#athletes[athlete.id] = {
					id: athlete.id,
					name: athlete.name,
					memberId: athlete.member_id,
					seq: athlete.seq
				};
			}
		}
		for (const event of changes.events) {
			const known = this.#events[event.id];
			if (!known || event.seq >= known.seq) {
				this.#events[event.id] = {
					id: event.id,
					name: event.name,
					kind: event.kind,
					spec: event.spec,
					place: event.place,
					seq: event.seq
				};
			}
		}
		for (const result of changes.results) {
			const known = this.#results[result.id];
			if (result.removed || this.#gone.has(result.id)) {
				this.#gone.add(result.id);
				delete this.#results[result.id];
			} else if (!known || result.seq >= known.seq) {
				this.#results[result.id] = {
					id: result.id,
					athleteId: result.athlete_id,
					eventId: result.event_id,
					mark: result.mark,
					date: result.date,
					meeting: result.meeting,
					ageGroup: result.age_group,
					seq: result.seq
				};
			}
		}
		this.seq = Math.max(this.seq, changes.seq);
	}

	#shownEvents(): RunEvent[] {
		return Object.values(this.#events);
	}

	/** What the backend would make of the phone's unsent changes, over what it last said. */
	#replayed(): { athletes: Record<string, KnownAthlete>; results: Record<string, KnownResult> } {
		const athletes = { ...this.#athletes };
		const results = { ...this.#results };
		for (const { op } of this.unsent()) {
			if (op.type === 'add_athlete' && !athletes[op.athlete_id]) {
				athletes[op.athlete_id] = { id: op.athlete_id, name: op.name, memberId: op.member_id ?? null, seq: 0 };
			}
			if (op.type === 'add_result' && !results[op.result_id] && !this.#gone.has(op.result_id)) {
				results[op.result_id] = {
					id: op.result_id,
					athleteId: op.athlete_id,
					eventId: op.event_id,
					mark: op.mark,
					date: op.date,
					meeting: op.meeting ?? null,
					ageGroup: op.age_group ?? null,
					seq: 0
				};
			}
		}
		return { athletes, results };
	}
}
