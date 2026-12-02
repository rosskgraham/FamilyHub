<script lang="ts">
	// A Christmas tree in the line style of TimerIcon, with the star in the flame colour (AB#156).
	let { size = 48 }: { size?: number } = $props();
</script>

<svg
	class="tree"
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
	<path d="M12 4.6 6.8 10.2h2.9l-4.4 5.1h3.1L4 20.5h16l-4.4-5.2h3.1l-4.4-5.1h2.9z" />
	<path d="M12 20.5v2.3" />
	<path
		class="star"
		d="m12 .9.8 1.6 1.7.2-1.3 1.1.4 1.7-1.6-.9-1.6.9.4-1.7-1.3-1.1 1.7-.2z"
		fill="var(--flame)"
		stroke="var(--flame)"
		stroke-width="0.8"
	/>
</svg>

<style>
	svg {
		flex: none;
		color: var(--tree);
	}
</style>
