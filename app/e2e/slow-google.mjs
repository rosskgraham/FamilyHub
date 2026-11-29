// Loaded into the e2e Hub that's signed in to a pretend Google (SLOW_GOOGLE_URL in playwright.config.ts), before the
// Hub starts. No request to Google is ever answered, not even with a time-out, so Settings stays as it is while
// Google's Calendars and lists are on their way, however long a test takes (AB#61). Nothing reaches Google.
const realFetch = globalThis.fetch;

/** @type {typeof fetch} */
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.hostname.endsWith('googleapis.com')) return new Promise(() => {});
	return realFetch(input, init);
};
