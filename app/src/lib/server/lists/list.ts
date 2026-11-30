// What the Hub's lists have in common on the server, whichever backend list they show: the Shopping list and To-dos.
import type { Addition, Change, Item, ListStatus } from '#lib/lists.ts';

export interface ListResult<I> {
	items: I[];
	status: ListStatus;
}

export interface Feed<A extends Addition, I extends Item<A>> {
	/** The list, or a stale or empty one with a status saying why. */
	load(): Promise<ListResult<I>>;
	/** Makes a change, or queues it while the backend can't be reached. Resolves to 200, or 202 if it's queued. */
	apply(change: Change<A>): Promise<200 | 202>;
}

/** The changes a sample list takes. */
export interface ChangeTarget<A extends Addition> {
	/** Resolves to the new item's id. */
	add(addition: A): Promise<string>;
	setTickedOff(id: string, tickedOff: boolean): Promise<void>;
	remove(id: string): Promise<void>;
}

/**
 * How long a ticked-off item stays, struck through, so a mis-tap at the Hub can be undone. Not longer: items ticked off
 * in the shop on a phone are bought, and shouldn't fill the wall when everyone gets home.
 */
export const TICKED_MS = 10 * 60_000;
