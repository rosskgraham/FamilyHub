import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { NOW, TIMERS_URL } from '../playwright.config.ts';
import { player, pullBack, pullThatHits, says, startWars } from './family-wars.ts';
import * as snake from './snake.ts';

// Alarms at a time of day (AB#153): the Alarms tab of the Timers panel, and an alarm ringing. They run on the Hub the
// timer tests use, in order, each test clearing the alarms the one before set. That Hub's clock is fixed at NOW,
// Wednesday 28 October 2026, 08:15 in the UK, and the page's clock is moved on to ring one. The next-ring times, the
// clock changes and the store, including a restart, are tested in src/lib/alarms.test.ts and src/lib/server/alarms.

test.use({ baseURL: TIMERS_URL });
test.describe.configure({ mode: 'serial' });

const at = (minutes: number) => new Date(new Date(NOW).getTime() + minutes * 60_000);
const origin = { origin: TIMERS_URL };

test.beforeEach(async ({ page, request }) => {
	const { alarms } = (await (await request.get('/api/alarms')).json()) as { alarms: { id: number }[] };
	for (const { id } of alarms)
		expect((await request.delete(`/api/alarms/${id}`, { headers: origin })).status()).toBe(200);
	await page.clock.setFixedTime(new Date(NOW));
});

const add = async (request: APIRequestContext, data: { time: string; days?: number[]; name?: string }) => {
	const response = await request.post('/api/alarms', { data, headers: origin });
	expect(response.status()).toBe(201);
	return (await response.json()) as { id: number };
};

const openAlarms = async (page: Page) => {
	await page.locator('header .timer').click();
	await page.getByRole('tab', { name: 'Alarms' }).click();
	const panel = page.getByRole('dialog', { name: 'Alarms' });
	await expect(panel).toBeVisible();
	return panel;
};

const hourOf = (panel: Locator) => panel.getByTestId('alarm-hour');
const minuteOf = (panel: Locator) => panel.getByTestId('alarm-minute');

test('the hour and the minute step apart, the days and a name are chosen, and Save lists the alarm', async ({
	page
}) => {
	await page.goto('/');
	const panel = await openAlarms(page);
	await expect(hourOf(panel)).toHaveText('08');
	await expect(minuteOf(panel)).toHaveText('20');
	for (let i = 0; i < 11; i++) await panel.getByRole('button', { name: 'Later hour' }).click();
	await expect(hourOf(panel)).toHaveText('19');
	await expect(minuteOf(panel)).toHaveText('20');
	for (let i = 0; i < 20; i++) await panel.getByRole('button', { name: 'Earlier minute' }).click();
	await expect(hourOf(panel)).toHaveText('19');
	await expect(minuteOf(panel)).toHaveText('00');
	for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
		await panel.getByRole('button', { name: day, exact: true }).click();
	await panel.getByRole('button', { name: 'Leave for school' }).click();
	await panel.getByRole('button', { name: 'Save alarm' }).click();
	const row = panel.getByTestId('alarm');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('19:00');
	await expect(row).toContainText('Leave for school');
	await expect(row).toContainText('Mon–Fri · next today');
	// Saved: it survives a reload.
	await page.reload();
	await openAlarms(page);
	await expect(page.getByTestId('alarm')).toContainText('Leave for school');
});

