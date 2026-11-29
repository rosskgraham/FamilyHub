<script lang="ts">
	import { navigating, page } from '$app/state';
	import { worstLevel, type AttentionItem } from '#lib/attention.ts';
	import { showTime } from '#lib/show-time.svelte.ts';

	const links = [
		{ href: '/', label: 'Today' },
		{ href: '/week', label: 'Week' },
		{ href: '/shopping', label: 'Shopping' },
		{ href: '/meals', label: 'Meals' },
		{ href: '/todos', label: 'To-dos' },
		{ href: '/chores', label: 'Chores' },
		{ href: '/energy', label: 'Energy' },
		{ href: '/games', label: 'Games' }
	];

	// A view's own pages, such as a game in Games, keep its tab marked.
	const opens = (href: string, pathname: string) =>
		pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
	const current = (href: string) => opens(href, page.url.pathname);
	// The button whose page is on its way is marked as soon as it's tapped, until that page shows, so a slow page never
	// looks like a dead button (AB#61).
	const going = (href: string) => !!navigating.to && opens(href, navigating.to.url.pathname);
	const moving = $derived(!!navigating.to);

	const status = $derived(page.data.calendarStatus);
	// What needs Ross (AB#71): how many, red if any needs doing, amber if they only need watching.
	const attention: AttentionItem[] = $derived(page.data.attention ?? []);
	const level = $derived(worstLevel(attention));
	// A sample list, `?attention=`, comes along to Settings, as the screenshot tests tap the cog with one.
	const preview = $derived(page.url.searchParams.get('attention'));
	const settingsLabel = $derived(
		attention.length === 0
			? 'Settings'
			: `Settings, ${attention.length} ${attention.length === 1 ? 'thing needs' : 'things need'} attention`
	);
	const updated = (iso: string | null) => (iso ? `last updated ${showTime(iso)}` : 'not loaded yet');
</script>

<footer>
	<nav aria-label="Views" class:moving>
		{#each links as link (link.href)}
			<a
				href={link.href}
				aria-current={current(link.href) ? 'page' : undefined}
				aria-busy={going(link.href) ? 'true' : undefined}>{link.label}</a
			>
		{/each}
		<a
			class="settings"
			href={preview ? `/settings?attention=${encodeURIComponent(preview)}` : '/settings'}
			aria-label={settingsLabel}
			aria-current={page.url.pathname === '/settings' ? 'page' : undefined}
			aria-busy={going('/settings') ? 'true' : undefined}
		>
			<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
				<path
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
				/>
			</svg>
			{#if level}<span class="count {level}" aria-hidden="true">{attention.length}</span>{/if}
		</a>
	</nav>

	{#if status?.kind === 'sample'}
		<a class="status sample" href="/settings">{status.setUp ? 'Sample data' : 'Sample data · set up Google'}</a>
	{:else if status?.kind === 'live'}
		<span class="status">Updated {showTime(status.updatedAt)}</span>
	{:else if status?.kind === 'stale' && status.reason === 'sign-in'}
		<a class="status problem" href="/settings">Calendar needs signing in again</a>
	{:else if status?.kind === 'stale'}
		<span class="status problem">Offline · {updated(status.updatedAt)}</span>
	{/if}
</footer>

<style>
	footer {
		height: 96px;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	nav {
		display: flex;
		padding: 6px;
		gap: 6px;
		border-radius: 26px;
		background: var(--segment);
	}
	nav a {
		width: 132px;
		height: 64px;
		border-radius: 20px;
		font-size: 24px;
		font-weight: 600;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	nav a.settings {
		width: 80px;
		position: relative;
	}
	/* Over the cog's top-right corner, ringed in the bar's colour to stand off it. */
	.count {
		position: absolute;
		top: -18px;
		right: -20px;
		min-width: 44px;
		height: 44px;
		padding: 0 10px;
		box-sizing: border-box;
		border-radius: 22px;
		border: 3px solid var(--segment);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 24px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.count.red {
		background: var(--danger);
		color: var(--on-danger);
	}
	.count.amber {
		background: var(--peak);
		color: var(--on-peak);
	}
	nav a[aria-current='page'],
	nav a[aria-busy='true'] {
		background: var(--selected);
		font-weight: 700;
	}
	/* While a page is on its way, only its button looks selected. */
	nav.moving a[aria-current='page']:not([aria-busy='true']) {
		background: none;
		font-weight: 600;
	}
	/* A thin bar sweeping along the foot of the tapped button, so it reads as on its way. */
	nav a[aria-busy='true'] {
		position: relative;
	}
	nav a[aria-busy='true']::after {
		content: '';
		position: absolute;
		left: 14px;
		right: 14px;
		bottom: 6px;
		height: 4px;
		border-radius: 2px;
		/* Still, the ink sits in the middle of its track, as drawn. */
		background: linear-gradient(var(--ink), var(--ink)) 50% 0 / 30% 100% no-repeat var(--line);
		animation: sweep 0.8s ease-in-out infinite alternate;
	}
	@keyframes sweep {
		from {
			background-position: 0 0;
		}
		to {
			background-position: 100% 0;
		}
	}
	.status {
		height: 56px;
		padding: 0 22px;
		box-sizing: border-box;
		border-radius: 28px;
		display: flex;
		align-items: center;
		font-size: 22px;
		font-weight: 600;
		color: var(--dim);
	}
	.sample {
		border: 2px dashed var(--line);
	}
	.problem {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}
</style>
