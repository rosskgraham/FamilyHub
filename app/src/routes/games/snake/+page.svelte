<script lang="ts">
	import SnakePlay from '#lib/components/SnakePlay.svelte';
	import { EVERYONE } from '#lib/household.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const members = $derived(Object.values(data.owners).filter((owner) => owner.id !== EVERYONE));
</script>

<SnakePlay {members} bests={data.bests} />
