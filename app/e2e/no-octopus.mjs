// Loaded into the e2e Hub set up for a pretend Octopus account (NO_OCTOPUS_URL in playwright.config.ts), before the Hub
// starts. Every request to Octopus fails at once, as when it's down, so the Energy Section has no answer from it
// (AB#174). Nothing reaches Octopus.
const realFetch = globalThis.fetch;

/** @type {typeof fetch} */
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.hostname.endsWith('octopus.energy')) return Promise.reject(new TypeError('fetch failed'));
	return realFetch(input, init);
};
