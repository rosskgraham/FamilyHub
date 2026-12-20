import { expect, test } from '@playwright/test';
import { NO_OCTOPUS_URL, NOW, PRETEND_OCTOPUS_URL } from '../playwright.config.ts';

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
