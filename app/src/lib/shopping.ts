import { MOST_INGREDIENTS, PLAN_DAYS } from './meals.ts';
import type { Change, Item, ListStatus } from './lists.ts';

export type ShoppingItem = Item<{ text: string }>;

/** Where the Shopping list on screen came from, and how fresh it is. */
export type ShoppingStatus = ListStatus;

/** What the screen asks the server to change. */
export type ShoppingChange = Change<{ text: string }>;

/** The Household's regulars, best first, leaving out what's on the list (AB#110). */
export interface Regulars {
	names: string[];
	/** The backend couldn't be reached, so these are the last ones it gave. */
	offline: boolean;
}

/** An ingredient of a dinner planned in the coming days, and which: "Tonight · Fajitas" (AB#107). */
export interface PlannedIngredient {
	name: string;
	for: string;
}

/** What the Regulars panel offers: planned meals' ingredients not on the list, then the regulars (AB#107). */
export interface Suggestions extends Regulars {
	planned: PlannedIngredient[];
}

/** The most regulars the Hub offers at once. */
export const MOST_REGULARS = 24;

/** The most the Regulars panel adds in one go: every planned meal's ingredients, and the regulars (AB#107). */
export const MOST_FROM_PANEL = PLAN_DAYS * MOST_INGREDIENTS + MOST_REGULARS;

/**
 * The form item names are matched in, as the backend's match_name does, so "Milk", " milk " and "Milk." are one name.
 * Plurals aren't merged: "apple" and "apples" are two.
 */
export function matchName(text: string): string {
	return text
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.join(' ')
		.replace(/[!-/:-@[-`{-~]+$/, '')
		.trimEnd();
}

/** The most items the Hub adds in one go: a meal's ingredients, all of them (AB#100). */
export const MOST_ADDED_AT_ONCE = 50;

/**
 * Whether a name is already on the Shopping list (AB#100, and the Regulars panel's planned ingredients, AB#107): an item
 * still to get whose matchName is the same, so " Onions." is on a list with "onions". Give it the list as the Hub has it,
 * which includes adds still waiting to be sent. Items ticked off don't count, as they've been bought.
 */
export function onTheList(items: readonly { text: string; tickedOff: boolean }[]): (name: string) => boolean {
	const toGet = new Set(items.filter((i) => !i.tickedOff).map((i) => matchName(i.text)));
	return (name) => {
		const key = matchName(name);
		return key !== '' && toGet.has(key);
	};
}

/** What an item is sorted by: its matchName, without accents or anything before its first letter or digit. */
function sortKey(text: string): string {
	return matchName(text)
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/^[^\p{L}\p{N}]+/u, '');
}

const collator = new Intl.Collator('en-GB', { numeric: true });

/**
 * The Shopping list in the order the Hub shows it (AB#124): what's still to get A–Z, then what's ticked off, A–Z among
 * themselves. Names that sort the same keep the order they came in.
 */
export function inShoppingOrder<T extends { text: string; tickedOff: boolean }>(items: readonly T[]): T[] {
	const keyed = items.map((item) => ({ item, key: sortKey(item.text) }));
	const byName = (a: { key: string }, b: { key: string }) => collator.compare(a.key, b.key);
	return [
		...keyed.filter((k) => !k.item.tickedOff).sort(byName),
		...keyed.filter((k) => k.item.tickedOff).sort(byName)
	].map((k) => k.item);
}

/**
 * How long each column of the Shopping list is (AB#169): `rows` at least, and longer once the items outgrow
 * `columns` of that, so the list reads down each column and scrolls up and down, never sideways.
 */
export function columnRows(count: number, rows: number, columns: number): number {
	return Math.max(rows, Math.ceil(count / columns));
}
