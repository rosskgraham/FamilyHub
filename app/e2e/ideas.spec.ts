import { expect, test, type Page } from '@playwright/test';
import { HEATING_URL, NOW } from '../playwright.config.ts';

// The Ideas tab (AB#116), with the sample Household and sample ideas. The screenshot tests share the main test Hub's
// sample ideas, so there what's sent is caught rather than sent. The one test that really sends uses the third test
// Hub, whose pretend board puts it in Idea.
async function catchIdeas(page: Page) {
	const sent: unknown[] = [];
	await page.route('/api/ideas', async (route) => {
		sent.push(route.request().postDataJSON());
		await route.fulfill({ status: 201, json: { result: 'sent' } });
	});
	return sent;
}

const keyboard = (page: Page) => page.getByRole('group', { name: 'On-screen keyboard' });
const key = (page: Page, name: string) => {
	const named = (n: string) => keyboard(page).getByRole('button', { name: n, exact: true });
	return named(name.toLowerCase()).or(named(name.toUpperCase())).first();
};
async function type(page: Page, text: string) {
	for (const c of text) await key(page, c === ' ' ? 'space' : c).click();
}

const form = (page: Page) => page.getByRole('region', { name: /I've got an idea|Something's broken/ });
const who = (page: Page, name: string) =>
	page.getByRole('group', { name: 'Who are you?' }).getByRole('button', { name, exact: true });
const part = (page: Page, name: string) =>
	page.getByRole('group', { name: 'Which part?' }).getByRole('button', { name, exact: true });
const box = (page: Page) => page.getByRole('textbox');
const send = (page: Page) => form(page).getByRole('button', { name: 'Send', exact: true });
const ideas = (page: Page) => page.getByRole('region', { name: "Everyone's ideas" }).getByRole('listitem');

