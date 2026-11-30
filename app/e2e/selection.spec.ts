import { expect, test, type Locator, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// Nothing on the Hub can be selected, and no long press or right-click shows Chromium's menu (AB#74). Chromium's own
// touch long-press can't be reproduced here, so these check what stops it: user-select and contextmenu.

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

const userSelect = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).userSelect);

/** Holds the pointer down on a button until its Keep/Remove row shows. */
async function pressLong(page: Page, target: Locator) {
	const box = (await target.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(page.getByRole('button', { name: 'Keep' })).toBeVisible();
	await page.mouse.up();
}

test('the page’s text can’t be selected', async ({ page }) => {
	await page.goto('/');
	expect(await userSelect(page.locator('body'))).toBe('none');
	expect(await userSelect(page.locator('section.todos h2, section.todos h3').first())).toBe('none');
});

test('the text in the Shopping list’s Keep/Remove row can’t be selected', async ({ page }) => {
	// Nothing is sent: Keep is the only thing pressed after the long press.
	await page.route('/api/shopping', (route) => route.fulfill({ json: { ok: true } }));
	await page.goto('/shopping');
	await pressLong(page, page.locator('section.shopping button.tick').first());
	const text = page.locator('section.shopping li:has(button.danger) .text');
	await expect(text).toBeVisible();
	expect(await userSelect(text)).toBe('none');
	await page.getByRole('button', { name: 'Keep' }).click();
});

test('the text in a To-do’s long press can’t be selected', async ({ page }) => {
	await page.route('/api/todos', (route) => route.fulfill({ json: { ok: true } }));
	await page.goto('/todos');
	await pressLong(page, page.getByRole('button', { name: 'Tick off Clean the oven' }));
	const text = page.getByRole('dialog', { name: 'Clean the oven' }).getByRole('heading');
	await expect(text).toBeVisible();
	expect(await userSelect(text)).toBe('none');
	await page.getByRole('button', { name: 'Keep' }).click();
});

test('a text field’s text can still be selected', async ({ page }) => {
	await page.goto('/shopping');
	await page.getByRole('button', { name: 'Add item' }).click();
	expect(await userSelect(page.getByRole('textbox', { name: 'New item' }))).toBe('text');
});

test('a contextmenu event anywhere on the page is prevented', async ({ page }) => {
	await page.goto('/');
	// Polled, as the page listens only once it has started.
	await expect
		.poll(() =>
			page.evaluate(() =>
				['body', 'section.todos', 'section.todos button'].map((selector) => {
					const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
					document.querySelector(selector)!.dispatchEvent(event);
					return event.defaultPrevented;
				})
			)
		)
		.toEqual([true, true, true]);
});
