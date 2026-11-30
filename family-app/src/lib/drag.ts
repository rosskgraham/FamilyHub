// Drag an item by its handle to put it where it is in the shop (AB#86, design/mockups/family-app screen M). Only
// the handle drags, so the row still swipes to remove and the words still edit. The item lifts and follows the
// finger, the items it passes make room, and letting go places it there. Near the top or bottom of the list, the
// list scrolls.
//
// The item only lifts after the handle has been held still (AB#140), so a thumb going up or down the list over a
// handle scrolls it, and one going sideways swipes the row, instead of dragging the item. Until then the handle is
// just part of the row.
//
// The divider into a Shop's walking order ("In Aldi order", marked [data-drag-divider]) takes part like a row
// (AB#87): rows making room carry it along rather than cover it, and dropping an item just below it is a move,
// which is how the last item not placed yet goes first in the Shop's order.

/** How close to the list's top or bottom edge, in pixels, the finger makes it scroll. */
export const SCROLL_EDGE = 56;
/** The most the list scrolls each frame, in pixels. */
export const SCROLL_MOST = 12;
/** How long, in milliseconds, the handle is held still before the item lifts: Android's own long press. */
export const HOLD_MS = 400;
/** How far, in pixels, the finger can wander during the hold before it's a scroll or a swipe: Android's touch slop. */
export const HOLD_SLOP = 8;
/** How long the buzz is when the item lifts, in milliseconds. */
const BUZZ_MS = 20;

/**
 * Where a dragged row lands, as its position among the other parts of the list (rows and the divider): how many
 * of them have their middle above the dragged row's middle. middles are the parts' middles before the drag, the
 * dragged row's included at from.
 */
export function dropIndex(middles: number[], from: number, middle: number): number {
	return middles.filter((other, index) => index !== from && other < middle).length;
}

/** How far the parts between where it was and where it lands move to make room: up or down a row, or not at all. */
export function makesRoom(index: number, from: number, to: number): -1 | 0 | 1 {
	if (from < to && index > from && index <= to) return -1;
	if (to < from && index >= to && index < from) return 1;
	return 0;
}

/**
 * Where a row dropped at position to among the other parts lands among the other rows: how many of the parts
 * before it are rows, not the divider. rows says which parts are rows, the dragged one's included at from.
 */
export function rowsBefore(rows: boolean[], from: number, to: number): number {
	return rows
		.filter((_, index) => index !== from)
		.slice(0, to)
		.filter(Boolean).length;
}

/** How fast to scroll with the finger at y, in a list spanning top to bottom: negative is up. */
export function scrollSpeed(y: number, top: number, bottom: number): number {
	if (y < top + SCROLL_EDGE) return -Math.ceil(SCROLL_MOST * Math.min(1, (top + SCROLL_EDGE - y) / SCROLL_EDGE));
	if (y > bottom - SCROLL_EDGE) return Math.ceil(SCROLL_MOST * Math.min(1, (y - (bottom - SCROLL_EDGE)) / SCROLL_EDGE));
	return 0;
}

/**
 * Makes a handle drag its row. The rows that can be dragged among are the list's elements marked
 * [data-drag-row], in order, with the divider marked [data-drag-divider] among them; ondrop gets where the row
 * lands among the other rows. A drop where it started, on the same side of the divider, sends nothing. The row
 * lifts after the handle has been held still for HOLD_MS; a move of more than HOLD_SLOP, letting go or a
 * pointercancel before then lifts nothing.
 */
