import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// Dragging meals onto, between and off days (AB#136, design/mockups/meal-drag). The sample plan, from the tests' clock
// (Wednesday 28 October): Fajitas tonight, Takeaway tomorrow, Chilli con carne on Friday, nothing on Saturday,
// Spaghetti bolognese on Sunday, Fish pie on Monday and nothing on Tuesday. The sample is shared with the other tests,
// so every change is caught here rather than sent: either answered at once, or held, as while the backend can't be
// reached, so what the Section shows before the Hub answers can be seen.
// The sample meals' ids, numbered A–Z as the sample makes them. The main test Hub never adds one, so they stay put.
const ID: Record<string, string> = {
	'Chilli con carne': 'sample-meal-2',
	'Fish pie': 'sample-meal-4',
	Lasagne: 'sample-meal-5',
	'Spaghetti bolognese': 'sample-meal-10'
};

/** Every change the page posts, answered at once and never reaching the sample. */
async function catchChanges(page: Page) {
	const sent: unknown[] = [];
	await page.route('/api/meals', async (route) => {
		sent.push(route.request().postDataJSON());
		await route.fulfill({ json: { ok: true } });
	});
	return sent;
}

/** Every change the page posts, held unanswered until released, as a change waiting for the backend. */
async function holdChanges(page: Page) {
	const sent: unknown[] = [];
	const held: Route[] = [];
	await page.route('/api/meals', async (route) => {
		sent.push(route.request().postDataJSON());
		held.push(route);
	});
	return {
		sent,
		// As the Hub answers while the change waits in its queue.
		release: () => Promise.all(held.splice(0).map((r) => r.fulfill({ status: 202, json: { ok: true } })))
	};
}

const week = (page: Page) => page.getByRole('region', { name: 'This week' });
const saved = (page: Page) => page.getByRole('region', { name: 'Saved meals' });
const day = (page: Page, label: string) => week(page).getByRole('button', { name: new RegExp(`^${label}`) });
const tile = (page: Page, name: string) => saved(page).getByRole('button', { name: new RegExp(`^${name}`) });
const note = (page: Page) => page.getByRole('status');

async function centre(target: Locator) {
	const box = (await target.boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Holds the mouse on target until it's picked up. */
async function pickUp(page: Page, target: Locator) {
	const { x, y } = await centre(target);
	await page.mouse.move(x, y);
	await page.mouse.down();
	await expect(week(page).getByText(/^Drop it on (a|another) day$/)).toBeVisible();
}

async function moveOver(page: Page, target: Locator) {
	const { x, y } = await centre(target);
	await page.mouse.move(x, y, { steps: 8 });
}

async function dragOnto(page: Page, from: Locator, to: Locator) {
	await pickUp(page, from);
	await moveOver(page, to);
	await page.mouse.up();
}

// The clock, well outside the week.
const outside = (page: Page) => page.locator('header').getByText('08:15');

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
	// So no test's drop ever reaches the shared sample, even one that doesn't look at what's sent. A test's own
	// catchChanges or holdChanges, registered later, comes first.
	await catchChanges(page);
	await page.goto('/meals', { waitUntil: 'networkidle' });
});

test('the hints say a day can be tapped or a meal dragged onto one, and a meal tapped or held', async ({ page }) => {
	await expect(week(page).getByText('Tap a day, or drag a meal onto one')).toBeVisible();
	await expect(saved(page).getByText('12 meals · tap to edit, hold to drag')).toBeVisible();
});

test('holding a saved meal picks it up: its name follows the pointer, its tile stays, and the hint says what to do', async ({
	page
}) => {
	await catchChanges(page);
	await pickUp(page, tile(page, 'Lasagne'));
	await expect(week(page).getByText('Drop it on a day', { exact: true })).toBeVisible();
	const ghost = page.locator('.ghost');
	await expect(ghost).toHaveText('Lasagne');
	await expect(tile(page, 'Lasagne')).toHaveClass(/lifted/);

	// The card sits just above the pointer, wherever it goes.
	await page.mouse.move(600, 500, { steps: 4 });
	const box = (await ghost.boundingBox())!;
	expect(box.x + box.width / 2).toBeCloseTo(600, 0);
	expect(box.y + box.height).toBeLessThan(500);
	expect(box.y + box.height).toBeGreaterThan(420);
	await page.mouse.up();
	await expect(ghost).toHaveCount(0);
});

