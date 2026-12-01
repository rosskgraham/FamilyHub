<script lang="ts">
	import type { Owner } from '#lib/household.ts';

	// A guest's badge (AB#114) is dashed and grey: they're no Member.
	let { owner, size = 32, dashed = false }: { owner: Owner; size?: number; dashed?: boolean } = $props();

	// "All" needs a smaller size than a single initial to fit the circle.
	const fontSize = $derived(owner.initial.length > 1 ? size * 0.44 : size * 0.56);
</script>

<span
	class="badge"
	class:dashed
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{fontSize}px"
	style:background={dashed ? undefined : owner.solid}
	style:color={dashed ? undefined : owner.on}
	title={owner.name}>{owner.initial}</span
>

<style>
	.badge {
		box-sizing: border-box;
		flex: none;
		border-radius: 50%;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.badge.dashed {
		border: 3px dashed var(--dim);
		color: var(--dim);
	}
</style>
