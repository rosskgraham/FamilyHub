<script lang="ts">
	import type { GameName } from '#lib/games.ts';
	import TimerIcon from './TimerIcon.svelte';
	import WordTile from './WordTile.svelte';

	// A game's picture in the Games Section (AB#91, AB#113): a few tiles of the game itself.
	let { game }: { game: GameName } = $props();
</script>

<span class="tiles" aria-hidden="true">
	{#if game === 'word'}
		<WordTile letter="W" mark="right" size={44} />
		<WordTile letter="O" mark="present" size={44} />
		<WordTile letter="R" mark="absent" size={44} />
		<WordTile letter="D" mark="right" size={44} />
	{:else if game === 'numbers'}
		<span class="target">605</span>
		<span class="tile">75</span>
		<span class="tile">×</span>
		<span class="tile">8</span>
	{:else}
		<span class="target">7</span>
		<span class="tile"><TimerIcon size={30} /></span>
		<span class="tile">?</span>
	{/if}
</span>

<style>
	.tiles {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.target,
	.tile {
		height: 44px;
		box-sizing: border-box;
		border-radius: 8px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.target {
		padding: 0 12px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 26px;
	}
	.tile {
		width: 44px;
		background: var(--card);
		border: 2px solid var(--line);
		font-size: 22px;
	}
</style>
