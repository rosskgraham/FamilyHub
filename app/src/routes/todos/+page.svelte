<script lang="ts">
	import ListChip from '#lib/components/ListChip.svelte';
	import TodoItem from '#lib/components/TodoItem.svelte';
	import TodoPanel from '#lib/components/TodoPanel.svelte';
	import { groupTodos } from '#lib/todos.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const groups = $derived(groupTodos(data.todos.items, data.today));
	const left = $derived(data.todos.items.filter((t) => !t.tickedOff).length);

	let problem: string | null = $state(null);
	let adding = $state(false);
</script>

<!-- The To-dos Section: everything still to do, by when it's due. A repeating To-do shows once, at its current date, with
     its repeat in words (board F). -->
<section class="todos">
	<div class="head">
		<h2>To-dos</h2>
		<ListChip status={data.todos.status} label="{left} to do" />
		<button class="quiet add-button" onclick={() => (adding = true)}>
			<svg
				width="26"
				height="26"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.6"
				stroke-linecap="round"
				aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg
			>
			Add to-do
		</button>
	</div>

	{#if adding}<TodoPanel today={data.today} onclose={() => (adding = false)} />{/if}

	{#if problem}<p class="message" role="alert">{problem}</p>{/if}

	{#if groups.length === 0}
		<p class="none">Nothing to do</p>
	{:else}
		<div class="groups">
			{#each groups as group (group.title)}
				<div class="group">
					<h3>{group.title}</h3>
					<ul>
						{#each group.todos as todo (todo.id)}
							<li>
								<TodoItem
									{todo}
									today={data.today}
									showLate={group.title === 'Overdue'}
									showRepeat
									onproblem={(p) => (problem = p)}
								/>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.todos {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 28px;
		border-radius: 28px;
		background: var(--card);
	}
	.head {
		height: 72px;
		flex: none;
		display: flex;
		align-items: center;
		gap: 20px;
	}
	h2 {
		margin: 0;
		font-size: 36px;
		font-weight: 700;
	}
	.add-button {
		margin-left: auto;
	}
	.quiet {
		flex: none;
		height: 72px;
		padding: 0 28px;
		box-sizing: border-box;
		border-radius: 22px;
		border: 2px solid var(--line);
		background: var(--card);
		font-size: 26px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}
	.message {
		flex: none;
		margin: 0;
		padding: 10px 16px;
		border-radius: 14px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 22px;
		font-weight: 600;
	}
	.none {
		margin: 0;
		font-size: 28px;
		color: var(--dim);
	}
	/* Three columns, filled down then across, scrolling if there are ever more To-dos than fit. */
	.groups {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		column-count: 3;
		column-gap: 40px;
	}
	.group {
		break-inside: avoid;
		margin-bottom: 24px;
	}
	h3 {
		margin: 0 0 8px;
		font-size: 26px;
		font-weight: 700;
		color: var(--dim);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
