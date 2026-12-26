<script lang="ts">
	import type { GameName } from '#lib/games.ts';
	import TimerIcon from './TimerIcon.svelte';
	import WordTile from './WordTile.svelte';

	// A game's picture in the Games Section (AB#91, AB#113): a few tiles of the game itself.
	let { game }: { game: GameName } = $props();
</script>

{#snippet player(colour: string)}
	<svg viewBox="0 0 44 44">
		<rect x="6" y="3" width="32" height="38" rx="16" fill={colour} />
		<ellipse cx="22" cy="18" rx="12" ry="10" fill="#ffe1c4" />
		<circle cx="18" cy="17" r="2.4" fill="#2a1a22" />
		<circle cx="26" cy="17" r="2.4" fill="#2a1a22" />
	</svg>
{/snippet}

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
	{:else if game === 'wars'}
		{@render player('var(--green-solid)')}
		<svg viewBox="0 0 44 44">
			<path d="M4 24h36l-6 12H10z" fill="#b9793a" />
			<ellipse cx="22" cy="24" rx="19" ry="5" fill="#d99a50" />
			<ellipse cx="15" cy="19" rx="9" ry="6" fill="#fff6d6" stroke="#d99a50" />
			<ellipse cx="28" cy="19" rx="10" ry="6" fill="#fff6d6" stroke="#d99a50" />
			<circle cx="22" cy="10" r="4" fill="#d8263d" />
		</svg>
		{@render player('var(--purple-solid)')}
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
	svg {
		width: 44px;
		height: 44px;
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
