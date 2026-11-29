import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
	ALLOWED,
	DISALLOWED,
	endOfReview,
	findPr,
	lastLines,
	logName,
	prepareReviewWorktree,
	readReviewerRun,
	reviewerArgs,
	reviewWorktreePath
} from './review-story-lib.mjs';

describe("the reviewer's tools", () => {
	test('it can post its verdict with board.mjs from the root, or a folder or two down', () => {
		for (const path of ['scripts/board.mjs', '../scripts/board.mjs', '../../scripts/board.mjs'])
			assert.ok(ALLOWED.includes(`Bash(node ${path}:*)`), path);
	});

	test('it can check the backend is formatted, and run the scripts tests, as CI does', () => {
		assert.ok(ALLOWED.includes('Bash(uv run ruff format --check:*)'));
		assert.ok(ALLOWED.includes('Bash(node --test:*)'));
	});

	test("it can't use PowerShell, so it uses Bash, which the allow-list covers", () => {
		assert.ok(DISALLOWED.includes('PowerShell'));
		assert.ok(!ALLOWED.some((tool) => tool.startsWith('PowerShell')));
	});

	test("it can't edit, write or start subagents", () => {
		for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Agent']) assert.ok(DISALLOWED.includes(tool), tool);
		assert.ok(!ALLOWED.some((tool) => DISALLOWED.includes(tool)));
	});

	test('nothing in the allow-list lets it commit, push or merge', () => {
		assert.ok(!ALLOWED.some((tool) => /git (commit|push|merge)|gh pr merge/.test(tool)));
	});

	test('the launcher passes both lists to claude', () => {
		const args = reviewerArgs(53, 160);
		assert.deepEqual(args.slice(0, 2), ['-p', '/review-story 53 160']);
		const allowed = args.indexOf('--allowedTools');
		const disallowed = args.indexOf('--disallowedTools');
		assert.deepEqual(args.slice(allowed + 1, disallowed), ALLOWED);
		assert.deepEqual(args.slice(disallowed + 1), DISALLOWED);
	});
});

describe("the review's log", () => {
	test('is named after the card, the PR and the commit', () => {
		assert.equal(logName(53, 160, 'cf2078e1234'), 'AB53-PR160-cf2078e.json');
		assert.equal(logName(53, 160, 'cf2078e1234', true), 'AB53-PR160-cf2078e-failed.txt');
	});
});

describe('reading a finished reviewer run', () => {
	test('a run that printed its JSON gives the JSON, even with a non-zero exit code', () => {
		const stdout = '{"result":"Approved","total_cost_usd":1.5}\n';
		assert.deepEqual(readReviewerRun({ status: 1, stdout, stderr: 'warning' }), {
			json: { result: 'Approved', total_cost_usd: 1.5 },
			raw: stdout.trim()
		});
	});

	test('a run without JSON reports its exit code and stderr', () => {
		const { failure, json } = readReviewerRun({ status: 1, stdout: '', stderr: 'API Error: 529 Overloaded\n' });
		assert.equal(json, undefined);
		assert.equal(
			failure,
			"The reviewer's claude run exited with code 1, without its JSON. Its stderr:\nAPI Error: 529 Overloaded\n"
		);
	});

	test('only the last 40 lines of a long stderr are kept', () => {
		const stderr = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n');
		const { failure } = readReviewerRun({ status: 2, stdout: '', stderr });
		assert.match(failure, /exited with code 2/);
		assert.match(failure, /Its stderr, the last 40 lines:\nline 61\n/);
		assert.match(failure, /line 100\n$/);
		assert.doesNotMatch(failure, /line 60\n/);
	});

	test("output that isn't JSON is reported, from stdout when stderr is empty", () => {
		const { failure } = readReviewerRun({ status: 0, stdout: 'Not logged in', stderr: '' });
		assert.equal(
			failure,
			"The reviewer's claude run exited with code 0, without its JSON. Its stdout:\nNot logged in\n"
		);
	});

	test('a run that printed nothing says so', () => {
		const { failure } = readReviewerRun({ status: 1, stdout: '', stderr: '' });
		assert.match(failure, /exited with code 1, without its JSON\. It printed nothing\.\n$/);
	});

	test('a run that was killed, or never started, says so', () => {
		assert.match(
			readReviewerRun({ status: null, signal: 'SIGTERM', stdout: '', stderr: '' }).failure,
			/stopped by SIGTERM/
		);
		assert.match(
			readReviewerRun({ status: null, error: new Error('spawn claude ENOENT'), stdout: '', stderr: '' }).failure,
			/could not start: spawn claude ENOENT/
		);
	});
});

