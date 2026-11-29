<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Badge from '#lib/components/Badge.svelte';
	import type { Owner } from '#lib/household.ts';
	import type { Idea } from '#lib/ideas.ts';

	let {
		idea,
		members,
		onclose
	}: {
		idea: Idea;
		/** The Household, without Everyone. */
		members: Owner[];
		onclose: () => void;
	} = $props();

	let busy = $state(false);
	let problem: string | null = $state(null);

	const backed = (id: string) => idea.backers.some((b) => b.member === id);

	// Tapping someone without a tick backs it; tapping someone with one takes it back.
	async function toggle(member: Owner) {
		if (busy) return;
		busy = true;
		problem = null;
		try {
			const response = await fetch(`/api/ideas/${idea.id}/backers/${encodeURIComponent(member.id)}`, {
				method: backed(member.id) ? 'DELETE' : 'PUT'
			});
			await invalidateAll();
			if (!response.ok) problem = 'That didn’t work. Try again.';
		} catch {
			problem = 'Couldn’t reach the Hub. Try again.';
		}
		busy = false;
	}
</script>

<!-- Me too (AB#117, mockup E): who's backing it. The sender can't back their own idea, and a tick shows who has. -->
<div class="backdrop" role="presentation">
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="me-too-title">
		<h2 id="me-too-title">Who wants this too?</h2>
		<p class="which">"{idea.text}" · {idea.senderName}'s idea</p>
		{#if problem}<p class="message" role="alert">{problem}</p>{/if}
		<div class="who" role="group" aria-label="Who wants this too?">
			{#each members as member (member.id)}
				{@const own = member.id === idea.sender}
				{@const ticked = backed(member.id)}
				<button
					class="person"
					class:own
					disabled={own}
					aria-pressed={own ? undefined : ticked}
					aria-label={own ? `${member.name} · your idea` : member.name}
					onclick={() => toggle(member)}
				>
					<Badge owner={member} size={60} />
					<span
						>{member.name}{#if own}<span class="your">&nbsp;· your idea</span>{/if}</span
					>
					{#if ticked}
						<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M5 12l5 5L19 7" /></svg>
					{/if}
				</button>
			{/each}
		</div>
		<button class="done" onclick={onclose}>Done</button>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 5;
		background: rgb(0 0 0 / 0.45);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.panel {
		box-sizing: border-box;
		width: 1000px;
		padding: 36px 40px;
		border-radius: 28px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 24px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	h2 {
		margin: 0;
		font-size: 40px;
	}
	p {
		margin: 0;
	}
	.which {
		font-size: 26px;
		color: var(--dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.message {
		padding: 10px 16px;
		border-radius: 14px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 22px;
		font-weight: 600;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
	}
	.person {
		display: flex;
		align-items: center;
		gap: 16px;
		height: 80px;
		padding: 0 24px 0 10px;
		border: 0;
		border-radius: 40px;
		background: var(--soft);
		color: var(--ink);
		font-size: 28px;
		font-weight: 600;
	}
	.person svg {
		fill: none;
		stroke: var(--word-right);
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.person.own {
		opacity: 0.5;
		color: var(--dim);
	}
	.done {
		align-self: flex-end;
		height: 72px;
		padding: 0 34px;
		border: 2px solid var(--line);
		border-radius: 36px;
		background: var(--card);
		color: var(--ink);
		font-size: 26px;
		font-weight: 700;
	}
</style>
