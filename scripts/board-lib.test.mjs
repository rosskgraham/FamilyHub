import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cloudEnv, hasTag, isWanted, LAYOUT, move, nextLine, nextOptions, planColumns, shortTitle } from './board-lib.mjs';

// The boards' columns, as `board.mjs columns` reads them back from Azure DevOps.
const BOARDS = {
	Stories: ['New', 'Refined', 'Develop', 'Develop Done', 'Test', 'Test Pass', 'Done'],
	Features: ['New', 'Refined', 'Develop', 'Done'],
	Epics: ['New', 'Develop', 'Done']
};

/** A fake board: a card of the given type, and a record of what was updated. Nothing reaches Azure DevOps. */
function fakeBoard(type) {
	const updates = [];
	const asked = [];
	return {
		updates,
		asked,
		deps: {
			type: () => type,
			boardColumns: (board) => {
				asked.push(board);
				return BOARDS[board];
			},
			update: (id, state, column) => {
				updates.push({ id, state, column });
				return { fields: { 'System.BoardColumn': column, 'System.State': state } };
			}
		}
	};
}

describe('move', () => {
	test("refuses to put an Epic in Refined, naming the Epics board's columns, and changes nothing", () => {
		const board = fakeBoard('Epic');
		assert.throws(() => move(7, 'Refined', board.deps), {
			message: '#7 is an Epic, and the Epics board has no Refined column. Its columns are: New, Develop, Done.'
		});
		assert.deepEqual(board.asked, ['Epics']);
		assert.deepEqual(board.updates, []);
	});

	test('refuses to put a Feature in review the same way', () => {
		const board = fakeBoard('Feature');
		assert.throws(() => move(8, 'Test', board.deps), {
			message:
				'#8 is a Feature, and the Features board has no Test column. Its columns are: New, Refined, Develop, Done.'
		});
		assert.deepEqual(board.updates, []);
	});

	for (const type of ['User Story', 'Bug'])
		test(`moves a ${type} to all seven columns, with each column's state`, () => {
			const board = fakeBoard(type);
			const states = {
				New: 'New',
				Refined: 'New',
				Develop: 'Active',
				'Develop Done': 'Active',
				Test: 'Resolved',
				'Test Pass': 'Resolved',
				Done: 'Closed'
			};
			for (const [column, state] of Object.entries(states)) {
				const item = move(40, column, board.deps);
				assert.equal(item.fields['System.BoardColumn'], column);
				assert.deepEqual(board.updates.at(-1), { id: 40, state, column });
			}
			assert.ok(board.asked.every((b) => b === 'Stories'));
		});

	test('moves an Epic and a Feature to the columns their boards have', () => {
		for (const [type, column, state] of [
			['Epic', 'Develop', 'Active'],
			['Epic', 'Done', 'Closed'],
			['Feature', 'Refined', 'New']
		]) {
			const board = fakeBoard(type);
			move(1, column, board.deps);
			assert.deepEqual(board.updates, [{ id: 1, state, column }], `${type} to ${column}`);
		}
	});

	test("refuses a column that's on no board before reading the card", () => {
		const board = fakeBoard('User Story');
		board.deps.type = () => assert.fail('read the card');
		assert.throws(() => move(40, 'Doing', board.deps), {
			message: 'Column must be one of: New, Refined, Develop, Develop Done, Test, Test Pass, Done'
		});
	});

	test('refuses a card type that has no board', () => {
		const board = fakeBoard('Task');
		assert.throws(() => move(9, 'Develop', board.deps), { message: '#9 is a Task, which has no board.' });
		assert.deepEqual(board.updates, []);
	});
});

