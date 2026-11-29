// The parts of scripts/review-story.mjs that can be tested without starting a reviewer: what it may do, how it's
// started, and what a failed run reports. Tested by review-story-lib.test.mjs: `node --test 'scripts/**/*.test.mjs'`.

// The reviewer may run board.mjs from the worktree's root, or from a folder or two down (backend/, app/src), as it
// often cd's into one to run the tests.
const board = ['scripts/board.mjs', '../scripts/board.mjs', '../../scripts/board.mjs'].map(
	(path) => `Bash(node ${path}:*)`
);

/** What the reviewer may do. Anything else is refused, as nobody is there to approve it. */
export const ALLOWED = [
	'Read',
	'Grep',
	'Glob',
	'Skill',
	...board,
	'Bash(gh pr view:*)',
	'Bash(gh pr diff:*)',
	'Bash(gh pr checks:*)',
	'Bash(gh pr list:*)',
	'Bash(gh pr comment:*)',
	'Bash(git log:*)',
	'Bash(git diff:*)',
	'Bash(git show:*)',
	'Bash(git status:*)',
	'Bash(git rev-parse:*)',
	'Bash(cd:*)',
	'Bash(ls:*)',
	'Bash(node --test:*)',
	'Bash(npm test:*)',
	'Bash(npm run check:*)',
	'Bash(npm run lint:*)',
	'Bash(npx vitest:*)',
	'Bash(npx playwright test:*)',
	'Bash(npx prettier --check:*)',
	'Bash(npx eslint:*)',
	'Bash(uv run pytest:*)',
	'Bash(uv run ruff check:*)',
	'Bash(uv run ruff format --check:*)',
	'Bash(uv sync:*)',
	'Bash(az bicep build:*)'
];

/**
 * What the reviewer never gets: no editing, no subagents, and no PowerShell, so it uses Bash, which ALLOWED covers
 * (one list to keep right).
 */
export const DISALLOWED = ['Edit', 'Write', 'NotebookEdit', 'Agent', 'PowerShell'];

/** The arguments that start the headless reviewer on a card's PR. */
export const reviewerArgs = (id, pr) => [
	'-p',
	`/review-story ${id} ${pr}`,
	'--output-format',
	'json',
	'--no-session-persistence',
	'--strict-mcp-config',
	'--allowedTools',
	...ALLOWED,
	'--disallowedTools',
	...DISALLOWED
];

/** Where a review's log goes: the reviewer's JSON, or the report of a run that gave none. */
export const logName = (id, pr, sha, failed = false) =>
	`AB${id}-PR${pr}-${sha.slice(0, 7)}${failed ? '-failed.txt' : '.json'}`;

const MAX_LINES = 40;

/** The last `max` lines of some output, without its trailing blank lines. */
export function lastLines(text, max = MAX_LINES) {
	const lines = (text ?? '').replace(/\s+$/, '').split(/\r?\n/);
	if (lines.length === 1 && lines[0] === '') return [];
	return lines.slice(-max);
}

/**
 * Reads a finished reviewer run, from spawnSync's result: `{ status, signal, error, stdout, stderr }` with strings.
 * Returns `{ json }` when it printed its JSON, whatever its exit code, so the log keeps what it said. Otherwise returns
 * `{ failure }`: a report of the exit code and the last 40 lines of stderr (or of stdout, if stderr is empty), to print
 * and to save as the review log.
 */
export function readReviewerRun({ status, signal, error, stdout, stderr }) {
	const out = (stdout ?? '').trim();
	if (out) {
		try {
			return { json: JSON.parse(out), raw: out };
		} catch {
			// Not JSON: reported below.
		}
	}
	const how = error
		? `could not start: ${error.message}`
		: signal
			? `was stopped by ${signal}`
			: `exited with code ${status}`;
	const [name, text] = (stderr ?? '').trim() ? ['stderr', stderr] : ['stdout', stdout];
	const lines = lastLines(text);
	const shown = lines.length
		? `Its ${name}${lines.length === MAX_LINES ? `, the last ${MAX_LINES} lines` : ''}:\n${lines.join('\n')}`
		: 'It printed nothing.';
	return { failure: `The reviewer's claude run ${how}, without its JSON. ${shown}\n` };
}
