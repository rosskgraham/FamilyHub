// The Shopping list on the phone (AB#57): the backend's items, with the phone's own changes shown on top straight
// away, sorted for the Shop picked on this phone (AB#86), and the regulars to add in a few taps (AB#111). How changes
// are queued, sent, retried and caught up is shared with To-dos, in synced.svelte.ts.

import { SvelteSet } from 'svelte/reactivity';
import { Synced, TICKED_OFF_SHOWN_FOR, validText, type Options, type SyncApi } from './synced.svelte.ts';

export {
	MOST_TEXT,
	Rejected,
	SignedOut,
	TICKED_OFF_SHOWN_FOR,
	UNDO_FOR,
	validText,
	type Options,
	type Reach
} from './synced.svelte.ts';

/** The longest a Shop's name can be, as the backend allows. */
export const MOST_SHOP_NAME = 50;
/** How many regulars the phone offers (board D). */
export const MOST_REGULARS = 20;

/** An item as GET /lists/shopping/items gives it. */
export interface ServerItem {
	id: string;
	text: string;
	ticked_off: boolean;
	ticked_off_at: string | null;
	removed: boolean;
	seq: number;
	added_seq: number;
}

/** A Shop as GET /lists/shopping/items gives it (#85): its walking order is matched item names, first to last. */
export interface ServerShop {
	id: string;
	name: string;
	order: string[];
	seq: number;
}

export interface Changes {
	items: ServerItem[];
	shops?: ServerShop[];
	seq: number;
}

export type ItemOperation =
	| { id: string; type: 'add' | 'rename'; item_id: string; text: string }
	| { id: string; type: 'tick' | 'untick' | 'remove'; item_id: string };

export type ShopOperation =
	| { id: string; type: 'add_shop'; shop_id: string; name: string }
	| { id: string; type: 'place'; shop_id: string; name: string; after: string | null };

/** Stops a name being offered as a regular, for the Household, until it's added again (#109). */
export type DontSuggest = { id: string; type: 'dont_suggest'; name: string };

export type Operation = ItemOperation | ShopOperation | DontSuggest;

/** The backend's Shopping list, and its regulars: the names bought most, best first (#109). */
export type ListApi = SyncApi<Operation, Changes> & { regulars(limit: number): Promise<string[]> };

/** An item as the list shows it. */
export interface Shown {
	id: string;
	text: string;
	tickedOff: boolean;
	/** A change to it hasn't reached the backend yet (screen F's "waiting"). */
	waiting: boolean;
	/** The picked Shop has learned where it goes (screen L). False with no Shop picked. */
	placed: boolean;
}

/** A Shop the list can be sorted for. */
export interface ShopChoice {
	id: string;
	name: string;
}

/** What the phone keeps of the list between openings (AB#58): what it last heard, and what it hasn't sent. */
export interface SavedList {
	seq: number;
	known: Record<string, Known>;
	queue: Pending[];
	gone: string[];
	/** The Shops the phone knows, and the one picked on this phone (AB#86). Copies saved before have neither. */
	shops?: Record<string, ServerShop>;
	shop?: string | null;
	/** The regulars last fetched, for no signal (AB#111). Copies saved before have none. */
	regulars?: string[];
}

interface Known {
	id: string;
	text: string;
	tickedOff: boolean;
	tickedOffAt: number | null;
	/** Newest first. The phone's own unsent adds go above everything the backend has numbered. */
	order: number;
	/** The backend's number for its last change, so an answer that arrives late doesn't undo a newer one. */
	seq: number;
}

interface Pending {
	op: Operation;
	/** When it was made, for a tick's 10 minutes. */
	at: number;
}

const TRAILING_PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]+$/;

/**
 * The form item names are matched in, as the backend's match_name: lowercase, trimmed, runs of spaces collapsed,
 * trailing punctuation stripped, and no plural merging.
 */
export function matchName(text: string): string {
	return text.toLowerCase().split(/\s+/).filter(Boolean).join(' ').replace(TRAILING_PUNCTUATION, '').trimEnd();
}

/** A Shop's order after placing name straight after after, or at the start, as the backend does it. */
export function placeIn(order: string[], name: string, after: string | null): string[] {
	const matched = matchName(name);
	const follows = after === null ? null : matchName(after);
	if (!matched || matched === follows) return order;
	const rest = order.filter((known) => known !== matched);
	const at = follows !== null && rest.includes(follows) ? rest.indexOf(follows) + 1 : 0;
	return [...rest.slice(0, at), matched, ...rest.slice(at)];
}

export class ShoppingList extends Synced<Operation, Changes> {
	#known: Record<string, Known> = $state({});
	#shops: Record<string, ServerShop> = $state({});
	#picked: string | null = $state(null);
	// Removed for good, so an answer that arrives late can't bring an item back.
	#gone = new SvelteSet<string>();
	#api: ListApi;
	// The regulars last fetched, best first (AB#111).
	#regulars: string[] = $state([]);

