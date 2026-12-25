// The parts of scripts/board.mjs that can be tested without Azure DevOps: the columns, the boards and the rules for
// moving a card, changing the boards' columns, picking cards by tag, and what a cloud session needs. Tested by
// board-lib.test.mjs: `node --test 'scripts/**/*.test.mjs'`.

// Each column's state. Several share one; the board column says which.
export const COLUMNS = {
	New: 'New',
	Refined: 'New',
	Develop: 'Active',
	'Develop Done': 'Active',
	Test: 'Resolved',
	'Test Pass': 'Resolved',
	Done: 'Closed'
};

// Each card type's board.
export const BOARD = {
	'User Story': 'Stories',
	Bug: 'Stories',
	Feature: 'Features',
	Epic: 'Epics'
};

// Each board's columns in order: its name, the name it had before, and its rule, which shows on the board. `board.mjs
// columns --apply` makes the live boards match. A column with no rule here keeps the one it has.
export const LAYOUT = {
	Stories: [
		{ name: 'New', was: 'Idea' },
		{
			name: 'Refined',
			rule: 'Ready to build: meets the Definition of Ready in docs/ways-of-working.md. Moved here from New by Ross or /refine-story, with a Refined comment. Tag it cloud for a cloud session, or leave it for /pickup.'
		},
		{
			name: 'Develop',
			was: 'Active',
			rule: 'Being built, on a branch. Done when a PR mentioning AB#<id> is open, CI is green, and a comment says how each acceptance criterion was met and what was not checked.'
		},
		{ name: 'Develop Done', rule: 'Built, and waiting for the tester: the PR is open and CI is green.' },
		{
			name: 'Test',
			was: 'In review',
			rule: 'Being checked against its acceptance criteria, by the tester or by Ross. Anything to fix sends it back to Develop, with a comment saying what.'
		},
		{
			name: 'Test Pass',
			rule: 'Passed, and waiting for Ross: merge it, check it where it runs, then sign it off to Done, or send it back to Develop with a comment saying what to fix.'
		},
		{ name: 'Done' }
	],
	Features: [
		{ name: 'New', was: 'Idea' },
		{
			name: 'Refined',
			rule: 'Fully kitted: problem, goals and non-goals written down, decisions recorded (as an ADR where needed), and split into User Stories, the first of them Refined. Moved here from New by Ross or /refine-story.'
		},
		{ name: 'Develop', was: 'Active' },
		{ name: 'Done' }
	],
	Epics: [{ name: 'New', was: 'Idea' }, { name: 'Develop', was: 'Active' }, { name: 'Done' }]
};

/**
 * A board's columns as LAYOUT has them, to send to Azure DevOps, and what that changes. A column that's there keeps its
 * id, so its cards stay in it when it's renamed. Refuses a board with a column LAYOUT doesn't know, as leaving it out
 * would delete it and move its cards.
 *
 * @param {string} board
 * @param {any[]} live the board's columns now, as Azure DevOps has them
 * @returns {{ columns: any[], changes: string[] }}
 */
export function planColumns(board, live) {
	const changes = [];
	const used = new Set();
	const types = Object.keys(BOARD).filter((t) => BOARD[t] === board);
	const columns = LAYOUT[board].map(({ name, was, rule }) => {
		const now = live.find((c) => c.name === name) ?? live.find((c) => was && c.name === was);
		if (!now) {
			changes.push(`add ${name}`);
			return {
				name,
				itemLimit: 0,
				isSplit: false,
				description: rule ?? '',
				columnType: 'inProgress',
				stateMappings: Object.fromEntries(types.map((t) => [t, COLUMNS[name]]))
			};
		}
		used.add(now.id);
		if (now.name !== name) changes.push(`rename ${now.name} to ${name}`);
		if (rule && now.description !== rule) changes.push(`change the rule of ${name}`);
		return { ...now, name, ...(rule ? { description: rule } : {}) };
	});
	const unknown = live.filter((c) => !used.has(c.id)).map((c) => c.name);
	if (unknown.length)
		throw new Error(`The ${board} board has columns scripts/board-lib.mjs doesn't know: ${unknown.join(', ')}.`);
	return { columns, changes };
}

