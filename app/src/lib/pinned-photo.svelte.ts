// The photo pinned full screen on the wall (AB#166). One for the whole screen: the layout draws it over any view, and
// while it's up the idle return and the Alexa switch to Shopping leave the screen alone. Not kept across a restart.

let shown: { src: string; alt: string } | null = $state(null);

export const pinnedPhoto = {
	get shown() {
		return shown;
	},
	pin(src: string, alt: string) {
		shown = { src, alt };
	},
	close() {
		shown = null;
	}
};
