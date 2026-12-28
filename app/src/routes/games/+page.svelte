<script lang="ts">
	import Badge from '#lib/components/Badge.svelte';
	import GameTiles from '#lib/components/GameTiles.svelte';
	import { GAMES, lastWeekLine, placeLabel, playedToday, weekLabel, winsDetail, type GameName } from '#lib/games.ts';
	import { EVERYONE } from '#lib/household.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const members = $derived(Object.values(data.owners).filter((owner) => owner.id !== EVERYONE));
	const names = $derived(Object.fromEntries(members.map((owner) => [owner.id, owner.name])));
</script>

{#snippet title(game: GameName)}
	<span class="title">
		<span class="name">{GAMES[game].name}</span>
		<GameTiles {game} />
	</span>
{/snippet}

<!-- The Games front page: each game with who's played it today, and this week's leaderboard (boards I and Q). -->
<div class="front">
	<section class="games" aria-labelledby="games-title">
		<h2 id="games-title">Games</h2>
		{#each data.games as { game, played } (game)}
			<a class="game" href={GAMES[game].href}>
				{@render title(game)}
				<span class="today">
					<span class="badges">
						{#each members as owner (owner.id)}
							{#if played.includes(owner.id)}
								<Badge {owner} size={40} />
							{:else}
								<span class="not-yet" title="{owner.name}: not yet">{owner.initial}</span>
							{/if}
						{/each}
					</span>
					<span>{playedToday(played.length, members.length)}</span>
				</span>
			</a>
		{/each}
		<!-- Just for fun, so without who's played today (AB#198, board P). -->
		<a class="game" href={GAMES.wars.href}>
			{@render title('wars')}
			<span class="today">{GAMES.wars.about}</span>
		</a>
	</section>

	<section class="week" aria-labelledby="week-title">
		<div class="head">
			<h2 id="week-title">This week</h2>
			<p>{weekLabel(data.board.from)} · today’s Clock and Snake wins are added at midnight</p>
		</div>
		<ol aria-label="Leaderboard">
			{#each data.board.rows as row (row.member)}
				{@const owner = data.owners[row.member]!}
				<li style:background={owner.bg} style:color={owner.fg}>
					<span class="place">{placeLabel(row.place, row.joint)}</span>
					<Badge {owner} size={80} />
					<span class="who">
						<span class="who-name">{owner.name}</span>
						<span class="detail">{winsDetail(row)}</span>
					</span>
					<span class="wins"><b>{row.wins}</b> {row.wins === 1 ? 'win' : 'wins'}</span>
				</li>
			{/each}
		</ol>
		{#if data.board.lastWeek}
			<p class="last-week">
				<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
					<path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
				</svg>
				<span><b>Last week:</b> {lastWeekLine(data.board.lastWeek, names)}</span>
			</p>
		{/if}
	</section>
</div>

<style>
	.front {
		flex: 1;
		min-width: 0;
		display: flex;
		gap: 24px;
	}
	section {
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		display: flex;
		flex-direction: column;
	}
	h2 {
		margin: 0;
		font-size: 40px;
	}
	p {
		margin: 0;
	}
	.games {
		width: 620px;
		flex: none;
		padding: 28px;
		gap: 12px;
	}
	.game {
		flex: 1;
		min-height: 0;
		box-sizing: border-box;
		padding: 6px 24px;
		border-radius: 22px;
		background: var(--bg);
		color: var(--ink);
		text-decoration: none;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 10px;
	}
	.title {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.name {
		font-size: 32px;
		font-weight: 700;
		white-space: nowrap;
	}
	.today,
	.badges {
		display: flex;
		align-items: center;
	}
	.today {
		height: 40px;
		gap: 12px;
		font-size: 24px;
	}
	.badges {
		gap: 6px;
	}
	.not-yet {
		width: 40px;
		height: 40px;
		box-sizing: border-box;
		border-radius: 50%;
		border: 2px dashed var(--dim);
		color: var(--dim);
		font-size: 20px;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.week {
		flex: 1;
		min-width: 0;
		padding: 28px 32px;
		gap: 16px;
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 24px;
	}
	.head p {
		font-size: 24px;
		color: var(--dim);
	}
	ol {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	li {
		flex: 1;
		min-height: 0;
		max-height: 140px;
		box-sizing: border-box;
		padding: 0 28px;
		border-radius: 22px;
		display: flex;
		align-items: center;
		gap: 24px;
	}
	.place {
		width: 150px;
		flex: none;
		font-size: 30px;
		font-weight: 700;
	}
	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.who-name {
		font-size: 40px;
		font-weight: 700;
		line-height: 1.1;
	}
	.detail {
		font-size: 22px;
	}
	.wins {
		flex: none;
		font-size: 24px;
		font-weight: 600;
	}
	.wins b {
		font-size: 64px;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.last-week {
		height: 64px;
		flex: none;
		box-sizing: border-box;
		padding: 0 24px;
		border-radius: 18px;
		border: 2px dashed var(--line);
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 26px;
	}
	.last-week svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
