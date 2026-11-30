import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	dropIndex,
	draggable,
	HOLD_MS,
	HOLD_SLOP,
	makesRoom,
	rowsBefore,
	SCROLL_EDGE,
	SCROLL_MOST,
	scrollSpeed
} from './drag.ts';

// Rows 60 px tall, their middles at 30, 90, 150, 210, 270.
const middles = [30, 90, 150, 210, 270];

describe('dragging by the handle', () => {
	it('lands where it is let go, among the other rows', () => {
		// The second row, dragged down past the third and fourth rows' middles.
		expect(dropIndex(middles, 1, 90 + 125)).toBe(3);
		// Up above the first row's middle.
		expect(dropIndex(middles, 3, 210 - 190)).toBe(0);
		// To the bottom, past everything.
		expect(dropIndex(middles, 0, 400)).toBe(4);
	});

	it('stays put when it has not passed another row’s middle', () => {
		expect(dropIndex(middles, 2, 150 + 50)).toBe(2);
		expect(dropIndex(middles, 2, 150 - 50)).toBe(2);
	});

	it('moves the rows it passes up or down a row to make room', () => {
		// Dragged down from 1 to 3: rows 2 and 3 move up.
		expect([0, 1, 2, 3, 4].map((index) => makesRoom(index, 1, 3))).toEqual([0, 0, -1, -1, 0]);
		// Dragged up from 3 to 0: rows 0 to 2 move down.
		expect([0, 1, 2, 3, 4].map((index) => makesRoom(index, 3, 0))).toEqual([1, 1, 1, 0, 0]);
		// Not moved: nothing makes room.
		expect([0, 1, 2].map((index) => makesRoom(index, 1, 1))).toEqual([0, 0, 0]);
	});

	it('scrolls the list near its top or bottom edge, faster nearer the edge', () => {
		expect(scrollSpeed(300, 100, 700)).toBe(0);
		expect(scrollSpeed(100, 100, 700)).toBe(-SCROLL_MOST);
		expect(scrollSpeed(100 + SCROLL_EDGE / 2, 100, 700)).toBe(-SCROLL_MOST / 2);
		expect(scrollSpeed(700, 100, 700)).toBe(SCROLL_MOST);
		expect(scrollSpeed(750, 100, 700)).toBe(SCROLL_MOST);
	});
});

describe('dragging across the divider into the Shop’s order (AB#87)', () => {
	// Plasters, not placed yet (middle 30); the "In Aldi order" divider (middle 75, 30 px tall); then Bananas (120)
	// and Milk (180), in Aldi's order.
	const parts = [30, 75, 120, 180];
	const rows = [true, false, true, true];

	it('drops the last unplaced item just below the divider as first in the order, a move', () => {
		// Plasters dragged down 60 px: past the divider's middle, not Bananas'.
		const to = dropIndex(parts, 0, 30 + 60);

		expect(to).toBe(1);
		expect(to).not.toBe(0);
		// Among the other rows, it lands before Bananas: first in Aldi's order.
		expect(rowsBefore(rows, 0, to)).toBe(0);
	});

	it('is no move when it is let go above the divider, where it started', () => {
		expect(dropIndex(parts, 0, 30 + 30)).toBe(0);
	});

	it('lands among the rows as before further down', () => {
		// Past Bananas' middle: after Bananas.
		const to = dropIndex(parts, 0, 30 + 100);
		expect(rowsBefore(rows, 0, to)).toBe(1);
		// Milk dragged up above the divider, among the items not placed yet: before Bananas, after Plasters.
		expect(rowsBefore(rows, 3, dropIndex(parts, 3, 50))).toBe(1);
	});

	it('carries the divider along with the rows making room, so nothing covers it', () => {
		// Plasters dragged down past Bananas: the divider and Bananas both move up a row.
		expect(parts.map((_, index) => makesRoom(index, 0, 2))).toEqual([0, -1, -1, 0]);
	});
});

