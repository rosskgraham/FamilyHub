// Tells the backend which release the Hub is running, so its /health can say whether the wall has a change yet
// (AB#188).
import { build } from '#lib/build.ts';
import type { BackendClient } from './auth.ts';
import { backend } from './index.ts';

const RETRY_MS = 5 * 60_000;

/**
 * Sends the version once, trying again every 5 minutes until the backend has it. Only a release does: a development
 * build has the Hub's real sign-in too, and mustn't overwrite the Pi's version. Never throws.
 */
export async function startVersionReport(
	api: BackendClient | null = backend(),
	{ release, version }: { release: boolean; version: string } = build
): Promise<void> {
	if (!release || !api) return;
	try {
		await api.request('PUT', '/hub/version', { version });
		console.log(`Told the backend the Hub runs ${version}`);
	} catch (e) {
		console.error('Couldn’t tell the backend the Hub’s version:', e instanceof Error ? e.message : e);
		// Never what keeps the Hub running, so it can stop when it's told to.
		setTimeout(() => void startVersionReport(api, { release, version }), RETRY_MS).unref();
	}
}
