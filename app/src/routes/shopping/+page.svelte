<script lang="ts">
	import ShoppingList from '#lib/components/ShoppingList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<!-- The Shopping section: the whole list, four columns of seven, longer past 28 items, scrolling up and down. -->
<ShoppingList items={data.shopping.items} status={data.shopping.status} rows={7} columns={4} />
