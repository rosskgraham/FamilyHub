<script lang="ts">
	// The To-dos (AB#120, mockup boards A to D): Overdue with how late, Today, No date, then each date coming up. A
	// repeating To-do shows once, at its current date, with its repeat in words. Tap the box to tick; tap the words
	// to change the text, date and repeat (B, C); swipe a one-off either way to remove it, with Undo, or a repeating
	// one to choose Skip this one or Stop repeating (D). "Add a To-do" sits at the bottom, where a thumb reaches it.
	import Banner from './Banner.svelte';
	import Me from './Me.svelte';
	import RepeatChoice from './RepeatChoice.svelte';
	import { swipeable } from './swipe.ts';
	import TodoSheet from './TodoSheet.svelte';
	import type { TodoList } from './todos.svelte.ts';

	let {
		list,
		firstName,
		initial,
		onsignout,
		onsignin,
		unsent,
		menuOpen = $bindable(false),
		adding = $bindable(false),
		editing = $bindable(null),
		choosing = $bindable(null)
	}: {
		list: TodoList;
		firstName: string;
		initial: string;
		onsignout: () => void;
		/** Signs in again when sign-in has run out (screen G). */
		onsignin: () => void;
		/** How many changes haven't sent, Shopping's too, for the circle's menu. The To-dos' own if not given. */
		unsent?: number;
		menuOpen?: boolean;
		/** The new To-do sheet is open (board B). */
		adding?: boolean;
		/** The id of the To-do being changed. */
		editing?: string | null;
		/** The id of the repeating To-do swiped, asking Skip this one or Stop repeating (board D). */
		choosing?: string | null;
	} = $props();

	const edited = $derived(editing ? (list.find(editing) ?? null) : null);
	const chosen = $derived(choosing ? (list.find(choosing) ?? null) : null);
</script>

