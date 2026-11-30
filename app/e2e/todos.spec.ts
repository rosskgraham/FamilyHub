import { expect, test, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// The sample To-dos are shared by every test, and the screenshot tests run alongside these, so changes are caught
// here rather than sent: each test checks what the screen sends. The answer waits until the test lets it go, so the
// screen can be checked before it reloads.
async function catchChanges(page: Page, url = '/api/todos') {
	const sent: unknown[] = [];
	let letGo = () => {};
	const held = new Promise<void>((resolve) => (letGo = resolve));
	await page.route(url, async (route) => {
		sent.push(route.request().postDataJSON());
		await held;
		await route.fulfill({ json: { ok: true } });
	});
	return { sent, letGo };
}

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

test('the Today view shows To-dos due today and overdue, overdue first, saying how late, then undated ones', async ({
	page
}) => {
	await page.goto('/');
	const card = page.locator('section.todos');
	await expect(card.getByRole('heading', { name: 'To-dos' })).toBeVisible();
	const first = card.getByRole('button').first();
	await expect(first).toHaveAccessibleName('Tick off Renew the car insurance');
	await expect(first).toContainText('3 days late');
	// The overdue one, three due today (one just ticked off), then the undated one: five, in the card's three rows
	// since the dinner card (AB#99), so two and "+3 more". Those due later are left for the To-dos Section.
	await expect(card.getByRole('button')).toHaveCount(2);
	await expect(card.getByRole('link', { name: '+3 more' })).toBeVisible();
	await expect(card.getByText('Pay the window cleaner')).toHaveCount(0);
	await expect(card.getByText('3 due')).toBeVisible();
});

test('ticking off a To-do strikes it through and sends the tick', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Tick off Renew the car insurance' }).click();
	await expect(page.getByRole('button', { name: 'Untick Renew the car insurance' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	expect(sent).toEqual([{ action: 'tick', id: expect.stringMatching(/^sample-todo-/), tickedOff: true }]);
	letGo();
});

test('the To-dos Section groups To-dos by when they’re due', async ({ page }) => {
	await page.goto('/todos');
	const titles = await page.locator('.group h3').allTextContents();
	expect(titles).toEqual(['Overdue', 'Today', 'Tomorrow', 'Sunday 1 November', 'No date']);
});

test('adding a one-off To-do sends it with the due date chosen', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	await page.getByRole('textbox', { name: 'New to-do' }).fill('Book the MOT');
	await page.getByRole('button', { name: 'Tomorrow' }).click();
	// The form's Add, not the on-screen keyboard's.
	await page.getByRole('main').getByRole('button', { name: 'Add', exact: true }).click();
	await expect.poll(() => sent).toEqual([{ action: 'add', text: 'Book the MOT', due: '2026-10-29' }]);
	letGo();
});

test('the Today view has no Shopping list; it’s in the Shopping Section', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('section.shopping')).toHaveCount(0);
});

test('a long press offers to remove a To-do, and Remove sends it', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	const todo = page.getByRole('button', { name: 'Tick off Clean the oven' });
	const box = (await todo.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
	await page.mouse.up();
	// A long press never ticks the To-do off as well.
	expect(sent).toEqual([]);
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect.poll(() => sent).toEqual([{ action: 'remove', id: expect.stringMatching(/^sample-todo-/) }]);
	await expect(page.getByText('Clean the oven')).toHaveCount(0);
	letGo();
});

test('Keep closes the offer to remove without changing anything', async ({ page }) => {
	const { sent } = await catchChanges(page);
	await page.goto('/todos');
	const todo = page.getByRole('button', { name: 'Tick off Clean the oven' });
	const box = (await todo.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(page.getByRole('button', { name: 'Keep' })).toBeVisible();
	await page.mouse.up();
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByRole('button', { name: 'Tick off Clean the oven' })).toBeVisible();
	expect(sent).toEqual([]);
});

/** Holds a To-do down until its long press opens, then lets go. */
async function longPress(page: Page, name: string) {
	const box = (await page.getByRole('button', { name }).boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(700);
	await page.mouse.up();
}

test('the To-dos Section shows a repeating To-do once, at its current date, with its repeat in words (board F)', async ({
	page
}) => {
	await page.goto('/todos');
	const bins = page.getByRole('button', { name: 'Tick off Put the bins out' });
	await expect(bins).toHaveCount(1);
	await expect(bins).toContainText('Every week on Thursday');
	await expect(page.locator('.group', { has: bins }).locator('h3')).toHaveText('Tomorrow');
	// The Today view's card has no repeat line, so it keeps its rows.
	await page.goto('/');
	await expect(page.locator('section.todos')).not.toContainText('Every month');
});

test('ticking off a repeating To-do sends the occurrence it showed', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Tick off Enter meter readings' }).click();
	expect(sent).toEqual([
		{ action: 'tick', id: expect.stringMatching(/^sample-todo-/), tickedOff: true, occurrence: '2026-10-28' }
	]);
	letGo();
});

test('a tap on a repeating To-do just done unticks it', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Untick Water the plants' }).click();
	expect(sent).toEqual([{ action: 'tick', id: expect.stringMatching(/^sample-todo-/), tickedOff: false }]);
	letGo();
});

test('a long press on a repeating To-do offers Skip this one with the next date, and Skip sends it (board G)', async ({
	page
}) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await longPress(page, 'Tick off Put the bins out');
	const dialog = page.getByRole('dialog', { name: 'Put the bins out' });
	await expect(dialog).toContainText('Every week on Thursday · due tomorrow');
	await expect(dialog.getByRole('button', { name: /Skip this one/ })).toContainText('Next: Thursday 5 November');
	await expect(dialog.getByRole('button', { name: 'Edit' })).toHaveCount(0);
	// A long press never ticks the To-do off as well.
	expect(sent).toEqual([]);
	await dialog.getByRole('button', { name: /Skip this one/ }).click();
	await expect
		.poll(() => sent)
		.toEqual([{ action: 'skip', id: expect.stringMatching(/^sample-todo-/), occurrence: '2026-10-29' }]);
	await expect(dialog).toHaveCount(0);
	letGo();
});

test('Stop repeating sends it and takes the To-do off', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await longPress(page, 'Tick off Descale the kettle');
	await page.getByRole('dialog').getByRole('button', { name: 'Stop repeating' }).click();
	await expect.poll(() => sent).toEqual([{ action: 'stop-repeating', id: expect.stringMatching(/^sample-todo-/) }]);
	await expect(page.getByText('Descale the kettle')).toHaveCount(0);
	letGo();
});

test('Keep closes a repeating To-do’s long press without sending anything', async ({ page }) => {
	const { sent } = await catchChanges(page);
	await page.goto('/todos');
	await longPress(page, 'Tick off Put the bins out');
	await page.getByRole('dialog').getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Tick off Put the bins out' })).toBeVisible();
	expect(sent).toEqual([]);
});

test('the long press on a repeating To-do looks like board G, without Edit', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await longPress(page, 'Tick off Put the bins out');
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('todos-repeat-press.png');
});
