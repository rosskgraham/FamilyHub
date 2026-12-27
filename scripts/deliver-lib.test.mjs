import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { after, pick, pullRequest, signOff, stepFor } from './deliver-lib.mjs';

let ids = 1;
/** A card in a column, with these comments, oldest first. */
const card = (column, comments = [], tags = ['cloud']) => ({ id: ids++, title: 'A card', column, tags, comments });

const STARTED = 'Started\n\nBranch ab1-x.';
const BUILT = 'Built\n\nPR 215, commit 2d85ad7.';
const PASS = 'Tested: pass\n\nCommit 2d85ad7.';
const FAIL = 'Tested: fail\n\nCommit 2d85ad7.';
const QUESTION = 'Question\n\nWhich?';
const MERGED = { merged: true, draft: false };
const READY = { merged: false, draft: false };
const DRAFT = { merged: false, draft: true };

describe('what a card needs next', () => {
	test('Refined goes to Develop with the coder', () =>
		assert.deepEqual(stepFor(card('Refined')), { do: 'start', agent: 'coder', move: 'Develop' }));

	test('Refined and needs-design waits, unless it has a Design', () => {
		assert.equal(stepFor(card('Refined', [], ['cloud', 'Needs-Design'])).do, 'wait');
		assert.equal(stepFor(card('Refined', ['Design\n\nThis.'], ['cloud', 'needs-design'])).agent, 'coder');
	});

	test('a card sent back goes to the coder, by the tester or by Ross', () => {
		assert.deepEqual(stepFor(card('Develop', [STARTED, BUILT, FAIL])), { do: 'start', agent: 'coder' });
		assert.deepEqual(stepFor(card('Develop', [STARTED, BUILT, PASS, 'Fix: too slow'])), {
			do: 'start',
			agent: 'coder'
		});
	});

	test('Develop Done goes to the tester, if it says what was built', () => {
		assert.deepEqual(stepFor(card('Develop Done', [STARTED, BUILT])), { do: 'start', agent: 'tester' });
		assert.equal(stepFor(card('Develop Done', [STARTED])).do, 'stuck');
	});

	test("an agent that started and hasn't handed over is stuck, not started again", () => {
		for (const stopped of [
			card('Develop'),
			card('Develop', [STARTED]),
			card('Develop', [STARTED, BUILT]),
			card('Develop', [STARTED, BUILT, FAIL, STARTED]),
			card('Test', [STARTED, BUILT])
		])
			assert.equal(stepFor(stopped).do, 'stuck', stopped.comments.join());
	});

	test('a Question waits for Ross; other cards in New need nothing', () => {
		assert.equal(stepFor(card('New', [STARTED, QUESTION])).do, 'wait');
		assert.equal(stepFor(card('New')).do, 'nothing');
	});
});

