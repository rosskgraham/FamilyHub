<script lang="ts">
	// A stopwatch, from the timers mockups.
	let { size = 48 }: { size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	aria-hidden="true"
	fill="none"
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	<circle cx="12" cy="13.5" r="7.5" />
	<path d="M12 9.5v4l2.5 1.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.2-1.2" />
</svg>

<style>
	svg {
		flex: none;
	}
</style>
