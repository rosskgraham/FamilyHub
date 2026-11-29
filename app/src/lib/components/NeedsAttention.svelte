<script lang="ts">
	// Settings' first card when something needs Ross (AB#71): one line per item, worst first, edged in the worst item's
	// colour. The same list as the count on the cog. Items go away by themselves once fixed: there's nothing to dismiss.
	import { formatSince, worstLevel, type AttentionItem } from '#lib/attention.ts';
	import { clock } from '#lib/clock.svelte.ts';
	import { clockFormat } from '#lib/show-time.svelte.ts';

	let { items }: { items: AttentionItem[] } = $props();

	const level = $derived(worstLevel(items));
</script>

{#if level}
	<section class="attention {level}" aria-labelledby="attention-heading">
		<h2 id="attention-heading">Needs attention</h2>
		<ul>
			{#each items as item (item.kind)}
				<li class="item">
					<span class="mark {item.level}" aria-hidden="true">!</span>
					<div class="what">
						<b>{item.what}</b>
						<p>{item.means} {item.todo}</p>
					</div>
					<span class="since">{formatSince(item.since, clock.now, clockFormat())}</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.attention {
		margin-bottom: 24px;
		padding: 24px 32px 8px;
		border-radius: 28px;
		background: var(--card);
		border: 3px solid var(--danger);
	}
	.attention.amber {
		border-color: var(--peak);
	}
	h2 {
		margin: 0;
		font-size: 32px;
	}
	ul {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}
	.item {
		display: flex;
		align-items: center;
		gap: 24px;
		padding: 20px 0;
	}
	.item + .item {
		border-top: 2px solid var(--line);
	}
	.mark {
		flex: none;
		width: 56px;
		height: 56px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 34px;
		font-weight: 700;
	}
	.mark.red {
		background: var(--danger);
		color: var(--on-danger);
	}
	.mark.amber {
		background: var(--peak);
		color: var(--on-peak);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.what b {
		font-size: 30px;
	}
	.what p {
		margin: 4px 0 0;
		font-size: 24px;
		color: var(--dim);
	}
	.since {
		flex: none;
		max-width: 220px;
		font-size: 24px;
		font-weight: 600;
		color: var(--dim);
		text-align: right;
	}
</style>
