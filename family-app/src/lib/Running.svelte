<script lang="ts">
	// Running (AB#216, mockup boards A to D): the PB board for one athlete, a card for each event they have a result
	// at, the event with their newest result first. A PB set in the last 14 days is green with New PB (A). The pill
	// under the heading switches athlete or adds one (B); an athlete with no results has a page saying so (C). "Add a
	// result" at the bottom, where a thumb reaches it, opens the form (D).
	// Tapping a card to see one event's results, and adding an event, come with AB#217.
	import AthleteSheet from './AthleteSheet.svelte';
	import Banner from './Banner.svelte';
	import { formatMark } from './marks.ts';
	import Me from './Me.svelte';
	import ResultSheet from './ResultSheet.svelte';
	import { fullDate } from './repeats.ts';
	import type { RunningBoard } from './running.svelte.ts';

	let {
		board,
		firstName,
		initial,
		onsignout,
		onsignin,
		unsent,
		menuOpen = $bindable(false),
		switching = $bindable(false),
		adding = $bindable(false),
		addingAthlete = $bindable(false)
	}: {
		board: RunningBoard;
		firstName: string;
		initial: string;
		onsignout: () => void;
		/** Signs in again when sign-in has run out (screen G). */
		onsignin: () => void;
		/** How many changes haven't sent, every list's, for the circle's menu. Running's own if not given. */
		unsent?: number;
		menuOpen?: boolean;
		/** The athlete list under the pill is open (board B). */
		switching?: boolean;
		/** The Add a result sheet is open (board D). */
		adding?: boolean;
		/** The Add an athlete sheet is open. */
		addingAthlete?: boolean;
	} = $props();

	const PLACES = { outdoor: 'Outdoor', indoor: 'Indoor', road: 'Road' };
</script>

