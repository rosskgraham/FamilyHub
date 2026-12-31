<!-- Where the car is (AB#222): a map with a pin when it's away, a house at home, and the words under it. Boards B and B2
of design/mockups/energy/car-page.html. -->
<script lang="ts">
	import { placeText, type CarMapState, type CarPlace } from '#lib/car-place.ts';

	let { place }: { place: CarPlace } = $props();

	const words = $derived(placeText(place));
	// The map whose images wouldn't load. The Hub gives the map a new key when it's worth asking again.
	let broken: string | null = $state(null);
	const map = $derived(
		place.kind === 'away' && place.map && (place.map.kind === 'drawn' || place.map.key !== broken) ? place.map : null
	);

	// The map whose images the Hub has. They're only asked for then: asking sooner would take up the browser's
	// connections to the Hub while it waits for OpenStreetMap, and hold up the next page (AB#225).
	let ready: string | null = $state(null);
	const key = $derived(map?.kind === 'images' ? map.key : null);
	$effect(() => {
		const asked = key;
		if (asked === null) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let left = false;
		const ask = async () => {
			let state: CarMapState = 'waiting';
			try {
				const response = await fetch(`/api/car/map?key=${encodeURIComponent(asked)}`);
				if (response.ok) state = ((await response.json()) as { state: CarMapState }).state;
			} catch {
				// The Hub's restarting, so ask again.
			}
			if (left) return;
			if (state === 'ready') ready = asked;
			else if (state === 'failed') broken = asked;
			else timer = setTimeout(ask, 1000);
		};
		void ask();
		return () => {
			left = true;
			clearTimeout(timer);
		};
	});
</script>

<section class="place">
	{#if map}
		<div class="map" class:drawn={map.kind === 'drawn'} aria-hidden="true">
			{#if map.kind === 'drawn'}
				<!-- A made-up place, for sample data. -->
				<svg class="image" width="560" height="456" viewBox="0 0 560 456">
					<rect width="560" height="456" fill="#EEF1EC" />
					<path
						d="M0 300 C120 280 200 330 320 310 C420 294 480 250 560 260 L560 300 C480 292 430 336 320 350 C200 366 120 320 0 342 Z"
						fill="#CFE1F5"
					/>
					<rect x="360" y="40" width="150" height="120" rx="14" fill="#D6EBCF" />
					<g stroke="#FFFFFF" stroke-linecap="round" fill="none">
						<path d="M0 120 L560 90" stroke-width="22" />
						<path d="M140 0 L190 456" stroke-width="18" />
						<path d="M190 210 L560 190" stroke-width="14" />
						<path d="M0 220 L190 210" stroke-width="14" />
						<path d="M300 0 L330 300" stroke-width="12" />
						<path d="M60 0 L80 300" stroke-width="10" />
					</g>
					<g fill="#E2E6EC">
						<rect x="210" y="128" width="70" height="56" rx="6" />
						<rect x="350" y="200" width="90" height="60" rx="6" />
						<rect x="20" y="140" width="40" height="60" rx="6" />
						<rect x="210" y="20" width="70" height="60" rx="6" />
					</g>
				</svg>
			{:else if map.key === ready}
				{#each map.images as { src, left, top } (src)}
					<img
						class="image"
						{src}
						alt=""
						width="256"
						height="256"
						style:left="{left}px"
						style:top="{top}px"
						onerror={() => (broken = map.kind === 'images' ? map.key : null)}
					/>
				{/each}
			{/if}
			<svg class="pin" width="60" height="76" viewBox="-30 -68 60 76">
				<path d="M0 0 C-30 -34 -30 -64 0 -64 C30 -64 30 -34 0 0 Z" fill="#2456C9" />
				<circle cx="0" cy="-40" r="14" fill="#FFFFFF" />
				<circle cx="0" cy="0" r="6" fill="#2456C9" opacity=".35" />
			</svg>
		</div>
		<div class="credit">© OpenStreetMap</div>
	{:else}
		<div class="art" aria-hidden="true">
			<svg
				width={place.kind === 'home' ? 150 : 130}
				height={place.kind === 'home' ? 150 : 130}
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				{#if place.kind === 'home'}
					<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><path d="M9.5 21v-7h5v7" />
				{:else}
					<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" />
				{/if}
			</svg>
		</div>
	{/if}
	<div class="where"><b>{words.bold}</b>{words.rest ? ` · ${words.rest}` : ''}</div>
</section>

<style>
	.place {
		position: relative;
		flex: none;
		height: 456px;
		border-radius: 28px;
		background: var(--card);
		overflow: hidden;
	}
	.map,
	.art {
		position: absolute;
		inset: 0 0 64px;
		overflow: hidden;
		background: var(--soft);
	}
	.art {
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--dim);
	}
	.image {
		position: absolute;
		max-width: none;
	}
	:global(.hub.evening) .image {
		filter: brightness(0.55) saturate(0.8);
	}
	/* Its point is on the car, in the middle of the map. */
	.pin {
		position: absolute;
		left: 250px;
		top: 128px;
	}
	.drawn .pin {
		left: 220px;
	}
	.credit {
		position: absolute;
		right: 10px;
		top: 8px;
		padding: 2px 6px;
		border-radius: 6px;
		background: rgb(255 255 255 / 0.8);
		color: #4a5565;
		font-size: 14px;
	}
	.where {
		position: absolute;
		inset: auto 0 0;
		box-sizing: border-box;
		height: 64px;
		padding: 0 24px;
		line-height: 64px;
		font-size: 24px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.where b {
		font-weight: 700;
	}
</style>