export function draggable(ondrop: (to: number) => void) {
	return (handle: HTMLElement) => {
		let drag: {
			id: number;
			row: HTMLElement;
			parts: HTMLElement[];
			list: HTMLElement;
			from: number;
			to: number;
			middles: number[];
			height: number;
			startY: number;
			startScroll: number;
			y: number;
			frame: number;
		} | null = null;

		const position = () => {
			if (!drag) return;
			const { row, parts, list, from, middles, height, startY, startScroll, y } = drag;
			const dy = y + list.scrollTop - (startY + startScroll);
			row.style.transform = `translateY(${dy}px) scale(1.03)`;
			drag.to = dropIndex(middles, from, middles[from]! + dy);
			parts.forEach((other, index) => {
				if (index === from) return;
				const room = makesRoom(index, from, drag!.to);
				other.style.transform = room ? `translateY(${room * height}px)` : '';
			});
		};

		const scroll = () => {
			if (!drag) return;
			const { top, bottom } = drag.list.getBoundingClientRect();
			const speed = scrollSpeed(drag.y, top, bottom);
			if (speed) {
				drag.list.scrollTop += speed;
				position();
			}
			drag.frame = requestAnimationFrame(scroll);
		};

		const end = (place: boolean) => {
			if (!drag) return;
			const { row, parts, list, to, from, frame } = drag;
			cancelAnimationFrame(frame);
			drag = null;
			for (const other of parts) {
				other.style.transform = '';
				other.style.transition = '';
			}
			delete row.dataset.dragging;
			delete list.dataset.dragging;
			const rows = parts.map((part) => part.dataset.dragRow !== undefined);
			if (place && to !== from) ondrop(rowsBefore(rows, from, to));
		};

		/** The handle is down, and not yet held long enough to lift: where, and the timer that lifts it. */
		let holding: { id: number; x: number; y: number; nowY: number; timer: ReturnType<typeof setTimeout> } | null = null;

		const stopHolding = () => {
			if (!holding) return;
			clearTimeout(holding.timer);
			holding = null;
		};

		const lift = () => {
			if (!holding) return;
			const { id, nowY: y } = holding;
			holding = null;
			const row = handle.closest<HTMLElement>('[data-drag-row]');
			const list = row?.parentElement;
			if (!row || !list) return;
			const parts = [...list.querySelectorAll<HTMLElement>(':scope > [data-drag-row], :scope > [data-drag-divider]')];
			const middles = parts.map((other) => {
				const rect = other.getBoundingClientRect();
				return rect.top + rect.height / 2;
			});
			drag = {
				id,
				row,
				parts,
				list,
				from: parts.indexOf(row),
				to: parts.indexOf(row),
				middles,
				height: row.getBoundingClientRect().height,
				startY: y,
				startScroll: list.scrollTop,
				y,
				frame: 0
			};
			try {
				handle.setPointerCapture(id);
			} catch {
				// The pointer has gone; its pointerup or pointercancel ends the drag.
			}
			row.dataset.dragging = '';
			list.dataset.dragging = '';
			for (const other of parts) if (other !== row) other.style.transition = 'transform 0.15s ease-out';
			// Best effort: a phone that doesn't allow it just shows the lift.
			navigator.vibrate?.(BUZZ_MS);
			drag.frame = requestAnimationFrame(scroll);
		};

		const down = (event: PointerEvent) => {
			if (event.button !== 0 || drag || holding) return;
			if (!handle.closest('[data-drag-row]')?.parentElement) return;
			// Nothing is stopped or captured yet: until the hold ends, this is part of the row, which can scroll or swipe.
			holding = {
				id: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				nowY: event.clientY,
				timer: setTimeout(lift, HOLD_MS)
			};
		};

		const move = (event: PointerEvent) => {
			if (holding && event.pointerId === holding.id) {
				if (Math.hypot(event.clientX - holding.x, event.clientY - holding.y) > HOLD_SLOP) stopHolding();
				else holding.nowY = event.clientY;
				return;
			}
			if (!drag || event.pointerId !== drag.id) return;
			// The row's own swipe mustn't follow the finger now: it would take the gesture and the drag would never end.
			event.stopPropagation();
			event.preventDefault();
			drag.y = event.clientY;
			position();
		};

		const up = (event: PointerEvent) => {
			if (holding && event.pointerId === holding.id) stopHolding();
			if (drag && event.pointerId === drag.id) end(true);
		};
		const cancel = () => {
			stopHolding();
			end(false);
		};
		// With the handle's touch-action letting the page scroll, only cancelling touchmove stops a scroll under a
		// lifted item; the finger has been still, so none has started and it can still be cancelled.
		const touchmove = (event: TouchEvent) => {
			if (drag && event.cancelable) event.preventDefault();
		};
		// A long press mustn't open the phone's own menu over the lift.
		const contextmenu = (event: Event) => {
			if (drag || holding) event.preventDefault();
		};

		handle.addEventListener('pointerdown', down);
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', cancel);
		handle.addEventListener('touchmove', touchmove, { passive: false });
		handle.addEventListener('contextmenu', contextmenu);
		return () => {
			stopHolding();
			end(false);
			handle.removeEventListener('touchmove', touchmove);
			handle.removeEventListener('contextmenu', contextmenu);
			handle.removeEventListener('pointerdown', down);
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', cancel);
		};
	};
}