test('a short press is a tap: it opens the meal’s editor, and opens a day’s picker, without picking anything up', async ({
	page
}) => {
	await tile(page, 'Lasagne').click();
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Lasagne');
	await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

	await day(page, 'Friday').click();
	await expect(page.getByRole('dialog', { name: 'What’s for dinner?' })).toBeVisible();
	await expect(page.locator('.ghost')).toHaveCount(0);
});

test('moving before the hold, as a swipe does, picks nothing up', async ({ page }) => {
	const { x, y } = await centre(tile(page, 'Lasagne'));
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y - 60, { steps: 3 });
	await page.waitForTimeout(500);
	await expect(page.locator('.ghost')).toHaveCount(0);
	await expect(week(page).getByText('Tap a day, or drag a meal onto one')).toBeVisible();
	await page.mouse.up();
});

test('over a day, the day is outlined with the meal it’ll get, and over a planned day, what it’ll replace', async ({
	page
}) => {
	await pickUp(page, tile(page, 'Lasagne'));
	await moveOver(page, day(page, 'Saturday'));
	const saturday = week(page).getByRole('listitem').nth(3);
	await expect(saturday).toHaveClass(/target/);
	await expect(saturday).toHaveText(/Saturday\s*31 Oct\s*Lasagne\s*$/);

	await moveOver(page, day(page, 'Monday'));
	const monday = week(page).getByRole('listitem').nth(5);
	await expect(monday).toHaveText(/Monday\s*2 Nov\s*Lasagne\s*instead of Fish pie/);
	await expect(saturday).not.toHaveClass(/target/);
	await expect(saturday).toHaveText(/Nothing planned/);
	await page.mouse.up();
});

