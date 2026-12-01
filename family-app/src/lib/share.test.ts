import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryInbox } from './photo-store.ts';
import { SHARE_ACTION, SHARE_FIELD, SHARED_PAGE, takeShare } from './share.ts';

const manifest = JSON.parse(readFileSync('static/manifest.webmanifest', 'utf8'));

describe('the share target (AB#144)', () => {
	it('is in the manifest: a multipart POST of JPEG, PNG and WebP files', () => {
		expect(manifest.share_target).toEqual({
			action: SHARE_ACTION,
			method: 'POST',
			enctype: 'multipart/form-data',
			params: {
				files: [
					{
						name: SHARE_FIELD,
						accept: ['image/jpeg', '.jpg', '.jpeg', 'image/png', '.png', 'image/webp', '.webp']
					}
				]
			}
		});
	});

	it('keeps the shared files in the inbox and sends the app to its Photos page', async () => {
		const form = new FormData();
		form.append(SHARE_FIELD, new File(['one'], 'one.jpg', { type: 'image/jpeg' }));
		form.append(SHARE_FIELD, new File(['two'], 'two.png', { type: 'image/png' }));
		form.append('title', 'not a file');
		const inbox = memoryInbox();

		const response = await takeShare(
			new Request(`https://app.example${SHARE_ACTION}`, { method: 'POST', body: form }),
			inbox
		);

		expect(response.status).toBe(303);
		expect(response.headers.get('Location')).toBe(`https://app.example${SHARED_PAGE}`);
		expect((await inbox.take()).map((file) => file.name)).toEqual(['one.jpg', 'two.png']);
	});

	it('still opens the Photos page if the share brought nothing it could read', async () => {
		const inbox = memoryInbox();
		const response = await takeShare(
			new Request(`https://app.example${SHARE_ACTION}`, { method: 'POST', body: 'x' }),
			inbox
		);

		expect(response.status).toBe(303);
		expect(await inbox.take()).toEqual([]);
	});
});
