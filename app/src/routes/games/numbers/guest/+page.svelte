<script lang="ts">
	import { untrack } from 'svelte';
	import NumberPlay from '#lib/components/NumberPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// The day is picked once, when the page opens. The Hub reloads its pages each minute, which mustn't change a guest's
	// puzzle halfway through (AB#114).
	const { owner, guest, game } = untrack(() => data);
</script>

<NumberPlay {owner} {guest} {game} />
