// Sharing photos to FamilyHub from the phone's photo app (AB#144): Android POSTs them to the manifest's share_target,
// and the service worker keeps them and opens the Photos page. Here the service worker runs, as it does on a phone,
// and the share is a form POSTed the way Chrome posts one. Made-up sample images, and the pretend backend.
import { expect, test } from '@playwright/test';
import { Backend } from './backend.ts';
import { plain } from './samples.ts';

test.use({ serviceWorkers: 'allow' });

test('a share is kept by the service worker, which opens the Photos page, where the photos are added', async ({
	page
}) => {
	const backend = new Backend();
	await backend.serve(page);
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});

	// What Chrome does with a share: a multipart POST to the share target's action, a navigation the service
	// worker answers.
	const manifest = await (await page.request.get('/manifest.webmanifest')).json();
	const target = manifest.share_target;
	await page.evaluate(
		({ action, field }) => {
			const form = document.createElement('form');
			form.method = 'POST';
			form.action = action;
			form.enctype = 'multipart/form-data';
			form.id = 'share';
			const input = document.createElement('input');
			input.type = 'file';
			input.name = field;
			input.multiple = true;
			input.id = 'shared';
			form.append(input);
			document.body.append(form);
		},
		{ action: target.action, field: target.params.files[0].name }
	);
	await page
		.locator('#shared')
		.setInputFiles([await plain('jpeg', '#7fb3e8', 'sky.jpg'), await plain('png', '#f59e62', 'sunset.png')]);
	await page.evaluate(() => (document.getElementById('share') as HTMLFormElement).submit());

	await expect(page.getByRole('heading', { name: 'Photos', level: 1 })).toBeVisible();
	await expect(page.getByText('Added 2 photos')).toBeVisible();
	expect(new URL(page.url()).search).toBe('');
	expect(backend.photoAdds).toHaveLength(2);
});
