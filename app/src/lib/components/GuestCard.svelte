<script lang="ts">
	import { guestOwner } from '#lib/guest-game.ts';
	import Badge from './Badge.svelte';

	// The Guest card after the Members' in "Who's playing?" (AB#114): a practice game from an earlier day, kept nowhere.
	let { href, about }: { href: string; about: string } = $props();
</script>

<a class="card" {href}>
	<Badge owner={guestOwner} size={96} dashed />
	<span class="who">
		<span class="name">Guest</span>
		<span class="about">{about}</span>
	</span>
	<span class="action">Play</span>
</a>

<style>
	.card {
		height: 100%;
		box-sizing: border-box;
		padding: 24px;
		border-radius: 24px;
		border: 3px dashed var(--line);
		display: flex;
		align-items: center;
		gap: 24px;
	}
	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.name {
		font-size: 44px;
		font-weight: 700;
		line-height: 1.1;
	}
	.about {
		font-size: 24px;
		color: var(--dim);
	}
	.action {
		flex: none;
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		background: var(--dim);
		color: var(--card);
		font-size: 28px;
		font-weight: 700;
		display: flex;
		align-items: center;
	}
</style>
