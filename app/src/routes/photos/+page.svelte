<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { addedLine, photoDate, SLIDESHOW_PATH, UNDO_MS } from '#lib/photos.ts';
	import { pinnedPhoto } from '#lib/pinned-photo.svelte.ts';
	import { SvelteSet } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Photos deleted here, hidden at once until the page has loaded again without them.
	const hidden = new SvelteSet<string>();
	const photos = $derived(data.photos.filter((p) => !hidden.has(p.id)));
	const now = $derived(new Date(data.now));

	// The photo that's open (mockup B), kept by id so it stays open as the page loads again.
	let open: string | null = $state(null);
	const at = $derived(open === null ? -1 : photos.findIndex((p) => p.id === open));
	const shown = $derived(at >= 0 ? photos[at]! : null);

	// Undo, for a few seconds after a delete (mockup D).
	let undoing: string | null = $state(null);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	let deleting: Promise<unknown> = Promise.resolve();

	// A `?theme=` preview comes along to the slideshow and back.
	const theme = $derived(page.url.searchParams.get('theme'));
	function slideshow(from?: string) {
		const query = [from && `from=${encodeURIComponent(from)}`, theme && `theme=${encodeURIComponent(theme)}`];
		const q = query.filter(Boolean).join('&');
		goto(q ? `${SLIDESHOW_PATH}?${q}` : SLIDESHOW_PATH);
	}

	const change = (action: 'delete' | 'restore', id: string) =>
		fetch('/api/photos', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action, id })
		}).catch(() => null);

	async function remove(id: string) {
		hidden.add(id);
		open = null;
		clearTimeout(undoTimer);
		undoing = id;
		undoTimer = setTimeout(() => (undoing = null), UNDO_MS);
		deleting = change('delete', id);
		try {
			await deleting;
		} finally {
			await invalidateAll();
			hidden.delete(id);
		}
	}

	async function undo() {
		const id = undoing;
		if (!id) return;
		clearTimeout(undoTimer);
		undoing = null;
		// After the delete has reached the Hub, so the restore never arrives first.
		await deleting;
		await change('restore', id);
		await invalidateAll();
	}

	$effect(() => () => clearTimeout(undoTimer));
</script>

