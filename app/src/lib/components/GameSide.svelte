<script lang="ts">
	import { GAMES, type GameName } from '#lib/games.ts';
	import GameTiles from './GameTiles.svelte';

	// Beside a game's Who's playing (AB#113, board J): a link back to all the games, and the game being played.
	let { game }: { game: GameName } = $props();
	const about = $derived(GAMES[game]);
</script>

<section class="side" aria-label="Game">
	<a class="back" href="/games">
		<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
			<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
		</svg>
		All games
	</a>
	<div class="game">
		<GameTiles {game} />
		<h2>{about.name}</h2>
		<p>{about.about}</p>
	</div>
</section>

<style>
	.side {
		width: 420px;
		flex: none;
		box-sizing: border-box;
		padding: 24px;
		border-radius: 28px;
		background: var(--card);
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 16px;
	}
	.back {
		height: 64px;
		box-sizing: border-box;
		padding: 0 24px 0 14px;
		border-radius: 32px;
		border: 2px solid var(--line);
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 24px;
		font-weight: 600;
		color: var(--ink);
		text-decoration: none;
	}
	.game {
		align-self: stretch;
		padding: 20px;
		border-radius: 20px;
		background: var(--soft);
		outline: 3px solid var(--word-right);
		outline-offset: -3px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	h2 {
		margin: 0;
		font-size: 32px;
	}
	p {
		margin: 0;
		font-size: 22px;
		color: var(--dim);
	}
</style>
