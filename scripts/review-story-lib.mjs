// The parts of scripts/review-story.mjs that can be tested without starting a reviewer: which PR it reviews, what it may
// do, how it's started, what a failed run reports, its worktree, and what it does with story-review at the end. Tested
// by review-story-lib.test.mjs: `node --test 'scripts/**/*.test.mjs'`.

import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const REPO = 'rosskgraham/FamilyHub';
const PR_FIELDS = 'number,headRefOid,state';

/**
 * The PR to review: the one given, or the one open PR that mentions the card. Refuses, with a one-line message, a PR
 * that isn't open, no open PR, or several, so nothing starts and no status is set.
 *
 * @param {string} id the card
 * @param {string} [given] the PR number from --pr
 * @param {(args: string[]) => any} gh runs gh with these arguments and returns its JSON output, parsed
 */
export function findPr(id, given, gh) {
	let pr;
	if (given) pr = gh(['pr', 'view', given, '--repo', REPO, '--json', PR_FIELDS]);
	else {
		const prs = gh(['pr', 'list', '--repo', REPO, '--state', 'open', '--search', `AB#${id}`, '--json', PR_FIELDS]);
		if (prs.length !== 1)
			throw new Error(`Found ${prs.length} open PRs mentioning AB#${id}. Say which with --pr <number>.`);
		pr = prs[0];
	}
	if (pr.state && pr.state !== 'OPEN') throw new Error(`PR #${pr.number} is ${pr.state}.`);
	return pr;
}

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

/** Where the reviewer's worktree goes: a folder of its own, named after the PR and the commit. */
export const reviewWorktreePath = (root, pr, sha) =>
	join(root, '.claude', 'worktrees', `review-${pr}-${sha.slice(0, 7)}`);

/**
 * Makes the reviewer's worktree at `path` afresh, at `sha`, from the repo at `root`: whatever is there (a worktree at
 * another commit, an empty folder a failed run left, a folder with files but no .git) is removed first, as a folder
 * that isn't a worktree lets the reviewer's git commands reach the main checkout. Refuses any path but a review folder,
 * `.claude/worktrees/review-<pr>-<sha>`, as it deletes what it finds.
 */
export function prepareReviewWorktree(root, path, sha) {
	const worktrees = resolve(root, '.claude', 'worktrees');
	const target = resolve(path);
	if (dirname(target) !== worktrees || !/^review-\d+-[0-9a-f]{7,40}$/.test(basename(target)))
		throw new Error(`Refusing to remove ${path}: only folders under ${worktrees} named review-<pr>-<sha>.`);
	const git = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
	try {
		git('worktree', 'remove', '--force', target);
	} catch {
		// Not a registered worktree: removed below.
	}
	rmSync(target, { recursive: true, force: true, maxRetries: 3 });
	git('worktree', 'prune');
	git('worktree', 'add', '--quiet', '--detach', target, sha);
}

const READ_TRIES = 3;
const READ_DELAY_MS = 5000;

/**
 * Decides what the launcher does with story-review once the reviewer has finished, or failed. It never overwrites a
 * verdict the reviewer set, and never sets red when it can't tell: `read()` (the status for `sha`, or undefined) is
 * tried 3 times, `wait`ing a few seconds between. Returns `{ setFailure, ok, message }`: whether to set story-review
 * red, whether the launcher should exit 0, and what to print.
 */
export async function endOfReview({ id, pr, sha, read, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
	let state;
	let lastError;
	for (let attempt = 1; attempt <= READ_TRIES; attempt++) {
		try {
			state = await read();
			lastError = undefined;
			break;
		} catch (e) {
			lastError = e;
			if (attempt < READ_TRIES) await wait(READ_DELAY_MS);
		}
	}
	if (lastError)
		return {
			setFailure: false,
			ok: false,
			message:
				`Couldn't read story-review for ${sha.slice(0, 7)} after ${READ_TRIES} tries (${lastError.message}), so ` +
				`it's left as it is. Check it with gh pr checks ${pr}: if it's still pending, look for a Review comment on ` +
				`AB#${id} and set the status from it by hand, or run the review again.`
		};
	if (state === 'success' || state === 'failure')
		return {
			setFailure: false,
			ok: true,
			message: `story-review: ${state === 'success' ? 'approved' : 'changes requested'}.`
		};
	return {
		setFailure: true,
		ok: false,
		message:
			`The reviewer didn't set story-review, so it's red. Look for a Review comment on AB#${id} for ` +
			`${sha.slice(0, 7)} first: if there is one, set the status from its verdict by hand, with ` +
			`node scripts/board.mjs status ${sha} success "Approved: ..." (or failure "Changes requested: ..."). ` +
			`If there isn't, run it again.`
	};
}