/** A card's tags, from the "a; b" Azure DevOps keeps them as. */
const tagsOf = (item) =>
	(item.fields['System.Tags'] ?? '')
		.split(';')
		.map((t) => t.trim())
		.filter(Boolean);

/** Whether a card has a tag, whole and in any case, as Azure DevOps compares them. */
export const hasTag = (item, tag) => tagsOf(item).some((t) => t.toLowerCase() === tag.toLowerCase());

/**
 * What `next` was asked for: a column, perhaps a card type, and perhaps a tag the cards must have or must not have.
 *
 * @param {string[]} args such as ['Refined', 'Bug', '--without-tag', 'cloud']
 * @returns {{ column?: string, type?: string, tag?: string, withoutTag?: string }}
 */
export function nextOptions(args) {
	const flags = { '--tag': 'tag', '--without-tag': 'withoutTag' };
	const options = {};
	const rest = [];
	for (let i = 0; i < args.length; i++) {
		if (!args[i].startsWith('--')) rest.push(args[i]);
		else if (!flags[args[i]]) throw new Error(`next has no ${args[i]}. It takes ${Object.keys(flags).join(' and ')}.`);
		else {
			const tag = args[i + 1]?.trim();
			if (!tag || tag.startsWith('--')) throw new Error(`${args[i]} needs a tag.`);
			options[flags[args[i++]]] = tag;
		}
	}
	const [column, type] = rest;
	return { column, type, ...options };
}

/** Whether `next` lists a card, given the tag it must have or must not have. */
export const isWanted = (item, { tag, withoutTag }) =>
	(!tag || hasTag(item, tag)) && !(withoutTag && hasTag(item, withoutTag));

const MOST_TITLE = 80;

/** A title short enough for one line: a long one is cut at the end of a word, or anywhere if it has no spaces. */
export function shortTitle(title) {
	if (title.length <= MOST_TITLE) return title;
	const cut = title.slice(0, MOST_TITLE - 1);
	const space = title.lastIndexOf(' ', MOST_TITLE - 1);
	return `${space > 0 ? title.slice(0, space).trimEnd() : cut}…`;
}

/** A card's line in `next`: its number, type and title, then its tags if it has any. */
export function nextLine(item) {
	const tags = tagsOf(item);
	const line = `#${item.id}\t${item.fields['System.WorkItemType']}\t${shortTitle(item.fields['System.Title'])}`;
	return tags.length ? `${line}\tTags: ${tags.join('; ')}` : line;
}

/**
 * The environment variables a Claude Code cloud session needs, and none anywhere else. There, a proxy adds the real
 * sign-in to requests to Azure DevOps, so the token is only a placeholder that makes the Azure CLI send a request, and
 * Node has to be told to use the proxy.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string>}
 */
export const cloudEnv = (env) =>
	env.CLAUDE_CODE_REMOTE === 'true'
		? { AZURE_DEVOPS_EXT_PAT: env.AZURE_DEVOPS_EXT_PAT || 'placeholder', NODE_USE_ENV_PROXY: '1' }
		: {};

const article = (word) => (/^[AEIOU]/i.test(word) ? 'an' : 'a');

/**
 * Moves a card to a column, refusing one its board doesn't have before changing anything. The boards differ (Epics have
 * only New, Develop and Done, and Features have no Test), so the board's own columns decide, read as `board.mjs
 * columns` reads them.
 *
 * @param {number|string} id
 * @param {string} column
 * @param {{ type: (id) => string, boardColumns: (board: string) => string[], update: (id, state: string, column:
 *   string) => any }} deps the card's type, a board's column names, and the update itself
 */
export function move(id, column, { type, boardColumns, update }) {
	if (!(column in COLUMNS)) throw new Error(`Column must be one of: ${Object.keys(COLUMNS).join(', ')}`);
	const cardType = type(id);
	const board = BOARD[cardType];
	if (!board) throw new Error(`#${id} is ${article(cardType)} ${cardType}, which has no board.`);
	const columns = boardColumns(board);
	if (!columns.includes(column))
		throw new Error(
			`#${id} is ${article(cardType)} ${cardType}, and the ${board} board has no ${column} column. ` +
				`Its columns are: ${columns.join(', ')}.`
		);
	return update(id, COLUMNS[column], column);
}
