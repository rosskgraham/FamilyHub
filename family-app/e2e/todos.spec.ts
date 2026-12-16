// To-dos in the family app (AB#120), against a pretend backend (backend.ts).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { Backend } from './backend.ts';

// Friday 27 November 2026, mid-morning in the UK.
const START = new Date('2026-11-27T10:00:00Z').getTime();

let backend: Backend;
let elapsed = 0;

const sent = () => backend.sent.flat();
const row = (page: Page, text: string) => page.locator('li li', { hasText: text });
const group = (page: Page, title: string) =>
	page.locator('li.group', { has: page.getByRole('heading', { name: title }) });

/** Moves the phone's clock, and the backend's, on. */
async function wait(page: Page, ms: number) {
	elapsed += ms;
	await page.clock.runFor(ms);
}

/** Swipes a row sideways with a finger's worth of pointer moves. */
async function swipe(page: Page, target: Locator) {
	const box = (await target.boundingBox())!;
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + 60, y);
	await page.mouse.down();
	for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 60 + i * 25, y);
	await page.mouse.up();
}

async function open(page: Page, ...todos: { id: string; text: string; due?: string; repeat?: string }[]) {
	for (const todo of todos) backend.add(todo);
	await page.clock.install({ time: START });
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'To-dos', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'To-dos', level: 1 })).toBeVisible();
}

test.beforeEach(() => {
	backend = new Backend();
	elapsed = 0;
	backend.now = () => START + elapsed;
});

