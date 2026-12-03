<script lang="ts">
	// The Photos tab (AB#144, design/mockups/family-app boards T to Z): adding photos for the wall. A row per photo
	// shared or picked, dated by when it was taken, saying how it's going, with a line above that sums it up once
	// they've all gone. Under them, the Hub's photos (AB#147, boards AA to AF): three across, newest taken first, each
	// loaded only as it scrolls into view; a tap opens one (PhotoViewer.svelte) with Delete, and Undo shows for 8
	// seconds after.
	import { SvelteSet } from 'svelte/reactivity';
	import Banner from './Banner.svelte';
	import { photoDate, type HubPhotos } from './hub-photos.svelte.ts';
	import Me from './Me.svelte';
	import { MOST_A_SHARE, takenTitle } from './photo-files.ts';
	import PhotoViewer from './PhotoViewer.svelte';
	import type { PhotoUploads, Row } from './photos.svelte.ts';
	import type { Reach } from './synced.svelte.ts';

	let {
		uploads,
		hub = null,
		open = null,
		onopen = () => {},
		onclose = () => {},
		firstName,
		initial,
		onsignout,
		onsignin,
		onpick,
		unsent,
		menuOpen = $bindable(false)
	}: {
		uploads: PhotoUploads;
		/** The Hub's photos. */
		hub?: HubPhotos | null;
		/** The id of the photo open, if one is. */
		open?: string | null;
		/** Opens a photo, or moves to another while one's open. */
		onopen?: (id: string, moving: boolean) => void;
		onclose?: () => void;
		firstName: string;
		initial: string;
		onsignout: () => void;
		onsignin: () => void;
		/** Photos picked with Add photos. */
		onpick: (files: File[]) => void;
		/** How many changes and photos haven't sent, for the circle's menu. */
		unsent?: number;
		menuOpen?: boolean;
	} = $props();

	let picker: HTMLInputElement | undefined = $state();
	let scroller: HTMLElement | undefined = $state();

	function picked() {
		const files = [...(picker?.files ?? [])];
		// The same photos can be picked again.
		if (picker) picker.value = '';
		if (files.length) onpick(files);
	}

	const photos = (n: number) => (n === 1 ? '1 photo' : `${n} photos`);

	const shown = $derived(hub?.shown ?? []);
	const onHub = $derived(hub?.loaded ? (shown.length ? `${shown.length} on the Hub` : 'None on the Hub yet') : '');
	const at = $derived(open ? shown.findIndex((photo) => photo.id === open) : -1);

	// The banner speaks for both: photos on their way, and deletes or restores waiting.
	const reach: Reach = $derived(
		[uploads.reach, hub?.reach].includes('signed-out')
			? 'signed-out'
			: [uploads.reach, hub?.reach].includes('offline')
				? 'offline'
				: 'ok'
	);
	const changesWaiting = $derived(hub?.waiting ?? 0);
	function things(n: number): string {
		if (!changesWaiting) return photos(n);
		if (uploads.waiting) return n === 1 ? '1 change' : `${n} changes`;
		const deletes = hub?.pending().every((op) => op.type === 'delete');
		return deletes ? (n === 1 ? '1 delete' : `${n} deletes`) : n === 1 ? '1 change' : `${n} changes`;
	}

	// Each tile loads only once it's in view, or nearly (Ross, 2 December 2026): each is the 1920 px copy.
	const seen = new SvelteSet<string>();
	function whenSeen(id: string) {
		return (tile: HTMLElement) => {
			if (seen.has(id)) return;
			const observer = new IntersectionObserver(
				(entries) => {
					if (!entries.some((entry) => entry.isIntersecting)) return;
					seen.add(id);
					observer.disconnect();
				},
				{ root: scroller, rootMargin: '100px 0px' }
			);
			observer.observe(tile);
			return () => observer.disconnect();
		};
	}

	function remove() {
		const photo = shown[at];
		if (!photo) return;
		onclose();
		hub?.delete(photo.id);
	}

	/** What a row says, and whether it's good news, bad news or neither. */
	function line(row: Row): { text: string; tone: '' | 'okay' | 'bad' } {
		switch (row.state) {
			case 'added':
				return { text: 'Added', tone: 'okay' };
			case 'sending':
				return { text: 'Sending', tone: '' };
			case 'waiting':
				return { text: 'Waiting', tone: '' };
			case 'already':
				return { text: 'Already on the Hub', tone: '' };
			case 'back':
				return { text: 'Back on the Hub: it had been deleted', tone: '' };
			case 'heic':
				return { text: "Can't be added: HEIC", tone: 'bad' };
			case 'other':
				return { text: row.label ? `Can't be added: ${row.label}` : "Can't be added", tone: 'bad' };
			case 'full':
				return { text: 'Not added: the Hub is full', tone: 'bad' };
			case 'failed':
				return { text: `Not added. ${row.reason}`, tone: 'bad' };
		}
	}
