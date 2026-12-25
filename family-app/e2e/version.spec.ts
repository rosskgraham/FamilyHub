// Which version the phone is running (AB#155), in the circle's menu. The service worker runs, as it does on a phone,
// since it's what opens the app with no signal. The commit is the sample one in playwright.config.ts.
import { expect, test, type Page } from '@playwright/test';
import { versionLabel } from '../src/lib/version.ts';
import { Backend } from './backend.ts';

test.use({ serviceWorkers: 'allow' });

async function open(page: Page): Promise<Backend> {
	const backend = new Backend();
	await backend.serve(page);
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
	return backend;
}

test("the circle's menu shows the version under Sign out, the same as version.json", async ({ page }) => {
	await open(page);
	const { version } = await (await page.request.get('/_app/version.json')).json();

	await page.getByRole('button', { name: /^Signed in as/ }).click();

	const line = page.getByText(/^Version \d{1,2} \w+ \d\d:\d\d · 2b82687$/);
	await expect(line).toHaveText(versionLabel(version));
	const signOut = (await page.getByRole('menuitem', { name: 'Sign out' }).boundingBox())!;
	expect((await line.boundingBox())!.y).toBeGreaterThanOrEqual(signOut.y + signOut.height);
});

test('with no signal, the menu still shows the version', async ({ page, context }) => {
	const backend = await open(page);
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});

	backend.down = true;
	await context.setOffline(true);
	await page.reload();
	await page.getByRole('button', { name: /^Signed in as/ }).click();

	await expect(page.getByText(/^Version .* · 2b82687$/)).toBeVisible();
});

test('version.json opens in the browser on a phone that has the app', async ({ page }) => {
	await open(page);
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});

	await page.goto('/_app/version.json');

	await expect(page.locator('body')).toContainText('"version"');
});