// The hold before the item lifts (AB#140), against a handle, row and list made just well enough for draggable().
describe('holding the handle before the item lifts (AB#140)', () => {
	class Handle extends EventTarget {
		row = {
			dataset: { dragRow: '' } as Record<string, string>,
			style: {} as Record<string, string>,
			parentElement: null as unknown,
			getBoundingClientRect: () => ({ top: 0, height: 60 })
		};
		list = {
			dataset: {} as Record<string, string>,
			scrollTop: 0,
			querySelectorAll: () => [this.row, other],
			getBoundingClientRect: () => ({ top: 0, bottom: 600 })
		};
		captured: number[] = [];
		closest = (selector: string) => (selector === '[data-drag-row]' ? this.row : null);
		setPointerCapture = (id: number) => this.captured.push(id);
		constructor() {
			super();
			this.row.parentElement = this.list;
		}
	}
	const rect = (top: number) => () => ({ top, height: 60 });
	const other = { dataset: { dragRow: '' }, style: {} as Record<string, string>, getBoundingClientRect: rect(60) };

	const pointer = (type: string, x: number, y: number, id = 1, button = 0) =>
		Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, button });

	let handle: Handle;
	let dropped: number[];
	let buzzes: number[];

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('requestAnimationFrame', () => 1);
		vi.stubGlobal('cancelAnimationFrame', () => undefined);
		buzzes = [];
		vi.stubGlobal('navigator', { vibrate: (ms: number) => buzzes.push(ms) });
		handle = new Handle();
		other.style = {};
		dropped = [];
		draggable((to) => dropped.push(to))(handle as unknown as HTMLElement);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const lifted = () => 'dragging' in handle.row.dataset;
	const fire = (event: Event) => handle.dispatchEvent(event);

	it('lifts the item after the hold, with a short buzz, and not before', () => {
		fire(pointer('pointerdown', 300, 30));
		vi.advanceTimersByTime(HOLD_MS - 1);
		expect(lifted()).toBe(false);
		expect(buzzes).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(lifted()).toBe(true);
		expect(buzzes).toHaveLength(1);
		expect(handle.captured).toEqual([1]);
	});

	it('does not stop the press at first, so the row can still scroll or swipe', () => {
		const down = pointer('pointerdown', 300, 30);
		fire(down);
		expect(down.defaultPrevented).toBe(false);
		expect(handle.captured).toEqual([]);
	});

	it('still lifts after wandering 8 px or less', () => {
		fire(pointer('pointerdown', 300, 30));
		fire(pointer('pointermove', 306, 35));
		fire(pointer('pointermove', 300, 30 + HOLD_SLOP));
		vi.advanceTimersByTime(HOLD_MS);
		expect(lifted()).toBe(true);
	});

	it.each([
		['up', 300, 30 - HOLD_SLOP - 1],
		['down', 300, 30 + HOLD_SLOP + 1],
		['sideways', 300 + HOLD_SLOP + 1, 30]
	])('never lifts after moving more than 8 px %s, even if the finger then stays still', (_, x, y) => {
		fire(pointer('pointerdown', 300, 30));
		fire(pointer('pointermove', x, y));
		fire(pointer('pointermove', 300, 30));
		vi.advanceTimersByTime(HOLD_MS * 2);
		expect(lifted()).toBe(false);
		fire(pointer('pointerup', 300, 30));
		expect(dropped).toEqual([]);
	});

	it('lifts nothing and sends nothing when let go before the hold', () => {
		fire(pointer('pointerdown', 300, 30));
		vi.advanceTimersByTime(HOLD_MS - 1);
		fire(pointer('pointerup', 300, 30));
		vi.advanceTimersByTime(HOLD_MS);
		expect(lifted()).toBe(false);
		expect(dropped).toEqual([]);
	});

	it('lifts nothing and sends nothing on a pointercancel before the hold', () => {
		fire(pointer('pointerdown', 300, 30));
		fire(pointer('pointercancel', 300, 30));
		vi.advanceTimersByTime(HOLD_MS * 2);
		expect(lifted()).toBe(false);
		expect(dropped).toEqual([]);
	});

	it('drags as before after the hold: letting go past the next row sends one place', () => {
		fire(pointer('pointerdown', 300, 30));
		vi.advanceTimersByTime(HOLD_MS);
		fire(pointer('pointermove', 300, 100));
		fire(pointer('pointerup', 300, 100));
		expect(lifted()).toBe(false);
		expect(dropped).toEqual([1]);
	});

	it('sends nothing when let go where it started after the hold', () => {
		fire(pointer('pointerdown', 300, 30));
		vi.advanceTimersByTime(HOLD_MS);
		fire(pointer('pointerup', 300, 30));
		expect(dropped).toEqual([]);
	});

	it('cancels the page scroll under the lifted item only', () => {
		const before = Object.assign(new Event('touchmove', { cancelable: true }));
		fire(before);
		expect(before.defaultPrevented).toBe(false);
		fire(pointer('pointerdown', 300, 30));
		vi.advanceTimersByTime(HOLD_MS);
		const after = new Event('touchmove', { cancelable: true });
		fire(after);
		expect(after.defaultPrevented).toBe(true);
	});

	it('measures the 8 px from where the finger went down, so small steps add up and cancel the hold', () => {
		fire(pointer('pointerdown', 300, 30));
		for (let y = 31; y <= 30 + 3 * HOLD_SLOP; y++) fire(pointer('pointermove', 300, y));
		vi.advanceTimersByTime(HOLD_MS * 2);
		expect(lifted()).toBe(false);
	});

	it('keeps the row’s swipe from following the finger once lifted, but not during the hold', () => {
		fire(pointer('pointerdown', 300, 30));
		const during = pointer('pointermove', 303, 31);
		fire(during);
		expect(during.cancelBubble).toBe(false);
		vi.advanceTimersByTime(HOLD_MS);
		const after = pointer('pointermove', 340, 32);
		fire(after);
		expect(after.cancelBubble).toBe(true);
		// Letting go still reaches the row, so its swipe finishes cleanly.
		const up = pointer('pointerup', 340, 32);
		fire(up);
		expect(up.cancelBubble).toBe(false);
	});

	it('ignores a press that is not the main button', () => {
		fire(pointer('pointerdown', 300, 30, 1, 2));
		vi.advanceTimersByTime(HOLD_MS);
		expect(lifted()).toBe(false);
	});
});
