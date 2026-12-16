// Regulars on a phone (AB#111, screens AH and AI), against a pretend backend (backend.ts).
import { expect, test, type Page } from '@playwright/test';
import { Backend } from './backend.ts';

let backend: Backend;

const item = (id: string, text: string, order: number) => ({
	id,
	text,
	ticked_off: false,
	ticked_off_at: null,
	removed: false,
	seq: order,
	added_seq: order
});

test.beforeEach(async ({ page }) => {
	backend = new Backend();
	backend.shoppingItems = [item('a', 'Apples', 1), item('m', 'Milk', 2)];
	backend.regulars = ['Bread', 'Milk', 'Cheddar', 'Apples', 'Yoghurts', 'Butter', 'Kitchen roll'];
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Shopping', exact: true }).click();
	await expect(page.getByRole('checkbox')).toHaveCount(2);
});

const regulars = (page: Page) => page.getByRole('dialog', { name: 'Regulars' });
const listNames = (page: Page) =>
	page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')));

test('Regulars, above the add box, opens them full screen, best first, less what is on the list, none ticked', async ({
	page
}) => {
	await page.getByRole('button', { name: 'Regulars' }).click();

	const rows = regulars(page).getByRole('checkbox');
	await expect(rows).toHaveText(['Bread', 'Cheddar', 'Yoghurts', 'Butter', 'Kitchen roll']);
	for (const row of await rows.all()) await expect(row).toHaveAttribute('aria-checked', 'false');
	await expect(regulars(page).getByRole('button', { name: 'Add to Shopping' })).toBeDisabled();
});

test('ticking two and Add 2 adds both, goes back to the list, and shows them at the top', async ({ page }) => {
	await page.getByRole('button', { name: 'Regulars' }).click();
	await regulars(page).getByRole('checkbox', { name: 'Yoghurts' }).click();
	await regulars(page).getByRole('checkbox', { name: 'Bread' }).click();
	await regulars(page).getByRole('button', { name: 'Add 2 to Shopping' }).click();

	await expect(regulars(page)).toHaveCount(0);
	await expect.poll(() => listNames(page)).toEqual(['Bread', 'Yoghurts', 'Milk', 'Apples']);
	await expect
		.poll(() => backend.shoppingSent.flat().map((op) => (op.type === 'add' ? op.text : op.type)))
		.toEqual(['Yoghurts', 'Bread']);
});

test('Back adds nothing, by the arrow or the phone’s own Back, and stays in the app', async ({ page }) => {
	await page.getByRole('button', { name: 'Regulars' }).click();
	await regulars(page).getByRole('checkbox', { name: 'Bread' }).click();
	await regulars(page).getByRole('button', { name: 'Back to the list' }).click();
	await expect(regulars(page)).toHaveCount(0);

	await page.getByRole('button', { name: 'Regulars' }).click();
	await regulars(page).getByRole('checkbox', { name: 'Cheddar' }).click();
	await page.goBack();
	await expect(regulars(page)).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();

	expect(await listNames(page)).toEqual(['Milk', 'Apples']);
	expect(backend.shoppingSent).toEqual([]);
});

/** Holds a finger on a row for longer than Android's long press. */
async function longPress(page: Page, name: string) {
	const box = (await regulars(page).getByRole('checkbox', { name }).boundingBox())!;
	await page.mouse.move(box.x + 40, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(700);
	await page.mouse.up();
}

test('a long press stops suggesting one at once, with Undo, which puts it back and sends nothing', async ({ page }) => {
	await page.getByRole('button', { name: 'Regulars' }).click();
	await longPress(page, 'Kitchen roll');

	await expect(regulars(page).getByRole('checkbox', { name: 'Kitchen roll' })).toHaveCount(0);
	await expect(regulars(page).getByRole('status')).toContainText('Stopped suggesting Kitchen roll');
	await regulars(page).getByRole('button', { name: 'Undo' }).click();

	await expect(regulars(page).getByRole('checkbox', { name: 'Kitchen roll' })).toHaveAttribute('aria-checked', 'false');
	await page.waitForTimeout(5_500);
	expect(backend.shoppingSent).toEqual([]);
});

test('without Undo, dont_suggest is sent once the Undo has gone', async ({ page }) => {
	await page.getByRole('button', { name: 'Regulars' }).click();
	await longPress(page, 'Kitchen roll');
	expect(backend.shoppingSent).toEqual([]);

	await expect(regulars(page).getByRole('status')).toHaveCount(0, { timeout: 7_000 });
	await expect
		.poll(() => backend.shoppingSent.flat())
		.toEqual([expect.objectContaining({ type: 'dont_suggest', name: 'Kitchen roll' })]);
	await expect(regulars(page).getByRole('checkbox', { name: 'Kitchen roll' })).toHaveCount(0);
});