test('dropping a saved meal on an empty day sends one plan, shows it straight away, and says so with Undo', async ({
	page
}) => {
	const { sent, release } = await holdChanges(page);
	await dragOnto(page, tile(page, 'Lasagne'), day(page, 'Saturday'));

	await expect(day(page, 'Saturday')).toHaveText(/Lasagne/);
	await expect(note(page)).toHaveText(/Lasagne planned for Saturday\s*Undo/);
	await expect.poll(() => sent).toEqual([{ action: 'plan', date: '2026-10-31', mealId: ID['Lasagne'] }]);
	await release();
	// The click after letting go doesn't open the editor.
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('dropping on a planned day replaces its meal, says what it replaced, and the old meal stays saved', async ({
	page
}) => {
	const { sent, release } = await holdChanges(page);
	await dragOnto(page, tile(page, 'Lasagne'), day(page, 'Monday'));

	await expect(day(page, 'Monday')).toHaveText(/Lasagne/);
	await expect(note(page)).toHaveText(/Lasagne for Monday, instead of Fish pie\s*Undo/);
	await expect.poll(() => sent).toEqual([{ action: 'plan', date: '2026-11-02', mealId: ID['Lasagne'] }]);
	await expect(tile(page, 'Fish pie')).toBeVisible();
	await release();
});

test('holding a planned day picks its meal up, and the saved meals become the place to clear it', async ({ page }) => {
	await catchChanges(page);
	await pickUp(page, day(page, 'Friday'));
	await expect(week(page).getByText('Drop it on another day', { exact: true })).toBeVisible();
	await expect(page.locator('.ghost')).toHaveText('Chilli con carne');
	await expect(week(page).getByRole('listitem').nth(2)).toHaveClass(/from/);
	await expect(saved(page).getByText('Drop here to clear Friday')).toBeVisible();
	await expect(saved(page).getByText('Chilli con carne stays saved')).toBeVisible();
	await page.mouse.up();
	await expect(saved(page).getByText('Drop here to clear Friday')).toHaveCount(0);
	// The click after letting go doesn't open the picker.
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('holding a day with nothing planned picks nothing up, and the basket still opens the ingredients', async ({
	page
}) => {
	const { x, y } = await centre(day(page, 'Saturday'));
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.waitForTimeout(500);
	await expect(page.locator('.ghost')).toHaveCount(0);
	await page.mouse.up();
	await page.getByRole('dialog', { name: 'What’s for dinner?' }).getByRole('button', { name: 'Cancel' }).click();

	await page.getByRole('button', { name: 'Add Fish pie to Shopping' }).click();
	await expect(page.getByRole('dialog', { name: 'Fish pie', exact: true })).toBeVisible();
});

test('dropping a day’s meal on a planned day moves it: that day gets it, the first is Nothing planned', async ({
	page
}) => {
	const { sent, release } = await holdChanges(page);
	await pickUp(page, day(page, 'Friday'));
	await moveOver(page, day(page, 'Monday'));
	await expect(week(page).getByRole('listitem').nth(5)).toHaveText(/Chilli con carne\s*instead of Fish pie/);
	await page.mouse.up();

	await expect(day(page, 'Monday')).toHaveText(/Chilli con carne/);
	await expect(day(page, 'Friday')).toHaveText(/Nothing planned/);
	await expect(note(page)).toHaveText(/Chilli con carne moved to Monday, instead of Fish pie\s*Undo/);
	await expect.poll(() => sent).toHaveLength(1);
	// The plan first, then the clear, each sent once the one before is answered.
	await release();
	await expect.poll(() => sent).toHaveLength(2);
	await release();
	expect(sent).toEqual([
		{ action: 'plan', date: '2026-11-02', mealId: ID['Chilli con carne'] },
		{ action: 'unplan', date: '2026-10-30' }
	]);
});

test('dropping a day’s meal on an empty day says it moved, with no "instead of"', async ({ page }) => {
	const sent = await catchChanges(page);
	await dragOnto(page, day(page, 'Friday'), day(page, 'Tuesday'));
	await expect(note(page)).toHaveText(/^Chilli con carne moved to Tuesday\s*Undo$/);
	await expect.poll(() => sent).toHaveLength(2);
});

test('dropping a day’s meal back on its own day sends nothing', async ({ page }) => {
	const sent = await catchChanges(page);
	await pickUp(page, day(page, 'Friday'));
	await moveOver(page, day(page, 'Monday'));
	await moveOver(page, day(page, 'Friday'));
	await page.mouse.up();
	await expect(day(page, 'Friday')).toHaveText(/Chilli con carne/);
	await expect(note(page)).toHaveCount(0);
	expect(sent).toEqual([]);
});

test('dropping a day’s meal outside the week clears the day, and the meal stays saved', async ({ page }) => {
	const { sent, release } = await holdChanges(page);
	await pickUp(page, day(page, 'Friday'));
	await moveOver(page, tile(page, 'Pasta bake'));
	await expect(saved(page).locator('.clear')).toHaveClass(/on/);
	await page.mouse.up();

	await expect(day(page, 'Friday')).toHaveText(/Nothing planned/);
	await expect(note(page)).toHaveText(/Cleared Friday\s*Undo/);
	await expect(tile(page, 'Chilli con carne')).toBeVisible();
	await expect.poll(() => sent).toEqual([{ action: 'unplan', date: '2026-10-30' }]);
	await release();
	// Nor did letting go over a saved meal open its editor.
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('letting go of a saved meal outside the week, or on the week between days, sends nothing', async ({ page }) => {
	const sent = await catchChanges(page);
	await dragOnto(page, tile(page, 'Lasagne'), outside(page));
	await dragOnto(page, tile(page, 'Lasagne'), week(page).getByRole('heading', { name: 'This week' }));
	await dragOnto(page, tile(page, 'Lasagne'), tile(page, 'Stir fry'));
	await expect(note(page)).toHaveCount(0);
	expect(sent).toEqual([]);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a cancelled pointer drops nothing and sends nothing', async ({ page }) => {
	const sent = await catchChanges(page);
	await pickUp(page, tile(page, 'Lasagne'));
	await moveOver(page, day(page, 'Saturday'));
	await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, isPrimary: true })));
	await expect(page.locator('.ghost')).toHaveCount(0);
	await page.mouse.up();
	await expect(day(page, 'Saturday')).toHaveText(/Nothing planned/);
	expect(sent).toEqual([]);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await pickUp(page, day(page, 'Friday'));
	await moveOver(page, outside(page));
	await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, isPrimary: true })));
	await page.mouse.up();
	await expect(day(page, 'Friday')).toHaveText(/Chilli con carne/);
	expect(sent).toEqual([]);
});

