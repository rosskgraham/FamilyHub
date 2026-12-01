<script lang="ts">
	import NumberPlay from '#lib/components/NumberPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<NumberPlay owner={data.owner} owners={data.owners} member={data.member} game={data.game} />
