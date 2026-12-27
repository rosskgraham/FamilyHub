#!/usr/bin/env node
// The delivery manager's script (AB#186): it reads the board, does the moving, and says which agent /deliver starts next.
// The decisions are in deliver-lib.mjs. It never merges. See "Signing off" in docs/ways-of-working.md.
//
//   node scripts/deliver.mjs [id]                    acts on Ross's sign-offs, then takes on a card: this one, or the next
//   node scripts/deliver.mjs after <id> <agent>      once an agent has stopped: what the card needs next
//   node scripts/deliver.mjs report                  only what's waiting for Ross, and what's stuck
//
// The last line is START <agent> <id>, or STOP. Cloud sessions only, as the agents are. With FAMILYHUB_API_URL set to the
// backend's address, it also says which release the Hub is running.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, pick, pullRequest, stepFor } from './deliver-lib.mjs';

const REPO = 'rosskgraham/FamilyHub';
const BOARD = join(dirname(fileURLToPath(import.meta.url)), 'board.mjs');

function run(command, args, input) {
	const { status, stdout, stderr, error } = spawnSync(command, args, { input, encoding: 'utf8' });
	if (status !== 0) throw new Error(`${command} ${args.join(' ')} failed:\n${stderr || stdout || error}`);
	return stdout;
}
const board = (args, input) => run(process.execPath, [BOARD, ...args.map(String)], input);
const github = (path) => JSON.parse(run('gh', ['api', `repos/${REPO}/${path}`]));
const readCards = () => JSON.parse(board(['cards', 'cloud']));

const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const name = (card) => `#${card.id} ${card.title}`;

/** The card's PR, if it's in Test Pass, where it matters whether it's merged or still a draft. */
function prOf(card) {
	const number = card.column === 'Test Pass' && pullRequest(card);
	if (!number) return undefined;
	const { merged, draft, merge_commit_sha: commit } = github(`pulls/${number}`);
	return { number, merged, draft, commit };
}

/** The release the Hub last said it's running, or null if that can't be read. */
function hubVersion() {
	if (!process.env.FAMILYHUB_API_URL) return null;
	try {
		const url = `${process.env.FAMILYHUB_API_URL.replace(/\/+$/, '')}/health`;
		return JSON.parse(run('curl', ['-sS', '--max-time', '20', url])).hub?.version ?? null;
	} catch {
		return null;
	}
}

/** Whether a merged commit is in a release. */
function isIn(commit, version) {
	try {
		return ['ahead', 'identical'].includes(github(`compare/${commit}...v${version}?per_page=1`).status);
	} catch {
		return false;
	}
}

function signOffs(cards) {
	for (const card of cards.filter((c) => c.column === 'Test Pass')) {
		const step = stepFor(card, prOf(card));
		if (step.do === 'done') {
			board(['comment', card.id], `<p><b>Verified</b></p><p>Signed off by Ross: "${escape(step.quote)}".</p>`);
			board(['move', card.id, 'Done']);
			console.log(`Done: ${name(card)}. Ross said "${step.quote}".`);
		} else if (step.do === 'fix') {
			board(['move', card.id, step.move]);
			console.log(`Back to Develop: ${name(card)}. Ross said "${step.quote}".`);
		}
	}
}

function report(cards) {
	const version = hubVersion();
	console.log(`\nThe Hub is running ${version ?? "a release this session can't read"}.`);
	const lines = { wait: [], stuck: [] };
	for (const card of cards) {
		const pr = prOf(card);
		const step = stepFor(card, pr);
		const where = pr?.merged && version ? `; ${isIn(pr.commit, version) ? 'on the Hub' : 'not on the Hub yet'}` : '';
		lines[step.do]?.push(`- ${name(card)} (${card.column}${pr ? `, PR ${pr.number}` : ''}): ${step.why}${where}`);
	}
	console.log(['Waiting for Ross:', ...(lines.wait.length ? lines.wait : ['- nothing'])].join('\n'));
	console.log(['Stuck:', ...(lines.stuck.length ? lines.stuck : ['- nothing'])].join('\n'));
}

function stop() {
	report(readCards());
	console.log('\nSTOP');
}

/** Moves the card if its step says to, and names the agent to start. */
function start(card, step) {
	if (step.move) board(['move', card.id, step.move]);
	console.log(`${name(card)}\nSTART ${step.agent} ${card.id}`);
}

const find = (cards, id) => {
	const card = cards.find((c) => c.id === Number(id));
	if (!card) throw new Error(`#${id} isn't an open card tagged cloud.`);
	return card;
};

try {
	if (process.env.CLAUDE_CODE_REMOTE !== 'true') throw new Error('/deliver works only in a cloud session.');
	const [command, id, agent] = process.argv.slice(2);
	if (command === 'report') stop();
	else if (command === 'after') {
		if (!['coder', 'tester'].includes(agent)) throw new Error('Usage: node scripts/deliver.mjs after <id> <agent>');
		const card = readCards().find((c) => c.id === Number(id));
		const step = card ? after(card, agent, prOf(card)) : { do: 'stuck', why: 'is no longer an open card tagged cloud' };
		if (step.do === 'start') start(card, step);
		else {
			console.log(`#${id}: ${step.why ?? `is in ${card.column}`}.`);
			stop();
		}
	} else {
		if (command && !/^\d+$/.test(command)) throw new Error('Usage: node scripts/deliver.mjs [id]|after|report');
		if (command) find(readCards(), command);
		signOffs(readCards());
		const cards = readCards();
		const card = command ? cards.find((c) => c.id === Number(command)) : pick(cards);
		const step = card && stepFor(card, prOf(card));
		if (step?.do === 'start') start(card, step);
		else {
			console.log(card ? `${name(card)}: ${step.why ?? `is in ${card.column}`}.` : 'No card to take on.');
			stop();
		}
	}
} catch (e) {
	console.error(e.message);
	process.exit(1);
}
