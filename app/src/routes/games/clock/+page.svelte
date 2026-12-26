<script lang="ts">
	import GameSide from '#lib/components/GameSide.svelte';
	import GuestCard from '#lib/components/GuestCard.svelte';
	import PlayerCard from '#lib/components/PlayerCard.svelte';
	import WhosPlaying from '#lib/components/WhosPlaying.svelte';
	import { awayLabel, clockStatus, MAX_TRIES } from '#lib/clock-game.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<!-- Stop the clock's Who's playing (board L): a card for each Member to start or carry on their tries. -->
<div class="games">
	<GameSide game="clock" />

	<WhosPlaying
		about="Today’s time is {data.target} seconds, the same for everyone. Tap your name to play."
		when="New time at midnight"
		note="The closest at midnight gets the win."
	>
		{#each data.cards as card (card.member)}
			<li>
				<PlayerCard
					owner={data.owners[card.member]!}
					status={clockStatus(card)}
					streak={card.streak}
					href={card.tries < MAX_TRIES ? `/games/clock/${card.member}` : undefined}
					action={card.tries === 0 ? 'Play' : 'Carry on'}
				>
					<span class="result">{awayLabel(card.away ?? 0)}</span>
				</PlayerCard>
			</li>
		{/each}
		<li><GuestCard href="/games/clock/guest" about="Practice with a time from an earlier day. Not kept." /></li>
	</WhosPlaying>
</div>

<style>
	.games {
		flex: 1;
		min-width: 0;
		display: flex;
		gap: 24px;
	}
	.result {
		flex: none;
		height: 72px;
		padding: 0 28px;
		border-radius: 20px;
		background: var(--card);
		color: var(--ink);
		font-size: 30px;
		font-weight: 700;
		display: flex;
		align-items: center;
	}
</style>