{#if shown}
	<!-- One photo, fitted, with what it is and what can be done with it (mockup B). -->
	<section class="viewer" aria-label="Photo">
		<div class="big">
			<img src={shown.src} alt="Photo from {photoDate(shown, now)}" />
		</div>
		<aside>
			<div class="meta">
				<b>{photoDate(shown, now)}</b>
				{addedLine(shown, data.owners, now)}
			</div>
			<div class="spacer"></div>
			<div class="row">
				<button class="pill quiet" disabled={at <= 0} onclick={() => (open = photos[at - 1]!.id)}>‹ Previous</button>
				<button class="pill quiet" disabled={at >= photos.length - 1} onclick={() => (open = photos[at + 1]!.id)}
					>Next ›</button
				>
			</div>
			<button class="pill quiet" onclick={() => slideshow(shown.id)}>
				<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
				Slideshow from here
			</button>
			<button class="pill quiet" onclick={() => pinnedPhoto.pin(shown.src, `Photo from ${photoDate(shown, now)}`)}
				>Full screen</button
			>
			<button class="pill quiet" onclick={() => remove(shown.id)}>Delete</button>
			<button class="pill" onclick={() => (open = null)}>Close</button>
		</aside>
	</section>
{:else}
	<section class="gallery" aria-labelledby="photos-title">
		<div class="head">
			<div>
				<h2 id="photos-title">Photos</h2>
				{#if photos.length > 0}
					<p class="sub">
						{photos.length}
						{photos.length === 1 ? 'photo' : 'photos'} · newest first · add more from the FamilyHub app
					</p>
				{/if}
			</div>
			{#if photos.length > 0}
				<button class="pill" onclick={() => slideshow()}>
					<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
					Slideshow
				</button>
			{/if}
		</div>

		{#if photos.length === 0}
			<!-- No photos yet: how to add them, from the family app (mockup E). -->
			<div class="empty">
				<div class="phone" aria-hidden="true">
					<img src="/sample-photos/02.jpg" alt="" />
					<img src="/sample-photos/04.jpg" alt="" />
					<div class="share"><i>FH</i>FamilyHub</div>
				</div>
				<div class="words">
					<h3>No photos yet</h3>
					<p>Photos come from the FamilyHub app on your phone.</p>
					<ol>
						<li>Open a photo in Google Photos or the Gallery</li>
						<li>Tap Share, then FamilyHub</li>
						<li>It's here in a few seconds</li>
					</ol>
					<p>Or tap Add photos in the app.</p>
				</div>
			</div>
		{:else}
			<ul class="grid">
				{#each photos as photo (photo.id)}
					<li>
						<button onclick={() => (open = photo.id)} aria-label="Photo from {photoDate(photo, now)}">
							<img src={photo.src} alt="" loading="lazy" decoding="async" />
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if undoing}
	<div class="toast" role="status">
		Photo deleted
		<button onclick={undo}>Undo</button>
	</div>
{/if}

<style>
	section {
		flex: 1;
		min-width: 0;
		border-radius: 28px;
		background: var(--card);
		padding: 28px 32px;
		box-sizing: border-box;
	}
	h2 {
		margin: 0;
		font-size: 40px;
	}
	.pill {
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		border: none;
		background: var(--ink);
		color: var(--on-ink);
		font: inherit;
		font-size: 28px;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 14px;
		white-space: nowrap;
	}
	.pill svg {
		fill: currentColor;
	}
	.pill.quiet {
		background: var(--soft);
		color: var(--ink);
	}
	.pill:disabled {
		opacity: 0.4;
	}

	.gallery {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
	}
	.sub {
		margin: 4px 0 0;
		font-size: 24px;
		color: var(--dim);
	}
	.grid {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		grid-auto-rows: 262px;
		gap: 14px;
		overflow-y: auto;
		scrollbar-width: none;
	}
	.grid button {
		width: 100%;
		height: 100%;
		padding: 0;
		border: none;
		border-radius: 18px;
		overflow: hidden;
		background: var(--soft);
		display: block;
	}
	.grid img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.empty {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 72px;
	}
	.phone {
		width: 260px;
		height: 480px;
		border-radius: 40px;
		border: 6px solid var(--ink);
		box-sizing: border-box;
		padding: 26px 18px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		background: var(--card);
	}
	.phone img {
		height: 120px;
		border-radius: 14px;
		object-fit: cover;
	}
	.share {
		margin-top: auto;
		border-radius: 16px;
		background: var(--soft);
		padding: 14px;
		font-size: 20px;
		font-weight: 700;
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.share i {
		width: 40px;
		height: 40px;
		border-radius: 10px;
		background: #161b22;
		color: #fff;
		font-style: normal;
		font-size: 18px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.words {
		max-width: 760px;
	}
	.words h3 {
		margin: 0;
		font-size: 52px;
	}
	.words p {
		margin: 16px 0 0;
		font-size: 30px;
		color: var(--dim);
		line-height: 1.35;
	}
	.words ol {
		margin: 24px 0 0;
		padding-left: 38px;
		font-size: 30px;
		line-height: 1.6;
	}

	.viewer {
		background: none;
		padding: 0;
		display: flex;
		gap: 24px;
	}
	.big {
		flex: 1;
		min-width: 0;
		border-radius: 28px;
		overflow: hidden;
		background: var(--soft);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.big img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	aside {
		width: 460px;
		flex: none;
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		padding: 28px 32px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.meta {
		font-size: 26px;
		color: var(--dim);
		line-height: 1.4;
	}
	.meta b {
		display: block;
		color: var(--ink);
		font-size: 32px;
	}
	.spacer {
		flex: 1;
	}
	.row {
		display: flex;
		gap: 14px;
	}
	.row .pill {
		flex: 1;
	}
	aside .pill {
		padding: 0 24px;
		font-size: 26px;
	}

	.toast {
		position: fixed;
		left: 50%;
		translate: -50% 0;
		top: 820px;
		z-index: 5;
		height: 80px;
		padding: 0 12px 0 32px;
		border-radius: 24px;
		background: var(--ink);
		color: var(--on-ink);
		display: flex;
		align-items: center;
		gap: 32px;
		font-size: 28px;
		font-weight: 600;
		box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25);
	}
	.toast button {
		height: 60px;
		padding: 0 28px;
		border-radius: 18px;
		border: none;
		background: var(--on-ink);
		color: var(--ink);
		font: inherit;
		font-size: 26px;
		font-weight: 700;
	}
</style>