<div class="screen">
	<Banner
		reach={list.reach}
		waiting={list.waiting}
		lastSeen="These are the To-dos as they were last seen."
		upToDate="To keep the To-dos up to date."
		{onsignin}
	/>
	<header>
		<div>
			<h1>To-dos</h1>
			<p class="count">{list.due ? `${list.due} due` : 'Nothing due'}</p>
		</div>
		<Me {firstName} {initial} {onsignout} unsent={unsent ?? list.waiting} bind:open={menuOpen} />
	</header>

	{#if list.groups.length}
		<ul>
			{#each list.groups as group (group.title)}
				<li class="group" class:overdue={group.overdue}>
					<h2>{group.title}</h2>
					<ul>
						{#each group.todos as todo (todo.id)}
							<li
								class:done={todo.tickedOff}
								{@attach !todo.tickedOff &&
									swipeable((back) => {
										if (todo.repeat) {
											back();
											choosing = todo.id;
										} else list.remove(todo.id);
									})}
							>
								<span class="band" aria-hidden="true">{todo.repeat ? 'Skip or stop' : 'Remove'}</span>
								<div class="slide" data-slide>
									<button
										class="box"
										role="checkbox"
										aria-checked={todo.tickedOff}
										aria-label={todo.text}
										onclick={() => list.toggle(todo.id)}
									>
										<span class="mark">{todo.tickedOff ? '✓' : ''}</span>
									</button>
									<button class="text" disabled={todo.tickedOff} onclick={() => (editing = todo.id)}>
										<span class="words">{todo.text}</span>
										{#if todo.repeatWords}
											<span class="rule">
												<svg viewBox="0 0 24 24" role="img" aria-label="Repeats">
													<path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path
														d="M7 22l-4-4 4-4"
													/><path d="M21 13v2a3 3 0 0 1-3 3H3" />
												</svg>
												{todo.repeatWords}
											</span>
										{/if}
									</button>
									{#if todo.waiting}<span class="waiting">◷ waiting</span>{/if}
									{#if todo.late}<span class="late">{todo.late}</span>{/if}
								</div>
							</li>
						{/each}
					</ul>
				</li>
			{/each}
		</ul>
	{:else}
		<div class="empty">
			<p><b>Nothing to do</b>Add a To-do with the box below.</p>
		</div>
	{/if}

	{#if list.undoable}
		<div class="toast" role="status">
			<span>{list.undoable} removed</span>
			<button onclick={() => list.undo()}>Undo</button>
		</div>
	{/if}

	<div class="add">
		<button class="field" onclick={() => (adding = true)}>Add a To-do</button>
	</div>
</div>

{#if adding}
	<TodoSheet {list} onclose={() => (adding = false)} />
{:else if edited}
	<TodoSheet {list} todo={edited} onclose={() => (editing = null)} />
{:else if chosen}
	<RepeatChoice {list} todo={chosen} onclose={() => (choosing = null)} />
{/if}

<style>
	/* Above the tabs (Tabs.svelte), which take the bottom of the phone. */
	.screen {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	header {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 18px 20px 6px;
	}

	h1 {
		margin: 0;
		font-size: 30px;
	}

	.count {
		margin: 2px 0 0;
		font-size: 16px;
		font-weight: 600;
		color: var(--dim);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.screen > ul {
		flex: 1;
		overflow-y: auto;
		padding: 0 8px 16px;
	}

	h2 {
		margin: 12px 12px 2px;
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--dim);
	}

	.overdue h2 {
		color: var(--late);
	}

	.group li {
		position: relative;
		border-radius: 14px;
		overflow: hidden;
		/* A vertical drag stays the browser's, for scrolling; a sideways one is a swipe (swipe.ts). */
		touch-action: pan-y;
	}

	.slide {
		position: relative;
		display: flex;
		align-items: center;
		min-height: 60px;
		padding-right: 12px;
		background: var(--bg);
	}

	/* The band behind a To-do being swiped, as on the Shopping list (screen J). */
	.band {
		position: absolute;
		inset: 0;
		display: none;
		align-items: center;
		padding: 0 22px;
		background: var(--danger);
		color: var(--card);
		font-size: 17px;
		font-weight: 700;
	}

	.group li:global([data-swiping]) .band {
		display: flex;
	}

	.group li:global([data-side='left']) .band {
		justify-content: flex-end;
	}

	/* The button is bigger than the box drawn in it, so it's easy to hit. */
	button.box {
		flex: none;
		width: 56px;
		height: 60px;
		padding: 0 0 0 12px;
		border: none;
		background: none;
		display: flex;
		align-items: center;
	}

	.mark {
		width: 30px;
		height: 30px;
		box-sizing: border-box;
		border-radius: 9px;
		border: 2.5px solid var(--box);
		display: grid;
		place-items: center;
		color: var(--on-ink);
		font-size: 18px;
		line-height: 1;
	}

	li.done .mark {
		background: var(--ink);
		border-color: var(--ink);
	}

	button.text {
		flex: 1;
		min-width: 0;
		min-height: 60px;
		padding: 8px 12px 8px 2px;
		border: none;
		background: none;
		color: var(--ink);
		text-align: left;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 2px;
	}

	.words {
		font-size: 19px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	li.done .words {
		text-decoration: line-through;
		color: var(--dim);
		font-weight: 400;
	}

	.rule {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 14px;
		color: var(--dim);
	}

	.rule svg {
		flex: none;
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.late {
		flex: none;
		height: 26px;
		padding: 0 10px;
		border-radius: 13px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 13px;
		font-weight: 700;
		display: flex;
		align-items: center;
	}

	.waiting {
		flex: none;
		padding-right: 8px;
		font-size: 13px;
		font-weight: 600;
		color: var(--dim);
	}

	.empty {
		flex: 1;
		display: grid;
		place-items: center;
		padding: 32px;
		text-align: center;
	}

	.empty p {
		margin: 0;
		font-size: 18px;
		color: var(--dim);
	}

	.empty b {
		display: block;
		margin-bottom: 6px;
		font-size: 22px;
		color: var(--ink);
	}

	.toast {
		margin: 0 16px 12px;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.toast button {
		border: none;
		background: none;
		color: inherit;
		font-size: 16px;
		font-weight: 700;
		text-decoration: underline;
		padding: 4px 0 4px 12px;
	}

	.add {
		flex: none;
		display: flex;
		padding: 12px 16px;
		border-top: 1px solid var(--line);
		background: var(--bg);
	}

	.add .field {
		flex: 1;
		color: var(--dim);
		text-align: left;
	}
</style>
