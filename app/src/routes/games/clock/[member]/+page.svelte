<script lang="ts">
	import ClockPlay from '#lib/components/ClockPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<ClockPlay owner={data.owner} owners={data.owners} member={data.member} game={data.game} />
