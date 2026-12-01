<script lang="ts">
	import { untrack } from 'svelte';
	import WordPlay from '#lib/components/WordPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// The day is picked once, when the page opens. The Hub reloads its pages each minute, which mustn't change a guest's
	// puzzle halfway through (AB#114).
	const { owner, guest } = untrack(() => data);
</script>

<WordPlay {owner} {guest} goes={[]} />
