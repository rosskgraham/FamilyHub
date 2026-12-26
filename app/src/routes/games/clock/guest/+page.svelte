<script lang="ts">
	import { untrack } from 'svelte';
	import ClockPlay from '#lib/components/ClockPlay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// The day is picked once, when the page opens. The Hub reloads its pages each minute, which mustn't change a guest's
	// target time or lose their tries (AB#114).
	const { owner, guest, game } = untrack(() => data);
</script>

<ClockPlay {owner} {guest} {game} />
