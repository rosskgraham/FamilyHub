<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import {
		anyKnown,
		carStateLine,
		chargingText,
		climateTile,
		leaseText,
		mileageText,
		statusText,
		updatedText,
		whenText
	} from '#lib/car.ts';
	import { clock } from '#lib/clock.svelte.ts';
	import CarDrawing from '#lib/components/CarDrawing.svelte';
	import CarPlaceCard from '#lib/components/CarPlaceCard.svelte';
	import { createPreheat } from '#lib/preheat.svelte.ts';
	import { clockFormat } from '#lib/show-time.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const car = $derived(data.car);
	// A picture that won't load is as good as none.
	let broken: string | null = $state(null);

	const preheat = createPreheat({ now: () => clock.now, sample: () => car.kind === 'car' && car.sample });
	// While the Hub waits for the car to report a command, the page asks the Hub's server more often than every minute,
	// so the car's answer shows soon after it comes. Only the Hub's server asks Škoda.
	const waiting = $derived(car.kind === 'car' && !car.sample && car.climateAsk?.kind === 'asking');
	$effect(() => {
		if (!waiting) return;
		const timer = setInterval(() => void invalidateAll(), 10_000);
		return () => clearInterval(timer);
	});

	const updated = (part: { at: string | null }) =>
		anyKnown(part) ? updatedText(part.at, clock.now, clockFormat()) : null;
</script>

