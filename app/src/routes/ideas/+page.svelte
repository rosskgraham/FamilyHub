<script lang="ts">
	import Badge from '#lib/components/Badge.svelte';
	import IdeaForm from '#lib/components/IdeaForm.svelte';
	import MeToo from '#lib/components/MeToo.svelte';
	import { canBack, sentWhen, whereItIs, type IdeaKind } from '#lib/ideas.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The form that's open, for an idea or a bug, or none.
	let open: IdeaKind | null = $state(null);
	// The idea whose Me too is open, kept by id so it shows each change as the page reloads.
	let backing: number | null = $state(null);
	const backingIdea = $derived(data.ideas.find((i) => i.id === backing) ?? null);
	const now = $derived(new Date(data.now));
	// A Member who's left the Household since keeps their name, in their own grey.
	const ownerOf = (sender: string, name: string) =>
		data.owners[sender] ?? { ...data.owners.everyone!, id: sender, name, initial: name.charAt(0).toUpperCase() };
</script>

{#if open}
	<IdeaForm kind={open} members={data.members} ideas={data.ideas} {now} onclose={() => (open = null)} />
{:else}
	{#if backingIdea}
		<MeToo idea={backingIdea} members={data.members} onclose={() => (backing = null)} />
	{/if}
	<!-- The Ideas tab (AB#116, mockup A): sending one on the left, and everyone's ideas, the open ones first, each the most wanted first (AB#117). -->
	<section class="send" aria-labelledby="ideas-title">
		<h2 id="ideas-title">Ideas</h2>
		<p>Got an idea for the Hub, or found something that doesn't work?</p>
		<button class="big idea" onclick={() => (open = 'idea')}>
			<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"
				><path
					d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"
				/></svg
			>
			<span>I've got an idea<small>Something new for the Hub</small></span>
		</button>
		<button class="big broken" onclick={() => (open = 'bug')}>
			<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"
				><path
					d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z"
				/></svg
			>
			<span>Something's broken<small>It doesn't work right</small></span>
		</button>
		<p class="foot">3 a day each. Dad reads every one.</p>
	</section>

	<section class="list" aria-labelledby="everyone-title">
		<div class="head">
			<h2 id="everyone-title">Everyone's ideas</h2>
			<p>Most wanted first</p>
		</div>
		{#if data.ideas.length === 0}
			<p class="empty">No ideas yet. Send the first one!</p>
		{:else}
			<ul>
				{#each data.ideas as idea (idea.id)}
					{@const where = whereItIs(idea)}
					{@const owner = ownerOf(idea.sender, idea.senderName)}
					{@const removed = idea.cardId !== null && idea.column === 'Removed'}
					{@const backable = canBack(idea)}
					<li class:removed>
						<Badge {owner} size={60} />
						<div class="words">
							<b>{idea.text}</b>
							<span class="meta">
								{owner.name} · {sentWhen(idea.at, now)}
								{#if idea.kind === 'bug' && idea.part}<span class="chip broken">Broken · {idea.part}</span>{/if}
								{#if idea.cardId === null}<span class="chip waiting">Not sent yet</span>{/if}
								{#if idea.cardId !== null}<span class="card-no">#{idea.cardId}</span>{/if}
							</span>
						</div>
						<div class="where">
							{#if idea.cardId !== null}
								<b>{where.words}</b>
								{#if where.steps > 0}
									<span class="steps" class:shipped={where.shipped} aria-hidden="true">
										{#each [1, 2, 3, 4, 5] as step (step)}<i class:on={step <= where.steps}></i>{/each}
									</span>
								{/if}
							{/if}
						</div>
						<!-- Me too: who's backing it, and the button until it's being built. The count stays after. -->
						<div class="backers">
							{#if idea.backers.length > 0}
								<span class="faces">
									{#each idea.backers as backer (backer.member)}
										<Badge owner={ownerOf(backer.member, backer.name)} size={40} />
									{/each}
								</span>
							{/if}
							{#if backable}
								<!-- A plain Me too until someone's backed it (Ross, 29 Nov 2026). -->
								<button class="me-too" onclick={() => (backing = idea.id)}
									>Me too{#if idea.backers.length > 0}&nbsp;· {idea.backers.length}{/if}</button
								>
							{:else if idea.backers.length > 0}
								<span class="count" aria-label="{idea.backers.length} want this too">{idea.backers.length}</span>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	section {
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		padding: 28px 32px;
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
	.send {
		width: 420px;
		flex: none;
		gap: 20px;
	}
	.send p {
		font-size: 24px;
		color: var(--dim);
	}
	.send .foot {
		margin-top: auto;
	}
	.big {
		border-radius: 24px;
		padding: 26px 24px;
		border: 0;
		display: flex;
		align-items: center;
		gap: 20px;
		font-size: 30px;
		font-weight: 700;
		text-align: left;
	}
	.big svg {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.big small {
		display: block;
		margin-top: 2px;
		font-size: 22px;
		font-weight: 600;
		opacity: 0.85;
	}
	.idea {
		background: var(--word-right);
		color: var(--on-word-right);
	}
	.broken {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}

	.list {
		flex: 1;
		min-width: 0;
		margin-left: 24px;
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: 6px;
	}
	.head p {
		font-size: 24px;
		color: var(--dim);
	}
	.empty {
		font-size: 26px;
		color: var(--dim);
		margin-top: 20px;
	}
	/* More than fit scroll. */
	ul {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 22px;
		padding: 9px 0;
		min-height: 64px;
	}
	li + li {
		border-top: 2px solid var(--line);
	}
	li.removed {
		opacity: 0.5;
	}
	.words {
		flex: 1;
		min-width: 0;
	}
	/* Long ideas are cut to one line. */
	.words b {
		display: block;
		font-size: 28px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.meta {
		margin-top: 2px;
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 22px;
		color: var(--dim);
	}
	.chip {
		border-radius: 14px;
		padding: 2px 12px;
		font-size: 20px;
		font-weight: 700;
	}
	.card-no {
		font-variant-numeric: tabular-nums;
	}
	.chip.waiting {
		border: 2px dashed var(--line);
		color: var(--dim);
		font-weight: 600;
	}
	/* Where it is, in ink and green, so it's never confused with whose it is. */
	.where {
		width: 300px;
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.where b {
		font-size: 24px;
	}
	.removed .where b {
		color: var(--dim);
		font-weight: 600;
	}
	.backers {
		width: 290px;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 16px;
	}
	.faces {
		display: flex;
	}
	/* Overlapping, each ringed in the card's colour. */
	.faces :global(.badge) {
		box-shadow: 0 0 0 3px var(--card);
	}
	.faces :global(.badge + .badge) {
		margin-left: -8px;
	}
	.me-too {
		height: 60px;
		padding: 0 24px;
		border: 2px solid var(--line);
		border-radius: 30px;
		background: var(--card);
		color: var(--ink);
		font-size: 24px;
		font-weight: 700;
		white-space: nowrap;
	}
	.count {
		min-width: 24px;
		font-size: 24px;
		font-weight: 700;
		text-align: center;
	}
	.steps {
		display: flex;
		gap: 6px;
	}
	.steps i {
		flex: 1;
		height: 10px;
		border-radius: 5px;
		background: var(--segment);
	}
	.steps i.on {
		background: var(--ink);
	}
	.steps.shipped i {
		background: var(--word-right);
	}
</style>
