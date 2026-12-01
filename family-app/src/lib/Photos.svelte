<script lang="ts">
	// The Photos tab (AB#144, design/mockups/family-app boards T to Z): for now, adding photos for the wall. A row
	// per photo shared or picked, dated by when it was taken, saying how it's going, with a line above that sums it
	// up once they've all gone. #147 would show the Hub's photos here too.
	import Banner from './Banner.svelte';
	import Me from './Me.svelte';
	import { MOST_A_SHARE, takenTitle } from './photo-files.ts';
	import type { PhotoUploads, Row } from './photos.svelte.ts';

	let {
		uploads,
		firstName,
		initial,
		onsignout,
		onsignin,
		onpick,
		unsent,
		menuOpen = $bindable(false)
	}: {
		uploads: PhotoUploads;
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

	function picked() {
		const files = [...(picker?.files ?? [])];
		// The same photos can be picked again.
		if (picker) picker.value = '';
		if (files.length) onpick(files);
	}

	const photos = (n: number) => (n === 1 ? '1 photo' : `${n} photos`);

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
		reach={uploads.reach}
		waiting={uploads.waiting}
		lastSeen=""
		upToDate=""
		things={photos}
		kept="Photos are kept until you do."
		{onsignin}
	/>
	<header>
		<div>
			<h1>Photos</h1>
			<p class="count">{uploads.counting || 'On the wall, when someone asks'}</p>
		</div>
		<Me {firstName} {initial} {onsignout} unsent={unsent ?? uploads.waiting} bind:open={menuOpen} />
	</header>

	<div class="photos">
		{#if !uploads.rows.length}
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
	</div>

	<div class="add">
		<input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={picked} />
		<button class="button primary wide" onclick={() => picker?.click()}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
			{uploads.busy ? 'Add more photos' : 'Add photos'}
		</button>
	</div>
</div>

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