describe('planColumns', () => {
	// The live boards on 25 Dec 2026, before the squad's columns.
	const column = (id, name, state, columnType = 'inProgress') => ({
		id,
		name,
		columnType,
		itemLimit: 0,
		description: 'old',
		stateMappings: { 'User Story': state, Bug: state }
	});
	const before = () => [
		column('a', 'Idea', 'New', 'incoming'),
		column('b', 'Refined', 'New'),
		column('c', 'Active', 'Active'),
		column('d', 'In review', 'Resolved'),
		column('e', 'Done', 'Closed', 'outgoing')
	];

	test('renames and adds columns, keeping each id, state and place, so no card moves', () => {
		const { columns, changes } = planColumns('Stories', before());
		assert.deepEqual(
			columns.map((c) => [c.id, c.name, c.stateMappings.Bug, c.columnType]),
			[
				['a', 'New', 'New', 'incoming'],
				['b', 'Refined', 'New', 'inProgress'],
				['c', 'Develop', 'Active', 'inProgress'],
				[undefined, 'Develop Done', 'Active', 'inProgress'],
				['d', 'Test', 'Resolved', 'inProgress'],
				[undefined, 'Test Pass', 'Resolved', 'inProgress'],
				['e', 'Done', 'Closed', 'outgoing']
			]
		);
		for (const change of [
			'rename Idea to New',
			'rename Active to Develop',
			'rename In review to Test',
			'add Test Pass'
		])
			assert.ok(changes.includes(change), change);
	});

	test('keeps the rule of a column it has none for, and changes nothing the second time', () => {
		const { columns } = planColumns('Stories', before());
		assert.equal(columns[0].description, 'old');
		const again = columns.map((c, i) => ({ ...c, id: c.id ?? `new${i}` }));
		assert.deepEqual(planColumns('Stories', again), { columns: again, changes: [] });
	});

	test('refuses a board with a column it does not know, which it would delete', () => {
		assert.throws(() => planColumns('Stories', [...before(), column('f', 'Parked', 'New')]), {
			message: "The Stories board has columns scripts/board-lib.mjs doesn't know: Parked."
		});
	});

	test("every board's layout is the columns the other tests use", () => {
		for (const [board, columns] of Object.entries(LAYOUT))
			assert.deepEqual(
				columns.map((c) => c.name),
				BOARDS[board]
			);
	});
});

describe('the ways of working', () => {
	const here = dirname(fileURLToPath(import.meta.url));
	const script = readFileSync(join(here, 'board.mjs'), 'utf8');
	const doc = readFileSync(join(here, '..', 'docs', 'ways-of-working.md'), 'utf8').replace(/\r\n/g, '\n');
	// The usage lines at the top of board.mjs, each with its description.
	const header = script
		.split(/\r?\n/)
		.filter((line) => line.startsWith('//   '))
		.map((line) => line.slice(5));

	test('lists every board.mjs command, worded as in the script', () => {
		const block = header.join('\n');
		assert.ok(doc.includes('```\n' + block + '\n```'), `The doc's command list should be:\n${block}`);
	});

	test("the script's header covers every command it has", () => {
		const commands = script
			.match(/const commands = \{([^}]+)\}/)[1]
			.split(',')
			.map((c) => c.trim());
		assert.ok(commands.length >= 9);
		for (const command of commands)
			assert.ok(
				header.some((line) => line.startsWith(`node scripts/board.mjs ${command} `)),
				`${command} is missing from the header`
			);
	});
});

/** A card as Azure DevOps returns it, with these tags. */
const card = (tags) => ({
	id: 40,
	fields: {
		'System.WorkItemType': 'Bug',
		'System.Title': 'A title',
		...(tags === undefined ? {} : { 'System.Tags': tags })
	}
});

