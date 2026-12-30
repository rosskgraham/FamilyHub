import { expect, test } from '@playwright/test';
import { NO_OCTOPUS_URL, NOW, PRETEND_CAR_URL, PRETEND_OCTOPUS_URL } from '../playwright.config.ts';

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

// This bill in place of Best time to run (AB#174), with sample data.
test('This bill shows a sample bill, marked as sample', async ({ page }) => {
	await page.goto('/energy');
	const bill = page.locator('section.bill');
	await expect(bill.getByRole('heading', { name: 'This bill' })).toBeVisible();
	await expect(bill).toContainText('Day 28 · from 1 Oct');
	await expect(bill).toContainText('so far · sample');
	await expect(bill).toContainText('Heading for £153 by 31 Oct · last bill £152.40');
	await expect(page.getByText('Best time to run')).toHaveCount(0);
});

// This Hub's pretend Octopus refuses every request.
test.describe('when Octopus can’t be reached', () => {
	test.use({ baseURL: NO_OCTOPUS_URL });

	test('This bill is Not known, and the rest of the Section carries on', async ({ page }) => {
		await page.goto('/energy');
		const bill = page.locator('section.bill');
		await expect(bill).toContainText('Not known');
		await expect(bill).toContainText('Waiting for Octopus');
		await expect(page.getByText('Octopus unreachable · no prices yet')).toBeVisible();
		// The Zappi's sample usage still shows.
		await expect(page.locator('section.using')).toContainText('0.8 kW');
	});
});

// This Hub's pretend Octopus has issued a statement with only a Gas charge on it (AB#175).
test.describe('when the latest statement has no electricity charge', () => {
	test.use({ baseURL: PRETEND_OCTOPUS_URL });

	test('This bill still says where it’s heading, without a last bill', async ({ page }) => {
		const bill = page.locator('section.bill');
		// The first page asks Octopus; a later one shows its answer.
		await expect(async () => {
			await page.goto('/energy');
			await expect(bill).toContainText('Heading for', { timeout: 1000 });
		}).toPass();
		// 12 days from 17 October, over the statement's 34 days, from 13 September to 16 October.
		await expect(bill).toContainText('Day 12 · from 17 Oct');
		await expect(bill.locator('.foot')).toHaveText('Heading for £139 by 20 Nov');
		await expect(bill).not.toContainText('last bill');
		await expect(bill).not.toContainText('Including VAT');
		await page.evaluate(() => document.fonts.ready);
		await expect(bill).toHaveScreenshot('energy-bill-no-last-bill.png');
	});
});

// The car's battery and range (AB#221). The sample's, plugged in at 80% and 194 miles, is in the today and energy views'
// screenshots too.
test('the car’s battery and range show beside it, and in Using now, while plugged in', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('img', { name: 'Car plugged in, battery 80%, range 194 miles' })).toBeVisible();
	await expect(page.locator('.card .to-car')).toHaveText('80% · 194 mi');
	await page.goto('/energy');
	await expect(page.locator('section.using')).toContainText('Plugged in · 80% · 194 mi');
});

// This Hub's pretend car is unplugged, and its pretend Škoda key runs out on 5 November.
test.describe('when the car isn’t plugged in, and Škoda’s key runs out soon', () => {
	test.use({ baseURL: PRETEND_CAR_URL });

	for (const theme of ['day', 'evening']) {
		const name = (part: string) => `${part}${theme === 'day' ? '' : '-evening'}.png`;

		test(`the Energy card has the range and the warning, in the ${theme} theme`, async ({ page }) => {
			await page.goto(`/?theme=${theme}`);
			const card = page.locator('.card').filter({ has: page.locator('a[href="/energy"]') });
			await expect(card.getByRole('img', { name: 'Car not plugged in, battery 53%, range 128 miles' })).toBeVisible();
			await expect(card).toContainText('Car key runs out 5 Nov · ask Ross');
			await page.evaluate(() => document.fonts.ready);
			await expect(card).toHaveScreenshot(name('energy-card-unplugged'));
		});

		test(`Using now has the range, in the ${theme} theme`, async ({ page }) => {
			await page.goto(`/energy?theme=${theme}`);
			const using = page.locator('section.using');
			await expect(using).toContainText('Not plugged in · 53% · 128 mi');
			await page.evaluate(() => document.fonts.ready);
			await expect(using).toHaveScreenshot(name('energy-using-unplugged'));
		});
	}
});