test('adding a To-do with a date and a weekly repeat sends one add_todo with its RRULE, and shows it straight away', async ({
	page
}) => {
	await open(page);

	await page.getByRole('button', { name: 'Add a To-do' }).click();
	await page.getByLabel('To-do', { exact: true }).fill('Put the bins out');
	await page.getByLabel('Date', { exact: true }).fill('2026-12-04');
	await page.getByRole('button', { name: /^Repeat/ }).click();
	await expect(page.getByText('From Fri 4 Dec')).toBeVisible();
	await page.getByRole('radio', { name: 'Every week on Friday' }).click();
	await page.getByRole('button', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Add', exact: true }).click();

	await expect(group(page, 'Fri 4 Dec')).toContainText(/Put the bins out\s*Every week on Friday/);
	await expect.poll(sent).toEqual([
		expect.objectContaining({
			type: 'add_todo',
			text: 'Put the bins out',
			due: '2026-12-04',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		})
	]);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('editing the text, date and repeat in place sends one edit_todo', async ({ page }) => {
	await open(page, { id: 'bins', text: 'Bins', due: '2026-11-27' });

	await row(page, 'Bins').getByRole('button', { name: 'Bins' }).click();
	await page.getByLabel('To-do', { exact: true }).fill('Put the bins out');
	await page.getByLabel('Date', { exact: true }).fill('2026-12-04');
	await page.getByRole('button', { name: /^Repeat/ }).click();
	await page.getByRole('radio', { name: 'Every week on Friday' }).click();
	await page.getByRole('button', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Save' }).click();

	await expect(group(page, 'Fri 4 Dec')).toContainText(/Put the bins out\s*Every week on Friday/);
	await expect.poll(sent).toEqual([
		{
			id: expect.any(String),
			type: 'edit_todo',
			todo_id: 'bins',
			text: 'Put the bins out',
			due: '2026-12-04',
			repeat: 'FREQ=WEEKLY;BYDAY=FR'
		}
	]);
});

test('ticking a repeating To-do shows it done, then at its next date', async ({ page }) => {
	await open(page, { id: 'bins', text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' });

	await page.getByRole('checkbox', { name: 'Put the bins out' }).click();

	await expect(group(page, 'Today').getByRole('checkbox', { name: 'Put the bins out' })).toBeChecked();
	await expect
		.poll(sent)
		.toEqual([expect.objectContaining({ type: 'tick', todo_id: 'bins', occurrence: '2026-11-27' })]);
	await expect(page.getByText('Nothing due')).toBeVisible();

	await wait(page, 11 * 60_000);

	await expect(group(page, 'Fri 4 Dec').getByRole('checkbox', { name: 'Put the bins out' })).not.toBeChecked();
	await expect(group(page, 'Today')).toHaveCount(0);
});

test('swiping a one-off removes it, with Undo', async ({ page }) => {
	await open(page, { id: 'gate', text: 'Fix the gate latch' }, { id: 'books', text: 'Return library books' });

	await swipe(page, row(page, 'Fix the gate latch'));
	await expect(page.getByRole('status')).toContainText('Fix the gate latch removed');
	await expect(row(page, 'Fix the gate latch')).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(row(page, 'Fix the gate latch')).toBeVisible();

	await swipe(page, row(page, 'Fix the gate latch'));
	await wait(page, 6_000);

	await expect.poll(sent).toEqual([expect.objectContaining({ type: 'remove', todo_id: 'gate' })]);
	await expect(row(page, 'Fix the gate latch')).toHaveCount(0);
	await expect(row(page, 'Return library books')).toBeVisible();
});

test('swiping a repeating To-do offers Skip this one, with the next date, or Stop repeating', async ({ page }) => {
	await open(page, { id: 'bins', text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' });

	await swipe(page, row(page, 'Put the bins out'));
	const sheet = page.getByRole('dialog', { name: 'Put the bins out repeats' });
	await expect(sheet).toContainText('Every week on Friday');
	await sheet.getByRole('button', { name: /Skip this one/ }).click();

	await expect(group(page, 'Fri 4 Dec')).toContainText('Put the bins out');
	await expect
		.poll(sent)
		.toEqual([expect.objectContaining({ type: 'skip_occurrence', todo_id: 'bins', occurrence: '2026-11-27' })]);

	await swipe(page, row(page, 'Put the bins out'));
	await expect(sheet).toContainText('Next: Fri 11 Dec');
	await sheet.getByRole('button', { name: 'Stop repeating' }).click();

	await expect(row(page, 'Put the bins out')).toHaveCount(0);
	await expect.poll(() => sent().map((op) => op.type)).toEqual(['skip_occurrence', 'stop_repeating']);
});

test('Back closes the sheet and stays in the app', async ({ page }) => {
	await open(page);

	await page.getByRole('button', { name: 'Add a To-do' }).click();
	await expect(page.getByRole('dialog', { name: 'New To-do' })).toBeVisible();
	await page.goBack();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'To-dos', level: 1 })).toBeVisible();
});

test("changing the date moves a weekly repeat to the new date's day", async ({ page }) => {
	await open(page, { id: 'bins', text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' });

	await row(page, 'Put the bins out')
		.getByRole('button', { name: /^Put the bins out/ })
		.click();
	await page.getByLabel('Date', { exact: true }).fill('2026-12-01');

	await expect(page.getByRole('button', { name: /^Repeat/ })).toContainText('Every week on Tuesday');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(group(page, 'Tue 1 Dec')).toContainText(/Put the bins out\s*Every week on Tuesday/);
	await expect
		.poll(sent)
		.toEqual([expect.objectContaining({ type: 'edit_todo', due: '2026-12-01', repeat: 'FREQ=WEEKLY;BYDAY=TU' })]);
});

test('every N days, weeks or months: a quick pick, a number typed and the unit, then Add sends its RRULE (board AG)', async ({
	page
}) => {
	await open(page);

	await page.getByRole('button', { name: 'Add a To-do' }).click();
	await page.getByLabel('To-do', { exact: true }).fill('Reorder the prescription');
	await page.getByRole('button', { name: /^Repeat/ }).click();
	const every = page.locator('.every').getByRole('radio');
	await every.click();
	await expect(every).toHaveText('Every 30 days');
	// With no date, it counts from today.
	await expect(page.getByText('From Fri 27 Nov')).toBeVisible();
	await page.getByRole('group', { name: 'Quick picks' }).getByRole('button', { name: '60 days' }).click();
	await expect(every).toHaveText('Every 60 days');
	await page.getByLabel('How many').fill('3');
	await page.getByLabel('How many').blur();
	await page.getByRole('group', { name: 'Unit' }).getByRole('button', { name: 'weeks' }).click();
	await expect(every).toHaveText('Every 3 weeks on Friday');
	await page.getByRole('group', { name: 'Quick picks' }).getByRole('button', { name: '60 days' }).click();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('button', { name: /^Repeat/ })).toContainText('Every 60 days');
	await page.getByRole('button', { name: 'Add', exact: true }).click();

	await expect(group(page, 'Today')).toContainText(/Reorder the prescription\s*Every 60 days/);
	await expect.poll(sent).toEqual([
		expect.objectContaining({
			type: 'add_todo',
			text: 'Reorder the prescription',
			due: '2026-11-27',
			repeat: 'FREQ=DAILY;INTERVAL=60'
		})
	]);
});