describe('lastLines', () => {
	test('drops trailing blank lines, and gives nothing for no output', () => {
		assert.deepEqual(lastLines('a\r\nb\n\n'), ['a', 'b']);
		assert.deepEqual(lastLines(''), []);
		assert.deepEqual(lastLines(undefined), []);
	});
});

// A throwaway git repo with two commits, never the real checkout.
describe("the reviewer's worktree", () => {
	let root, first, second;
	const git = (args, cwd = root) =>
		execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		}).trim();

	before(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), 'review-story-test-')));
		git(['init', '--quiet']);
		writeFileSync(join(root, 'a.txt'), 'one');
		git(['add', '.']);
		git(['commit', '--quiet', '-m', 'one']);
		first = git(['rev-parse', 'HEAD']);
		writeFileSync(join(root, 'a.txt'), 'two');
		git(['commit', '--quiet', '-am', 'two']);
		second = git(['rev-parse', 'HEAD']);
	});

	after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

	/** A worktree of its own at `path` (not the main checkout's git reached from a plain folder), at `sha`. */
	const assertReadyAt = (path, sha) => {
		assert.equal(realpathSync(git(['rev-parse', '--show-toplevel'], path)), realpathSync(path));
		assert.equal(git(['rev-parse', 'HEAD'], path), sha);
		const listed = git(['worktree', 'list', '--porcelain'])
			.split('\n')
			.filter((line) => line.startsWith('worktree '))
			.map((line) => realpathSync(line.slice('worktree '.length)));
		assert.ok(listed.includes(realpathSync(path)), `${path} is registered`);
	};

	test('is at the path named after the PR and the commit', () => {
		assert.equal(
			reviewWorktreePath(root, 160, second),
			join(root, '.claude', 'worktrees', `review-160-${second.slice(0, 7)}`)
		);
	});

	test('is made afresh where an empty, unregistered folder was left', () => {
		const path = reviewWorktreePath(root, 1, second);
		mkdirSync(path, { recursive: true });
		prepareReviewWorktree(root, path, second);
		assertReadyAt(path, second);
	});

	test('is made afresh where a registered worktree is at another commit', () => {
		const path = reviewWorktreePath(root, 2, second);
		git(['worktree', 'add', '--quiet', '--detach', path, first]);
		prepareReviewWorktree(root, path, second);
		assertReadyAt(path, second);
	});

	test('is made afresh where a folder has files but no .git', () => {
		const path = reviewWorktreePath(root, 3, second);
		mkdirSync(join(path, 'app'), { recursive: true });
		writeFileSync(join(path, 'app', 'left-over.txt'), 'x');
		prepareReviewWorktree(root, path, second);
		assertReadyAt(path, second);
		assert.equal(existsSync(join(path, 'app', 'left-over.txt')), false);
		assert.ok(readdirSync(path).includes('a.txt'));
	});

	test('is made where nothing was', () => {
		const path = reviewWorktreePath(root, 4, first);
		prepareReviewWorktree(root, path, first);
		assertReadyAt(path, first);
	});

	test("refuses to remove anything that isn't a review worktree under .claude/worktrees", () => {
		const worktrees = join(root, '.claude', 'worktrees');
		const review = join(worktrees, `review-5-${second.slice(0, 7)}`);
		mkdirSync(join(worktrees, 'ab63'), { recursive: true });
		mkdirSync(join(worktrees, 'review-logs'), { recursive: true });
		writeFileSync(join(worktrees, 'review-logs', 'keep.json'), '{}');
		mkdirSync(join(root, 'elsewhere', `review-5-${second.slice(0, 7)}`), { recursive: true });
		for (const path of [
			root,
			join(root, 'a.txt'),
			worktrees,
			join(worktrees, 'ab63'),
			join(worktrees, 'review-logs'),
			join(root, 'elsewhere', `review-5-${second.slice(0, 7)}`),
			join(review, '..', 'ab63'),
			join(review, 'app')
		])
			assert.throws(() => prepareReviewWorktree(root, path, second), /Refusing/, path);
		assert.ok(existsSync(join(root, 'a.txt')));
		assert.ok(existsSync(join(worktrees, 'ab63')));
		assert.ok(existsSync(join(worktrees, 'review-logs', 'keep.json')));
		assert.ok(existsSync(join(root, 'elsewhere', `review-5-${second.slice(0, 7)}`)));
	});
});