test('holding Later minute keeps stepping until released; a short tap steps once', async ({ page }) => {
	await page.goto('/');
	const panel = await openAlarms(page);
	await page.clock.install({ time: new Date(NOW) });
	// Paused, so only runFor moves it: left running, a slow machine adds real time to the hold (AB#195).
	await page.clock.pauseAt(at(1));
	const later = panel.getByRole('button', { name: 'Later minute' });
	await later.click();
	await expect(minuteOf(panel)).toHaveText('21');
	const box = (await later.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.clock.runFor(2000);
	await page.mouse.up();
	// The press steps once, then 450 ms on it repeats every 120 ms: 21 + 1, then 12 repeats from 570 ms.
	await expect(minuteOf(panel)).toHaveText('34');
	await page.clock.runFor(2000);
	await expect(minuteOf(panel)).toHaveText('34');
	await expect(hourOf(panel)).toHaveText('08');
});

test('with no days chosen it is once, and a typed name shows', async ({ page }) => {
	await page.goto('/');
	const panel = await openAlarms(page);
	await panel.getByRole('button', { name: 'Type…' }).click();
	await page.getByRole('textbox', { name: 'Alarm name' }).fill('Swimming bag');
	await page.getByRole('dialog', { name: 'Name the alarm' }).getByRole('button', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Save alarm' }).click();
	await expect(page.getByTestId('alarm')).toContainText('Swimming bag');
	await expect(page.getByTestId('alarm')).toContainText('Once · next today');
});

test('editing starts at the alarm’s time, and a minute that is not a multiple of 5 is kept', async ({
	page,
	request
}) => {
	await add(request, { time: '07:42', days: [] });
	await page.goto('/');
	const panel = await openAlarms(page);
	await panel
		.getByTestId('alarm')
		.getByRole('button', { name: /^Change Alarm/ })
		.click();
	await expect(hourOf(panel)).toHaveText('07');
	await expect(minuteOf(panel)).toHaveText('42');
	await panel.getByRole('button', { name: 'Save changes' }).click();
	// The form is new again only once the save is done: 07:42 was listed before it, so a slow save could close the edit
	// opened next (AB#210).
	await expect(panel.getByRole('button', { name: 'Save alarm' })).toBeVisible();
	await expect(panel.getByTestId('alarm')).toContainText('07:42');
	await panel
		.getByTestId('alarm')
		.getByRole('button', { name: /^Change Alarm/ })
		.click();
	await panel.getByRole('button', { name: 'Delete' }).click();
	await expect(panel.getByTestId('alarm')).toHaveCount(0);
});

test('the switch turns an alarm off without losing it, and on again; tapping it edits it; Delete removes it', async ({
	page,
	request
}) => {
	await add(request, { time: '19:00', days: [2], name: 'Bins out' });
	await page.goto('/');
	const panel = await openAlarms(page);
	const row = panel.getByTestId('alarm');
	const toggle = row.getByRole('switch');
	await expect(toggle).toBeChecked();
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await expect(row).toContainText('Wednesdays · off');
	await toggle.click();
	await expect(toggle).toBeChecked();
	await expect(row).toContainText('Wednesdays · next today');

	await row.getByRole('button', { name: /^Change Bins out/ }).click();
	await expect(hourOf(panel)).toHaveText('19');
	await expect(minuteOf(panel)).toHaveText('00');
	await panel.getByRole('button', { name: 'Later minute' }).click();
	await panel.getByRole('button', { name: 'Save changes' }).click();
	await expect(row).toContainText('19:01');
	await expect(row).toContainText('Bins out');

	await row.getByRole('button', { name: /^Change Bins out/ }).click();
	await panel.getByRole('button', { name: 'Delete' }).click();
	await expect(panel.getByTestId('alarm')).toHaveCount(0);
	await expect(panel).toContainText('No alarms set');
});

test('each alarm has a pencil that opens it, the row does too, and the hint shows only with alarms (AB#189)', async ({
	page,
	request
}) => {
	await page.goto('/');
	let panel = await openAlarms(page);
	await expect(panel).toContainText('No alarms set');
	await expect(panel.getByText('Tap an alarm to change or delete it')).toHaveCount(0);
	await page.keyboard.press('Escape');

	await add(request, { time: '19:00', days: [2], name: 'Bins out' });
	await add(request, { time: '07:30', days: [], name: 'Swimming' });
	await page.goto('/');
	panel = await openAlarms(page);
	await expect(panel.getByText('Tap an alarm to change or delete it')).toBeVisible();
	await expect(panel.getByText('No alarms set')).toHaveCount(0);

	// The pencil, named for its alarm, opens it as Change alarm with its time, days and name.
	await panel.getByRole('button', { name: 'Change Bins out at 19:00' }).click();
	await expect(panel.getByRole('heading', { name: 'Change alarm' })).toBeVisible();
	await expect(hourOf(panel)).toHaveText('19');
	await expect(minuteOf(panel)).toHaveText('00');
	await expect(panel.getByRole('button', { name: /^Wednesday/ })).toHaveAttribute('aria-pressed', 'true');
	await expect(panel.getByRole('button', { name: 'Bins out', exact: true })).toHaveAttribute('aria-pressed', 'true');

	// Cancel leaves it as it was.
	await panel.getByRole('button', { name: 'Cancel' }).click();
	await expect(panel.getByRole('heading', { name: 'New alarm' })).toBeVisible();
	await expect(panel.getByTestId('alarm')).toHaveCount(2);

	// Tapping the rest of the row does the same.
	await panel.getByTestId('alarm').filter({ hasText: 'Swimming' }).locator('.info').click();
	await expect(panel.getByRole('heading', { name: 'Change alarm' })).toBeVisible();
	await expect(hourOf(panel)).toHaveText('07');
	await expect(minuteOf(panel)).toHaveText('30');

	// Delete, with its bin, removes it and the left side goes back to New alarm.
	await expect(panel.getByRole('button', { name: 'Delete' }).locator('svg')).toBeVisible();
	await panel.getByRole('button', { name: 'Delete' }).click();
	await expect(panel.getByRole('heading', { name: 'New alarm' })).toBeVisible();
	await expect(panel.getByTestId('alarm')).toHaveCount(1);
	await expect(panel.getByTestId('alarm')).toContainText('Bins out');
});

test('the Alarms tab, in the Day and Evening themes, as in mockup F', async ({ page, request }) => {
	await add(request, { time: '08:15', days: [0, 1, 2, 3, 4], name: 'Leave for school' });
	await add(request, { time: '19:00', days: [2], name: 'Bins out' });
	await page.goto('/');
	await openAlarms(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('alarm-panel.png');
	await page.goto('/?theme=evening');
	await openAlarms(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('alarm-panel-evening.png');
});

test('a long alarm name shortens beside the pencil and switch, and an alarm being changed is outlined (AB#189)', async ({
	page,
	request
}) => {
	await add(request, { time: '08:15', days: [0, 1, 2, 3, 4], name: 'Leave for school now' });
	await add(request, { time: '19:00', days: [2], name: 'Bins out' });
	await page.goto('/');
	const panel = await openAlarms(page);
	await panel.getByRole('button', { name: 'Change Leave for school now at 08:15' }).click();
	for (const row of await panel.getByTestId('alarm').all()) {
		const [box, pencil, toggle] = await Promise.all([
			row.boundingBox(),
			row.locator('.pencil').boundingBox(),
			row.getByRole('switch').boundingBox()
		]);
		expect(pencil!.x + pencil!.width).toBeLessThanOrEqual(toggle!.x);
		expect(toggle!.x + toggle!.width).toBeLessThanOrEqual(box!.x + box!.width);
	}
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('alarm-panel-changing.png');
});

test('an alarm is a time, days 0 to 6 and a name of 20 characters at most', async ({ request }) => {
	const post = (data: unknown) => request.post('/api/alarms', { data, headers: origin });
	for (const data of [
		{},
		{ time: '8:15' },
		{ time: '24:00' },
		{ time: '08:15', days: [7] },
		{ time: '08:15', days: 'x' }
	])
		expect((await post(data)).status()).toBe(400);
	expect((await post({ time: '08:15', name: 'x'.repeat(21) })).status()).toBe(400);
	expect((await request.delete('/api/alarms/99999', { headers: origin })).status()).toBe(404);
});

test.describe('an alarm rings', () => {
	const ringingScreen = (page: Page) => page.getByRole('alertdialog');

	test('at its time over everything, with a bell, Alarm and the time, +5 min and Stop; Stop switches a once alarm off', async ({
		page,
		request
	}) => {
		await add(request, { time: '08:30', name: 'Bins out' });
		await page.goto('/');
		await expect(ringingScreen(page)).toBeHidden();
		await page.clock.setFixedTime(at(15 + 0.2));
		const ringing = ringingScreen(page);
		await expect(ringing).toContainText('Alarm 08:30');
		await expect(ringing).toContainText('Bins out · rang 0:12 ago');
		await expect(ringing.getByRole('button', { name: '+5 min' })).toBeVisible();
		expect(await ringing.boundingBox()).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080 });
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot('alarm-ringing.png');
		await ringing.getByRole('button', { name: 'Stop' }).click();
		await expect(ringing).toBeHidden();
		// A once alarm is off now, but still listed.
		await page.reload();
		await openAlarms(page);
		await expect(page.getByTestId('alarm').getByRole('switch')).not.toBeChecked();
	});

	test('a repeating alarm waits for its next day after Stop; +5 min rings it again later', async ({
		page,
		request
	}) => {
		await add(request, { time: '08:16', days: [0, 1, 2, 3, 4] });
		await page.goto('/');
		await page.clock.setFixedTime(at(2));
		await ringingScreen(page).getByRole('button', { name: '+5 min' }).click();
		await expect(ringingScreen(page)).toBeHidden();
		// The server's clock stands at NOW, so +5 min rings it again at 08:20.
		await page.clock.setFixedTime(at(5.5));
		await expect(ringingScreen(page)).toContainText('Alarm 08:16');
		await ringingScreen(page).getByRole('button', { name: 'Stop' }).click();
		await expect(ringingScreen(page)).toBeHidden();
		await page.reload();
		await openAlarms(page);
		await expect(page.getByTestId('alarm')).toContainText('Mon–Fri · next tomorrow');
	});

	test('clears itself 30 minutes after it rang', async ({ page, request }) => {
		await add(request, { time: '08:16', days: [0, 1, 2, 3, 4] });
		await page.goto('/');
		await page.clock.setFixedTime(at(10));
		await expect(ringingScreen(page)).toBeVisible();
		await page.clock.setFixedTime(at(1 + 30));
		await expect(ringingScreen(page)).toBeHidden();
	});

	test('a switched-off alarm does not ring', async ({ page, request }) => {
		const { id } = await add(request, { time: '08:16' });
		expect((await request.patch(`/api/alarms/${id}`, { data: { enabled: false }, headers: origin })).status()).toBe(
			200
		);
		await page.goto('/');
		await page.clock.setFixedTime(at(10));
		await page.waitForTimeout(1500);
		await expect(ringingScreen(page)).toBeHidden();
	});

	test('rings in the Sleep colours over Sleep', async ({ page, request }) => {
		await add(request, { time: '23:30' });
		await page.goto('/');
		await page.clock.setFixedTime(new Date('2026-10-28T23:30:12Z'));
		await expect(ringingScreen(page)).toContainText('Alarm 23:30');
		await expect(page.locator('#ringing')).toHaveClass(/night/);
	});
});

test('an alarm ringing drops a try at Stop the clock, and it isn’t used up', async ({ page, request }) => {
	await add(request, { time: '08:16' });
	await page.goto('/games/clock/sam');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
	await page.clock.setFixedTime(at(1));
	await page.locator('#ringing').getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator('#ringing')).toBeHidden();
	await expect(page.getByRole('status')).toHaveText('That try was interrupted, so it isn’t used up.');
	await page.goto('/games/clock');
	await expect(page.getByRole('listitem').filter({ hasText: 'Sam' })).toContainText('Not played yet');
});

test('an alarm ringing drops a pull in Family Wars without throwing, and keeps the turn', async ({ page, request }) => {
	await add(request, { time: '08:16' });
	await page.goto('/games/wars');
	await startWars(page, 'Maya', 'Leo');
	await pullBack(page, pullThatHits(1));
	await page.clock.setFixedTime(at(1));
	const ringing = page.locator('#ringing');
	await expect(ringing).toBeVisible();
	await page.mouse.up();
	await ringing.getByRole('button', { name: 'Stop' }).click();
	await expect(ringing).toBeHidden();
	await expect(says(page)).toHaveText('Leo: pull back and let go');
	for (const name of ['Maya', 'Leo'])
		await expect(player(page, name).getByRole('img', { name: '3 hearts' })).toBeVisible();

	// The same pull, let go once it's quiet, throws.
	await pullBack(page, pullThatHits(1));
	await page.mouse.up();
	await expect(says(page)).toHaveText('Splat! Maya is hit');
});

test('an alarm ringing holds Snake still, and once stopped it counts down before carrying on', async ({
	page,
	request
}) => {
	await add(request, { time: '08:16' });
	await page.goto('/games/snake');
	await snake.start(page, 'Guest', [[0, 0]]);
	await page.clock.setFixedTime(at(1));
	const ringing = page.locator('#ringing');
	await expect(ringing).toBeVisible();
	const held = await snake.bodyPixels(page);
	await page.waitForTimeout(1000);
	expect((await snake.bodyPixels(page)) === held, 'the snake keeps still').toBe(true);
	await ringing.getByRole('button', { name: 'Stop' }).click();
	await expect(ringing).toBeHidden();
	await expect(snake.region(page).getByRole('status')).toHaveText(/[321]/);
	await expect.poll(async () => (await snake.bodyPixels(page)) === held).toBe(false);
});
