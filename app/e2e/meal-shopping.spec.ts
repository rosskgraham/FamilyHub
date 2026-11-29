import { expect, test, type Page } from '@playwright/test';
import { HEATING_URL, NOW } from '../playwright.config.ts';

// Adding a meal's ingredients to the Shopping list (AB#100). The sample plan, from the tests' clock (Wednesday 28
// October): Fajitas tonight, Takeaway (no ingredients) tomorrow, Chilli con carne on Friday, nothing on Saturday,
// Spaghetti bolognese on Sunday, Fish pie on Monday and nothing on Tuesday. The sample Shopping list has Milk and
// Cheddar to get, and Wholemeal bread ticked off. The sample list and meals are shared with the screenshot tests, so on
// the main test Hub adds are caught rather than sent; the one test that really adds uses the third test Hub, whose
// Shopping list nothing else looks at.
async function catchAdds(page: Page) {
	const sent: unknown[] = [];
	await page.route('/api/shopping/add', async (route) => {
		sent.push(route.request().postDataJSON());
		await route.fulfill({ json: { ok: true } });
	});
	return sent;
}

/** Every change to the meals the page posts, sent on as normal. */
function watchMealChanges(page: Page) {
	const sent: unknown[] = [];
	page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/meals') && sent.push(r.postDataJSON()));
	return sent;
}

const week = (page: Page) => page.getByRole('region', { name: 'This week' });
const dayRow = (page: Page, label: string) =>
	week(page)
		.getByRole('listitem')
		.filter({ has: page.getByRole('button', { name: new RegExp(`^${label}`) }) });
const ingredients = (page: Page, meal: string) => page.getByRole('dialog', { name: meal, exact: true });
const box = (page: Page, meal: string, ingredient: string) =>
	ingredients(page, meal).getByRole('checkbox', { name: new RegExp(`^${ingredient}`) });

async function openBasket(page: Page, label: string, meal: string) {
	await page.goto('/meals', { waitUntil: 'networkidle' });
	await dayRow(page, label)
		.getByRole('button', { name: `Add ${meal} to Shopping` })
		.click();
	await expect(ingredients(page, meal)).toBeVisible();
	return ingredients(page, meal);
}

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

test('a planned day whose meal has ingredients has a basket; one with none, or nothing planned, doesn’t', async ({
	page
}) => {
	await page.goto('/meals', { waitUntil: 'networkidle' });
	const basket = (label: string) => dayRow(page, label).getByRole('button', { name: /to Shopping$/ });
	for (const label of ['Tonight', 'Friday', 'Sunday', 'Monday']) await expect(basket(label)).toHaveCount(1);
	for (const label of ['Tomorrow', 'Saturday', 'Tuesday']) await expect(basket(label)).toHaveCount(0);
});

test('the basket opens the meal’s ingredients with the day, and the rest of the row still opens the picker', async ({
	page
}) => {
	const list = await openBasket(page, 'Monday', 'Fish pie');
	await expect(list).toContainText('Monday 2 November');
	await list.getByRole('button', { name: 'Cancel' }).click();
	await expect(list).toHaveCount(0);

	await week(page)
		.getByRole('button', { name: /^Monday/ })
		.click();
	await expect(page.getByRole('dialog', { name: 'What’s for dinner?' })).toContainText('Monday 2 November');
});

test('the list shows every ingredient in the meal’s order, nothing ticked, and what’s on the list can’t be ticked', async ({
	page
}) => {
	const list = await openBasket(page, 'Monday', 'Fish pie');
	const boxes = list.getByRole('checkbox');
	await expect(boxes).toHaveCount(6);
	await expect(list.getByRole('listitem')).toHaveText([
		'fish pie mix',
		'potatoes',
		'milk On the list',
		'butter',
		'peas',
		'cheddar On the list'
	]);
	for (const b of await boxes.all()) await expect(b).not.toBeChecked();
	// "milk" is "Milk" on the list, matched as the backend matches names.
	await expect(box(page, 'Fish pie', 'milk')).toBeDisabled();
	await expect(box(page, 'Fish pie', 'cheddar')).toBeDisabled();
	await expect(box(page, 'Fish pie', 'butter')).toBeEnabled();
	await expect(list.getByRole('button', { name: 'Add to Shopping' })).toBeDisabled();
});

