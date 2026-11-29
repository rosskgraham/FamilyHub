import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TimedOut, timedFetch } from './timed-fetch.ts';

const servers: { close(): void }[] = [];
afterEach(() => {
	for (const s of servers.splice(0)) s.close();
});

async function listening(server: Server | ReturnType<typeof createTcpServer>): Promise<number> {
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	return (server.address() as AddressInfo).port;
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise;
	} catch (e) {
		return e;
	}
	throw new Error('it worked');
}

describe('timedFetch', () => {
	it('says it had connected when a server accepts the request and never answers', async () => {
		const port = await listening(createHttpServer(() => {}));
		const e = await failure(timedFetch(`http://127.0.0.1:${port}/never`, {}, { timeoutMs: 300 }));
		expect(e).toBeInstanceOf(TimedOut);
		expect((e as TimedOut).connected).toBe(true);
		expect((e as Error).message).toBe('Timed out after 0.3 s: connected and sent, but no answer came');
	});

	it('says it never connected when the connection is never made, here a TLS handshake that never finishes', async () => {
		const port = await listening(createTcpServer(() => {}));
		const e = await failure(timedFetch(`https://127.0.0.1:${port}/never`, {}, { timeoutMs: 300 }));
		expect(e).toBeInstanceOf(TimedOut);
		expect((e as TimedOut).connected).toBe(false);
		expect((e as Error).message).toBe('Timed out after 0.3 s: never connected');
	});

	it('keeps no address in the message, so no id or token in it reaches the logs', async () => {
		const port = await listening(createHttpServer(() => {}));
		const e = await failure(
			timedFetch(`http://127.0.0.1:${port}/devices/abc?access_token=secret`, {}, { timeoutMs: 300 })
		);
		expect(String((e as Error).message)).not.toMatch(/devices|abc|secret|127\.0\.0\.1/);
	});

	it('answers as fetch does when it works', async () => {
		const port = await listening(createHttpServer((_, res) => res.end('hello')));
		const response = await timedFetch(`http://127.0.0.1:${port}/`, {}, { timeoutMs: 1_000 });
		expect(await response.text()).toBe('hello');
	});

	it('leaves other failures as they are', async () => {
		const port = await listening(createTcpServer((socket) => socket.destroy()));
		const e = await failure(timedFetch(`http://127.0.0.1:${port}/`, {}, { timeoutMs: 1_000 }));
		expect(e).not.toBeInstanceOf(TimedOut);
		expect((e as Error).message).toBe('fetch failed');
	});
});
