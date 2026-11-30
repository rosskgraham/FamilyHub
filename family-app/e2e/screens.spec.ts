// Screenshots of the To-dos screens in each theme, with sample To-dos, for a pull request's evidence (AB#120). Not
// compared with anything: run with SCREENSHOTS_DIR set to keep them, as `SCREENSHOTS_DIR=../shots npx playwright
// test screens`. Skipped otherwise, as in CI.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { Backend } from './backend.ts';

const DIR = process.env.SCREENSHOTS_DIR;
test.skip(!DIR, 'Set SCREENSHOTS_DIR to take the screenshots');

async function open(page: Page, scheme: 'light' | 'dark') {
	const backend = new Backend();
	backend.now = () => new Date('2026-11-27T10:00:00Z').getTime();
	backend.add({ id: 'car', text: 'Renew the car insurance', due: '2026-11-24' });
	backend.add({ id: 'meter', text: 'Enter meter readings', due: '2026-11-26', repeat: 'FREQ=MONTHLY;BYMONTHDAY=26' });
	backend.add({ id: 'bins', text: 'Put the bins out', due: '2026-11-27', repeat: 'FREQ=WEEKLY;BYDAY=FR' });
	backend.add({ id: 'window', text: 'Pay the window cleaner', due: '2026-11-27' });
	backend.add({ id: 'books', text: 'Return library books' });
	backend.add({ id: 'gate', text: 'Fix the gate latch' });
	backend.add({ id: 'mot', text: 'Book the car’s MOT', due: '2026-11-30' });
	backend.add({ id: 'filter', text: 'Change the water filter', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' });
	await page.emulateMedia({ colorScheme: scheme });
	await page.clock.install({ time: backend.now() });
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'To-dos', exact: true }).click();
	await expect(page.getByText('Renew the car insurance')).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
	test(`the To-dos screens, ${scheme}`, async ({ page }) => {
		const shot = (name: string) => page.screenshot({ path: join(DIR!, `${name}-${scheme}.png`) });
		await open(page, scheme);
		await shot('a-todos');

		await page.getByRole('button', { name: 'Add a To-do' }).click();
		await page.getByLabel('To-do', { exact: true }).fill('Change the water filter');
		await page.getByLabel('Date', { exact: true }).fill('2026-12-07');
		await page.getByRole('button', { name: /^Repeat/ }).click();
		await page.getByRole('radio', { name: 'Every month on the first Monday' }).click();
		await shot('c-repeat');
		await page.getByRole('button', { name: 'Done' }).click();
		await page.getByLabel('To-do', { exact: true }).blur();
		await shot('b-adding');
		await page.getByRole('button', { name: 'Cancel' }).click();

		const bins = page.locator('li li', { hasText: 'Put the bins out' });
		const box = (await bins.boundingBox())!;
		await page.mouse.move(box.x + 60, box.y + box.height / 2);
		await page.mouse.down();
		for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 60 + i * 25, box.y + box.height / 2);
		await page.mouse.up();
		await expect(page.getByRole('dialog')).toBeVisible();
		// The row slides back under the sheet.
		await page.waitForTimeout(400);
		await shot('d-skip-or-stop');
		await page.getByRole('button', { name: 'Cancel' }).click();

		await page.getByRole('button', { name: 'Shopping', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
		await shot('shopping-tabs');
	});
}
