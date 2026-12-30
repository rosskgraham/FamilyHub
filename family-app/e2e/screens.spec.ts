// Screenshots of the To-dos and Photos screens in each theme, with sample To-dos and made-up photos, for a pull request's evidence (AB#120). Not
// compared with anything: run with SCREENSHOTS_DIR set to keep them, as `SCREENSHOTS_DIR=../shots npx playwright
// test screens`. Skipped otherwise, as in CI.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { Backend, MEMBER_ID } from './backend.ts';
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

// The Hub's photos on the phone (AB#147), as boards AA, AC, AD and AF draw them, with made-up scenes.
for (const scheme of ['light', 'dark'] as const) {
	test(`the Hub's photos screens, ${scheme}`, async ({ page }) => {
		const shot = (name: string) => page.screenshot({ path: join(DIR!, `${name}-${scheme}.png`) });
		const backend = new Backend();
		for (let n = 0; n < 14; n++) {
			const day = String(29 - n).padStart(2, '0');
			const taken = `2026:11:${day} 1${n % 10}:00:00`;
			backend.addPhoto(
				`p-${n}`,
				(await scene(n, taken)).buffer,
				`2026-11-${day}T1${n % 10}:00:00`,
				n === 3 ? 'ross' : 'other'
			);
		}
		await photosTab(page, scheme, backend);
		const grid = page.getByRole('list', { name: 'On the Hub' });
		await expect(grid.locator('img')).not.toHaveCount(0);
		await page.waitForTimeout(500);
		await shot('aa-hub-photos');

		await grid.getByRole('button').nth(3).click();
		await expect(page.getByRole('region', { name: 'Photo' })).toContainText('4 of 14');
		await page.waitForTimeout(300);
		await shot('ac-one-photo');

		await page.getByRole('button', { name: 'Delete' }).click();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		await page.waitForTimeout(300);
		await shot('ad-deleted');

		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(grid.getByRole('button')).toHaveCount(14);
		// The restore has reached the backend, and the phone has caught up, before the signal goes.
		await expect.poll(() => backend.photoChanges.length).toBe(2);
		await page.waitForTimeout(300);
		backend.down = true;
		await grid.getByRole('button').nth(4).click();
		await page.getByRole('button', { name: 'Delete' }).click();
		await expect(page.getByText("1 delete will send when you're back online.")).toBeVisible();
		await shot('af-no-signal');
	});
}

// The Running screens (AB#216), as boards A to D draw them, with made-up athletes (Alex and Sam), events and marks.
for (const scheme of ['light', 'dark'] as const) {
	test(`the Running screens, ${scheme}`, async ({ page }) => {
		const backend = new Backend();
		backend.now = () => new Date('2026-12-29T10:00:00Z').getTime();
		const events = [
			['1500', '1500m', 'time', null, 'outdoor'],
			['800', '800m', 'time', null, 'outdoor'],
			['80h', '80m hurdles', 'time', '84cm', 'outdoor'],
			['hj', 'High jump', 'distance', null, 'outdoor'],
			['pr', 'parkrun 5k', 'time', null, 'road']
		] as const;
		for (const [id, name, kind, spec, place] of events) backend.addRunningEvent({ id, name, kind, spec, place });
		backend.addAthlete('alex', 'Alex', MEMBER_ID);
		backend.addAthlete('sam', 'Sam');
		const marks: [string, string, number, string, string][] = [
			['1500', 'r1', 281.27, '2026-12-20', 'County Open'],
			['800', 'r2', 134.9, '2026-08-23', 'Club Open'],
			['80h', 'r3', 12.64, '2026-08-09', 'League match 4'],
			['hj', 'r4', 1.58, '2026-07-19', 'League match 3'],
			['pr', 'r5', 1132, '2026-12-05', 'Riverside parkrun']
		];
		for (const [event_id, id, mark, date, meeting] of marks) {
			backend.addRunningResult({
				id,
				athlete_id: 'alex',
				event_id,
				mark,
				date,
				meeting,
				age_group: event_id === 'pr' ? null : 'U16'
			});
		}
		const shot = (name: string) => page.screenshot({ path: join(DIR!, `${name}-${scheme}.png`) });

		await page.emulateMedia({ colorScheme: scheme });
		await page.clock.install({ time: backend.now() });
		await backend.serve(page);
		await page.goto('/');
		await page.getByRole('button', { name: 'Running', exact: true }).click();
		await expect(page.getByText('4:41.27')).toBeVisible();
		await shot('running-a-board');

		await page.getByRole('button', { name: /^Alex/ }).click();
		await shot('running-b-athletes');
		await page.getByRole('menuitemradio', { name: /^Sam/ }).click();
		await shot('running-c-no-results');

		await page.getByRole('button', { name: /^Sam/ }).click();
		await page.getByRole('menuitemradio', { name: /^Alex/ }).click();
		await page.getByRole('button', { name: 'Add a result' }).click();
		await page.getByLabel('Mark').fill('4:39.80');
		await page.getByLabel('Meeting').fill('Winter Open');
		await expect(page.getByText('A PB, by 1.47s')).toBeVisible();
		await page.getByLabel('Mark').blur();
		await shot('running-d-add-a-result');
	});
}
