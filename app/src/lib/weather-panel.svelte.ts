// Whether the Weather panel is open. One for the whole screen: the layout draws it over any view, as it does the
// Heating panel.

let open = $state(false);

export const weatherPanel = {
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
