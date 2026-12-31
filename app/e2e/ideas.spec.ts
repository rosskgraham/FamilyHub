import { expect, test, type Page } from '@playwright/test';
import { HEATING_URL, NOW } from '../playwright.config.ts';

// The Ideas tab (AB#116) and Me too (AB#117), with the sample Household and sample ideas. The screenshot tests share
// the main test Hub's sample ideas, so there what's sent is caught rather than sent. The tests that really send, or
// really back an idea, use the third test Hub, whose pretend board puts each idea in Idea and takes each count.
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
const idea = (page: Page, text: string) => ideas(page).filter({ hasText: text });
const meTooButton = (page: Page, text: string) => idea(page, text).getByRole('button', { name: /^Me too/ });
const faces = (page: Page, text: string) =>
	idea(page, text)
		.locator('.faces [title]')
		.evaluateAll((els) => els.map((e) => e.getAttribute('title')));
const meToo = (page: Page) => page.getByRole('dialog', { name: 'Who wants this too?' });
const person = (page: Page, name: string) =>
	meToo(page).getByRole('group', { name: 'Who wants this too?' }).getByRole('button', { name, exact: true });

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

test('the list shows every idea, the most wanted first, with who sent it, when, and where it is', async ({ page }) => {
	await page.goto('/ideas');
	await expect(page.getByText('Most wanted first')).toBeVisible();
	await expect(ideas(page)).toHaveCount(7);
	// The open ones first, the most backed then the newest: two backing it, one, then none, not sent yet.
	await expect(ideas(page).nth(0)).toContainText('Sam · Today');
	await expect(ideas(page).nth(0)).toContainText('Planned');
	await expect(ideas(page).nth(1)).toContainText('Broken · Games');
	await expect(ideas(page).nth(1)).toContainText("Dad's thinking about it");
	await expect(ideas(page).nth(2)).toContainText('A page with all our pets and when to feed them');
	await expect(ideas(page).nth(2)).toContainText('Sam · Just now');
	await expect(ideas(page).nth(2)).toContainText('Not sent yet');
	// Then those being built or later, and removed, in the same order: three, one, then none, newest first.
	await expect(ideas(page).nth(3)).toContainText('Leo · Monday');
	await expect(ideas(page).nth(3)).toContainText('Being built');
	await expect(ideas(page).nth(4)).toContainText("It's on the Hub!");
	await expect(ideas(page).nth(4)).toContainText('Maya · 9 days ago');
	await expect(ideas(page).nth(5)).toContainText('Not this time');
	await expect(ideas(page).nth(6)).toContainText('Nearly there');
});

