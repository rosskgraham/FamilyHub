// The parts of scripts/board.mjs that can be tested without Azure DevOps: the columns, the boards and the rules for
// moving a card, picking cards by tag, and what a cloud session needs. Tested by board-lib.test.mjs: `node --test 'scripts/**/*.test.mjs'`.

// Each column's state. Idea and Refined are both New; the board column says which.
export const COLUMNS = {
	Idea: 'New',
	Refined: 'New',
	Active: 'Active',
	'In review': 'Resolved',
	Done: 'Closed'
};

// Each card type's board.
export const BOARD = {
	'User Story': 'Stories',
	Bug: 'Stories',
	Feature: 'Features',
	Epic: 'Epics'
};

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

/** A card's line in `next`: its number, type and title, then its tags if it has any. */
export function nextLine(item) {
	const tags = tagsOf(item);
	const line = `#${item.id}\t${item.fields['System.WorkItemType']}\t${item.fields['System.Title']}`;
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
 * only Idea, Active and Done, and Features have no In review), so the board's own columns decide, read as `board.mjs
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
