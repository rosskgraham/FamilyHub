<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Badge from '#lib/components/Badge.svelte';
	import type { Owner } from '#lib/household.ts';
	import { IDEA_PARTS, leftToday, MAX_IDEA, PER_DAY, type Idea, type IdeaKind } from '#lib/ideas.ts';

	let {
		kind,
		members,
		ideas,
		now,
		onclose
	}: {
		kind: IdeaKind;
		members: Owner[];
		/** Every idea, to count what each person has sent today. */
		ideas: Idea[];
		now: Date;
		onclose: () => void;
	} = $props();

	let who: string | null = $state(null);
	let part: string | null = $state(null);
	let text = $state('');
	let sending = $state(false);
	let problem: string | null = $state(null);
	let box: HTMLInputElement | undefined = $state();

	const chosen = $derived(members.find((m) => m.id === who) ?? null);
	const left = $derived(who ? leftToday(ideas, who, now) : PER_DAY);
	const ready = $derived(!!who && left > 0 && !!text.trim() && (kind === 'idea' || !!part) && !sending);

	// Choosing someone, or a part, keeps the keyboard up for the box.
	const keepFocus = (e: PointerEvent) => {
		if (document.activeElement === box) e.preventDefault();
	};

	// The box takes focus as the form opens, so the keyboard comes up with it.
	const focus = (node: HTMLInputElement) => node.focus();

	function choose(id: string) {
		who = id;
		problem = null;
	}

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (!ready || !who) return;
		sending = true;
		problem = null;
		try {
			const response = await fetch('/api/ideas', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ sender: who, kind, text: text.trim(), ...(kind === 'bug' && { part }) })
			});
			await invalidateAll();
			if (response.ok) onclose();
			else if (response.status !== 429) problem = 'That didn’t send. Try again.';
		} catch {
			problem = 'Couldn’t reach the Hub. Try again.';
		}
		sending = false;
	}
</script>

<!-- Sending an idea, or saying something's broken (AB#116, mockups B, C and D). -->
<section class="form" aria-labelledby="idea-form-title">
	<div class="top">
		<h2 id="idea-form-title">
			{#if kind === 'idea'}
				<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"
					><path
						d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"
					/></svg
				>
				I've got an idea
			{:else}
				<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"
					><path
						d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z"
					/></svg
				>
				Something's broken
			{/if}
		</h2>
		<button class="outline" onclick={onclose}>Cancel</button>
	</div>

	<div role="group" aria-labelledby="who-label">
		<p class="label" id="who-label">Who are you?</p>
		<div class="chips">
			{#each members as owner (owner.id)}
				<button
					class="person"
					aria-label={owner.name}
					aria-pressed={who === owner.id}
					onpointerdown={keepFocus}
					onclick={() => choose(owner.id)}
				>
					<Badge {owner} size={60} />
					{owner.name}
				</button>
			{/each}
		</div>
	</div>

	{#if chosen && left === 0}
		<div class="used" role="status">
			<svg viewBox="0 0 24 24" width="64" height="64" aria-hidden="true"
				><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg
			>
			<div>
				<b>That's your {PER_DAY} for today, {chosen.name}</b>
				<p>Brilliant ideas! Save the next one for tomorrow, or tell Dad.</p>
			</div>
		</div>
	{:else}
		{#if kind === 'bug'}
			<div role="group" aria-labelledby="part-label">
				<p class="label" id="part-label">Which part?</p>
				<div class="chips">
					{#each IDEA_PARTS as name (name)}
						<button class="part" aria-pressed={part === name} onpointerdown={keepFocus} onclick={() => (part = name)}
							>{name}</button
						>
					{/each}
				</div>
			</div>
		{/if}

		<form onsubmit={send}>
			<label class="label" for="idea-text">
				{kind === 'idea' ? "What's your idea?" : 'What happened?'}
				{#if chosen}<span class="hint">· {chosen.name} has {left} left today</span>{/if}
			</label>
			<div class="field">
				<div class="box">
					<input id="idea-text" bind:this={box} bind:value={text} maxlength={MAX_IDEA} autocomplete="off" use:focus />
					<small aria-label="{text.length} of {MAX_IDEA} characters">{text.length} / {MAX_IDEA}</small>
				</div>
				<button class="go" type="submit" disabled={!ready}>Send</button>
			</div>
		</form>
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
	{/if}
</section>

<style>
	.form {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		padding: 28px 32px;
		display: flex;
		flex-direction: column;
		gap: 22px;
	}
	p {
		margin: 0;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		margin: 0;
		font-size: 40px;
		display: flex;
		align-items: center;
		gap: 16px;
	}
	svg {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.outline {
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		border: 2px solid var(--line);
		background: var(--card);
		font-size: 26px;
		font-weight: 700;
	}
	.label {
		display: block;
		margin-bottom: 10px;
		font-size: 24px;
		font-weight: 700;
		color: var(--dim);
	}
	.hint {
		font-size: 22px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
	}
	.person,
	.part {
		border: 3px solid transparent;
		background: var(--soft);
		color: var(--ink);
		font-weight: 600;
		display: flex;
		align-items: center;
	}
	.person {
		height: 76px;
		padding: 0 26px 0 8px;
		border-radius: 38px;
		gap: 14px;
		font-size: 28px;
	}
	.part {
		height: 60px;
		padding: 0 24px;
		border-radius: 30px;
		font-size: 24px;
	}
	.person[aria-pressed='true'],
	.part[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--card);
		font-weight: 700;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.box {
		flex: 1;
		min-width: 0;
		height: 72px;
		box-sizing: border-box;
		border: 2px solid var(--ink);
		border-radius: 36px;
		background: var(--card);
		padding: 0 28px;
		display: flex;
		align-items: center;
		gap: 16px;
	}
	input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 26px;
	}
	small {
		flex: none;
		font-size: 20px;
		color: var(--dim);
	}
	.go {
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		border: 0;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 26px;
		font-weight: 700;
	}
	.go:disabled {
		opacity: 0.4;
	}
	.used {
		margin-top: 8px;
		border-radius: 24px;
		background: var(--soft);
		padding: 32px 36px;
		display: flex;
		align-items: center;
		gap: 28px;
	}
	.used b {
		display: block;
		font-size: 32px;
	}
	.used p {
		margin-top: 6px;
		font-size: 26px;
		color: var(--dim);
	}
	.problem {
		font-size: 24px;
		font-weight: 600;
		color: var(--problem);
	}
</style>