test('an idea on the board shows its card number last on the line under it; one not sent yet shows none', async ({
	page
}) => {
	await page.goto('/ideas');
	const planned = ideas(page).nth(0);
	await expect(planned.locator('.meta')).toHaveText(/^Sam · Today\s*#\d+$/);
	await expect(planned.locator('.card-no')).toHaveText(/^#\d+$/);
	const waiting = idea(page, 'A page with all our pets and when to feed them');
	await expect(waiting).toContainText('Not sent yet');
	await expect(waiting.locator('.card-no')).toHaveCount(0);
	// A faded "Not this time" keeps its number.
	await expect(ideas(page).nth(5).locator('.card-no')).toHaveText(/^#\d+$/);
});

test('ideas in Idea or Refined have Me too · N and who backed them; later ones keep both, with no button', async ({
	page
}) => {
	await page.goto('/ideas');
	await expect(meTooButton(page, 'Tell us a joke at breakfast')).toHaveText('Me too · 2');
	expect(await faces(page, 'Tell us a joke at breakfast')).toEqual(['Leo', 'Maya']);
	await expect(meTooButton(page, 'The number game said I was wrong')).toHaveText('Me too · 1');
	expect(await faces(page, 'The number game said I was wrong')).toEqual(['Ross']);

	// Being built, and on the Hub: the badges and count, but no button.
	await expect(meTooButton(page, 'A game where you guess the animal')).toHaveCount(0);
	expect(await faces(page, 'A game where you guess the animal')).toEqual(['Maya', 'Sam', 'Ross']);
	await expect(idea(page, 'A game where you guess the animal').getByLabel('3 want this too')).toHaveText('3');
	await expect(meTooButton(page, 'Count down the days to my birthday')).toHaveCount(0);
	await expect(idea(page, 'Count down the days to my birthday').getByLabel('1 want this too')).toHaveText('1');

	// Not on the board yet, or past Refined with no one backing it: nothing.
	await expect(meTooButton(page, 'A page with all our pets')).toHaveCount(0);
	await expect(meTooButton(page, 'Stars in the sky')).toHaveCount(0);
	expect(await faces(page, 'Stars in the sky')).toEqual([]);
});

test('Me too asks who wants it too: the sender greyed as their idea, and a tick on who has', async ({ page }) => {
	await page.goto('/ideas', { waitUntil: 'networkidle' });
	await meTooButton(page, 'Tell us a joke at breakfast').click();
	await expect(meToo(page)).toBeVisible();
	await expect(meToo(page)).toContainText('"Tell us a joke at breakfast" · Sam\'s idea');
	await expect(person(page, 'Sam · your idea')).toBeDisabled();
	await expect(person(page, 'Leo')).toHaveAttribute('aria-pressed', 'true');
	await expect(person(page, 'Maya')).toHaveAttribute('aria-pressed', 'true');
	await expect(person(page, 'Ross')).toHaveAttribute('aria-pressed', 'false');
	await meToo(page).getByRole('button', { name: 'Done' }).click();
	await expect(meToo(page)).toHaveCount(0);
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
		'Car',
		'Games',
		'Photos',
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

// Mockups B, C, D and E, in each theme.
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

	test(`who wants this too, in the ${theme} theme`, async ({ page }) => {
		await page.goto(`/ideas?theme=${theme}`, { waitUntil: 'networkidle' });
		await meTooButton(page, 'Tell us a joke at breakfast').click();
		await expect(meToo(page)).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`ideas-me-too${suffix}.png`);
	});
}

test.describe('on a Hub of its own', () => {
	test.use({ baseURL: HEATING_URL });

	test('sending one closes the form, and it’s on the list straight away', async ({ page }) => {
		// An idea that was waiting (the backend was out of reach) has no number until it's sent.
		await page.goto('/ideas?theme=day', { waitUntil: 'networkidle' });
		const waiting = idea(page, 'A page with all our pets and when to feed them');
		await expect(waiting).toContainText('Not sent yet');
		await expect(waiting.locator('.card-no')).toHaveCount(0);
		await page.getByRole('button', { name: /^I've got an idea/ }).click();
		await expect(form(page)).toBeVisible();
		await who(page, 'Ross').click();
		await type(page, 'a quiz night');
		await send(page).click();
		await expect(form(page)).toHaveCount(0);
		// The newest of those no one's backed yet, so after the ones that are.
		const sent = idea(page, 'A quiz night');
		await expect(sent).toContainText('Ross · Just now');
		await expect(sent).toContainText("Dad's thinking about it");
		await expect(sent).not.toContainText('Not sent yet');
		await expect(sent.locator('.card-no')).toHaveText(/^#\d+$/);
		// The backend is reachable now, so sending also sent the one that was waiting, and it shows its number.
		await expect(waiting).not.toContainText('Not sent yet');
		await expect(waiting.locator('.card-no')).toHaveText(/^#\d+$/);
		await expect(sent.getByRole('button', { name: /^Me too/ })).toHaveText('Me too');
		await expect(sent.getByRole('button', { name: 'Me too', exact: true })).toBeVisible();
	});

	test('tapping someone without a tick backs it, and tapping them again takes it back', async ({ page }) => {
		await page.goto('/ideas', { waitUntil: 'networkidle' });
		const count = meTooButton(page, 'Tell us a joke at breakfast');
		await count.click();

		await person(page, 'Ross').click();
		await expect(person(page, 'Ross')).toHaveAttribute('aria-pressed', 'true');
		await expect(count).toHaveText('Me too · 3');

		await person(page, 'Ross').click();
		await expect(person(page, 'Ross')).toHaveAttribute('aria-pressed', 'false');
		await expect(count).toHaveText('Me too · 2');

		// Leo takes his back: one each now, so the newer number game goes above it. Then he backs it again.
		await person(page, 'Leo').click();
		await expect(count).toHaveText('Me too · 1');
		await expect(ideas(page).first()).toContainText('The number game said I was wrong');
		await person(page, 'Leo').click();
		await expect(count).toHaveText('Me too · 2');
		await expect(ideas(page).first()).toContainText('Tell us a joke at breakfast');
		await meToo(page).getByRole('button', { name: 'Done' }).click();
		await expect(meToo(page)).toHaveCount(0);
	});

	// The sample ideas are saved in order: 4 is the animal game, being built, and 5 is Sam's joke, Planned.
	test('the Hub turns down Me too from the sender, for an idea being built, and from no one', async ({ request }) => {
		// From the Hub's own page, as SvelteKit turns down a change from anywhere else.
		const headers = { origin: HEATING_URL };
		expect((await request.put('/api/ideas/5/backers/sam', { headers })).status()).toBe(403);
		expect((await request.put('/api/ideas/4/backers/sam', { headers })).status()).toBe(409);
		expect((await request.delete('/api/ideas/4/backers/maya', { headers })).status()).toBe(409);
		expect((await request.put('/api/ideas/999/backers/sam', { headers })).status()).toBe(404);
		expect((await request.put('/api/ideas/5/backers/everyone', { headers })).status()).toBe(400);
		expect((await request.put('/api/ideas/5/backers/nobody', { headers })).status()).toBe(400);
	});
});