test('ticking three and Add 3 adds them as separate items, closes the list and says so', async ({ page }) => {
	const sent = await catchAdds(page);
	const list = await openBasket(page, 'Sunday', 'Spaghetti bolognese');
	for (const name of ['parmesan', 'beef mince', 'spaghetti']) await box(page, 'Spaghetti bolognese', name).check();
	// Unticking one leaves it out.
	await box(page, 'Spaghetti bolognese', 'garlic').check();
	await box(page, 'Spaghetti bolognese', 'garlic').uncheck();

	await list.getByRole('button', { name: 'Add 3 to Shopping' }).click();

	// In the meal's order.
	await expect.poll(() => sent).toEqual([{ names: ['beef mince', 'spaghetti', 'parmesan'] }]);
	await expect(list).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveText('Added 3 to Shopping');
});

test('Cancel adds nothing', async ({ page }) => {
	const sent = await catchAdds(page);
	const list = await openBasket(page, 'Tonight', 'Fajitas');
	await box(page, 'Fajitas', 'wraps').check();
	await list.getByRole('button', { name: 'Cancel' }).click();
	await expect(list).toHaveCount(0);
	expect(sent).toEqual([]);
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('a long meal’s ingredients scroll', async ({ page }) => {
	await catchAdds(page);
	await page.goto('/meals', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: /^Stir fry/ }).click();
	const editor = page.getByRole('dialog', { name: 'Edit meal' });
	await editor.getByRole('button', { name: 'Add ingredient' }).click();
	for (let i = 1; i <= 26; i++) {
		await editor.getByRole('textbox', { name: `Ingredient ${4 + i}` }).fill(`extra ${i}`);
		await page.keyboard.press('Enter');
	}
	await editor.getByRole('button', { name: 'Add to Shopping', exact: true }).first().click();

	const list = ingredients(page, 'Stir fry');
	await expect(list.getByRole('checkbox')).toHaveCount(30);
	const scrolls = await list.getByRole('list').evaluate((ul) => ul.scrollHeight > ul.clientHeight);
	expect(scrolls).toBe(true);
	await box(page, 'Stir fry', 'extra 26').check();
	await expect(box(page, 'Stir fry', 'extra 26')).toBeInViewport();
});

test('Add to Shopping in the editor lists the ingredients as shown, unsaved edits included, and returns to the editor without saving', async ({
	page
}) => {
	const sent = await catchAdds(page);
	const mealChanges = watchMealChanges(page);
	await page.goto('/meals', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: /^Spaghetti bolognese/ }).click();
	const editor = page.getByRole('dialog', { name: 'Edit meal' });

	// Not saved: garlic removed, and two added, one ticked off on the Shopping list and one still to get there.
	await editor.getByRole('button', { name: 'Remove garlic' }).click();
	await editor.getByRole('button', { name: 'Add ingredient' }).click();
	await editor.getByRole('textbox', { name: 'Ingredient 6' }).fill('Wholemeal bread');
	await page.keyboard.press('Enter');
	await editor.getByRole('textbox', { name: 'Ingredient 7' }).fill(' Eggs.');
	await editor.getByRole('button', { name: 'Add to Shopping', exact: true }).click();

	const list = ingredients(page, 'Spaghetti bolognese');
	await expect(list).not.toContainText('Sunday');
	// Trimmed, as Done would save them.
	await expect(list.getByRole('listitem')).toHaveText([
		'beef mince',
		'spaghetti',
		'chopped tomatoes',
		'onions',
		'parmesan',
		'Wholemeal bread',
		'Eggs. On the list'
	]);
	// Ticked off on the Shopping list, so it's been bought and can go on again.
	await box(page, 'Spaghetti bolognese', 'Wholemeal bread').check();
	await expect(box(page, 'Spaghetti bolognese', 'Eggs')).toBeDisabled();
	await list.getByRole('button', { name: 'Add 1 to Shopping' }).click();

	await expect.poll(() => sent).toEqual([{ names: ['Wholemeal bread'] }]);
	await expect(list).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveText('Added 1 to Shopping');
	// Back in the editor, with the edits still there, and nothing saved.
	await expect(editor).toBeVisible();
	await expect(editor.getByRole('button', { name: 'Wholemeal bread', exact: true })).toBeVisible();
	await expect(editor.getByRole('button', { name: 'garlic', exact: true })).toHaveCount(0);
	expect(mealChanges).toEqual([]);

	await editor.getByRole('button', { name: 'Add to Shopping', exact: true }).click();
	await list.getByRole('button', { name: 'Cancel' }).click();
	await expect(editor).toBeVisible();
	expect(mealChanges).toEqual([]);
});