<!-- The Car page (AB#219): the car's range, battery, charging, climate and mileage, where it is (AB#222), and what's
locked or open, from Škoda's last reading. Its only command is pre-heating, on the Climate tile (AB#220). -->
{#if car.kind === 'not-set-up'}
	<section class="card not-set-up">
		<div class="drawing"><CarDrawing /></div>
		<h2>The car isn’t set up</h2>
		<p>The Hub needs a key from the MyŠkoda app · ask Ross</p>
	</section>
{:else}
	{@const { charging, climate, mileage, status } = car.reading}
	{@const tile = chargingText(charging, car.slots, clock.now, clockFormat())}
	{@const shown = preheat.view(climate, car.climateAsk)}
	{@const inside = climateTile(shown.climate, charging, shown.ask, clock.now, clockFormat())}
	{@const { lock, chips, line } = statusText(status)}
	{@const lease = car.lease && mileage.miles !== null ? leaseText(car.lease, mileage.miles) : null}
	<div class="left">
		<section class="card hero">
			<div class="picture">
				{#if car.picture && car.picture !== broken}
					<img src={car.picture} alt="The car" onerror={() => (broken = car.picture)} />
				{:else}
					<CarDrawing />
				{/if}
			</div>
			<div class="head">
				<h2>{car.reading.name ?? 'The car'}</h2>
				{#if car.silentSince}
					<span class="problem">Škoda not answering since {whenText(car.silentSince, clock.now, clockFormat())}</span>
				{/if}
			</div>
			<div class="state">{carStateLine(charging, car.atHome, clock.now, clockFormat())}</div>
			<div class="range">
				{#if charging.miles !== null}
					<span class="big tabular">{charging.miles}</span><span class="unit">miles</span>
				{:else}
					<span class="none">Range not known</span>
				{/if}
			</div>
			<div class="battery">
				<div class="bar">
					<div class="track"><div class="fill" style:width="{charging.percent ?? 0}%"></div></div>
					{#if charging.limit !== null}<div class="limit" style:left="{charging.limit}%"></div>{/if}
				</div>
				<div class="label tabular">
					<span>Battery {charging.percent === null ? 'not known' : `${Math.round(charging.percent)}%`}</span>
					<span class="dim"
						>{charging.limit === null ? 'limit not known' : `charges to ${Math.round(charging.limit)}%`}</span
					>
				</div>
			</div>
		</section>

		<div class="tiles">
			<section class="card tile charging" class:cheap={tile.cheap}>
				<div class="eyebrow">Charging</div>
				<div class="value tabular">{tile.value}</div>
				{#each tile.lines as line (line)}<div class="line tabular">{line}</div>{/each}
				<div class="foot">{tile.foot}</div>
			</section>
			<section class="card tile climate" class:warm={inside.warm}>
				<div class="eyebrow">Climate</div>
				<div class="value">{inside.value}</div>
				{#each inside.lines as line (line)}<div class="line tabular">{line}</div>{/each}
				{#if inside.button?.command === 'start'}
					<button
						class="preheat"
						class:holding={preheat.holding}
						onpointerdown={() => preheat.press('start', shown.climate)}
						onpointerup={preheat.letGo}
						onpointerleave={preheat.letGo}
						onpointercancel={preheat.letGo}
						oncontextmenu={(e) => e.preventDefault()}
					>
						<span class="fill" aria-hidden="true"></span><b>{inside.button.label}</b>
					</button>
				{:else if inside.button}
					<button class="preheat" onclick={() => preheat.tap('stop', shown.climate)}
						><b>{inside.button.label}</b></button
					>
				{:else if inside.updated && updated(climate)}
					<div class="foot tabular">{updated(climate)}</div>
				{/if}
			</section>
			<section class="card tile mileage" class:over={lease?.over}>
				<div class="eyebrow">Mileage</div>
				<div class="value tabular">{mileageText(mileage)}</div>
				{#if lease}
					<div class="allowance">
						<div class="used">
							<div class="used-fill" style:width="{lease.barPercent}%"></div>
							<div class="mark" style:left="{lease.pacePercent}%"></div>
						</div>
					</div>
					<div class="pace-line tabular">{lease.pace}</div>
					{#each lease.heading as line (line)}<div class="line tabular">{line}</div>{/each}
				{:else if mileage.miles !== null}<div class="line">on the clock</div>{/if}
				{#if updated(mileage)}<div class="foot tabular">{updated(mileage)}</div>{/if}
			</section>
		</div>
	</div>

	<div class="right">
		{#if data.place}<CarPlaceCard place={data.place} />{/if}
		<section class="card status">
			<div class="lock" class:locked={status.locked} class:warn={lock.warn}>
				{#if status.locked !== null}
					<svg
						width="44"
						height="44"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<rect width="18" height="11" x="3" y="11" rx="2" /><path
							d={status.locked ? 'M7 11V7a5 5 0 0 1 10 0v4' : 'M7 11V7a5 5 0 0 1 9.9-1'}
						/>
					</svg>
				{/if}
				<span>{lock.text}</span>
			</div>
			{#if line}<div class="all">{line}</div>{/if}
			{#if chips.length > 0}
				<div class="chips">
					{#each chips as chip (chip.text)}<span class="chip" class:warn={chip.warn}>{chip.text}</span>{/each}
				</div>
			{/if}
			{#if updated(status)}<div class="foot tabular">{updated(status)}</div>{/if}
		</section>
	</div>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 40px;
		font-weight: 700;
	}
	.card {
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		padding: 24px 28px;
	}
	.dim {
		color: var(--dim);
	}
	.left {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	/* The car: picture, name, range and battery. */
	.hero {
		position: relative;
		flex: none;
		height: 376px;
	}
	.picture {
		position: absolute;
		right: 24px;
		top: 40px;
		width: 780px;
		height: 300px;
	}
	.picture img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 54%;
	}
	.hero .head {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
		height: 48px;
	}
	.hero h2 {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.problem {
		flex: none;
		padding: 6px 18px;
		border-radius: 20px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 24px;
		font-weight: 600;
	}
	.state {
		position: relative;
		margin-top: 4px;
		font-size: 24px;
		font-weight: 600;
		color: var(--dim);
	}
	.range {
		position: absolute;
		left: 28px;
		top: 132px;
		height: 112px;
		display: flex;
		align-items: baseline;
		gap: 14px;
	}
	.range .big {
		font-size: 112px;
		font-weight: 600;
		line-height: 1;
	}
	.range .unit {
		font-size: 36px;
		font-weight: 600;
		color: var(--dim);
	}
	.range .none {
		align-self: center;
		font-size: 48px;
		font-weight: 600;
	}
	.battery {
		position: absolute;
		left: 28px;
		top: 270px;
		width: 420px;
	}
	.bar {
		position: relative;
		height: 28px;
	}
	.track {
		height: 100%;
		border-radius: 14px;
		background: var(--soft);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		border-radius: 14px;
		background: var(--car);
	}
	/* Where charging stops. */
	.limit {
		position: absolute;
		top: -6px;
		bottom: -6px;
		width: 4px;
		margin-left: -2px;
		border-radius: 2px;
		background: var(--ink);
	}
	.label {
		display: flex;
		justify-content: space-between;
		margin-top: 10px;
		font-size: 24px;
		font-weight: 600;
	}

	/* Three tiles under the car. */
	.tiles {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 24px;
	}
	.tile {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.eyebrow {
		font-size: 22px;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--dim);
	}
	.value {
		margin-top: 4px;
		font-size: 44px;
		font-weight: 600;
		line-height: 1.1;
	}
	.line {
		font-size: 24px;
		font-weight: 600;
		color: var(--dim);
	}
	.foot {
		margin-top: auto;
		font-size: 22px;
		font-weight: 600;
		color: var(--dim);
	}
	/* The Mileage tile's bar (AB#223): miles so far out of the lease's allowance, with a mark at today's even pace. */
	.allowance {
		margin-top: 10px;
	}
	.used {
		height: 24px;
		border-radius: 12px;
		background: var(--soft);
		position: relative;
	}
	.used-fill {
		position: absolute;
		inset: 0 auto 0 0;
		background: var(--car);
		border-radius: 12px;
	}
	.mark {
		position: absolute;
		top: -6px;
		bottom: -6px;
		width: 4px;
		margin-left: -2px;
		border-radius: 2px;
		background: var(--ink);
	}
	.pace-line {
		font-size: 26px;
		font-weight: 700;
		color: var(--green-solid);
	}
	.mileage.over .used-fill {
		background: var(--warn-fg);
	}
	.mileage.over .pace-line {
		align-self: flex-start;
		background: var(--warn-bg);
		color: var(--warn-fg);
		padding: 4px 14px;
		border-radius: 14px;
	}
	.tile.cheap {
		background: var(--off-peak-bg);
	}
	.tile.cheap,
	.tile.cheap .eyebrow,
	.tile.cheap .line,
	.tile.cheap .foot {
		color: var(--cheap-fg);
	}

	/* Pre-heating (AB#220): the button fills as it's held, as "Hold to change" does in Settings. */
	.preheat {
		position: relative;
		overflow: hidden;
		flex: none;
		margin-top: auto;
		height: 88px;
		border: none;
		border-radius: 24px;
		background: var(--soft);
		color: var(--ink);
		font: inherit;
		font-size: 26px;
		touch-action: none;
		user-select: none;
	}
	.preheat .fill {
		position: absolute;
		inset: 0;
		width: 0;
		background: var(--line);
	}
	.preheat.holding .fill {
		width: 100%;
		transition: width 1s linear;
	}
	.preheat b {
		position: relative;
		font-weight: 700;
	}
	.tile.warm {
		background: var(--warn-bg);
	}
	.tile.warm,
	.tile.warm .eyebrow,
	.tile.warm .line {
		color: var(--warn-fg);
	}
	.tile.warm .preheat {
		background: var(--card);
	}

	/* Where it is, and whether it's locked, with anything open, on or not known. */
	.right {
		width: 560px;
		flex: none;
		margin-left: 24px;
		display: flex;
		flex-direction: column;
		gap: 24px;
	}
	.status {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.lock {
		align-self: flex-start;
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: 44px;
		font-weight: 600;
	}
	.lock.locked svg {
		color: var(--green-solid);
	}
	.lock.warn {
		margin: -8px -20px;
		padding: 8px 20px;
		border-radius: 20px;
	}
	.warn {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}
	.all {
		margin-top: 14px;
		font-size: 26px;
		font-weight: 600;
		color: var(--dim);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 18px;
	}
	.chip {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		border-radius: 16px;
		background: var(--soft);
		font-size: 22px;
		font-weight: 600;
	}
	.chip.warn {
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-weight: 700;
	}

	.not-set-up {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}
	.not-set-up .drawing {
		width: 620px;
		height: 240px;
	}
	.not-set-up p {
		margin: 0;
		font-size: 28px;
		font-weight: 600;
		color: var(--dim);
	}
</style>
