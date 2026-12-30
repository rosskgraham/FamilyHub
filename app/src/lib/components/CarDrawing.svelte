<!-- A plain car from the side, for when there's no picture of the real one (AB#219). -->
<svg viewBox="0 0 780 300" role="img" aria-label="The car">
	<path
		class="body"
		d="M70 210 C70 190 90 172 130 166 L250 150 C300 112 360 92 440 90 L560 92 C620 96 660 120 700 150 C730 158 740 176 738 200 L736 222 L70 222 Z"
	/>
	<path
		class="glass"
		d="M300 148 C330 118 380 104 440 104 L520 106 L520 148 Z M536 106 L570 108 C610 114 640 130 668 148 L536 148 Z"
	/>
	{#each [200, 610] as x (x)}
		<circle class="tyre" cx={x} cy="222" r="46" />
		<circle class="hub" cx={x} cy="222" r="24" />
	{/each}
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	.body {
		fill: var(--box);
	}
	.glass {
		fill: var(--line);
	}
	.tyre {
		fill: var(--hero);
	}
	.hub {
		fill: var(--hero-dim);
	}
</style>
