import { expect, test, type Page } from '@playwright/test';
import { HEATING_URL, NOW } from '../playwright.config.ts';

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

test('the Today view has no Shopping list; it’s in the Shopping Section', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('section.shopping')).toHaveCount(0);
});

test('a long press on a one-off asks Edit, Remove or Keep, and Remove sends it (board G)', async ({ page }) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	const todo = page.getByRole('button', { name: 'Tick off Clean the oven' });
	const box = (await todo.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	const dialog = page.getByRole('dialog', { name: 'Clean the oven' });
	await expect(dialog.getByRole('button', { name: 'Remove' })).toBeVisible();
	await page.mouse.up();
	await expect(dialog.getByRole('button')).toHaveText(['Edit', 'Remove', 'Keep']);
	// A long press never ticks the To-do off as well.
	expect(sent).toEqual([]);
	await dialog.getByRole('button', { name: 'Remove' }).click();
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
	await expect(dialog.getByRole('button')).toHaveText(['Edit', /Skip this one/, 'Stop repeating', 'Keep']);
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

test('the long press on a repeating To-do looks like board G', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await longPress(page, 'Tick off Put the bins out');
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('todos-repeat-press.png');
});

// Editing and adding at the Hub (AB#122): the long press's Edit, and the panel + Add to-do and Edit open (board H).
const keyboard = (page: Page) => page.getByRole('group', { name: 'On-screen keyboard' });
const panel = (page: Page) => page.getByRole('dialog', { name: /to-do$/ });
// The Every … row, whose name is its repeat in words once picked.
const everyChoice = (page: Page) => panel(page).locator('.every').getByRole('radio');
const repeatChoice = (page: Page, name: string | RegExp) =>
	panel(page).getByRole('radiogroup', { name: 'Repeat' }).getByRole('radio', { name });

async function openEdit(page: Page, name: string) {
	await longPress(page, `Tick off ${name}`);
	await page.getByRole('dialog', { name }).getByRole('button', { name: 'Edit' }).click();
	await expect(panel(page)).toBeVisible();
}

test('Keep, or a tap outside, closes the long press without sending anything, on the Today view’s card too', async ({
	page
}) => {
	const { sent } = await catchChanges(page);
	await page.goto('/');
	await longPress(page, 'Tick off Renew the car insurance');
	const dialog = page.getByRole('dialog', { name: 'Renew the car insurance' });
	await expect(dialog.getByRole('button')).toHaveText(['Edit', 'Remove', 'Keep']);
	await page.mouse.click(40, 540);
	await expect(dialog).toHaveCount(0);
	await longPress(page, 'Tick off Renew the car insurance');
	await dialog.getByRole('button', { name: 'Keep' }).click();
	await expect(dialog).toHaveCount(0);
	expect(sent).toEqual([]);
});

test('a one-off just ticked off can’t be edited: its long press offers Remove or Keep', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Tick off Clean the oven' }).click();
	await longPress(page, 'Untick Clean the oven');
	await expect(page.getByRole('dialog', { name: 'Clean the oven' }).getByRole('button')).toHaveText(['Remove', 'Keep']);
});

test('Edit on the Today view’s card opens the panel filled in, with no keyboard until the text is tapped', async ({
	page
}) => {
	await catchChanges(page);
	await page.goto('/');
	await openEdit(page, 'Renew the car insurance');
	await expect(panel(page).getByRole('heading')).toHaveText('Edit to-do');
	const text = panel(page).getByRole('textbox', { name: 'To-do' });
	await expect(text).toHaveValue('Renew the car insurance');
	await expect(text).not.toBeFocused();
	await expect(keyboard(page)).toHaveCount(0);
	// Overdue, it keeps its date, picked in the calendar on its month.
	await expect(panel(page).getByText('October 2026')).toBeVisible();
	await expect(panel(page).getByRole('button', { name: 'Sunday 25 October' })).toHaveAttribute('aria-pressed', 'true');
	await expect(repeatChoice(page, 'Doesn’t repeat')).toHaveAttribute('aria-checked', 'true');
	await text.click();
	await expect(keyboard(page)).toBeVisible();
});

test('Edit opens a repeating To-do filled in with its date and repeat (board H)', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await openEdit(page, 'Descale the kettle');
	await expect(panel(page).getByRole('textbox', { name: 'To-do' })).toHaveValue('Descale the kettle');
	await expect(panel(page).getByText('November 2026')).toBeVisible();
	await expect(panel(page).getByRole('button', { name: 'Sunday 1 November' })).toHaveAttribute('aria-pressed', 'true');
	await expect(panel(page).getByText('Repeat · worded from Sunday 1 November')).toBeVisible();
	await expect(repeatChoice(page, 'Every month on the first Sunday')).toHaveAttribute('aria-checked', 'true');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('todos-edit.png');
});

