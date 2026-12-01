<script lang="ts">
	// Screens F and G (AB#58): no signal, saying how many changes will send, or sign in again, keeping changes until
	// then. Each list shows its own.
	import type { Reach } from './synced.svelte.ts';

	let {
		reach,
		waiting,
		lastSeen,
		upToDate,
		onsignin,
		things = changes,
		kept = 'Changes are kept until you do.'
	}: {
		reach: Reach;
		/** How many of the list's changes haven't sent. */
		waiting: number;
		/** With no signal and nothing waiting: "This is the list as it was last seen." */
		lastSeen: string;
		/** Signed out with nothing waiting: "To keep the list up to date." */
		upToDate: string;
		onsignin: () => void;
		/** "3 changes": what's waiting, counted. The Photos page says "3 photos" (AB#144). */
		things?: (n: number) => string;
		/** Signed out with something waiting. */
		kept?: string;
	} = $props();

	function changes(n: number): string {
		return n === 1 ? '1 change' : `${n} changes`;
	}
</script>

{#if reach === 'signed-out'}
	<div class="banner" role="status">
		<span aria-hidden="true">⚠</span>
		<span>
			<b>Sign in again</b>
			{waiting ? kept : upToDate}
		</span>
		<button onclick={onsignin}>Sign in</button>
	</div>
{:else if reach === 'offline'}
	<div class="banner" role="status">
		<span aria-hidden="true">⚠</span>
		<span>
			<b>No signal</b>
			{waiting ? `${things(waiting)} will send when you're back online.` : lastSeen}
		</span>
	</div>
{/if}

<style>
	.banner {
		margin: 8px 16px 0;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 15px;
		line-height: 1.4;
		display: flex;
		gap: 10px;
		align-items: flex-start;
	}

	.banner b {
		display: block;
	}

	.banner button {
		margin-left: auto;
		align-self: center;
		border: none;
		background: none;
		color: inherit;
		font-size: 15px;
		font-weight: 700;
		text-decoration: underline;
		white-space: nowrap;
		padding: 4px 0 4px 8px;
	}
</style>
