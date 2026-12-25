// Which version of the app this is (AB#155): when it was built and its short commit, set as SvelteKit's version in
// vite.config.ts. That builds it into the app and writes the same to /_app/version.json, so the two can be compared.

/** The version's name, such as 2026-12-02T06:45:12.345Z+2b82687, or only the time when the commit isn't known. The
 * time makes two builds of one commit different versions, so phones pick up both. */
export function versionName(builtAt: Date, commit = ''): string {
	return commit ? `${builtAt.toISOString()}+${commit.slice(0, 7)}` : builtAt.toISOString();
}

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

/** The version as the circle's menu shows it, in UK time: "Version 2 Dec 06:45 · 2b82687". */
export function versionLabel(name: string): string {
	const [builtAt, commit] = name.split('+');
	if (!commit) return 'Development build';
	const built = new Date(builtAt);
	return `Version ${DAY.format(built)} ${TIME.format(built)} · ${commit}`;
}