test('editing only the text sends only the text; Save with nothing changed, and Cancel, send nothing', async ({
	page
}) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await openEdit(page, 'Descale the kettle');
	await panel(page).getByRole('button', { name: 'Save' }).click();
	await expect(panel(page)).toHaveCount(0);
	await openEdit(page, 'Descale the kettle');
	await panel(page).getByRole('textbox', { name: 'To-do' }).fill('Descale the kettle and the iron');
	await panel(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(panel(page)).toHaveCount(0);
	expect(sent).toEqual([]);

	await openEdit(page, 'Descale the kettle');
	await panel(page).getByRole('textbox', { name: 'To-do' }).fill('Descale the kettle and the iron');
	await panel(page).getByRole('button', { name: 'Save' }).click();
	await expect
		.poll(() => sent)
		.toEqual([{ action: 'edit', id: expect.stringMatching(/^sample-todo-/), text: 'Descale the kettle and the iron' }]);
	letGo();
	await expect(panel(page)).toHaveCount(0);
});

test('Doesn’t repeat sends repeat null, and No date on a repeating To-do sends due null and repeat null', async ({
	page
}) => {
	const { sent, letGo } = await catchChanges(page);
	letGo();
	await page.goto('/todos');
	await openEdit(page, 'Descale the kettle');
	await repeatChoice(page, 'Doesn’t repeat').click();
	await panel(page).getByRole('button', { name: 'Save' }).click();
	await expect(panel(page)).toHaveCount(0);
	await openEdit(page, 'Put the bins out');
	await panel(page).getByRole('button', { name: 'No date' }).click();
	await expect(repeatChoice(page, 'Doesn’t repeat')).toHaveAttribute('aria-checked', 'true');
	await panel(page).getByRole('button', { name: 'Save' }).click();
	await expect
		.poll(() => sent)
		.toEqual([
			{ action: 'edit', id: expect.stringMatching(/^sample-todo-/), repeat: null },
			{ action: 'edit', id: expect.stringMatching(/^sample-todo-/), due: null, repeat: null }
		]);
});

test('a new date moves a weekly repeat, and a day can be added, but the last can’t be taken off', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await openEdit(page, 'Put the bins out');
	const weekly = repeatChoice(page, /^Every week on/);
	await expect(weekly).toHaveText('Every week on Thursday');
	// Thursday 29 October to Wednesday 4 November: the repeat moves with it.
	await panel(page).getByRole('button', { name: 'Next month' }).click();
	await panel(page).getByRole('button', { name: 'Wednesday 4 November' }).click();
	await expect(weekly).toHaveText('Every week on Wednesday');
	const days = panel(page).getByRole('group', { name: 'Days of the week' });
	await days.getByRole('button', { name: 'Monday' }).click();
	await expect(weekly).toHaveText('Every week on Monday and Wednesday');
	await days.getByRole('button', { name: 'Monday' }).click();
	await days.getByRole('button', { name: 'Wednesday' }).click();
	await expect(weekly).toHaveText('Every week on Wednesday');
	await expect(days.getByRole('button', { name: 'Wednesday' })).toHaveAttribute('aria-pressed', 'true');
});

test('+ Add to-do opens the panel empty and focused, the keyboard leaves its top on screen, and Enter adds', async ({
	page
}) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	const text = panel(page).getByRole('textbox', { name: 'New to-do' });
	await expect(text).toBeFocused();
	await expect(text).toHaveValue('');
	await expect(keyboard(page)).toBeVisible();
	const add = panel(page).getByRole('button', { name: 'Add', exact: true });
	await expect(add).toBeDisabled();
	await expect(repeatChoice(page, 'Doesn’t repeat')).toHaveAttribute('aria-checked', 'true');
	await expect(panel(page).getByRole('button', { name: 'No date' })).toHaveAttribute('aria-pressed', 'true');

	await text.fill('Book the MOT');
	await expect(add).toBeEnabled();
	const keys = (await keyboard(page).boundingBox())!;
	for (const shown of [panel(page).getByRole('heading'), text, add]) {
		await expect(shown).toBeInViewport({ ratio: 1 });
		const box = (await shown.boundingBox())!;
		expect(box.y + box.height).toBeLessThanOrEqual(keys.y);
	}
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('todos-add-keyboard.png');

	await keyboard(page).getByRole('button', { name: 'Add' }).click();
	await expect.poll(() => sent).toEqual([{ action: 'add', text: 'Book the MOT', due: null }]);
	letGo();
	await expect(panel(page)).toHaveCount(0);
});

test('picking a repeat with no date sets today', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	await repeatChoice(page, 'Every day').click();
	await expect(panel(page).getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(panel(page).getByText('Repeat · worded from Wednesday 28 October')).toBeVisible();
});

