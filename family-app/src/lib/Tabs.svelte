<script lang="ts">
	// Shopping and To-dos, as tabs at the bottom where a thumb reaches them (AB#120, mockup board A; Ross chose these
	// over a switch at the top, board E, on 27 November 2026). Photos is the third (AB#144, boards S to Z), and Running the fourth (AB#216, board A).
	export type Tab = 'shopping' | 'todos' | 'photos' | 'running';

	let { tab = $bindable('shopping') }: { tab?: Tab } = $props();
</script>

<nav aria-label="Lists">
	<button aria-current={tab === 'shopping' ? 'page' : undefined} onclick={() => (tab = 'shopping')}>
		<span class="icon">
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d="M3 4h2l2.4 11h11.2L21 7H6.2" />
				<circle cx="9" cy="20" r="1.5" />
				<circle cx="18" cy="20" r="1.5" />
			</svg>
		</span>
		Shopping
	</button>
	<button aria-current={tab === 'todos' ? 'page' : undefined} onclick={() => (tab = 'todos')}>
		<span class="icon">
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<rect x="4" y="4" width="16" height="16" rx="3" />
				<path d="M8 12l3 3 5-6" />
			</svg>
		</span>
		To-dos
	</button>
	<button aria-current={tab === 'photos' ? 'page' : undefined} onclick={() => (tab = 'photos')}>
		<span class="icon">
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<rect x="3" y="5" width="18" height="14" rx="2" />
				<circle cx="9" cy="10" r="1.8" />
				<path d="M21 16l-5-5-8 8" />
			</svg>
		</span>
		Photos
	</button>
	<button aria-current={tab === 'running' ? 'page' : undefined} onclick={() => (tab = 'running')}>
		<span class="icon">
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d="M10 2h4" />
				<path d="M12 2v3" />
				<circle cx="12" cy="14" r="7" />
				<path d="M12 14l3-3" />
			</svg>
		</span>
		Running
	</button>
</nav>

<style>
	nav {
		flex: none;
		display: flex;
		height: 64px;
		padding-bottom: env(safe-area-inset-bottom);
		border-top: 1px solid var(--line);
		background: var(--card);
	}

	button {
		flex: 1;
		border: none;
		background: none;
		color: var(--dim);
		font-size: 13px;
		font-weight: 600;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
	}

	button[aria-current] {
		color: var(--ink);
		font-weight: 700;
	}

	.icon {
		width: 56px;
		height: 28px;
		border-radius: 14px;
		display: grid;
		place-items: center;
	}

	button[aria-current] .icon {
		background: var(--soft);
	}

	svg {
		width: 22px;
		height: 22px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