describe('signing off', () => {
	const passed = (...said) => card('Test Pass', [STARTED, BUILT, PASS, ...said]);

	test('OK is Done, once the PR is merged', () => {
		for (const ok of ['OK', 'ok', ' Ok. ', 'OK!'])
			assert.deepEqual(stepFor(passed(ok), MERGED), { do: 'done', quote: ok.trim() });
		assert.equal(stepFor(passed('OK'), READY).do, 'wait');
		assert.equal(stepFor(passed('OK'), DRAFT).do, 'wait');
		assert.equal(stepFor(passed('OK')).do, 'wait');
	});

	test('Fix: goes back to Develop, merged or not, draft or not', () => {
		const step = { do: 'fix', quote: 'Fix: the text is too small', move: 'Develop' };
		assert.deepEqual(stepFor(passed('Fix: the text is too small'), MERGED), step);
		assert.deepEqual(stepFor(passed('Fix: the text is too small')), step);
		assert.deepEqual(stepFor(passed('Fix: the text is too small'), READY), step);
		assert.deepEqual(stepFor(passed('Fix: the text is too small'), DRAFT), step);
	});

	test("it's ready to merge only if its PR isn't a draft", () => {
		const draft = 'but its PR is still a draft: mark it ready on GitHub, then merge';
		assert.deepEqual(stepFor(passed(), READY), { do: 'wait', why: 'ready to merge' });
		assert.deepEqual(stepFor(passed(), DRAFT), { do: 'wait', why: `passed, ${draft}` });
		assert.deepEqual(stepFor(passed('OK'), DRAFT), { do: 'wait', why: `signed off, ${draft}` });
	});

	test("his latest word counts, and only since the card's last test", () => {
		assert.equal(stepFor(passed('OK', 'Fix: no, wait'), MERGED).do, 'fix');
		assert.equal(stepFor(passed('Fix: this', 'OK'), MERGED).do, 'done');
		const retested = card('Test Pass', [BUILT, PASS, 'OK', 'Fix: this', BUILT, PASS]);
		assert.equal(signOff(retested), null);
		assert.equal(stepFor(retested, MERGED).do, 'wait');
	});

	test("anything else isn't a sign-off", () => {
		for (const said of ['OK but the text is small', 'Not OK', 'Looks OK', 'Fix:', 'Please fix: this', 'Okay then'])
			assert.equal(signOff(passed(said)), null, said);
	});

	test('nothing is Done without a pass newer than its last change', () => {
		for (const comments of [
			[BUILT, 'OK'],
			[BUILT, FAIL, 'OK'],
			[BUILT, PASS, BUILT, 'OK'],
			[BUILT, PASS, FAIL, 'OK']
		])
			assert.equal(stepFor(card('Test Pass', comments), MERGED).do, 'stuck', comments.join());
	});
});

describe('which card is taken on', () => {
	const back = card('Develop', [STARTED, BUILT, FAIL]);
	const built = card('Develop Done', [STARTED, BUILT]);
	const [top, second] = [card('Refined'), card('Refined')];

	test('sent back first, then waiting for the tester, then the top Refined one', () => {
		assert.equal(pick([top, second, built, back]), back);
		assert.equal(pick([top, second, built]), built);
		assert.equal(pick([top, second]), top);
	});

	test('passes over stuck cards and ones that need a design, and there may be none', () => {
		const design = card('Refined', [], ['cloud', 'needs-design']);
		assert.equal(pick([card('Develop', [STARTED]), design, second]), second);
		assert.equal(pick([card('Test', [BUILT]), card('Test Pass', [BUILT, PASS]), card('New')]), null);
	});
});

describe('after an agent stops', () => {
	test('the next agent starts', () => {
		assert.equal(after(card('Develop Done', [STARTED, BUILT]), 'coder').agent, 'tester');
		assert.equal(after(card('Develop', [STARTED, BUILT, FAIL]), 'tester').agent, 'coder');
	});

	test("it isn't started again if it left the card where it was", () => {
		assert.equal(after(card('Develop'), 'coder').do, 'stuck');
		assert.equal(after(card('Develop', [STARTED, BUILT, FAIL]), 'coder').do, 'stuck');
		assert.equal(after(card('Develop Done', [STARTED, BUILT]), 'tester').do, 'stuck');
		assert.equal(after(card('Test', [STARTED, BUILT]), 'tester').do, 'stuck');
	});

	test('it stops at Ross', () => {
		const passed = card('Test Pass', [STARTED, BUILT, PASS]);
		assert.equal(after(passed, 'tester', READY).why, 'ready to merge');
		assert.match(after(passed, 'tester', DRAFT).why, /still a draft/);
		assert.equal(after(card('New', [STARTED, BUILT, FAIL, FAIL, QUESTION]), 'tester').do, 'wait');
	});
});

test("finds the card's PR in its newest Built comment that names one", () => {
	assert.equal(pullRequest(card('Test Pass', [BUILT, 'Built\n\nPR #217, commit 6e7e2b7.', PASS])), 217);
	assert.equal(pullRequest(card('Test Pass', ['Built\n\nhttps://github.com/rosskgraham/FamilyHub/pull/9'])), 9);
	assert.equal(pullRequest(card('Test Pass', [BUILT, 'Built\n\nOnly the test changed.'])), 215);
	assert.equal(pullRequest(card('Test Pass', [PASS])), null);
});