describe('the end of a review', () => {
	const sha = 'cf2078e1234567890';
	const end = (read, extra = {}) => endOfReview({ id: 63, pr: 160, sha, read, wait: async () => {}, ...extra });

	for (const state of ['success', 'failure'])
		test(`leaves story-review alone when the reviewer set ${state}`, async () => {
			const result = await end(async () => state);
			assert.equal(result.setFailure, false);
			assert.equal(result.ok, true);
			assert.match(result.message, state === 'success' ? /approved/ : /changes requested/);
		});

	test('retries a failed read a few seconds later, and uses the status once it reads it', async () => {
		let calls = 0;
		const waits = [];
		const result = await end(
			async () => {
				calls++;
				if (calls < 3) throw new Error('network blip');
				return 'success';
			},
			{ wait: async (ms) => waits.push(ms) }
		);
		assert.equal(calls, 3);
		assert.equal(waits.length, 2);
		assert.ok(waits.every((ms) => ms >= 2000 && ms <= 10000));
		assert.equal(result.setFailure, false);
		assert.equal(result.ok, true);
	});

	test("after 3 failed reads it sets nothing, says it couldn't tell and how to check, and fails", async () => {
		let calls = 0;
		const result = await end(async () => {
			calls++;
			throw new Error('network blip');
		});
		assert.equal(calls, 3);
		assert.equal(result.setFailure, false);
		assert.equal(result.ok, false);
		assert.match(result.message, /couldn't read story-review/i);
		assert.match(result.message, /network blip/);
		assert.match(result.message, /gh pr checks 160/);
	});

	for (const state of ['pending', undefined])
		test(`sets red when story-review is ${state ?? 'missing'}, and says to look for a Review comment first`, async () => {
			const result = await end(async () => state);
			assert.equal(result.setFailure, true);
			assert.equal(result.ok, false);
			assert.match(result.message, /Review comment on AB#63/);
			assert.match(result.message, /node scripts\/board\.mjs status cf2078e1234567890 success/);
			assert.match(result.message, /run it again/i);
		});
});

describe("finding the card's PR", () => {
	/** A fake gh that answers pr view and pr list from the given PRs, and records what it was asked. */
	function fakeGh(prs) {
		const calls = [];
		const gh = (args) => {
			calls.push(args);
			if (args[1] === 'view') return prs.find((pr) => String(pr.number) === args[2]);
			if (args[1] === 'list') return prs.filter((pr) => pr.state === 'OPEN');
			throw new Error(`unexpected gh ${args.join(' ')}`);
		};
		return { gh, calls };
	}

	test('uses the one open PR that mentions the card', () => {
		const { gh, calls } = fakeGh([{ number: 170, headRefOid: 'abc', state: 'OPEN' }]);
		assert.deepEqual(findPr('40', undefined, gh), { number: 170, headRefOid: 'abc', state: 'OPEN' });
		assert.ok(calls[0].includes('AB#40'));
	});

	test('uses the PR given, if it is open', () => {
		const { gh } = fakeGh([{ number: 170, headRefOid: 'abc', state: 'OPEN' }]);
		assert.equal(findPr('40', '170', gh).number, 170);
	});

	for (const state of ['MERGED', 'CLOSED'])
		test(`refuses a ${state.toLowerCase()} PR in one line`, () => {
			const { gh } = fakeGh([{ number: 76, headRefOid: 'abc', state }]);
			assert.throws(() => findPr('38', '76', gh), { message: `PR #76 is ${state}.` });
		});

	test('refuses in one line when no open PR mentions the card', () => {
		const { gh } = fakeGh([]);
		assert.throws(() => findPr('40', undefined, gh), {
			message: 'Found 0 open PRs mentioning AB#40. Say which with --pr <number>.'
		});
	});

	test('refuses in one line when several open PRs mention the card', () => {
		const { gh } = fakeGh([
			{ number: 170, headRefOid: 'abc', state: 'OPEN' },
			{ number: 171, headRefOid: 'def', state: 'OPEN' }
		]);
		assert.throws(() => findPr('40', undefined, gh), {
			message: 'Found 2 open PRs mentioning AB#40. Say which with --pr <number>.'
		});
	});
});