test('a new meal’s editor has no Add to Shopping', async ({ page }) => {
	await page.goto('/meals', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Add meal' }).click();
	await expect(page.getByRole('dialog', { name: 'New meal' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add to Shopping' })).toHaveCount(0);
});

test.describe('on a Hub of its own', () => {
	test.use({ baseURL: HEATING_URL });

	test('the ingredients added show on the Shopping list', async ({ page }) => {
		const list = await openBasket(page, 'Friday', 'Chilli con carne');
		for (const name of ['kidney beans', 'peppers', 'sour cream']) await box(page, 'Chilli con carne', name).check();
		await list.getByRole('button', { name: 'Add 3 to Shopping' }).click();
		await expect(page.getByRole('status')).toHaveText('Added 3 to Shopping');

		// On the list now, so opening it again says so.
		await dayRow(page, 'Friday').getByRole('button', { name: 'Add Chilli con carne to Shopping' }).click();
		await expect(box(page, 'Chilli con carne', 'kidney beans')).toBeDisabled();

		await page.goto('/shopping', { waitUntil: 'networkidle' });
		for (const name of ['kidney beans', 'peppers', 'sour cream'])
			await expect(page.getByText(name, { exact: true })).toBeVisible();
	});
});

// The ingredient list, three ticked and two on the list, as on the mockup's board F, in each theme.
for (const theme of ['day', 'evening']) {
	test(`the ingredient list in the ${theme === 'day' ? 'Day' : 'Evening'} theme`, async ({ page }) => {
		await page.goto(`/meals?theme=${theme}`, { waitUntil: 'networkidle' });
		await dayRow(page, 'Monday').getByRole('button', { name: 'Add Fish pie to Shopping' }).click();
		for (const name of ['fish pie mix', 'potatoes', 'peas']) await box(page, 'Fish pie', name).check();
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`meal-ingredients${theme === 'day' ? '' : '-evening'}.png`);
	});
}

// After adding, as on the mockup's board G, in each theme. The add is caught, so the sample list is unchanged.
for (const theme of ['day', 'evening']) {
	test(`added to Shopping in the ${theme === 'day' ? 'Day' : 'Evening'} theme`, async ({ page }) => {
		await catchAdds(page);
		await page.goto(`/meals?theme=${theme}`, { waitUntil: 'networkidle' });
		await dayRow(page, 'Sunday').getByRole('button', { name: 'Add Spaghetti bolognese to Shopping' }).click();
		for (const name of ['beef mince', 'spaghetti', 'parmesan']) await box(page, 'Spaghetti bolognese', name).check();
		await ingredients(page, 'Spaghetti bolognese').getByRole('button', { name: 'Add 3 to Shopping' }).click();
		await expect(page.getByRole('status')).toHaveText('Added 3 to Shopping');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`meal-added${theme === 'day' ? '' : '-evening'}.png`);
	});
}
