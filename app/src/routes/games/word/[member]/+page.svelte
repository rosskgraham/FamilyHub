<script lang="ts">
	import WordPlay from '#lib/components/WordPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<WordPlay owner={data.owner} owners={data.owners} member={data.member} goes={data.goes} />
