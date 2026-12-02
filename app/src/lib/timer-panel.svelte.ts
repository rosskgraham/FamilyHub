// Whether the Timers panel is open. One for the whole screen: the layout draws it over any view, as it does the
// Heating panel.

let open = $state(false);

export const timerPanel = {
	get open(): boolean {
		return open;
	},
	show() {
		open = true;
	},
	close() {
		open = false;
	}
};
