import { describe, expect, it } from 'vitest';
import { announceAlexa, announceListChanged } from '#lib/server/changes.ts';
import { GET } from './+server.ts';

describe('GET /api/changes', () => {
	it('sends a message each time a list changes, until the screen goes', async () => {
		const response = (await GET({} as Parameters<typeof GET>[0])) as Response;
		expect(response.headers.get('content-type')).toBe('text/event-stream');
		const reader = response.body!.getReader();

		announceListChanged('shopping');
		const { value } = await reader.read();
		expect(new TextDecoder().decode(value)).toBe('data: {"list":"shopping"}\n\n');

		await reader.cancel();
		expect(() => announceListChanged('shopping')).not.toThrow();
	});

	it('sends each Alexa message as its own event, beside the list messages (AB#164)', async () => {
		const response = (await GET({} as Parameters<typeof GET>[0])) as Response;
		const reader = response.body!.getReader();
		const next = async () => new TextDecoder().decode((await reader.read()).value);

		announceAlexa('started');
		expect(await next()).toBe('data: {"alexa":"started"}\n\n');
		announceListChanged('shopping');
		expect(await next()).toBe('data: {"list":"shopping"}\n\n');
		announceAlexa('ended');
		expect(await next()).toBe('data: {"alexa":"ended"}\n\n');

		await reader.cancel();
		expect(() => announceAlexa('started')).not.toThrow();
	});
});
