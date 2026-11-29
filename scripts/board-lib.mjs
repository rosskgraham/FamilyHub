// The parts of scripts/board.mjs that can be tested without Azure DevOps: the columns, the boards and the rules for
// moving a card. Tested by board-lib.test.mjs: `node --test 'scripts/**/*.test.mjs'`.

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
