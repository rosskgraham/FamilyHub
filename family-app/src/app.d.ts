// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface PageState {
			/** An item's text is being changed in place: Back cancels it (ItemEdit.svelte, AB#79). */
			editing?: boolean;
			/** The Shop picker is open: Back closes it (ShopPicker.svelte, AB#86). */
			picking?: boolean;
			/** Regulars are open: Back goes back to the list (Regulars.svelte, AB#111). */
			regulars?: boolean;
			/** A sheet is open over a To-do: Back closes it (Sheet.svelte, AB#120). */
			sheet?: boolean;
			/** A photo of the Hub's is open: Back goes back to the grid (PhotoViewer.svelte, AB#147). */
			photo?: string;
		}
	}
}

export {};