test('Every … opens on 30 days from today; a quick pick, − and + and the unit change it, and Add sends it (board I)', async ({
	page
}) => {
	const { sent, letGo } = await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	await panel(page).getByRole('textbox', { name: 'New to-do' }).fill('Reorder the prescription');
	// The keyboard covers the foot of the repeats until it's hidden.
	await keyboard(page).getByRole('button', { name: 'Hide keyboard' }).click();
	const every = everyChoice(page);
	await every.click();
	await expect(every).toHaveAttribute('aria-checked', 'true');
	await expect(every).toHaveText('Every 30 days');
	await expect(panel(page).getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-pressed', 'true');

	const quick = panel(page).getByRole('group', { name: 'Quick picks' });
	await quick.getByRole('button', { name: '60 days' }).click();
	await expect(every).toHaveText('Every 60 days');
	await expect(quick.getByRole('button', { name: '60 days' })).toHaveAttribute('aria-pressed', 'true');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('todos-every.png');

	await panel(page).getByRole('button', { name: 'More' }).click();
	await expect(every).toHaveText('Every 61 days');
	await panel(page).getByRole('button', { name: 'Fewer' }).click();
	const units = panel(page).getByRole('group', { name: 'Unit' });
	await units.getByRole('button', { name: 'weeks' }).click();
	// 60 weeks is more than a repeat can be, so it's the most, 52.
	await expect(every).toHaveText('Every 52 weeks on Wednesday');
	await units.getByRole('button', { name: 'months' }).click();
	await expect(every).toHaveText('Every 12 months on the 28th');
	await quick.getByRole('button', { name: '60 days' }).click();

	// A preset picked closes it; picking it again opens it as it was.
	await repeatChoice(page, 'Every day').click();
	await expect(every).toHaveAttribute('aria-checked', 'false');
	await expect(panel(page).getByRole('group', { name: 'Quick picks' })).toHaveCount(0);
	await every.click();
	await expect(every).toHaveText('Every 60 days');

	await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
	await expect
		.poll(() => sent)
		.toEqual([
			{ action: 'add', text: 'Reorder the prescription', due: '2026-10-28', repeat: 'FREQ=DAILY;INTERVAL=60' }
		]);
	letGo();
	await expect(panel(page)).toHaveCount(0);
});

test('Every … offers no months, and stops repeating every N months, for a date after the 28th', async ({ page }) => {
	await catchChanges(page);
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	await keyboard(page).getByRole('button', { name: 'Hide keyboard' }).click();
	const every = everyChoice(page);
	await every.click();
	await panel(page).getByRole('group', { name: 'Unit' }).getByRole('button', { name: 'months' }).click();
	await expect(every).toHaveText('Every 12 months on the 28th');
	await panel(page).getByRole('button', { name: 'Thursday 29 October' }).click();
	await expect(repeatChoice(page, 'Doesn’t repeat')).toHaveAttribute('aria-checked', 'true');
	await every.click();
	await expect(panel(page).getByRole('group', { name: 'Unit' }).getByRole('button')).toHaveText(['days', 'weeks']);
	await expect(
		panel(page).getByRole('group', { name: 'Quick picks' }).getByRole('button', { name: '3 months' })
	).toHaveCount(0);
});

test.describe('on a Hub of its own', () => {
	test.use({ baseURL: HEATING_URL });

	test('adding a To-do on Monday 7 December, every month on the first Monday, shows it on that date with its repeat', async ({
		page
	}) => {
		const posts: unknown[] = [];
		page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/todos') && posts.push(r.postDataJSON()));
		await page.goto('/todos', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Add to-do' }).click();
		await panel(page).getByRole('textbox', { name: 'New to-do' }).fill('Change the water filter');
		await panel(page).getByRole('button', { name: 'Next month' }).click();
		await panel(page).getByRole('button', { name: 'Next month' }).click();
		await expect(panel(page).getByText('December 2026')).toBeVisible();
		await panel(page).getByRole('button', { name: 'Monday 7 December' }).click();
		await expect(panel(page).getByText('Repeat · worded from Monday 7 December')).toBeVisible();
		await repeatChoice(page, 'Every month on the first Monday').click();
		await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(panel(page)).toHaveCount(0);

		expect(posts).toEqual([
			{ action: 'add', text: 'Change the water filter', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }
		]);
		const added = page.getByRole('button', { name: 'Tick off Change the water filter' });
		await expect(added).toContainText('Every month on the first Monday');
		await expect(page.locator('.group', { has: added }).locator('h3')).toHaveText('Monday 7 December');
	});

	test('a To-do repeating every 60 days shows with its repeat in words', async ({ page }) => {
		await page.goto('/todos', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Add to-do' }).click();
		await panel(page).getByRole('textbox', { name: 'New to-do' }).fill('Reorder the prescription');
		// The keyboard covers the foot of the repeats until it's hidden.
		await keyboard(page).getByRole('button', { name: 'Hide keyboard' }).click();
		await repeatChoice(page, 'Every … days, weeks or months').click();
		await panel(page).getByRole('group', { name: 'Quick picks' }).getByRole('button', { name: '60 days' }).click();
		await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(panel(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Tick off Reorder the prescription' })).toContainText(
			'Every 60 days'
		);
	});
});
