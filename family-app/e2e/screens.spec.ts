// Screenshots of the To-dos and Photos screens in each theme, with sample To-dos and made-up photos, for a pull request's evidence (AB#120). Not
// compared with anything: run with SCREENSHOTS_DIR set to keep them, as `SCREENSHOTS_DIR=../shots npx playwright
// test screens`. Skipped otherwise, as in CI.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { Backend } from './backend.ts';
import { heic, scene, type Sample } from './samples.ts';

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

// The Photos screens (AB#144), as boards T to Z draw them, with made-up scenes (samples.ts).
async function photosTab(page: Page, scheme: 'light' | 'dark', backend = new Backend()) {
	await page.emulateMedia({ colorScheme: scheme });
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Photos', exact: true }).click();
	return backend;
}

async function pick(page: Page, ...samples: Sample[]) {
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: /^Add (more )?photos$/ }).click();
	await (await chooser).setFiles(samples);
}

for (const scheme of ['light', 'dark'] as const) {
	test(`the Photos screens, ${scheme}`, async ({ page }) => {
		const shot = (name: string) => page.screenshot({ path: join(DIR!, `${name}-${scheme}.png`) });
		const three = [
			await scene(0, '2026:11:28 14:12:00'),
			await scene(1, '2026:11:28 16:40:00'),
			await scene(2, '2026:11:29 10:05:00')
		];

		// V: nothing on the way.
		const backend = await photosTab(page, scheme);
		await shot('v-photos');

		// U: all added.
		const fresh = backend;
		await pick(page, ...three);
		await expect(page.getByText('All 3 added')).toBeVisible();
		await shot('u-added');

		// W: one new, one already on the Hub, one deleted and back.
		[...fresh.photos.values()][2]!.deleted = true;
		await pick(page, await scene(3, '2026:11:30 09:31:00'), three[1]!, three[2]!);
		await expect(page.getByText('1 was already on the Hub.')).toBeVisible();
		await shot('w-already');

		// X: a HEIC among them.
		await pick(page, await scene(4, '2026:11:30 18:20:00'), heic());
		await expect(page.getByText('Turn off High efficiency pictures')).toBeVisible();
		await shot('x-heic');

		// Y: the Hub is full.
		fresh.full = true;
		await pick(
			page,
			await scene(0, '2026:12:01 08:02:00', 'new-1.jpg'),
			await scene(2, '2026:12:01 08:04:00', 'new-2.jpg')
		);
		await expect(page.getByText('The Hub is full', { exact: true })).toBeVisible();
		await shot('y-full');

		// Z: no signal.
		fresh.full = false;
		fresh.down = true;
		await pick(
			page,
			await scene(3, '2026:11:29 12:48:00', 'z-1.jpg'),
			await scene(1, '2026:11:29 21:15:00', 'z-2.jpg')
		);
		await expect(page.getByText('2 photos waiting')).toBeVisible();
		await shot('z-no-signal');
	});

	test(`the Photos screen while adding, ${scheme}`, async ({ page }) => {
		// T: adding, with the second photo's upload held.
		const backend = await photosTab(page, scheme);
		backend.stallPutsAfter = 1;
		await pick(
			page,
			await scene(0, '2026:11:28 14:12:00'),
			await scene(1, '2026:11:28 16:40:00'),
			await scene(2, '2026:11:29 10:05:00')
		);
		await expect(page.getByText('Sending')).toBeVisible();
		await page.screenshot({ path: join(DIR!, `t-adding-${scheme}.png`) });
	});
}
