// What the Hub's log lines say about a failure and a length of time, so the Pi's journal shows why, and for how long.

const MAX_DEPTH = 4;

// An address in an error is cut to its origin: a path or query can hold a project or device id, or a token (ADR 0005).
const forLogs = (text: string) => text.replace(/(https?:\/\/[^/\s?#]+)[^\s]*/g, (_, origin: string) => `${origin}/…`);

function one(e: unknown): string {
	if (!(e instanceof Error)) return forLogs(String(e));
	if (e instanceof AggregateError && e.errors.length > 0 && !e.message) return e.errors.map(one).join('; ');
	const code = (e as { code?: unknown }).code;
	return forLogs(typeof code === 'string' && !e.message.startsWith(code) ? `${code} ${e.message}` : e.message);
}

/**
 * Why something failed: its message, and the causes underneath, such as undici's `ECONNRESET` under "fetch failed".
 * The cause is what tells a service that's down from the Hub's connection to it being stuck.
 */
export function whyFailed(e: unknown): string {
	let line = one(e);
	let cause = e instanceof Error ? e.cause : undefined;
	for (let depth = 1; cause !== undefined && depth < MAX_DEPTH; depth++) {
		line += ` (cause: ${one(cause)})`;
		cause = cause instanceof Error ? cause.cause : undefined;
	}
	return line;
}

/** A length of time for the logs: "40 s", "21 min" or "2 h 5 min". */
export function howLong(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