test.describe('Undo puts every day the drop changed back', () => {
	test('after a drop', async ({ page }) => {
		const sent = await catchChanges(page);
		await dragOnto(page, tile(page, 'Lasagne'), day(page, 'Monday'));
		await expect.poll(() => sent).toHaveLength(1);
		await note(page).getByRole('button', { name: 'Undo' }).click();
		await expect(note(page)).toHaveCount(0);
		await expect.poll(() => sent).toHaveLength(2);
		expect(sent[1]).toEqual({ action: 'plan', date: '2026-11-02', mealId: ID['Fish pie'] });
	});

	test('after a move', async ({ page }) => {
		const sent = await catchChanges(page);
		await dragOnto(page, day(page, 'Friday'), day(page, 'Monday'));
		await expect.poll(() => sent).toHaveLength(2);
		await note(page).getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => sent).toHaveLength(4);
		expect(sent.slice(2)).toEqual([
			{ action: 'plan', date: '2026-11-02', mealId: ID['Fish pie'] },
			{ action: 'plan', date: '2026-10-30', mealId: ID['Chilli con carne'] }
		]);
		await expect(day(page, 'Friday')).toHaveText(/Chilli con carne/);
		await expect(day(page, 'Monday')).toHaveText(/Fish pie/);
	});

	test('after a clear', async ({ page }) => {
		const sent = await catchChanges(page);
		await dragOnto(page, day(page, 'Friday'), outside(page));
		await expect.poll(() => sent).toHaveLength(1);
		await note(page).getByRole('button', { name: 'Undo' }).click();
		await expect
			.poll(() => sent)
			.toEqual([
				{ action: 'unplan', date: '2026-10-30' },
				{ action: 'plan', date: '2026-10-30', mealId: ID['Chilli con carne'] }
			]);
		await expect(day(page, 'Friday')).toHaveText(/Chilli con carne/);
	});
});

test('while the backend can’t be reached, a drop, a move and a clear each show straight away and go to the Hub to queue', async ({
	page
}) => {
	const { sent, release } = await holdChanges(page);
	await dragOnto(page, tile(page, 'Lasagne'), day(page, 'Saturday'));
	await dragOnto(page, day(page, 'Sunday'), day(page, 'Tuesday'));
	await dragOnto(page, day(page, 'Monday'), outside(page));

	// All shown before the Hub has answered any of them.
	await expect(day(page, 'Saturday')).toHaveText(/Lasagne/);
	await expect(day(page, 'Sunday')).toHaveText(/Nothing planned/);
	await expect(day(page, 'Tuesday')).toHaveText(/Spaghetti bolognese/);
	await expect(day(page, 'Monday')).toHaveText(/Nothing planned/);
	expect(sent).toHaveLength(1);

	for (let n = 2; n <= 4; n++) {
		await release();
		await expect.poll(() => sent).toHaveLength(n);
	}
	await release();
	expect(sent).toEqual([
		{ action: 'plan', date: '2026-10-31', mealId: ID['Lasagne'] },
		{ action: 'plan', date: '2026-11-03', mealId: ID['Spaghetti bolognese'] },
		{ action: 'unplan', date: '2026-11-01' },
		{ action: 'unplan', date: '2026-11-02' }
	]);
});

// The key states, as on the mockup's boards: a saved meal picked up (A), over a planned day (D, in each theme, as the
// outline and ghost use the theme's ink), and a day's meal picked up, with the saved meals the place to clear it (G).
async function shot(page: Page, name: string) {
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot(`${name}.png`);
	await page.mouse.up();
}

test('picked up from the grid, in the Day theme', async ({ page }) => {
	await pickUp(page, tile(page, 'Lasagne'));
	await page.mouse.move(1000, 556, { steps: 4 });
	await shot(page, 'meal-drag-picked-up');
});

for (const theme of ['day', 'evening']) {
	test(`over a planned day in the ${theme === 'day' ? 'Day' : 'Evening'} theme`, async ({ page }) => {
		await page.goto(`/meals?theme=${theme}`, { waitUntil: 'networkidle' });
		await pickUp(page, tile(page, 'Lasagne'));
		await moveOver(page, day(page, 'Monday'));
		await shot(page, `meal-drag-over${theme === 'day' ? '' : '-evening'}`);
	});
}

test('picked up from a day, in the Day theme', async ({ page }) => {
	await pickUp(page, day(page, 'Friday'));
	await moveOver(page, tile(page, 'Pasta bake'));
	await shot(page, 'meal-drag-from-day');
});
