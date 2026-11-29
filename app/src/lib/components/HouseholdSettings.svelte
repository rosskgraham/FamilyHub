<script lang="ts">
	import { enhance } from '$app/forms';
	import { EVERYONE, type Colour, type MemberConfig } from '#lib/household.ts';
	import MemberForm from './MemberForm.svelte';

	// The Household and Google, in Settings (ADR 0012). Locked until held for a second, as it can sign the Hub out of
	// Google: enough to stop a quick tap. It locks again when Settings is left.

	interface Choice {
		id: string;
		summary?: string;
		title?: string;
	}

	let {
		household,
		choices,
		google,
		lists,
		nest,
		problem,
		backup,
		form
	}: {
		household: { members: MemberConfig[]; everyone: Colour };
		choices: { calendars: Record<string, string>; todoList: string; birthdays: string };
		google: { step: 'credentials' } | { step: 'sign-in' } | { step: 'signed-in' };
		/** What Google says, once it answers: streamed, so Settings never waits for it (AB#61). */
		lists: Promise<{ step: 'unreachable' } | { step: 'ended' } | { step: 'ready'; calendars: Choice[]; taskLists: Choice[] }> | null;
		nest: { step: 'hidden' } | { step: 'project' } | { step: 'connect' } | { step: 'connected'; ended: boolean };
		problem: string | null;
		backup: { lastAt?: string | null; failingSince?: string | null; needsSignIn?: boolean } | null;
		form: { form?: string; message?: string; saved?: string } | null;
	} = $props();

	const HOLD_MS = 1000;
	let unlocked = $state(false);
	let holding = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function hold() {
		holding = true;
		clearTimeout(timer);
		timer = setTimeout(() => ((unlocked = true), (holding = false)), HOLD_MS);
	}
	function letGo() {
		holding = false;
		clearTimeout(timer);
	}

	// What Google last said. A save asks again, and what it said before stays until the new answer comes, so the
	// choices don't flicker back to Loading.
	type Answer = Awaited<NonNullable<typeof lists>>;
	let answer: Answer | null = $state(null);
	$effect(() => {
		let current = true;
		lists?.then((a) => current && (answer = a));
		return () => (current = false);
	});
	// Where Google is up to: signed out, waiting for its answer, or what it answered.
	const status = $derived(
		google.step !== 'signed-in'
			? google.step
			: answer?.step === 'ended'
				? 'sign-in'
				: (answer?.step ?? 'loading')
	);

	const calendars = $derived(
		answer?.step === 'ready' && status === 'ready'
			? answer.calendars.map((c) => ({ id: c.id, summary: c.summary ?? c.id }))
			: status === 'loading'
				? ('loading' as const)
				: null
	);
	const taskLists = $derived(answer?.step === 'ready' && status === 'ready' ? answer.taskLists : null);
	const memberColours = $derived(household.members.map((m) => m.colour));
	const messageFor = (key: string) => (form?.form === key ? (form.message ?? null) : null);

	const problems: Record<string, string> = {
		cancelled: 'Signing in was cancelled.',
		expired: 'Signing in took too long. Try again.',
		failed: 'Google turned the sign-in down. Check the runbook’s “If something goes wrong”.',
		ended: 'Google has ended the Hub’s sign-in. Sign in again.',
		'nest-cancelled': 'Connecting the Nest was cancelled.',
		'nest-expired': 'Connecting the Nest took too long. Try again.',
		'nest-failed': 'Google turned the Nest down. Check the Nest runbook’s “If something goes wrong”.'
	};
	// An ended sign-in is found out by asking Google for the lists, so it comes with their answer.
	const problemKey = $derived(google.step === 'signed-in' && answer?.step === 'ended' ? 'ended' : problem);
	const problemText = $derived(problemKey ? (problems[problemKey] ?? null) : null);
	const when = (iso: string) =>
		new Date(iso).toLocaleString('en-GB', {
			timeZone: 'Europe/London',
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			hour: '2-digit',
			minute: '2-digit'
		});

	let confirmingSignOut = $state(false);
	let confirmingDisconnect = $state(false);
</script>

