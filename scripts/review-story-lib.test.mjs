import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ALLOWED, DISALLOWED, lastLines, logName, readReviewerRun, reviewerArgs } from './review-story-lib.mjs';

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
