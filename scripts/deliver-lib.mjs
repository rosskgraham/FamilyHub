// The delivery manager's decisions (AB#186): what each card on the board needs next, from its column and comments alone.
// deliver.mjs acts on them, and /deliver starts the agents it names.

/** @typedef {{ id: number, title: string, column: string, tags: string[], comments: string[] }} Card its comments as plain text, oldest first */
/** @typedef {{ do: 'start' | 'done' | 'fix' | 'wait' | 'stuck' | 'nothing', agent?: string, move?: string, quote?: string, why?: string }} Step */

const last = (card, pattern) => card.comments.findLastIndex((text) => pattern.test(text.trim()));

const OK = /^ok[.!]?$/i;
const FIX = /^fix:\s*\S/i;
const BUILT = /^built\b/i;
const STARTED = /^started\b/i;
const PASS = /^tested: pass\b/i;
const FAIL = /^tested: fail\b/i;
const DESIGN = /^design\b/i;
const QUESTION = /^question\b/i;

/** The number of the card's PR, from its newest Built comment that names one. */
export function pullRequest(card) {
	for (const text of card.comments.filter((c) => BUILT.test(c.trim())).reverse()) {
		const [, link, number] = /\/pull\/(\d+)|\bPR\s*#?(\d+)/i.exec(text) ?? [];
		if (link ?? number) return Number(link ?? number);
	}
	return null;
}

/** What Ross said about a card in Test Pass since it was tested: OK, or Fix: and what's wrong. His latest word counts. */
export function signOff(card) {
	const tested = Math.max(last(card, PASS), last(card, FAIL));
	const [ok, fix] = [last(card, OK), last(card, FIX)];
	const said = Math.max(ok, fix);
	if (said < 0 || said < tested) return null;
	return { ok: said === ok, quote: card.comments[said].trim() };
}

/**
 * What one card needs next. An agent that has started and not handed over is never started again: that's `stuck`.
 *
 * @param {Card} card
 * @param {{ merged?: boolean, draft?: boolean }} [pr] the card's PR, for a card in Test Pass
 * @returns {Step}
 */
export function stepFor(card, pr) {
	const [built, started] = [last(card, BUILT), last(card, STARTED)];
	const sentBack = Math.max(last(card, FAIL), last(card, FIX));
	switch (card.column) {
		case 'Refined':
			if (card.tags.some((t) => t.toLowerCase() === 'needs-design') && last(card, DESIGN) < 0)
				return { do: 'wait', why: "needs a design, and the architect (AB#187) isn't built yet" };
			return { do: 'start', agent: 'coder', move: 'Develop' };
		case 'Develop':
			if (built >= 0 && sentBack > Math.max(built, started)) return { do: 'start', agent: 'coder' };
			if (built > Math.max(sentBack, started)) return { do: 'stuck', why: 'built, but not handed over or sent back' };
			if (started < 0) return { do: 'stuck', why: 'no coder has started it' };
			return { do: 'stuck', why: "the coder started and hasn't handed over" };
		case 'Develop Done':
			if (built < 0) return { do: 'stuck', why: 'has no Built comment, so the tester would refuse it' };
			return { do: 'start', agent: 'tester' };
		case 'Test':
			return { do: 'stuck', why: "the tester started and hasn't finished" };
		case 'Test Pass': {
			const said = signOff(card);
			if (said && !said.ok) return { do: 'fix', quote: said.quote, move: 'Develop' };
			if (last(card, PASS) <= Math.max(built, last(card, FAIL)))
				return { do: 'stuck', why: 'has no Tested: pass since its last change' };
			if (!pr?.merged && pr?.draft) {
				const so = said ? 'signed off' : 'passed';
				return { do: 'wait', why: `${so}, but its PR is still a draft: mark it ready on GitHub, then merge` };
			}
			if (!pr?.merged) return { do: 'wait', why: said ? "signed off, but its PR isn't merged" : 'ready to merge' };
			return said
				? { do: 'done', quote: said.quote }
				: { do: 'wait', why: 'merged: check it, then comment OK or Fix:' };
		}
		case 'New':
			return last(card, QUESTION) >= 0 ? { do: 'wait', why: 'has a Question to answer' } : { do: 'nothing' };
		default:
			return { do: 'nothing' };
	}
}

const PLACE = ['Develop', 'Develop Done', 'Refined'];

/** The card to take on: sent back first, then waiting for the tester, then the top Refined one. In the board's order. */
export function pick(cards) {
	for (const column of PLACE) {
		const card = cards.find((c) => c.column === column && stepFor(c).do === 'start');
		if (card) return card;
	}
	return null;
}

/** What to do with a card, and its PR, once an agent has stopped. One that left the card where it was isn't started again. */
export function after(card, agent, pr) {
	const step = stepFor(card, pr);
	if (step.do === 'start' && step.agent === agent)
		return { do: 'stuck', why: `the ${agent} stopped without moving it on` };
	return step;
}