	/** The Shops, with the phone's own unsent changes to them on top: each one's walking order, by id. */
	readonly #shopView: Record<string, ServerShop> = $derived.by(() => this.#viewShops());
	/** The Shops to pick from, by name. */
	readonly shops: ShopChoice[] = $derived(
		Object.values(this.#shopView)
			.map(({ id, name }) => ({ id, name }))
			.sort((a, b) => a.name.localeCompare(b.name))
	);
	/** The Shop picked on this phone (screen K), or null for newest first. */
	readonly shop: ShopChoice | null = $derived(
		this.#picked && this.#shopView[this.#picked] ? { id: this.#picked, name: this.#shopView[this.#picked]!.name } : null
	);
	/**
	 * Items to get, then those ticked off in the last 10 minutes. With no Shop picked, newest first. With one,
	 * those it hasn't placed come first, newest first, then the rest in its walking order (screen L).
	 */
	readonly items: Shown[] = $derived.by(() => this.#view());
	readonly toGet: number = $derived(this.items.filter((item) => !item.tickedOff).length);
	/**
	 * The regulars to offer (board D): those last fetched, best first, leaving out anything on the list and any it's
	 * stopping suggesting, up to 20.
	 */
	readonly regulars: string[] = $derived.by(() => this.#viewRegulars());
	/** The regular just stopped, while its Undo shows (board E). */
	readonly stopped: string | null = $derived(this.held?.op.type === 'dont_suggest' ? this.held.text : null);

	constructor(api: ListApi, options: Options = {}) {
		super(api, options);
		this.#api = api;
	}

	/** Starts from the phone's copy, with no wait for the backend. refresh() then catches up and sends. */
	restore(saved: SavedList): void {
		this.#known = structuredClone(saved.known);
		this.#shops = structuredClone(saved.shops ?? {});
		this.#picked = saved.shop ?? null;
		this.queue = structuredClone(saved.queue);
		this.#gone.clear();
		for (const id of saved.gone) this.#gone.add(id);
		this.seq = saved.seq;
		this.#regulars = [...(saved.regulars ?? [])];
		this.startClock();
	}

	/** What to keep on the phone. A remove waiting for its Undo isn't in it: it's sent when the app's put away. */
	snapshot(): SavedList {
		return {
			seq: this.seq,
			known: $state.snapshot(this.#known),
			queue: $state.snapshot(this.queue),
			gone: [...this.#gone],
			shops: $state.snapshot(this.#shops),
			shop: this.#picked,
			regulars: $state.snapshot(this.#regulars)
		};
	}

	add(text: string): boolean {
		const valid = validText(text);
		if (!valid) return false;
		this.push({ id: this.newId(), type: 'add', item_id: this.newId(), text: valid });
		return true;
	}

	toggle(id: string): void {
		const item = this.items.find((shown) => shown.id === id);
		if (!item) return;
		this.push({ id: this.newId(), type: item.tickedOff ? 'untick' : 'tick', item_id: id });
	}

	/** Changes the item's text. Text that's unchanged, empty or too long sends nothing. */
	rename(id: string, text: string): boolean {
		const valid = validText(text);
		const item = this.items.find((shown) => shown.id === id);
		if (!valid || !item || valid === item.text) return false;
		this.push({ id: this.newId(), type: 'rename', item_id: id, text: valid });
		return true;
	}

	/** Sorts the list for a Shop, or newest first with null. Kept on this phone only. */
	pick(shopId: string | null): void {
		this.#picked = shopId;
		this.onchange();
	}

	/** Adds a Shop for the Household, and picks it on this phone (screen N). */
	addShop(name: string): boolean {
		const valid = validText(name, MOST_SHOP_NAME);
		if (!valid) return false;
		const shopId = this.newId();
		this.#picked = shopId;
		this.push({ id: this.newId(), type: 'add_shop', shop_id: shopId, name: valid });
		return true;
	}

	/**
	 * An item to get has been dragged to position to among the items to get (screen M). Teaches the picked Shop
	 * that it goes straight after the nearest item above it there that the Shop knows, or at the start.
	 */
	place(id: string, to: number): void {
		const shop = this.shop && this.#shopView[this.shop.id];
		const toGet = this.items.filter((item) => !item.tickedOff);
		const moved = toGet.find((item) => item.id === id);
		if (!shop || !moved) return;
		const rest = toGet.filter((item) => item !== moved);
		const self = matchName(moved.text);
		const known = (item: Shown) => matchName(item.text) !== self && shop.order.includes(matchName(item.text));
		const above = rest.slice(0, Math.max(0, Math.min(to, rest.length))).findLast(known);
		const after = above ? above.text : null;
		if (placeIn(shop.order, moved.text, after).join('\n') === shop.order.join('\n')) return;
		this.push({ id: this.newId(), type: 'place', shop_id: shop.id, name: moved.text, after });
	}

	/** Takes the item off straight away, and sends the remove once its Undo has gone. */
	remove(id: string): void {
		const item = this.items.find((shown) => shown.id === id);
		if (!item) return;
		this.hold({ id: this.newId(), type: 'remove', item_id: id }, item.text);
	}

	/** Fetches the regulars. With no signal, the last ones fetched stay, and are kept in the phone's copy. */
	async loadRegulars(): Promise<void> {
		try {
			this.#regulars = await this.#api.regulars(MOST_REGULARS);
			this.onchange();
		} catch {
			// The list's own sends and catch-ups say whether the backend can be reached.
		}
	}

	/**
	 * Adds each regular named as its own item, in one batch. They go on newest first, so the list shows them at the
	 * top in the order they were offered.
	 */
	addRegulars(names: string[]): number {
		const offered = this.regulars;
		const picked = offered.filter((name) => names.includes(name));
		this.pushAll(picked.toReversed().map((text) => ({ id: this.newId(), type: 'add', item_id: this.newId(), text })));
		return picked.length;
	}

	/** Stops offering a regular straight away, and sends dont_suggest once its Undo has gone (board E). */
	stopSuggesting(name: string): void {
		this.hold({ id: this.newId(), type: 'dont_suggest', name }, name);
	}

	// A regular stopped stays out of the list after it's sent, before the next fetch leaves it out too.
	protected sendHeld(): void {
		const op = this.held?.op;
		if (op?.type === 'dont_suggest') {
			this.#regulars = this.#regulars.filter((name) => matchName(name) !== matchName(op.name));
		}
		super.sendHeld();
	}

	protected forget(): void {
		this.#known = {};
		this.#shops = {};
	}

	protected merge(changes: Changes): void {
		for (const item of changes.items) {
			const known = this.#known[item.id];
			if (item.removed || this.#gone.has(item.id)) {
				this.#gone.add(item.id);
				delete this.#known[item.id];
			} else if (!known || item.seq >= known.seq) {
				this.#known[item.id] = {
					id: item.id,
					text: item.text,
					tickedOff: item.ticked_off,
					tickedOffAt: item.ticked_off_at ? Date.parse(item.ticked_off_at) : null,
					order: item.added_seq,
					seq: item.seq
				};
			}
		}
		for (const shop of changes.shops ?? []) {
			const known = this.#shops[shop.id];
			if (!known || shop.seq >= known.seq) this.#shops[shop.id] = shop;
		}
		this.seq = Math.max(this.seq, changes.seq);
	}

	#viewRegulars(): string[] {
		const left = [
			...this.items.map((item) => matchName(item.text)),
			...this.unsent().flatMap(({ op }) => (op.type === 'dont_suggest' ? [matchName(op.name)] : []))
		];
		return this.#regulars.filter((name) => !left.includes(matchName(name))).slice(0, MOST_REGULARS);
	}

	#viewShops(): Record<string, ServerShop> {
		const shops: Record<string, ServerShop> = {};
		for (const [id, shop] of Object.entries(this.#shops)) shops[id] = { ...shop, order: [...shop.order] };
		for (const { op } of this.queue) {
			if (op.type === 'add_shop') {
				shops[op.shop_id] ??= { id: op.shop_id, name: op.name, order: [], seq: 0 };
			} else if (op.type === 'place') {
				const shop = shops[op.shop_id];
				if (shop) shop.order = placeIn(shop.order, op.name, op.after);
			}
		}
		return shops;
	}

	#view(): Shown[] {
		const items: Record<string, Known> = {};
		for (const [id, item] of Object.entries(this.#known)) items[id] = { ...item };
		this.unsent().forEach(({ op, at }, index) => {
			if (op.type === 'add_shop' || op.type === 'place' || op.type === 'dont_suggest') return;
			const item = items[op.item_id];
			switch (op.type) {
				case 'add':
					if (!item && !this.#gone.has(op.item_id)) {
						items[op.item_id] = {
							id: op.item_id,
							text: op.text,
							tickedOff: false,
							tickedOffAt: null,
							order: Number.MAX_SAFE_INTEGER / 2 + index,
							seq: 0
						};
					}
					break;
				case 'tick':
					if (item) Object.assign(item, { tickedOff: true, tickedOffAt: at });
					break;
				case 'untick':
					if (item) Object.assign(item, { tickedOff: false, tickedOffAt: null });
					break;
				case 'rename':
					if (item) item.text = op.text;
					break;
				case 'remove':
					delete items[op.item_id];
					break;
			}
		});
		const unsent = this.queue.map(({ op }) => ('item_id' in op ? op.item_id : null));
		// Where the picked Shop has each item, by its matched name; -1 for one it hasn't placed.
		const walking = this.shop ? this.#shopView[this.shop.id]!.order : null;
		const at = (item: Known) => (walking ? walking.indexOf(matchName(item.text)) : -1);
		return Object.values(items)
			.filter((item) => !item.tickedOff || (item.tickedOffAt ?? 0) > this.now - TICKED_OFF_SHOWN_FOR)
			.map((item) => ({ item, at: item.tickedOff ? -1 : at(item) }))
			.sort(
				(a, b) =>
					Number(a.item.tickedOff) - Number(b.item.tickedOff) ||
					Number(a.at >= 0) - Number(b.at >= 0) ||
					a.at - b.at ||
					b.item.order - a.item.order
			)
			.map(({ item: { id, text, tickedOff }, at }) => ({
				id,
				text,
				tickedOff,
				waiting: unsent.includes(id),
				placed: at >= 0
			}));
	}
}
