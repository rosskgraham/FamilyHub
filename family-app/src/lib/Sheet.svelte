<script lang="ts">
	// A sheet from the bottom over a shaded screen (AB#120, mockup boards B to D): adding or changing a To-do, picking
	// its repeat, and Skip this one or Stop repeating. Tapping the shade, Escape or Back closes it.
	//
	// Back closes it through an entry in the history (SvelteKit's shallow routing, page.state.sheet), as the Shop
	// picker does (ShopPicker.svelte), so Back doesn't leave the app. Closing it any other way takes the entry away.
	import { onMount, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	let { label, onclose, children }: { label: string; onclose: () => void; children: Snippet } = $props();

	// Set once page.state has shown the history's entry for the sheet, so Back taking it away is noticed.
	let seen = false;
	let closed = false;

	$effect(() => {
		if (page.state.sheet) seen = true;
		else if (seen && !closed) {
			closed = true;
			onclose();
		}
	});

	onMount(() => {
		if (!page.state.sheet) void goto(page.url.href, { state: { sheet: true }, shallow: true, reset: false });
		// Closed by its own buttons: the history's entry goes with it.
		return () => {
			closed = true;
			if (page.state.sheet) history.back();
		};
	});
</script>

<div class="sheet-layer">
	<button class="shade" aria-label="Close" tabindex="-1" onclick={onclose}></button>
	<div
		class="sheet"
		role="dialog"
		aria-label={label}
		tabindex="-1"
		onkeydown={(event) => event.key === 'Escape' && onclose()}
	>
		{@render children()}
	</div>
</div>

<style>
	.sheet-layer {
		position: fixed;
		inset: 0;
		z-index: 5;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
	}

	.shade {
		position: absolute;
		inset: 0;
		border: none;
		background: rgb(0 0 0 / 0.45);
	}

	.sheet {
		position: relative;
		box-sizing: border-box;
		max-height: 100%;
		overflow-y: auto;
		padding: 18px 16px calc(16px + env(safe-area-inset-bottom));
		border-radius: 24px 24px 0 0;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
</style>