<div class="screen">
	<Banner
		reach={board.reach}
		waiting={board.waiting}
		lastSeen="These are the results as they were last seen."
		upToDate="To keep the results up to date."
		{onsignin}
	/>
	<header>
		<div>
			<h1>PBs</h1>
			<p class="count">{board.subtitle}</p>
			{#if board.current}
				<button class="pill" aria-expanded={switching} aria-haspopup="menu" onclick={() => (switching = !switching)}>
					{board.current.name} <span aria-hidden="true">▾</span>
				</button>
			{/if}
		</div>
		<Me {firstName} {initial} {onsignout} unsent={unsent ?? board.waiting} bind:open={menuOpen} />
		{#if switching}
			<button class="away" aria-label="Close" tabindex="-1" onclick={() => (switching = false)}></button>
			<div class="athletes" role="menu">
				{#each board.athletes as athlete (athlete.id)}
					<button
						role="menuitemradio"
						aria-checked={athlete.id === board.current?.id}
						class:on={athlete.id === board.current?.id}
						onclick={() => {
							board.select(athlete.id);
							switching = false;
						}}
					>
						{athlete.name}
						<span>
							{athlete.events ? `${athlete.events} ${athlete.events === 1 ? 'event' : 'events'}` : 'No results yet'}
						</span>
					</button>
				{/each}
				<button
					role="menuitem"
					class="new"
					onclick={() => {
						switching = false;
						addingAthlete = true;
					}}
				>
					<span class="plus" aria-hidden="true">+</span> Add an athlete
				</button>
			</div>
		{/if}
	</header>

	{#if !board.current}
		<div class="empty">
			<p><b>No athletes yet</b>Add the first one with the button below.</p>
		</div>
	{:else if board.cards.length}
		<ul>
			{#each board.cards as card (card.event.id)}
				<li class:new={card.newPb}>
					<div class="event">
						<span class="name">{card.event.name}</span>
						<span class="sub">
							{[card.event.spec ?? PLACES[card.event.place], card.ageGroup].filter(Boolean).join(' · ')}
						</span>
					</div>
					<div class="mark">
						{#if card.newPb}<span class="badge">New PB</span>{/if}
						<span class="best">{formatMark(card.mark, card.event.kind)}</span>
						<span class="when">{[fullDate(card.date), card.meeting].filter(Boolean).join(' · ')}</span>
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<div class="empty">
			<p>
				<b>No results yet</b>Add {board.current.name}'s first result after a race or a meet, and their PBs build up
				here.
			</p>
		</div>
	{/if}

	<div class="add">
		<button class="button primary wide" onclick={() => (board.current ? (adding = true) : (addingAthlete = true))}>
			<span aria-hidden="true">+</span>
			{board.current ? 'Add a result' : 'Add an athlete'}
		</button>
	</div>
</div>

{#if adding}
	<ResultSheet {board} onclose={() => (adding = false)} />
{:else if addingAthlete}
	<AthleteSheet {board} onclose={() => (addingAthlete = false)} />
{/if}

<style>
	/* Above the tabs (Tabs.svelte), which take the bottom of the phone. */
	.screen {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	header {
		position: relative;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		padding: 18px 20px 6px;
	}

	h1 {
		margin: 0;
		font-size: 30px;
	}

	.count {
		margin: 2px 0 0;
		font-size: 16px;
		font-weight: 600;
		color: var(--dim);
	}

	.pill {
		margin-top: 10px;
		height: 36px;
		padding: 0 14px;
		border: none;
		border-radius: 18px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 17px;
		font-weight: 700;
	}

	.away {
		position: fixed;
		inset: 0;
		border: none;
		background: none;
		z-index: 2;
	}

	.athletes {
		position: absolute;
		top: 120px;
		left: 16px;
		width: 260px;
		padding: 8px;
		box-sizing: border-box;
		border-radius: 18px;
		background: var(--card);
		border: 1px solid var(--line);
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.25);
		z-index: 3;
	}

	.athletes button {
		width: 100%;
		min-height: 48px;
		padding: 0 12px;
		border: none;
		border-radius: 12px;
		background: none;
		color: var(--ink);
		font-size: 18px;
		font-weight: 700;
		text-align: left;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.athletes button.on {
		background: var(--soft);
	}

	.athletes span {
		font-size: 14px;
		font-weight: 600;
		color: var(--dim);
	}

	.athletes .new {
		margin-top: 6px;
		border-top: 1px solid var(--line);
		border-radius: 0 0 12px 12px;
		color: var(--dim);
		font-weight: 600;
		justify-content: flex-start;
		gap: 10px;
	}

	.athletes .plus {
		font-size: 18px;
	}

	ul {
		flex: 1;
		list-style: none;
		margin: 0;
		padding: 10px 12px 16px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	li {
		flex: none;
		padding: 12px 14px;
		border-radius: 16px;
		border: 1px solid var(--line);
		background: var(--card);
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
	}

	li.new {
		border: 2px solid var(--pb-edge);
		background: var(--pb-bg);
		/* The thicker edge takes 1px from the padding, so a green card is the size of the others. */
		padding: 11px 13px;
	}

	.event {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		font-size: 19px;
		font-weight: 700;
	}

	.sub {
		font-size: 15px;
		color: var(--dim);
	}

	.mark {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 2px;
		min-width: 0;
	}

	.best {
		font-size: 25px;
		font-weight: 800;
	}

	.when {
		font-size: 13px;
		color: var(--dim);
		text-align: right;
	}

	.badge {
		padding: 1px 10px;
		border-radius: 10px;
		background: var(--pb-badge);
		color: var(--pb-badge-ink);
		font-size: 13px;
		font-weight: 700;
	}

	.empty {
		flex: 1;
		display: grid;
		place-items: center;
		padding: 32px;
		text-align: center;
	}

	.empty p {
		margin: 0;
		font-size: 18px;
		color: var(--dim);
	}

	.empty b {
		display: block;
		margin-bottom: 6px;
		font-size: 22px;
		color: var(--ink);
	}

	.add {
		flex: none;
		display: flex;
		padding: 12px 16px;
		border-top: 1px solid var(--line);
		background: var(--bg);
	}

	.add .button {
		flex: 1;
		max-width: none;
	}
</style>
