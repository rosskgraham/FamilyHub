<script lang="ts">
	// Adding an athlete by name (AB#216, from board B's "Add an athlete"). Add sends one add_athlete and shows the
	// board for them, which has no results yet (board C).
	import Sheet from './Sheet.svelte';
	import type { RunningBoard } from './running.svelte.ts';
	import { MOST_TEXT } from './synced.svelte.ts';

	let { board, onclose }: { board: RunningBoard; onclose: () => void } = $props();

	let name = $state('');

	function save(event: SubmitEvent) {
		event.preventDefault();
		if (board.addAthlete(name)) onclose();
	}
</script>

<Sheet label="Add an athlete" {onclose}>
	<form onsubmit={save}>
		<div class="head">
			<h2>Add an athlete</h2>
			<button type="button" class="quiet" onclick={onclose}>Cancel</button>
		</div>
		<input
			class="field"
			aria-label="Name"
			placeholder="Their name"
			bind:value={name}
			maxlength={MOST_TEXT}
			enterkeyhint="done"
			autocomplete="off"
			{@attach (input) => input.focus()}
		/>
		<button class="button primary" disabled={!name.trim()}>Add</button>
	</form>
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

	.field {
		border-color: var(--ink);
	}

	.button {
		flex: none;
		height: 52px;
	}

	.button:disabled {
		opacity: 0.5;
	}
</style>