describe('next', () => {
	test('takes a column and a type, as before', () => {
		assert.deepEqual(nextOptions(['Refined']), { column: 'Refined', type: undefined });
		assert.deepEqual(nextOptions(['Refined', 'User Story']), { column: 'Refined', type: 'User Story' });
	});

	test('takes a tag to have and a tag not to have, anywhere', () => {
		assert.deepEqual(nextOptions(['Refined', '--tag', 'cloud']), { column: 'Refined', type: undefined, tag: 'cloud' });
		assert.deepEqual(nextOptions(['--without-tag', 'cloud', 'Test', '--tag', 'from-kids', 'Bug']), {
			column: 'Test',
			type: 'Bug',
			tag: 'from-kids',
			withoutTag: 'cloud'
		});
	});

	test('refuses a flag without its tag, or one it does not know', () => {
		assert.throws(() => nextOptions(['Refined', '--tag']), { message: '--tag needs a tag.' });
		assert.throws(() => nextOptions(['Refined', '--tag', '--without-tag', 'x']), { message: '--tag needs a tag.' });
		assert.throws(() => nextOptions(['Refined', '--tags', 'x']), /next has no --tags/);
	});

	test('matches a whole tag, in any case', () => {
		assert.ok(hasTag(card('from-kids; Cloud'), 'cloud'));
		assert.ok(!hasTag(card('cloudy; not-cloud'), 'cloud'));
		assert.ok(!hasTag(card(), 'cloud'));
	});

	test('lists only the cards with, or without, the tag', () => {
		assert.ok(isWanted(card('cloud'), {}));
		assert.ok(isWanted(card('cloud'), { tag: 'cloud' }));
		assert.ok(!isWanted(card(), { tag: 'cloud' }));
		assert.ok(!isWanted(card('cloud'), { withoutTag: 'cloud' }));
		assert.ok(isWanted(card(), { withoutTag: 'cloud' }));
		assert.ok(!isWanted(card('a; b'), { tag: 'a', withoutTag: 'b' }));
	});

	test("shows a card's tags, and nothing extra for a card with none", () => {
		assert.equal(nextLine(card('cloud; from-kids')), '#40\tBug\tA title\tTags: cloud; from-kids');
		assert.equal(nextLine(card()), '#40\tBug\tA title');
	});

	test('cuts a long title at the end of a word, and leaves a short one whole', () => {
		// A word ending at the 79th character fits with the "…"; one ending at the 80th doesn't.
		assert.equal(shortTitle(`${'a'.repeat(70)} ${'b'.repeat(8)} more`), `${'a'.repeat(70)} ${'b'.repeat(8)}…`);
		assert.equal(shortTitle(`${'a'.repeat(70)} ${'b'.repeat(9)} more`), `${'a'.repeat(70)}…`);
		assert.equal(shortTitle('x'.repeat(81)), `${'x'.repeat(79)}…`);
		assert.equal(shortTitle('x'.repeat(80)), 'x'.repeat(80));
	});

	test("cuts only the title, never a card's number, type or tags", () => {
		const long = card('cloud; from-kids');
		long.fields['System.Title'] = 'word '.repeat(30).trim();
		const line = nextLine(long);
		assert.ok(line.startsWith('#40\tBug\tword'));
		assert.ok(line.endsWith('…\tTags: cloud; from-kids'));
	});
});

describe('cloudEnv', () => {
	test('sets nothing outside a cloud session, whatever else is set', () => {
		assert.deepEqual(cloudEnv({}), {});
		assert.deepEqual(cloudEnv({ CLAUDE_CODE_REMOTE: 'false', AZURE_DEVOPS_EXT_PAT: 'x' }), {});
		assert.deepEqual(cloudEnv({ CLAUDE_CODE_REMOTE: '1' }), {});
	});

	test("in a cloud session, uses the proxy, with a placeholder token unless there's one", () => {
		assert.deepEqual(cloudEnv({ CLAUDE_CODE_REMOTE: 'true' }), {
			AZURE_DEVOPS_EXT_PAT: 'placeholder',
			NODE_USE_ENV_PROXY: '1'
		});
		assert.equal(cloudEnv({ CLAUDE_CODE_REMOTE: 'true', AZURE_DEVOPS_EXT_PAT: 'x' }).AZURE_DEVOPS_EXT_PAT, 'x');
	});
});
