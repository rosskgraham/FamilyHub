// Dragging a Shopping list item by its handle needs a hold first (AB#140), against a pretend backend (backend.ts).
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
	backend.shoppingItems = [item('a', 'Apples', 1), item('b', 'Bread', 2), item('c', 'Cheese', 3)];
	backend.shops = [{ id: 'shop', name: 'Aldi', order: ['apples', 'bread', 'cheese'], seq: 1 }];
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Shopping', exact: true }).click();
	await page.getByRole('button', { name: /Newest first/ }).click();
	await page.getByRole('menuitemradio', { name: 'Aldi' }).click();
	await expect(page.getByRole('checkbox')).toHaveCount(3);
});

const names = (page: Page) =>
	page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')));
const handle = (page: Page, text: string) => page.getByRole('button', { name: `Move ${text}` });

/** Puts a finger on a handle and moves it down by dy in steps, holding for hold milliseconds first. */
async function dragDown(page: Page, text: string, dy: number, hold: number) {
	const box = (await handle(page, text).boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.waitForTimeout(hold);
	for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + (dy * i) / 10);
	await page.mouse.up();
}

test('the handle lets the page scroll, like the row', async ({ page }) => {
	await expect(handle(page, 'Apples')).toHaveCSS('touch-action', 'pan-y');
});

test('a quick press and move on the handle moves nothing', async ({ page }) => {
	await dragDown(page, 'Apples', 130, 0);
	expect(await names(page)).toEqual(['Apples', 'Bread', 'Cheese']);
	expect(backend.shoppingSent).toEqual([]);
});

test('holding the handle, then dragging, moves the item and teaches the Shop', async ({ page }) => {
	await dragDown(page, 'Apples', 130, 500);
	await expect.poll(() => names(page)).toEqual(['Bread', 'Cheese', 'Apples']);
	await expect.poll(() => backend.shoppingSent.flat().filter((op) => op.type === 'place')).toHaveLength(1);
});

test('the item lifts only once the hold is over', async ({ page }) => {
	const row = page.locator('li', { has: handle(page, 'Apples') });
	const box = (await handle(page, 'Apples').boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(150);
	await expect(row).not.toHaveAttribute('data-dragging', /.*/);
	await expect(row).toHaveAttribute('data-dragging', '');
	await page.mouse.up();
});

test('a lifted item dragged mostly sideways is not swiped, and the drag still ends', async ({ page }) => {
	const row = page.locator('li', { has: handle(page, 'Apples') });
	const box = (await handle(page, 'Apples').boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.waitForTimeout(500);
	await expect(row).toHaveAttribute('data-dragging', '');
	for (let i = 1; i <= 10; i++) await page.mouse.move(x - i * 12, y + i);
	await expect(row).not.toHaveAttribute('data-swiping', /.*/);
	await page.mouse.up();
	await expect(row).not.toHaveAttribute('data-dragging', /.*/);
	expect(await names(page)).toEqual(['Apples', 'Bread', 'Cheese']);
	expect(backend.shoppingSent).toEqual([]);
});