</script>

<div class="screen">
	<Banner
		{reach}
		waiting={uploads.waiting + changesWaiting}
		lastSeen=""
		upToDate=""
		{things}
		kept="Photos are kept until you do."
		{onsignin}
	/>
	<header>
		<div>
			<h1>Photos</h1>
			<p class="count">{uploads.counting || onHub || 'On the wall, when someone asks'}</p>
		</div>
		<Me {firstName} {initial} {onsignout} unsent={unsent ?? uploads.waiting + changesWaiting} bind:open={menuOpen} />
	</header>

	<div class="photos" bind:this={scroller}>
		{#if !uploads.rows.length && !shown.length}
			<p class="lead">Add photos here, or share them to <b>FamilyHub</b> from your photo app.</p>
			<p class="lead">
				They're sent smaller, and <b>without where they were taken</b>. JPEG, PNG or WebP, up to {MOST_A_SHARE} at a time.
			</p>
		{/if}

		{#each uploads.summaries as summary (summary.title)}
			<div class="summary {summary.tone}" role="status">
				<b>{summary.title}</b>
				{#each summary.lines as text (text)}<span>{text}</span>{/each}
				{#if summary.heicSteps}
					<!-- How to switch it off, as Ross chose for Feature #16. The steps are Samsung's. -->
					<span>To take photos FamilyHub can add, on a Samsung:</span>
					<ol>
						<li>Open Camera, then Settings (the cog)</li>
						<li>Advanced picture options, then Picture formats</li>
						<li>Turn off <b>High efficiency pictures</b></li>
					</ol>
					<span class="other">On another phone, look in the camera's settings for High efficiency or HEIF.</span>
				{/if}
			</div>
		{/each}
		{#if uploads.onlyTypes && !uploads.busy}
			<p class="only">Only JPEG, PNG and WebP photos can be added.</p>
		{/if}

		{#if uploads.rows.length}
			<ul class="rows" aria-label="Photos">
				{#each uploads.rows as row (row.key)}
					{@const said = line(row)}
					<li>
						{#if row.thumb}
							<img class="thumb" src={row.thumb} alt="" />
						{:else}
							<span class="thumb blank" aria-hidden="true">{row.label}</span>
						{/if}
						<span class="words">
							<b>{takenTitle(row.takenAt) || 'Photo'}</b>
							{#if row.state === 'waiting' && uploads.reach !== 'ok'}
								<span class="waiting">◷ waiting</span>
							{:else}
								<span class={said.tone}>{said.text}</span>
							{/if}
							{#if row.state === 'sending'}
								<span class="meter" role="progressbar" aria-valuenow={Math.round(row.progress * 100)}>
									<i style:width="{Math.round(row.progress * 100)}%"></i>
								</span>
							{/if}
						</span>
						{#if row.state === 'added'}
							<span class="tick" aria-hidden="true">✓</span>
						{:else if row.state === 'already'}
							<span class="state" aria-hidden="true">=</span>
						{:else if row.state === 'back'}
							<span class="state" aria-hidden="true">↺</span>
						{:else if row.state === 'waiting' && uploads.reach === 'ok'}
							<span class="state" aria-hidden="true">◷</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if shown.length}
			{#if uploads.rows.length}
				<p class="divider">On the Hub · {shown.length}</p>
			{/if}
			<ul class="grid" aria-label="On the Hub">
				{#each shown as photo (photo.id)}
					<li {@attach whenSeen(photo.id)}>
						<button aria-label="Photo from {photoDate(photo, new Date())}" onclick={() => onopen(photo.id, false)}>
							{#if seen.has(photo.id)}
								<img src={photo.url} alt="" />
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if hub?.undoing}
		<div class="toast" role="status">
			<span>{reach === 'ok' ? 'Photo deleted, from the wall too' : 'Photo deleted'}</span>
			<button onclick={() => hub?.undo()}>Undo</button>
		</div>
	{/if}

	<div class="add">
		<input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={picked} />
		<button class="button primary wide" onclick={() => picker?.click()}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
			{uploads.busy ? 'Add more photos' : 'Add photos'}
		</button>
	</div>
</div>

{#if hub && at >= 0}
	<PhotoViewer
		photo={shown[at]!}
		{at}
		total={shown.length}
		memberId={hub.memberId}
		now={new Date()}
		onmove={(by) => onopen(shown[at + by]!.id, true)}
		ondelete={remove}
		{onclose}
	/>
{/if}

<style>
	/* Above the tabs (Tabs.svelte), as the lists are. */
	.screen {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		--ok: #1f7a3a;
		--ok-bg: #ddf3e3;
		--info-bg: #e3ecfb;
		--info-fg: #1d3f86;
	}

	@media (prefers-color-scheme: dark) {
		.screen {
			--ok: #7fd69a;
			--ok-bg: #173523;
			--info-bg: #1b2740;
			--info-fg: #b9cdf5;
		}
	}

	header {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 18px 20px 10px;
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

	.photos {
		flex: 1;
		overflow-y: auto;
		padding: 0 16px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.lead {
		margin: 2px 4px 0;
		font-size: 16px;
		line-height: 1.45;
		color: var(--dim);
	}

	.lead b {
		color: var(--ink);
	}

	.summary {
		padding: 12px 14px;
		border-radius: 14px;
		font-size: 15px;
		line-height: 1.4;
		display: flex;
		flex-direction: column;
	}

	.summary > b {
		font-size: 16px;
	}

	.summary.ok {
		background: var(--ok-bg);
		color: var(--ok);
	}

	.summary.info {
		background: var(--info-bg);
		color: var(--info-fg);
	}

	.summary.warn {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}

	.summary ol {
		margin: 6px 0 0;
		padding-left: 20px;
	}

	.summary li {
		margin: 2px 0;
	}

	.summary .other {
		margin-top: 6px;
	}

	.only {
		margin: 0 4px;
		font-size: 15px;
		font-weight: 600;
		color: var(--danger);
	}

	ul.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.rows > li {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
	}

	.thumb {
		flex: none;
		width: 56px;
		height: 56px;
		border-radius: 10px;
		object-fit: cover;
	}

	.thumb.blank {
		background: var(--soft);
		display: grid;
		place-items: center;
		font-size: 12px;
		font-weight: 700;
		color: var(--dim);
	}

	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.words b {
		font-size: 17px;
	}

	.words span {
		font-size: 14px;
		color: var(--dim);
	}

	.words span.okay {
		color: var(--ok);
		font-weight: 600;
	}

	.words span.bad {
		color: var(--danger);
		font-weight: 600;
	}

	.words span.waiting {
		font-size: 13px;
		font-weight: 600;
	}

	.meter {
		display: block;
		height: 6px;
		margin-top: 3px;
		border-radius: 3px;
		background: var(--line);
		overflow: hidden;
	}

	.meter i {
		display: block;
		height: 100%;
		background: var(--ink);
	}

	.tick {
		flex: none;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--ok);
		color: var(--card);
		display: grid;
		place-items: center;
		font-weight: 700;
	}

	.state {
		flex: none;
		font-size: 13px;
		font-weight: 700;
		color: var(--dim);
	}

	.divider {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 6px 4px 2px;
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--dim);
	}

	.divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--line);
	}

	/* Three across, edge to edge, square crops (board AA). */
	ul.grid {
		list-style: none;
		margin: 0 -16px;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 3px;
	}

	.grid li {
		aspect-ratio: 1;
		background: var(--soft);
	}

	.grid button {
		display: block;
		width: 100%;
		height: 100%;
		padding: 0;
		border: none;
		background: none;
	}

	.grid img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.toast {
		flex: none;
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
		justify-content: center;
		padding: 12px 16px 14px;
		border-top: 1px solid var(--line);
	}

	.add .button {
		max-width: none;
	}

	.add svg {
		width: 22px;
		height: 22px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
