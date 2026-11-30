<script lang="ts">
	let { size = 20 }: { size?: number } = $props();
</script>

<!-- The repeat icon, beside a repeating To-do's repeat in words (AB#121, boards F and G). -->
<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2.4"
	stroke-linecap="round"
	stroke-linejoin="round"
	role="img"
	aria-label="Repeats"
	><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path
		d="M21 13v2a3 3 0 0 1-3 3H3"
	/></svg
>

<style>
	svg {
		flex: none;
	}
</style>
