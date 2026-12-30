<script lang="ts">
	// Adding a result for the athlete showing (AB#216, mockup board D): the event (picked from those that exist),
	// the mark typed as it's written on the results, the date, the meeting and the age group. As the mark is typed it
	// says whether it's a PB and by how much. Save adds the result, and the board shows it at once.
	// Adding an event comes with AB#217, so for now the events are the ones already there.
	import Sheet from './Sheet.svelte';
	import { dayTitle } from './repeats.ts';
	import type { RunningBoard } from './running.svelte.ts';
	import { MOST_TEXT } from './synced.svelte.ts';
	import type { RunEvent } from './pbs.ts';

	let {
		board,
		picking = false,
		onclose
	}: {
		board: RunningBoard;
		/** Opens on the list of events (a screenshot and a test), rather than the form. */
		picking?: boolean;
		onclose: () => void;
	} = $props();

	const PLACES = { outdoor: 'Outdoor', indoor: 'Indoor', road: 'Road' };
	/** "1500m · Outdoor", or with the spec: "80m hurdles 84cm · Outdoor". */
	const eventName = (event: RunEvent) =>
		`${event.name}${event.spec ? ` ${event.spec}` : ''} · ${PLACES[event.place]}`;

	// Each starts from what the athlete showing last did, then is the person's to change.
	// svelte-ignore state_referenced_locally
	let eventId: string | null = $state(board.eventsToPick[0]?.id ?? null);
	let typed = $state('');
	// svelte-ignore state_referenced_locally
	let date = $state(board.today);
	let meeting = $state('');
	// svelte-ignore state_referenced_locally
	let ageGroup = $state(board.lastAgeGroup ?? '');
	// svelte-ignore state_referenced_locally
	let view: 'form' | 'events' = $state(picking ? 'events' : 'form');

	const event = $derived(eventId ? board.event(eventId) : undefined);
	const mark = $derived(eventId ? board.readMark(eventId, typed) : null);
	// "A PB, by 1.47s", or nothing, once the mark makes sense.
	const words = $derived(eventId && mark !== null ? board.pbWords(eventId, mark) : null);
	const wrong = $derived(typed.trim() !== '' && mark === null);
	const example = $derived(event?.kind === 'distance' ? '1.61' : '4:39.80');

	function save(submitted: SubmitEvent) {
		submitted.preventDefault();
		if (!eventId || mark === null) return;
		if (board.addResult({ eventId, mark, date, meeting, ageGroup })) onclose();
	}
</script>

<Sheet label={view === 'events' ? 'Event' : 'Add a result'} {onclose}>
	{#if view === 'form'}
		<form onsubmit={save}>
			<div class="head">
				<h2>Add a result for {board.current?.name}</h2>
				<button type="button" class="quiet" onclick={onclose}>Cancel</button>
			</div>
			<button type="button" class="row" disabled={!board.eventsToPick.length} onclick={() => (view = 'events')}>
				<span class="name">Event</span>
				<span class="value">{event ? eventName(event) : 'No events yet'}</span>
				<span class="more" aria-hidden="true">›</span>
			</button>
			<label class="row mark" class:wrong>
				<span class="name">Mark</span>
				<input
					aria-label="Mark"
					placeholder={example}
					bind:value={typed}
					inputmode="text"
					autocomplete="off"
					enterkeyhint="done"
					{@attach (input) => input.focus()}
				/>
			</label>
			<p class="says" class:wrong role="status">
				{#if wrong}
					Type it like {example}
				{:else if words}
					{words}
				{/if}
			</p>
			<div class="row">
				<span class="name">Date</span>
				<span class="value">{dayTitle(date)} {date.slice(0, 4)}</span>
				<span class="more" aria-hidden="true">›</span>
				<!-- The phone's own date picker opens on a tap anywhere on the row. -->
				<input
					class="picker"
					type="date"
					aria-label="Date"
					value={date}
					onchange={(changed) => (date = changed.currentTarget.value || board.today)}
				/>
			</div>
			<label class="row">
				<span class="name">Meeting</span>
				<input aria-label="Meeting" bind:value={meeting} maxlength={MOST_TEXT} autocomplete="off" />
			</label>
			<label class="row">
				<span class="name">Age group</span>
				<input aria-label="Age group" bind:value={ageGroup} maxlength={MOST_TEXT} autocomplete="off" />
			</label>
			<button class="button primary" disabled={!event || mark === null}>Save</button>
		</form>
	{:else}
		<div class="head">
			<h2>Event</h2>
			<button class="quiet" onclick={() => (view = 'form')}>Back</button>
		</div>
		<div class="choices" role="radiogroup" aria-label="Event">
			{#each board.eventsToPick as choice (choice.id)}
				<div class="choice" class:on={choice.id === eventId}>
					<button
						role="radio"
						aria-checked={choice.id === eventId}
						onclick={() => {
							eventId = choice.id;
							view = 'form';
						}}
					>
						<span class="dot" aria-hidden="true"></span>
						{eventName(choice)}
					</button>
				</div>
			{/each}
		</div>
	{/if}
</Sheet>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	h2 {
		margin: 0;
		font-size: 20px;
	}

	.quiet {
		height: 44px;
		padding: 0 8px;
		border: none;
		background: none;
		color: var(--dim);
		font-size: 16px;
		font-weight: 600;
	}

	.row {
		position: relative;
		min-height: 52px;
		box-sizing: border-box;
		padding: 6px 14px;
		border: 2px solid transparent;
		border-radius: 14px;
		background: var(--soft);
		color: var(--ink);
		font-size: 16px;
		display: flex;
		align-items: center;
		gap: 12px;
		text-align: left;
	}

	.row:disabled {
		opacity: 0.6;
	}

	.name {
		color: var(--dim);
	}

	.value {
		flex: 1;
		font-weight: 700;
		text-align: right;
	}

	.more {
		font-size: 18px;
		color: var(--dim);
	}

	/* The typed rows: the words on the left, what's typed on the right. */
	.row input:not(.picker) {
		flex: 1;
		min-width: 0;
		border: none;
		outline: none;
		background: none;
		color: var(--ink);
		font: 700 16px var(--font);
		text-align: right;
	}

	.row input::placeholder {
		color: var(--dim);
		font-weight: 500;
	}

	.mark {
		background: var(--card);
		border-color: var(--ink);
	}

	.mark.wrong {
		border-color: var(--danger);
	}

	.says {
		margin: -4px 0 0 4px;
		min-height: 20px;
		font-size: 14px;
		font-weight: 700;
		color: var(--pb-text);
	}

	.says.wrong {
		color: var(--danger);
	}

	/* Over the whole row, so a tap opens the phone's date picker. */
	.picker {
		position: absolute;
		inset: 0;
		width: 100%;
		opacity: 0;
		border: none;
	}

	.button {
		flex: none;
		height: 52px;
	}

	.button:disabled {
		opacity: 0.5;
	}

	.choices {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.choice {
		border-radius: 14px;
	}

	.choice.on {
		background: var(--soft);
	}

	.choice > button {
		width: 100%;
		min-height: 50px;
		padding: 6px 12px;
		border: none;
		background: none;
		color: var(--ink);
		font-size: 17px;
		font-weight: 600;
		text-align: left;
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.choice.on > button {
		font-weight: 700;
	}

	.dot {
		flex: none;
		width: 22px;
		height: 22px;
		box-sizing: border-box;
		border-radius: 50%;
		border: 2px solid var(--box);
	}

	.choice.on .dot {
		border: 7px solid var(--ink);
	}
</style>
