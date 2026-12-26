<script lang="ts">
	import WarsPlay from '#lib/components/WarsPlay.svelte';
	import { guestOwner } from '#lib/guest-game.ts';
	import { EVERYONE } from '#lib/household.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const members = $derived(Object.values(data.owners).filter((owner) => owner.id !== EVERYONE));
</script>

<WarsPlay choices={[...members, guestOwner]} />