<section class="household" aria-labelledby="household-heading">
	<div class="head">
		<div>
			<h2 id="household-heading">Household and Google</h2>
			<p>Who’s in the Household, their colours and Calendars, and the Hub’s Google account.</p>
		</div>
		{#if !unlocked}
			<button
				class="hold"
				class:holding
				onpointerdown={hold}
				onpointerup={letGo}
				onpointerleave={letGo}
				onpointercancel={letGo}
				onkeydown={(e) => e.key === 'Enter' && (unlocked = true)}
				aria-label="Hold to change the Household and Google"
			>
				<span class="fill" aria-hidden="true"></span>
				<span class="hold-text">Hold to change</span>
			</button>
		{:else}
			<button class="quiet" onclick={() => (unlocked = false)}>Done</button>
		{/if}
	</div>

	<div class="body" class:locked={!unlocked} inert={!unlocked}>
		{#if household.members.length === 0}
			<p class="note">The Hub is showing a made-up Household. Add the first Member to show the real one.</p>
		{/if}

		<div class="rows">
			{#each household.members as m (m.id)}
				<MemberForm
					action="?/updateMember"
					id={m.id}
					name={m.name}
					colour={m.colour}
					calendar={choices.calendars[m.id] ?? ''}
					{calendars}
					unavailable={[household.everyone]}
					removable
					message={messageFor(m.id)}
				/>
			{/each}
			<MemberForm
				action="?/family"
				fixedName="Family"
				colour={household.everyone}
				calendar={choices.calendars[EVERYONE] ?? ''}
				{calendars}
				unavailable={memberColours}
				message={messageFor(EVERYONE)}
			/>
			<MemberForm
				action="?/addMember"
				colour={null}
				{calendars}
				unavailable={[household.everyone]}
				submit="Add"
				message={messageFor('add')}
			/>
		</div>

		{#if taskLists && calendars && calendars !== 'loading'}
			<form
				method="POST"
				action="?/lists"
				class="lists"
				use:enhance={() =>
					({ update }) =>
						update({ reset: false })}
			>
				<label>
					<span>Birthdays</span>
					<select name="birthdays" value={choices.birthdays}>
						<option value="">Not shown</option>
						{#each calendars as c (c.id)}<option value={c.id}>{c.summary}</option>{/each}
					</select>
				</label>
				<label>
					<span>To-dos</span>
					<select name="todoList" value={choices.todoList}>
						<option value="">Sample To-dos</option>
						{#each taskLists as l (l.id)}<option value={l.id}>{l.title}</option>{/each}
					</select>
				</label>
				<button class="primary" type="submit">Save</button>
			</form>
		{/if}

		<div class="google">
			{#if problemText}<p class="problem">{problemText}</p>{/if}
			{#if status === 'credentials'}
				<p>
					The Hub doesn’t have its Google credentials yet. Put <code>GOOGLE_CLIENT_ID</code> and
					<code>GOOGLE_CLIENT_SECRET</code> in <code>app/.env</code> and restart it.
				</p>
			{:else if status === 'sign-in'}
				<p>Sign in with the Household’s Google account to show its Calendars and To-dos.</p>
				<a class="primary" href="/auth/google" data-sveltekit-reload>Sign in with Google</a>
			{:else if status === 'loading'}
				<p class="loading">
					<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
					Loading Calendars and lists from Google…
				</p>
			{:else}
				<p>
					{#if status === 'unreachable'}
						Google can’t be reached just now, so Calendars and lists can’t be chosen.
					{:else if backup?.needsSignIn}
						Chores backups need the Hub signed in to Google again, to add Google Drive. Sign out, then sign in.
					{:else if backup?.failingSince}
						Signed in to Google. Chores backups have been failing since {when(backup.failingSince)}.
					{:else if backup?.lastAt}
						Signed in to Google. The Hub was last backed up to Google Drive {when(backup.lastAt)}.
					{:else}
						Signed in to Google. The Hub is backed up to Google Drive every night.
					{/if}
				</p>
				<form
					method="POST"
					action="?/signOut"
					onsubmit={(e) => {
						if (!confirmingSignOut) {
							e.preventDefault();
							confirmingSignOut = true;
							setTimeout(() => (confirmingSignOut = false), 4000);
						}
					}}
				>
					<button class="quiet" class:confirming={confirmingSignOut} type="submit"
						>{confirmingSignOut ? 'Tap to sign out' : 'Sign out of Google'}</button
					>
				</form>
			{/if}
		</div>

		<!-- The Nest has a sign-in of its own (ADR 0013), so it can be disconnected without touching the Calendars. -->
		{#if nest.step !== 'hidden'}
			<div class="google nest">
				{#if nest.step === 'project'}
					<p>
						To show the heating, put the Nest’s Device Access project ID in <code>NEST_PROJECT_ID</code> and restart the Hub.
					</p>
				{:else if nest.step === 'connect'}
					<p>Connect the Nest to show the heating beside the weather. Choose the thermostat when Google asks.</p>
					<a class="primary" href="/auth/nest" data-sveltekit-reload>Connect the Nest</a>
				{:else}
					<p>
						{#if nest.ended}
							Google has ended the Nest’s sign-in. Disconnect it, then connect it again.
						{:else}
							The Nest is connected. The heating shows beside the weather.
						{/if}
					</p>
					<form
						method="POST"
						action="?/disconnectNest"
						onsubmit={(e) => {
							if (!confirmingDisconnect) {
								e.preventDefault();
								confirmingDisconnect = true;
								setTimeout(() => (confirmingDisconnect = false), 4000);
							}
						}}
					>
						<button class="quiet" class:confirming={confirmingDisconnect} type="submit"
							>{confirmingDisconnect ? 'Tap to disconnect' : 'Disconnect the Nest'}</button
						>
					</form>
				{/if}
			</div>
		{/if}
	</div>
</section>

<style>
	.household {
		margin-top: 24px;
		padding: 28px 32px;
		border-radius: 28px;
		background: var(--card);
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 32px;
		margin-bottom: 24px;
	}
	h2 {
		margin: 0;
		font-size: 32px;
	}
	p {
		margin: 4px 0 0;
		color: var(--dim);
		font-size: 24px;
	}
	.hold {
		position: relative;
		overflow: hidden;
		width: 260px;
		height: 72px;
		border: 2px solid var(--line);
		border-radius: 22px;
		background: var(--soft);
		font-size: 24px;
		font-weight: 700;
		touch-action: none;
	}
	.fill {
		position: absolute;
		inset: 0;
		width: 0;
		background: var(--selected);
	}
	.hold.holding .fill {
		width: 100%;
		transition: width 1s linear;
	}
	.hold-text {
		position: relative;
	}
	.body.locked {
		opacity: 0.45;
	}
	.note {
		margin: 0 0 20px;
		color: var(--ink);
		font-weight: 600;
	}
	.rows {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.lists {
		margin-top: 28px;
		display: flex;
		align-items: center;
		gap: 20px;
	}
	.lists label {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 24px;
		font-weight: 700;
	}
	select {
		flex: 1;
		min-width: 0;
		height: 64px;
		padding: 0 14px;
		border-radius: 16px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: 22px;
	}
	.google {
		margin-top: 28px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
		flex-wrap: wrap;
	}
	.google p {
		margin: 0;
	}
	.loading {
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.dots {
		display: inline-flex;
		gap: 6px;
	}
	.dots i {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--dim);
		animation: pulse 1.2s ease-in-out infinite;
	}
	.dots i:nth-child(2) {
		opacity: 0.6;
		animation-delay: 0.2s;
	}
	.dots i:nth-child(3) {
		opacity: 0.3;
		animation-delay: 0.4s;
	}
	/* Still, in a screenshot, as drawn: each dot fainter than the last. */
	@keyframes pulse {
		0%,
		100% {
			opacity: 0.3;
		}
		50% {
			opacity: 1;
		}
	}
	.nest {
		padding-top: 28px;
		border-top: 2px solid var(--line);
	}
	.primary,
	.quiet {
		flex: none;
		height: 64px;
		padding: 0 24px;
		box-sizing: border-box;
		border-radius: 20px;
		font-size: 24px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
	}
	.primary {
		border: 0;
		background: var(--ink);
		color: var(--on-ink);
	}
	.quiet {
		border: 2px solid var(--line);
		background: var(--card);
	}
	.quiet.confirming {
		background: var(--danger);
		border-color: var(--danger);
		color: var(--on-danger);
	}
	.problem {
		width: 100%;
		padding: 12px 20px;
		border-radius: 14px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-weight: 600;
	}
	code {
		font-size: 22px;
	}
</style>
