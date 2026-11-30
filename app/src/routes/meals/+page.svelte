<script lang="ts">
	import IngredientsPanel from '#lib/components/IngredientsPanel.svelte';
	import MealEditor from '#lib/components/MealEditor.svelte';
	import MealPicker from '#lib/components/MealPicker.svelte';
	import { dropMeal, hoverPreview, withPending, type DragSource, type DropTarget } from '#lib/meal-drag.ts';
	import { byName, dinnerOn, mealDetail, plannedFrom, weekFrom, type Meal, type MealChange } from '#lib/meals.ts';
	import { sendChange } from '#lib/quick-action.ts';
	import { formatWeekday } from '#lib/time.ts';
	import type { Attachment } from 'svelte/attachments';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Two beside the week (AB#99).
	const COLUMNS = 2;
	// At least four rows, so a few meals don't stretch to fill the Section. More scroll.
	const MIN_ROWS = 4;

	const meals = $derived([...data.meals.meals].sort(byName));
	const rows = $derived(Math.max(MIN_ROWS, Math.ceil(meals.length / COLUMNS)));
	const status = $derived(data.meals.status);

	// Today and the next 6 days, from the Hub's own date, which the screen reloads every minute, so the week moves on at
	// midnight without a reload.
	const week = $derived(weekFrom(data.today));

	// The meal open in the editor: one of the saved meals, 'new', or nothing. A new meal from the picker is planned for
	// the picker's day as it's saved.
	let open: Meal | 'new' | null = $state(null);
	let planFor: string | undefined = $state(undefined);
	// The day whose picker is open.
	let picking: string | null = $state(null);

	// The planned day whose ingredients are open, to add to Shopping (AB#100).
	let shoppingFor: { date: string; meal: Meal } | null = $state(null);

	function editMeal(meal: Meal | 'new', forDay?: string) {
		planFor = forDay;
		open = meal;
	}

	// A note at the bottom for a few seconds: how many went on the Shopping list after the ingredients close, or what a
	// drop did, with Undo (AB#136), or that a drop's change didn't go.
	const NOTE_MS = 4000;
	const UNDO_MS = 6000;
	let note: { text: string; undo?: MealChange[]; problem?: boolean } | null = $state(null);
	let noteTimer: ReturnType<typeof setTimeout> | undefined;
	function showNote(next: NonNullable<typeof note>, ms = NOTE_MS) {
		note = next;
		clearTimeout(noteTimer);
		noteTimer = setTimeout(() => (note = null), ms);
	}
	function added(count: number) {
		if (count > 0) showNote({ text: `Added ${count} to Shopping` });
	}

	// Dragging meals onto, between and off days (AB#136). A drop's changes show over the plan straight away, until the
	// Hub has answered and the page has the plan again; they're sent one at a time, in the order they were made.
	let pending: { key: number; changes: MealChange[] }[] = $state([]);
	let nextKey = 0;
	let sending: Promise<void> = Promise.resolve();
	const plan = $derived(
		withPending(
			data.meals.plan,
			pending.flatMap((p) => p.changes)
		)
	);

	function send(changes: MealChange[]) {
		const key = nextKey++;
		pending.push({ key, changes });
		sending = sending.then(async () => {
			for (const change of changes) {
				const problem = await sendChange('/api/meals', change);
				if (problem) {
					showNote({ text: problem, problem: true });
					break;
				}
			}
			pending = pending.filter((p) => p.key !== key);
		});
	}

	// The day just planned by a drop, flashed for a moment.
	const FLASH_MS = 1200;
	let flashing: string | null = $state(null);
	let flashTimer: ReturnType<typeof setTimeout> | undefined;

	function undo(changes: MealChange[]) {
		note = null;
		send(changes);
	}

	// A press becomes a drag once held this long without moving further than this, in screen pixels; moving first is a
	// swipe, which scrolls the grid, and letting go first is a tap.
	const HOLD_MS = 300;
	const SLOP = 12;
	// How far above the pointer the ghost's bottom edge sits, in the Hub's pixels.
	const GHOST_GAP = 46;
	const weekdayOf = (date: string) => formatWeekday(date, 'long');
	let press: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
	let drag: { id: number; source: DragSource; name: string; x: number; y: number; over: DropTarget } | null =
		$state(null);
	// Letting go of a drag over a button would click it.
	let swallowClick = false;
	// A fixed point at the Hub's top left, and the week, to place the ghost in the Hub's own pixels, as the Hub is
	// scaled with a CSS transform to fit the screen (+layout.svelte).
	let layer: HTMLElement | undefined = $state();
	let weekSection: HTMLElement | undefined = $state();

	const draggedName = (source: DragSource) =>
		source.kind === 'day'
			? dinnerOn(source.date, plan, data.meals.meals)?.name
			: data.meals.meals.find((meal) => meal.id === source.mealId)?.name;

	function hubPoint(clientX: number, clientY: number) {
		const origin = layer!.getBoundingClientRect();
		const scale = weekSection!.getBoundingClientRect().width / weekSection!.offsetWidth || 1;
		return { x: (clientX - origin.left) / scale, y: (clientY - origin.top) / scale };
	}

	function targetAt(clientX: number, clientY: number): DropTarget {
		const under = document.elementFromPoint(clientX, clientY);
		const date = under?.closest<HTMLElement>('[data-drop-day]')?.dataset.dropDay;
		if (date) return { kind: 'day', date };
		return under?.closest('[data-drop-week]') ? { kind: 'week' } : { kind: 'outside' };
	}

	function pressed(event: PointerEvent, source: DragSource) {
		if (!event.isPrimary || event.button !== 0 || drag) return;
		swallowClick = false;
		clearPress();
		const element = event.currentTarget as HTMLElement;
		const { pointerId: id, clientX: x, clientY: y } = event;
		press = { id, x, y, timer: setTimeout(() => pickUp(element, source), HOLD_MS) };
	}

	function clearPress() {
		if (press) clearTimeout(press.timer);
		press = null;
	}

	function pickUp(element: HTMLElement, source: DragSource) {
		const held = press;
		press = null;
		const name = held && draggedName(source);
		if (!held || !name) return;
		try {
			// So the pointer's moves come here, wherever it goes.
			element.setPointerCapture(held.id);
		} catch {
			// The pointer has already gone.
			return;
		}
		swallowClick = true;
		drag = { id: held.id, source, name, ...hubPoint(held.x, held.y), over: targetAt(held.x, held.y) };
	}

	function moved(event: PointerEvent) {
		if (press?.id === event.pointerId) {
			if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP) clearPress();
		} else if (drag?.id === event.pointerId) {
			drag = {
				...drag,
				...hubPoint(event.clientX, event.clientY),
				over: targetAt(event.clientX, event.clientY)
			};
		}
	}

	function letGo(event: PointerEvent, cancelled: boolean) {
		if (press?.id === event.pointerId) clearPress();
		if (!drag || (!cancelled && drag.id !== event.pointerId)) return;
		const { source } = drag;
		const target = cancelled ? null : targetAt(event.clientX, event.clientY);
		drag = null;
		// After the click letting go makes, if it makes one. A cancelled pointer makes none, so the next press resets it.
		if (!cancelled) setTimeout(() => (swallowClick = false));
		const done = dropMeal(source, target, plan, data.meals.meals);
		if (!done) return;
		send(done.changes);
		showNote({ text: done.note, undo: done.undo }, UNDO_MS);
		flashing = done.flash;
		clearTimeout(flashTimer);
		flashTimer = setTimeout(() => (flashing = null), FLASH_MS);
	}

	/** Whether a click is the end of a drag, not a tap. */
	function dragClick() {
		const swallow = swallowClick;
		swallowClick = false;
		return swallow;
	}

	// Once a meal is picked up, the finger moving mustn't scroll the grid. Only a listener that isn't passive, there
	// from the touch's start, can stop it.
	const holdStill: Attachment<HTMLElement> = (element) => {
		const stop = (event: TouchEvent) => {
			if (drag && event.cancelable) event.preventDefault();
		};
		element.addEventListener('touchmove', stop, { passive: false });
		return () => element.removeEventListener('touchmove', stop);
	};
