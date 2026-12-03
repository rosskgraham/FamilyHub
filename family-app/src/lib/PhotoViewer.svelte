<script lang="ts">
	// One of the Hub's photos, opened from the grid (AB#147, design/mockups/family-app board AC): fitted on black, when
	// it was taken and when it was added, swipe or ‹ › for the one before or after in the grid's order, Delete, which
	// asks nothing, and Close. Back closes it too, as the page opens it as a step in the phone's history.
	import { addedLine, photoDate, type HubPhoto } from './hub-photos.svelte.ts';

	let {
		photo,
		at,
		total,
		memberId,
		now,
		onmove,
		ondelete,
		onclose
	}: {
		photo: HubPhoto;
		/** Where it is in the grid, from 0. */
		at: number;
		total: number;
		memberId: string | null;
		now: Date;
		/** To the one before (-1) or after (1). */
		onmove: (by: -1 | 1) => void;
		ondelete: () => void;
		onclose: () => void;
	} = $props();

	const date = $derived(photoDate(photo, now));

	// A swipe sideways, of at least SWIPE_PX, moves to the one before or after.
	const SWIPE_PX = 50;
	let start: { x: number; y: number } | null = null;

	function down(event: PointerEvent) {
		start = { x: event.clientX, y: event.clientY };
	}

	function up(event: PointerEvent) {
		if (!start) return;
		const dx = event.clientX - start.x;
		const dy = event.clientY - start.y;
		start = null;
		if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
		if (dx < 0 && at < total - 1) onmove(1);
		if (dx > 0 && at > 0) onmove(-1);
	}
</script>

<section class="viewer" aria-label="Photo">
	<div class="top">
		<button class="icon" aria-label="Close" onclick={onclose}>✕</button>
		<small>{at + 1} of {total}</small>
		<span class="icon" aria-hidden="true"></span>
	</div>
	<div class="stage" role="presentation" onpointerdown={down} onpointerup={up} onpointercancel={() => (start = null)}>
		<img src={photo.url} alt="Photo from {date}" draggable="false" />
		{#if at > 0}
			<button class="move before" aria-label="The one before" onclick={() => onmove(-1)}>‹</button>
		{/if}
		{#if at < total - 1}
			<button class="move after" aria-label="The one after" onclick={() => onmove(1)}>›</button>
		{/if}
	</div>
	<div class="meta">
		<b>{date}</b>
		<span>{addedLine(photo, memberId, now)}</span>
	</div>
	<div class="actions">
		<button class="button danger" onclick={ondelete}>Delete</button>
		<button class="button" onclick={onclose}>Close</button>
	</div>
</section>

<style>
	/* Over the whole page, tabs and all, on black in either theme, as the mockup draws it. */
	.viewer {
		position: fixed;
		inset: 0;
		z-index: 20;
		display: flex;
		flex-direction: column;
		background: #000;
		color: #f2f4f8;
	}

	.top {
		flex: none;
		height: 56px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 6px;
	}

	.icon {
		width: 48px;
		height: 48px;
		display: grid;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
		font-size: 22px;
	}

	.top small {
		font-size: 14px;
		font-weight: 600;
		color: #b8c0cc;
	}

	.stage {
		flex: 1;
		min-height: 0;
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		touch-action: pan-y;
	}

	.stage img {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
		user-select: none;
	}

	.move {
		position: absolute;
		top: 50%;
		transform: translateY(-50%);
		width: 48px;
		height: 72px;
		border: none;
		background: none;
		color: rgb(255 255 255 / 0.7);
		font-size: 38px;
	}

	.before {
		left: 0;
	}

	.after {
		right: 0;
	}

	.meta {
		flex: none;
		padding: 14px 20px 6px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.meta b {
		font-size: 19px;
	}

	.meta span {
		font-size: 15px;
		color: #b8c0cc;
	}

	.actions {
		flex: none;
		display: flex;
		gap: 10px;
		padding: 12px 16px 18px;
	}

	.actions .button {
		flex: 1;
		max-width: none;
		background: none;
		color: #f2f4f8;
		border: 2px solid #5a6577;
	}

	.actions .danger {
		color: #ff9c94;
		border-color: #ff9c94;
	}
</style>