async function openForm(page: Page, button: "I've got an idea" | "Something's broken", theme = 'day') {
	await page.goto(`/ideas?theme=${theme}`, { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: new RegExp(`^${button}`) }).click();
	await expect(form(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

test('the bottom bar has an Ideas tab after Games, which opens the Ideas view', async ({ page }) => {
	await page.goto('/games');
	const tabs = page.getByRole('navigation', { name: 'Views' }).getByRole('link');
	const labels = await tabs.allTextContents();
	expect(labels.indexOf('Ideas')).toBe(labels.indexOf('Games') + 1);
	await page.getByRole('link', { name: 'Ideas', exact: true }).click();
	await expect(page).toHaveURL(/\/ideas$/);
	await expect(page.getByRole('link', { name: 'Ideas', exact: true })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /^I've got an idea/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Something's broken/ })).toBeVisible();
});

test('the list shows every idea, newest first, with who sent it, when, and where it is', async ({ page }) => {
	await page.goto('/ideas');
	await expect(ideas(page)).toHaveCount(7);
	await expect(ideas(page).nth(0)).toContainText('A page with all our pets and when to feed them');
	await expect(ideas(page).nth(0)).toContainText('Sam · Just now');
	await expect(ideas(page).nth(0)).toContainText('Not sent yet');
	await expect(ideas(page).nth(1)).toContainText('Broken · Games');
	await expect(ideas(page).nth(1)).toContainText("Dad's thinking about it");
	await expect(ideas(page).nth(2)).toContainText('Sam · Today');
	await expect(ideas(page).nth(2)).toContainText('Planned');
	await expect(ideas(page).nth(3)).toContainText('Leo · Monday');
	await expect(ideas(page).nth(3)).toContainText('Being built');
	await expect(ideas(page).nth(4)).toContainText('Not this time');
	await expect(ideas(page).nth(5)).toContainText('Nearly there');
	await expect(ideas(page).nth(6)).toContainText("It's on the Hub!");
	await expect(ideas(page).nth(6)).toContainText('Maya · 9 days ago');
});

test("I've got an idea asks who and what, and Cancel closes it sending nothing", async ({ page }) => {
	const sent = await catchIdeas(page);
	await openForm(page, "I've got an idea");
	await expect(page.getByRole('heading', { name: "I've got an idea" })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Who are you?' })).toBeVisible();
	await expect(page.getByText("What's your idea?")).toBeVisible();
	await expect(page.getByRole('group', { name: 'Which part?' })).toHaveCount(0);
	await form(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(form(page)).toHaveCount(0);
	await expect(ideas(page)).toHaveCount(7);
	expect(sent).toEqual([]);
});

test("Something's broken adds which part: a chip per view, then Something else", async ({ page }) => {
	const sent = await catchIdeas(page);
	await openForm(page, "Something's broken");
	await expect(page.getByText('What happened?')).toBeVisible();
	await expect(page.getByRole('group', { name: 'Which part?' }).getByRole('button')).toHaveText([
		'Today',
		'Week',
		'Shopping',
		'Meals',
		'To-dos',
		'Chores',
		'Energy',
		'Games',
		'Something else'
	]);
	await form(page).getByRole('button', { name: 'Cancel' }).click();
	expect(sent).toEqual([]);
});

test('Send waits for who, the text and, for a bug, the part, and the box stops at 200', async ({ page }) => {
	const sent = await catchIdeas(page);
	await openForm(page, "Something's broken");
	await expect(send(page)).toBeDisabled();
	await who(page, 'Maya').click();
	await expect(send(page)).toBeDisabled();
	await type(page, 'it froze');
	await expect(send(page)).toBeDisabled();
	await expect(form(page)).toContainText('8 / 200');
	await part(page, 'Week').click();
	await expect(send(page)).toBeEnabled();

	await box(page).fill('x'.repeat(250));
	await expect(box(page)).toHaveValue('x'.repeat(200));
	await expect(form(page)).toContainText('200 / 200');

	await box(page).fill('it froze');
	await send(page).click();
	expect(sent).toEqual([{ sender: 'maya', kind: 'bug', text: 'it froze', part: 'Week' }]);
});

test('choosing who you are says how many you have left today, and after 3 that’s it for today', async ({ page }) => {
	await catchIdeas(page);
	await openForm(page, "I've got an idea");
	await expect(keyboard(page)).toBeVisible();
	await who(page, 'Maya').click();
	await expect(form(page)).toContainText('Maya has 3 left today');
	await who(page, 'Sam').click();
	await expect(form(page).getByRole('status')).toHaveText(
		/That's your 3 for today, Sam\s*Brilliant ideas! Save the next one for tomorrow, or tell Dad./
	);
	await expect(box(page)).toHaveCount(0);
	await expect(keyboard(page)).toBeHidden();
	// Someone else still can.
	await who(page, 'Leo').click();
	await expect(box(page)).toBeVisible();
	await expect(form(page)).toContainText('Leo has 3 left today');
});

// Mockups B, C and D, in each theme.
for (const theme of ['day', 'evening']) {
	const suffix = theme === 'day' ? '' : '-evening';

	test(`Something's broken, typed with the keyboard, in the ${theme} theme`, async ({ page }) => {
		await catchIdeas(page);
		await openForm(page, "Something's broken", theme);
		await who(page, 'Leo').click();
		await part(page, 'Games').click();
		await type(page, 'the number game said i was wrong but i got 605');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`ideas-broken${suffix}.png`);
	});

	test(`I've got an idea, typed with the keyboard, in the ${theme} theme`, async ({ page }) => {
		await catchIdeas(page);
		await openForm(page, "I've got an idea", theme);
		await who(page, 'Maya').click();
		await type(page, 'a page with all our pets and when to feed them');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`ideas-idea${suffix}.png`);
	});

	test(`no more today, in the ${theme} theme`, async ({ page }) => {
		await catchIdeas(page);
		await openForm(page, "I've got an idea", theme);
		await who(page, 'Sam').click();
		await expect(keyboard(page)).toBeHidden();
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`ideas-limit${suffix}.png`);
	});
}

test.describe('on a Hub of its own', () => {
	test.use({ baseURL: HEATING_URL });

	test('sending one closes the form, and it’s at the top of the list straight away', async ({ page }) => {
		await openForm(page, "I've got an idea");
		await who(page, 'Ross').click();
		await type(page, 'a quiz night');
		await send(page).click();
		await expect(form(page)).toHaveCount(0);
		await expect(ideas(page).first()).toContainText('A quiz night');
		await expect(ideas(page).first()).toContainText('Ross · Just now');
		await expect(ideas(page).first()).toContainText("Dad's thinking about it");
		await expect(ideas(page).first()).not.toContainText('Not sent yet');
	});
});