</script>

<svelte:window
	onpointermove={moved}
	onpointerup={(event) => letGo(event, false)}
	onpointercancel={(event) => letGo(event, true)}
/>

<section class="week" aria-labelledby="week-title" data-drop-week bind:this={weekSection}>
	<div class="head">
		<h2 id="week-title">This week</h2>
		{#if drag}
			<span class="hint lit">{drag.source.kind === 'day' ? 'Drop it on another day' : 'Drop it on a day'}</span>
		{:else}
			<span class="hint">Tap a day, or drag a meal onto one</span>
		{/if}
	</div>
	<ol {@attach holdStill}>
		{#each week as day, i (day.date)}
			{@const dinner = dinnerOn(day.date, plan, data.meals.meals)}
			{@const from = drag?.source.kind === 'day' && drag.source.date === day.date}
			{@const preview =
				drag?.over?.kind === 'day' && drag.over.date === day.date
					? hoverPreview(drag.source, day.date, plan, data.meals.meals)
					: null}
			<li
				class="day"
				class:today={i === 0 && !from}
				class:empty={!dinner && !preview && !from}
				class:target={preview}
				class:from
				class:flash={flashing === day.date}
				data-drop-day={day.date}
			>
				<button
					class="pick"
					onpointerdown={(event) => dinner && pressed(event, { kind: 'day', date: day.date })}
					onclick={() => dragClick() || (picking = day.date)}
				>
					<span class="when">
						<span class="label">{day.label}</span>
						<span class="date">{day.detail}</span>
					</span>
					{#if preview}
						<span class="dinner preview">
							<span class="name">{preview.name}</span>
							{#if preview.instead}<span class="was">instead of <s>{preview.instead}</s></span>{/if}
						</span>
					{:else}
						<span class="dinner">{dinner?.name ?? 'Nothing planned'}</span>
					{/if}
				</button>
				{#if dinner && dinner.ingredients.length > 0 && !preview && !from}
					<button
						class="basket"
						aria-label="Add {dinner.name} to Shopping"
						onclick={() => (shoppingFor = { date: day.date, meal: dinner })}
					>
						<svg
							width="30"
							height="30"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
							><path d="M3 9h18l-2 11H5L3 9z" /><path d="M8 9l4-6 4 6" /><path d="M12 13v4M9 13v4M15 13v4" /></svg
						>
					</button>
				{/if}
			</li>
		{/each}
	</ol>
</section>

<!-- The Meals Section: this week's dinners (AB#99), and the saved meals, A–Z (AB#98). -->
<section class="meals" aria-labelledby="meals-title">
	<div class="head">
		<div class="title">
			<h2 id="meals-title">Saved meals</h2>
			<span class="hint">{meals.length} meal{meals.length === 1 ? '' : 's'} · tap to edit, hold to drag</span>
			{#if status.kind === 'stale'}
				<span class="chip problem">{status.waiting > 0 ? `Offline · ${status.waiting} to send` : 'Offline'}</span>
			{/if}
		</div>
		<button class="primary" onclick={() => editMeal('new')}>
			<svg
				width="26"
				height="26"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.6"
				stroke-linecap="round"
				aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
			>
			Add meal
		</button>
	</div>

	{#if meals.length === 0}
		<p class="empty">No saved meals yet. Add one to start planning dinners.</p>
	{:else}
		<ul style:grid-template-rows="repeat({rows}, minmax(84px, 1fr))" {@attach holdStill}>
			{#each meals as meal (meal.id)}
				<li>
					<button
						class="meal"
						class:lifted={drag?.source.kind === 'meal' && drag.source.mealId === meal.id}
						onpointerdown={(event) => pressed(event, { kind: 'meal', mealId: meal.id })}
						onclick={() => dragClick() || editMeal(meal)}
					>
						<span class="name">{meal.name}</span>
						<span class="detail">{meal.saving ? 'Saving…' : mealDetail(meal.ingredients)}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<!-- While a day's meal is dragged, letting go anywhere outside the week clears the day (board J). -->
	{#if drag?.source.kind === 'day'}
		<div class="clear" class:on={drag.over?.kind === 'outside'}>
			Drop here to clear {weekdayOf(drag.source.date)}
			<span class="sub">{drag.name} stays saved</span>
		</div>
	{/if}
</section>

<!-- What follows the pointer: the meal's name on a card just above it, so the day under it stays readable (board A). -->
<div class="layer" bind:this={layer}>
	{#if drag}
		<div class="ghost" style:left="{drag.x}px" style:top="{drag.y - GHOST_GAP}px" aria-hidden="true">
			{drag.name}
		</div>
	{/if}
</div>

{#if picking}
	<MealPicker
		date={picking}
		meals={data.meals.meals}
		planned={dinnerOn(picking, plan, data.meals.meals)}
		onnew={() => {
			const day = picking!;
			picking = null;
			editMeal('new', day);
		}}
		onclose={() => (picking = null)}
	/>
{/if}

{#if open}
	<MealEditor
		meal={open === 'new' ? null : open}
		plannedFor={open === 'new' ? null : plannedFrom(plan, open.id, data.today)}
		{planFor}
		shopping={data.shopping}
		onadded={added}
		onclose={() => (open = null)}
	/>
{/if}

{#if shoppingFor}
	<IngredientsPanel
		name={shoppingFor.meal.name}
		ingredients={shoppingFor.meal.ingredients}
		date={shoppingFor.date}
		shopping={data.shopping}
		onclose={(count) => {
			shoppingFor = null;
			added(count);
		}}
	/>
{/if}

{#if note}
	<div class="added" class:with-undo={note.undo} role="status">
		{#if !note.problem}
			<svg
				width="28"
				height="28"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="3"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"><path d="M5 12l5 5L19 7" /></svg
			>
		{/if}{note.text}
		{#if note.undo}
			{@const changes = note.undo}
			<button class="undo" onclick={() => undo(changes)}>Undo</button>
		{/if}
	</div>
{/if}

<style>
	.week {
		width: 700px;
		flex: none;
		box-sizing: border-box;
		padding: 28px;
		border-radius: 28px;
		background: var(--card);
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.week .head {
		align-items: baseline;
	}
	ol {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	/* A planned day with ingredients has a basket at its right end; the rest of it opens the picker (AB#100). */
	.day {
		flex: 1;
		min-height: 0;
		box-sizing: border-box;
		padding-right: 10px;
		border-radius: 18px;
		border: 3px solid transparent;
		background: var(--soft);
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.pick {
		flex: 1;
		min-width: 0;
		align-self: stretch;
		box-sizing: border-box;
		padding: 0 12px 0 22px;
		border: 0;
		background: transparent;
		color: var(--ink);
		display: flex;
		align-items: center;
		gap: 20px;
		text-align: left;
	}
	.basket {
		width: 60px;
		height: 60px;
		flex: none;
		border: 0;
		border-radius: 30px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.today .basket {
		background: var(--soft);
	}
	.day.empty {
		border: 2px dashed var(--line);
		background: var(--card);
	}
	.day.today {
		border: 3px solid var(--ink);
		background: var(--card);
	}
	.when {
		width: 150px;
		flex: none;
		display: flex;
		flex-direction: column;
	}
	.label {
		font-size: 26px;
		font-weight: 700;
	}
	.date {
		font-size: 20px;
		color: var(--dim);
	}
	.dinner {
		flex: 1;
		min-width: 0;
		font-size: 30px;
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.empty .dinner {
		font-weight: 500;
		color: var(--dim);
	}

	/* Dragging (AB#136). The days don't scroll, so a press on one is only ever a tap or a hold. */
	.pick {
		touch-action: none;
	}
	.week .hint.lit {
		color: var(--ink);
		font-weight: 700;
	}
	/* The day under the pointer: a thick ink outline, and the meal it'll get shown in place (boards B, D). */
	.day.target {
		border: 5px solid var(--ink);
		background: var(--soft);
		box-shadow: 0 0 0 6px color-mix(in srgb, var(--ink) 14%, transparent);
	}
	.dinner.preview {
		display: flex;
		flex-direction: column;
	}
	.dinner .name {
		font-size: 30px;
	}
	.was {
		font-size: 20px;
		font-weight: 500;
		color: var(--dim);
	}
	.was s {
		text-decoration-thickness: 2px;
	}
	/* The day a meal was picked up from: outlined, the meal faded, until it's dropped (board G). */
	.day.from {
		border: 3px dashed var(--line);
		background: var(--card);
	}
	.from .dinner {
		color: var(--dim);
		opacity: 0.6;
	}
	/* Just planned by a drop: a moment's highlight (board C). */
	.day.flash {
		animation: flash 1.2s ease-out;
	}
	@keyframes flash {
		from {
			background: color-mix(in srgb, var(--ink) 12%, var(--card));
		}
	}

	.meals {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding: 28px;
		border-radius: 28px;
		background: var(--card);
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
	}
	.title {
		display: flex;
		align-items: baseline;
		gap: 16px;
	}
	h2 {
		margin: 0;
		font-size: 36px;
		font-weight: 700;
	}
	.hint {
		font-size: 22px;
		color: var(--dim);
	}
	.chip {
		align-self: center;
		padding: 6px 16px;
		border-radius: 20px;
		font-size: 22px;
		font-weight: 600;
	}
	.chip.problem {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}
	.primary {
		height: 64px;
		padding: 0 28px;
		border: 0;
		border-radius: 32px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 26px;
		font-weight: 700;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	ul {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		overflow-y: auto;
		/* A swipe scrolls the grid; a hold picks a meal up, and then nothing scrolls (holdStill). */
		touch-action: pan-y;
	}
	li {
		min-width: 0;
		display: flex;
	}
	.meal {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding: 0 22px;
		border: 0;
		border-radius: 18px;
		background: var(--soft);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: flex-start;
		gap: 2px;
		text-align: left;
	}
	.name,
	.detail {
		max-width: 100%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.name {
		font-size: 28px;
		font-weight: 700;
	}
	.detail {
		font-size: 20px;
		color: var(--dim);
	}
	/* The meal picked up leaves its place outlined: it stays saved (board A). */
	.meal.lifted {
		border: 3px dashed var(--line);
		background: var(--card);
	}
	.lifted .name,
	.lifted .detail {
		opacity: 0.45;
	}
	/* While a day's meal is dragged, the saved meals are the place to drop it to clear the day (boards G, J). */
	.meals {
		position: relative;
	}
	.clear {
		position: absolute;
		inset: 0;
		box-sizing: border-box;
		border-radius: 28px;
		border: 4px dashed var(--line);
		background: color-mix(in srgb, var(--card) 88%, transparent);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		font-size: 34px;
		font-weight: 700;
		pointer-events: none;
	}
	.clear .sub {
		font-size: 24px;
		font-weight: 500;
		color: var(--dim);
	}
	.clear.on {
		border: 5px solid var(--ink);
		background: color-mix(in srgb, var(--soft) 92%, transparent);
	}
	/* At the Hub's top left, whatever its scale, so the ghost is placed in the Hub's own pixels. */
	.layer {
		position: fixed;
		left: 0;
		top: 0;
		width: 0;
		height: 0;
		z-index: 8;
		pointer-events: none;
	}
	.ghost {
		position: absolute;
		transform: translate(-50%, -100%);
		padding: 18px 30px;
		border-radius: 22px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 30px;
		font-weight: 700;
		white-space: nowrap;
		box-shadow: 0 16px 40px rgb(0 0 0 / 0.3);
		pointer-events: none;
	}
	.added.with-undo {
		padding-right: 12px;
	}
	.undo {
		height: 52px;
		margin-left: 10px;
		padding: 0 24px;
		border: 0;
		border-radius: 26px;
		background: var(--on-ink);
		color: var(--ink);
		font-size: 28px;
		font-weight: 700;
	}
	.added {
		position: fixed;
		left: 50%;
		bottom: 128px;
		z-index: 7;
		transform: translateX(-50%);
		height: 72px;
		box-sizing: border-box;
		margin: 0;
		padding: 0 32px;
		border-radius: 36px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 28px;
		font-weight: 600;
		display: flex;
		align-items: center;
		gap: 14px;
		white-space: nowrap;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.25);
	}
	p.empty {
		flex: 1;
		margin: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 28px;
		color: var(--dim);
	}
</style>
