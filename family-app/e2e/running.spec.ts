// Running in the family app (AB#216), against a pretend backend (backend.ts). Alex and Sam are made up.
import { expect, test, type Page } from '@playwright/test';
import { Backend, MEMBER_ID } from './backend.ts';

// Tuesday 29 December 2026, mid-morning in the UK.
const START = new Date('2026-12-29T10:00:00Z').getTime();

let backend: Backend;

/** A backend with Alex (the signed-in Member's athlete, with a 1500m PB from September), Sam with no results, and two events. */
function seed() {
	backend.addRunningEvent({ id: '1500', name: '1500m', kind: 'time', spec: null, place: 'outdoor' });
	backend.addRunningEvent({ id: 'hj', name: 'High jump', kind: 'distance', spec: null, place: 'outdoor' });
	backend.addAthlete('alex', 'Alex', MEMBER_ID);
	backend.addAthlete('sam', 'Sam');
	backend.addRunningResult({
		id: 'a1',
		athlete_id: 'alex',
		event_id: '1500',
		mark: 281.27,
		date: '2026-09-14',
		meeting: 'County Open',
		age_group: 'U16'
	});
}

async function open(page: Page) {
	await page.clock.install({ time: START });
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Running', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'PBs', level: 1 })).toBeVisible();
}

test.beforeEach(() => {
	backend = new Backend();
	backend.now = () => START;
	seed();
});

test('a Member switches athlete, adds an athlete, adds a result and sees it on the board in green', async ({
	page
}) => {
	await open(page);

	// Opens on the Member's own athlete, with the September PB, which is too old to be new.
	await expect(page.getByRole('button', { name: /^Alex/ })).toBeVisible();
	await expect(page.getByText('4:41.27')).toBeVisible();
	await expect(page.getByText('New PB')).toHaveCount(0);

	// Screen B: switch to Sam, who has no results (screen C).
	await page.getByRole('button', { name: /^Alex/ }).click();
	await page.getByRole('menuitemradio', { name: /^Sam/ }).click();
	await expect(page.getByText('No results yet', { exact: true }).first()).toBeVisible();

	// Add an athlete by name: the board moves to them.
	await page.getByRole('button', { name: /^Sam/ }).click();
	await page.getByRole('menuitem', { name: /Add an athlete/ }).click();
	await page.getByLabel('Name').fill('Jo');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('button', { name: /^Jo/ })).toBeVisible();
	expect(backend.runningSent.flat().map((op) => op.type)).toEqual(['add_athlete']);

	// Back to Alex, to add a result that beats the PB, and be told so as the mark is typed (board D).
	await page.getByRole('button', { name: /^Jo/ }).click();
	await page.getByRole('menuitemradio', { name: /^Alex/ }).click();
	await page.getByRole('button', { name: 'Add a result' }).click();
	await expect(page.getByLabel('Age group')).toHaveValue('U16');
	await page.getByLabel('Mark').fill('4:39.80');
	await expect(page.getByText('A PB, by 1.47s')).toBeVisible();
	await page.getByLabel('Meeting').fill('Winter Open');
	await page.getByRole('button', { name: 'Save' }).click();

	// On the board at once, green with New PB, and sent as one add_result.
	const card = page.locator('li', { hasText: '1500m' });
	await expect(card).toContainText('4:39.80');
	await expect(card).toContainText('New PB');
	await expect(card).toContainText('29 Dec 2026 · Winter Open');
	await expect(card).toHaveClass(/new/);
	await expect.poll(() => backend.runningSent.flat().filter((op) => op.type === 'add_result')).toHaveLength(1);
	const [added] = backend.runningSent.flat().filter((op) => op.type === 'add_result');
	expect(added).toMatchObject({
		athlete_id: 'alex',
		event_id: '1500',
		mark: 279.8,
		date: '2026-12-29',
		meeting: 'Winter Open',
		age_group: 'U16'
	});
});

test('a mark that makes no sense is said so, and cannot be saved', async ({ page }) => {
	await open(page);

	await page.getByRole('button', { name: 'Add a result' }).click();
	await page.getByLabel('Mark').fill('fast');

	await expect(page.getByText('Type it like 4:39.80')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a result added on another phone shows on the board with the live update, and is kept for no signal', async ({
	page
}) => {
	backend.live = true;
	await open(page);
	await expect.poll(() => backend.connected).toBe(1);
	await expect(page.getByText('New PB')).toHaveCount(0);

	backend.addRunningResult({
		id: 'a2',
		athlete_id: 'alex',
		event_id: 'hj',
		mark: 1.61,
		date: '2026-12-28',
		meeting: null,
		age_group: null
	});
	backend.tell('running', backend.runningSeq);

	const card = page.locator('li', { hasText: 'High jump' });
	await expect(card).toContainText('1.61m');
	await expect(card).toContainText('New PB');

	// With no signal the board is still there, from the phone's copy.
	backend.down = true;
	await page.reload();
	await page.getByRole('button', { name: 'Running', exact: true }).click();
	await expect(page.locator('li', { hasText: 'High jump' })).toContainText('1.61m');
});
