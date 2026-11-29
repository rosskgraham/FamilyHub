#!/usr/bin/env node
// Starts an independent review of a card's PR: /review-story in a new, headless Claude Code session, in a fresh worktree
// at the PR's latest commit. See docs/ways-of-working.md.
//
//   node scripts/review-story.mjs <id> [--pr <number>]
//
// It takes only the card's number, on purpose: the session that wrote the code can't brief the reviewer. The reviewer
// can read and run tests but not edit, commit or push. It posts its own verdict; if it doesn't set the story-review
// status, this marks it red, but it never overwrites a verdict, nor sets red when it can't read the status. Reviews run
// only when Ross asks for one. What it allows the reviewer, what it reports when the reviewer fails, how it makes the
// worktree and what it does with the status at the end are in review-story-lib.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	endOfReview,
	logName,
	prepareReviewWorktree,
	readReviewerRun,
	reviewerArgs,
	reviewWorktreePath
} from './review-story-lib.mjs';

const REPO = 'rosskgraham/FamilyHub';
const windows = process.platform === 'win32';
const here = dirname(fileURLToPath(import.meta.url));

const where = (name) =>
	new TextDecoder()
		.decode(spawnSync('where', [name]).stdout)
		.split(/\r?\n/)
		.find((p) => /\.(cmd|exe)$/i.test(p));

/** Runs a command and returns spawnSync's result, with its output as strings. */
function spawn(command, args, { cwd } = {}) {
	const exe = windows ? (where(command) ?? command) : command;
	const options = {
		cwd,
		maxBuffer: 64 * 1024 * 1024,
		stdio: ['ignore', 'pipe', 'pipe']
	};
	// Only a .cmd (npm) needs cmd.exe; its arguments here are plain words.
	const result =
		windows && /\.cmd$/i.test(exe)
			? spawnSync([exe, ...args].map((a) => `"${a}"`).join(' '), {
					...options,
					shell: true
				})
			: spawnSync(exe, args, options);
	const text = (bytes) => (bytes ? new TextDecoder().decode(bytes) : '');
	return { ...result, stdout: text(result.stdout), stderr: text(result.stderr) };
}

/** Runs a command and returns its output, failing loudly. */
function run(command, args, { cwd, quiet } = {}) {
	const result = spawn(command, args, { cwd });
	if (result.status !== 0) {
		if (quiet) return null;
		throw new Error(`${command} ${args.slice(0, 3).join(' ')} failed:\n${result.stderr || result.stdout}`);
	}
	return result.stdout;
}

const board = (...args) => run('node', [join(here, 'board.mjs'), ...args]);

function findPr(id, given) {
	if (given) return JSON.parse(run('gh', ['pr', 'view', given, '--repo', REPO, '--json', 'number,headRefOid,state']));
	const prs = JSON.parse(
		run('gh', [
			'pr',
			'list',
			'--repo',
			REPO,
			'--state',
			'open',
			'--search',
			`AB#${id}`,
			'--json',
			'number,headRefOid,state'
		])
	);
	if (prs.length !== 1)
		throw new Error(`Found ${prs.length} open PRs mentioning AB#${id}. Say which with --pr <number>.`);
	return prs[0];
}

const reviewState = (sha) =>
	JSON.parse(run('gh', ['api', `repos/${REPO}/commits/${sha}/status`])).statuses.find(
		(s) => s.context === 'story-review'
	)?.state;

const [id, flag, prArg] = process.argv.slice(2);
if (!/^\d+$/.test(id ?? '') || (flag && flag !== '--pr')) {
	console.error('Usage: node scripts/review-story.mjs <id> [--pr <number>]');
	process.exit(1);
}

const pr = findPr(id, prArg);
if (pr.state && pr.state !== 'OPEN') throw new Error(`PR #${pr.number} is ${pr.state}.`);
const sha = pr.headRefOid;
const root = resolve(run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), '..');
const worktree = reviewWorktreePath(root, pr.number, sha);
const logs = join(root, '.claude', 'worktrees', 'review-logs');
mkdirSync(logs, { recursive: true });

board('status', sha, 'pending', `Independent review of AB#${id} running`);
console.log(`Reviewing AB#${id}: PR #${pr.number} at ${sha.slice(0, 7)}, in ${worktree}`);

try {
	run('git', ['fetch', '--quiet', 'origin', `pull/${pr.number}/head`], {
		cwd: root
	});
	prepareReviewWorktree(root, worktree, sha);
	if (existsSync(join(worktree, 'app', 'package-lock.json'))) {
		console.log('Installing the app’s packages for the reviewer…');
		run('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], {
			cwd: join(worktree, 'app')
		});
	}

	console.log('Starting the reviewer. This takes several minutes.');
	const { json, raw, failure } = readReviewerRun(spawn('claude', reviewerArgs(id, pr.number), { cwd: worktree }));
	if (json) {
		const log = join(logs, logName(id, pr.number, sha));
		writeFileSync(log, raw);
		console.log(`\n${json.result}\n\nCost $${json.total_cost_usd?.toFixed(2)} · log ${log}`);
	} else {
		const log = join(logs, logName(id, pr.number, sha, true));
		writeFileSync(log, failure);
		console.error(`\n${failure}\nLog ${log}`);
	}
} catch (e) {
	console.error(e.message);
} finally {
	run('git', ['worktree', 'remove', '--force', worktree], {
		cwd: root,
		quiet: true
	});
}

const end = await endOfReview({ id, pr: pr.number, sha, read: async () => reviewState(sha) });
if (end.setFailure)
	board('status', sha, 'failure', 'The review set no verdict. See the card for a Review comment, or run it again.');
(end.ok ? console.log : console.error)(end.message);
if (!end.ok) process.exit(1);
