import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { NOW, TIMERS_URL } from '../playwright.config.ts';
import { countDrawings, expectStill, picture, player, pullBack, pullThatHits, says, startWars } from './family-wars.ts';
import * as snake from './snake.ts';

// The kitchen timers (AB#151): the Timer button and the soonest timer in the header, and the Timers panel. They run
// on a Hub of their own, in order, each test clearing what the one before started. The formatting and steps are tested
// in src/lib/timers.test.ts, and the store, including a restart, in src/lib/server/timers.

test.use({ baseURL: TIMERS_URL });
test.describe.configure({ mode: 'serial' });

const at = (minutes: number) => new Date(new Date(NOW).getTime() + minutes * 60_000);

test.beforeEach(async ({ page, request }) => {
	const { timers } = (await (await request.get('/api/timers')).json()) as { timers: { id: number }[] };
	for (const { id } of timers)
		expect((await request.delete(`/api/timers/${id}`, { headers: { origin: TIMERS_URL } })).status()).toBe(200);
	await page.clock.setFixedTime(new Date(NOW));
});

const openPanel = async (page: Page) => {
	await page.locator('header .timer').click();
	const panel = page.getByRole('dialog', { name: 'Timers' });
	await expect(panel).toBeVisible();
	return panel;
};

test('the Timer button is in the header between the date and the heating, on every view', async ({ page }) => {
	for (const path of ['/', '/week', '/shopping', '/settings']) {
		await page.goto(path);
		const button = page.getByRole('button', { name: 'Timer', exact: true });
		await expect(button).toBeVisible();
		const [date, timer, heating] = await Promise.all([
			page.locator('header .when').boundingBox(),
			button.boundingBox(),
			page.locator('header .heating').boundingBox()
		]);
		expect(timer!.x).toBeGreaterThanOrEqual(date!.x + date!.width);
		expect(timer!.x + timer!.width).toBeLessThanOrEqual(heating!.x);
	}
});

test('the 10 min preset starts a timer at once, in the panel and the header', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	const row = panel.getByTestId('running-timer');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('10:00');
	await expect(row).toContainText('10 min timer');
	await expect(row).toContainText('done at 08:25');
	await expect(page.locator('header .timer')).toContainText('10:00');
	await expect(page.locator('header .timer')).toContainText('10 min timer');
});

test('− and + set the length in steps, Start starts it with a chosen name', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: 'More minutes' }).click();
	await expect(panel.getByTestId('timer-minutes')).toContainText('15');
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await expect(panel.getByTestId('timer-minutes')).toContainText('9');
	await panel.getByRole('button', { name: 'Pasta' }).click();
	await panel.getByRole('button', { name: 'Start' }).click();
	await expect(panel.getByTestId('running-timer')).toContainText('Pasta');
	await expect(panel.getByTestId('running-timer')).toContainText('9:00');
	await expect(page.locator('header .timer')).toContainText('Pasta');
});

test('hours and minutes steppers set 5 h, Start starts a 300 minute timer ending 5 hours on, read in hours (AB#211)', async ({
	page,
	request
}) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await expect(panel.getByTestId('timer-hours')).toHaveText('0h');
	await expect(panel.getByTestId('timer-minutes')).toHaveText('10min');
	for (let i = 0; i < 5; i++) await panel.getByRole('button', { name: 'More hours' }).click();
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await expect(panel.getByTestId('timer-hours')).toHaveText('5h');
	await expect(panel.getByTestId('timer-minutes')).toHaveText('0min');
	await panel.getByRole('button', { name: 'Start' }).click();
	const row = panel.getByTestId('running-timer');
	await expect(row).toContainText('5 h timer');
	await expect(row).toContainText('5 h · done at 13:15');
	await expect(row).toContainText('5:00:00');
	await expect(page.locator('header .timer')).toContainText('5 h timer');
	const { timers } = (await (await request.get('/api/timers')).json()) as {
		timers: { minutes: number; endsAt: string }[];
	};
	expect(timers).toMatchObject([{ minutes: 300, endsAt: at(300).toISOString() }]);
});

test('a length of an hour or more reads in hours in the running row', async ({ page, request }) => {
	await request.post('/api/timers', { data: { minutes: 90 }, headers: { origin: TIMERS_URL } });
	await request.post('/api/timers', { data: { minutes: 45, name: 'Bread' }, headers: { origin: TIMERS_URL } });
	await page.goto('/');
	const panel = await openPanel(page);
	await expect(panel.getByTestId('running-timer').nth(0)).toContainText('45 min · done at');
	await expect(panel.getByTestId('running-timer').nth(1)).toContainText('1 h 30 min timer');
	await expect(panel.getByTestId('running-timer').nth(1)).toContainText('1 h 30 min · done at 09:45');
});

test('Start is disabled at 0 h 0 min, and both + are disabled at 12 h', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	const start = panel.getByRole('button', { name: 'Start', exact: true });
	await expect(start).toBeEnabled();
	for (let i = 0; i < 10; i++) await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await expect(panel.getByTestId('timer-minutes')).toHaveText('0min');
	await expect(start).toBeDisabled();
	for (let i = 0; i < 12; i++) await panel.getByRole('button', { name: 'More hours' }).click();
	await expect(panel.getByTestId('timer-hours')).toHaveText('12h');
	await expect(panel.getByRole('button', { name: 'More hours' })).toBeDisabled();
	await expect(panel.getByRole('button', { name: 'More minutes' })).toBeDisabled();
	await expect(start).toBeEnabled();
});

test('a typed name, with the Hub’s keyboard, shows on the timer', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: 'Type…' }).click();
	const box = page.getByRole('textbox', { name: 'Timer name' });
	await box.fill('Rice');
	await page.getByRole('dialog', { name: 'Name the timer' }).getByRole('button', { name: 'Done' }).click();
	await panel.getByRole('button', { name: '5 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toContainText('Rice');
	await expect(page.locator('header .timer')).toContainText('Rice');
});

test('with 4 running, the presets and Start are disabled and the panel says the limit', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	for (let i = 0; i < 4; i++) await panel.getByRole('button', { name: '1 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(4);
	await expect(panel.getByRole('button', { name: '10 min', exact: true })).toBeDisabled();
	await expect(panel.getByRole('button', { name: 'Start' })).toBeDisabled();
	await expect(panel).toContainText('4 timers is the most');
	await expect(page.locator('header .timer')).toContainText('+3 more');
});

test('+1 min adds a minute and Stop removes the timer, in the panel and the header', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	await panel.getByRole('button', { name: '5 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(2);
	// Soonest first: the 5 minutes.
	await panel.getByRole('button', { name: 'Add a minute to 5 min timer' }).click();
	await expect(page.locator('header .timer')).toContainText('6:00');
	await panel.getByRole('button', { name: 'Stop 6 min timer' }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(1);
	await expect(page.locator('header .timer')).toContainText('10:00');
	await expect(page.locator('header .timer')).not.toContainText('more');
	await panel.getByRole('button', { name: 'Stop 10 min timer' }).click();
	await expect(page.locator('header .timer')).toHaveText(/Timer/);
	await expect(panel).toContainText('Nothing running');
});

test('a running timer is still there after a reload, with the right time left', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	await expect(page.locator('header .timer')).toContainText('10:00');
	await page.clock.setFixedTime(at(2));
	await page.reload();
	await expect(page.locator('header .timer')).toContainText('8:00');
	await expect(page.locator('header .timer')).toContainText('10 min timer');
});

test('a timer at zero shows Done in the header, under the ringing screen, until Stop', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '1 min', exact: true }).click();
	await page.clock.setFixedTime(at(3));
	await expect(page.locator('header .timer')).toContainText('Done');
	await page.reload();
	await expect(page.locator('header .timer')).toContainText('Done');
	// The ringing screen covers everything until Stop (AB#152); it's tested below.
	await page.getByRole('alertdialog').getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator('header .timer')).not.toContainText('Done');
});

test.describe('the panel closes', () => {
	test('with Close', async ({ page }) => {
		await page.goto('/');
		const panel = await openPanel(page);
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('when tapped outside it', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.mouse.click(40, 540);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('after two minutes untouched', async ({ page }) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/');
		await openPanel(page);
		await page.clock.fastForward('01:50');
		await expect(page.getByRole('dialog', { name: 'Timers' })).toBeVisible();
		await page.clock.fastForward('00:15');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('on going to Sleep', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.clock.setFixedTime(new Date('2026-10-28T23:00:00Z'));
		await expect(page.getByRole('button', { name: 'Wake the Hub' })).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('on changing view', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.evaluate(() => document.querySelector<HTMLElement>('a[href="/week"]')?.click());
		await expect(page).toHaveURL(/\/week$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
});

test('the header keeps the heating and weather whole beside a long name', async ({ page, request }) => {
	await request.post('/api/timers', { data: { minutes: 12, name: 'Roast potatoes, oven' } });
	await request.post('/api/timers', { data: { minutes: 25, name: 'Eggs' } });
	await page.goto('/');
	const header = page.locator('header');
	await expect(header.locator('.timer')).toContainText('+1 more');
	await expect(header).toContainText('Heating to 21°');
	await expect(header).toContainText('Rain 70% next 3 hours');
	const [timer, heating] = await Promise.all([
		header.locator('.timer').boundingBox(),
		header.locator('.heating').boundingBox()
	]);
	expect(timer!.x + timer!.width).toBeLessThanOrEqual(heating!.x);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-header-long-name.png');
});

test('the Timers panel, in the Day and Evening themes, as in mockups C and H', async ({ page, request }) => {
	await request.post('/api/timers', { data: { minutes: 10, name: 'Pasta' } });
	await request.post('/api/timers', { data: { minutes: 30, name: 'Oven' } });
	await request.post('/api/timers', { data: { minutes: 300, name: 'Stew' } });
	await page.goto('/');
	await openPanel(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-panel.png');
	await page.goto('/?theme=evening');
	await openPanel(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-panel-evening.png');
});

test('a timer is 1 to 720 whole minutes (12 hours), and a name 20 characters at most', async ({ request }) => {
	for (const data of [{ minutes: 0 }, { minutes: 721 }, { minutes: 2.5 }, { minutes: '5' }, {}]) {
		expect((await request.post('/api/timers', { data })).status()).toBe(400);
	}
	const refused = await request.post('/api/timers', { data: { minutes: 721 } });
	expect((await refused.json()).message).toBe('A timer is 1 minute to 12 hours');
	for (const minutes of [1, 300, 720])
		expect((await request.post('/api/timers', { data: { minutes } })).status()).toBe(201);
	expect((await request.post('/api/timers', { data: { minutes: 5, name: 'x'.repeat(21) } })).status()).toBe(400);
	expect((await request.delete('/api/timers/99999', { headers: { origin: TIMERS_URL } })).status()).toBe(404);
});

// A finished timer rings (AB#152). The Hub's server keeps NOW as its time, so a timer's end is NOW plus its length; the
// page's clock is moved on to after that. The sound is counted by the AudioContexts it makes, as in the Settings test.
test.describe('a finished timer rings', () => {
	const seconds = (s: number) => new Date(new Date(NOW).getTime() + s * 1000);
	const start = async (request: APIRequestContext, minutes: number, name: string) =>
		expect((await request.post('/api/timers', { data: { minutes, name } })).status()).toBe(201);
	const count = (page: Page) => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
	const ringingScreen = (page: Page) => page.getByRole('alertdialog');

	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => {
			const w = window as unknown as { sounds: number; AudioContext: typeof AudioContext };
			w.sounds = 0;
			const Real = w.AudioContext;
			w.AudioContext = class extends Real {
				constructor() {
					super();
					w.sounds++;
				}
			};
		});
	});

	test('fills the screen over a panel and the keyboard, with its name, length and how long ago, Stop and +1 min', async ({
		page,
		request
	}) => {
		await start(request, 10, 'Pasta');
		await page.goto('/');
		await expect(ringingScreen(page)).toBeHidden();
		// The Timers panel, and the keyboard for a name, are open when it finishes.
		await openPanel(page);
		await page.getByRole('button', { name: 'Type…' }).click();
		await expect(page.getByRole('textbox', { name: 'Timer name' })).toBeFocused();
		await page.clock.setFixedTime(seconds(10 * 60 + 12));
		const ringing = ringingScreen(page);
		await expect(ringing).toContainText('Pasta is done');
		await expect(ringing).toContainText('10 min timer · finished 0:12 ago');
		await expect(ringing.getByRole('button', { name: '+1 min' })).toBeVisible();
		// Covers the whole 1920×1080 screen, and what is under it can't be tapped.
		expect(await ringing.boundingBox()).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080 });
		const covered = await page.evaluate(
			() => document.elementFromPoint(960, 40)?.closest('[role="alertdialog"]')?.id === 'ringing'
		);
		expect(covered).toBe(true);
		await ringing.getByRole('button', { name: 'Stop' }).click();
		await expect(ringing).toBeHidden();
	});

	test('plays the ring when it starts and every few seconds for 2 minutes, then stays silent until Stop', async ({
		page,
		request
	}) => {
		await start(request, 1, 'Eggs');
		await page.goto('/');
		expect(await count(page)).toBe(0);
		await page.clock.setFixedTime(seconds(60));
		await expect.poll(() => count(page)).toBe(1);
		// Under 5 seconds on: no more.
		await page.clock.setFixedTime(seconds(62));
		await page.waitForTimeout(1500);
		expect(await count(page)).toBe(1);
		await page.clock.setFixedTime(seconds(66));
		await expect.poll(() => count(page)).toBe(2);
		// Just under 2 minutes after it finished: still ringing.
		await page.clock.setFixedTime(seconds(60 + 119));
		await expect.poll(() => count(page)).toBe(3);
		// Past 2 minutes: quiet, but still on screen.
		await page.clock.setFixedTime(seconds(60 + 200));
		await page.waitForTimeout(1500);
		expect(await count(page)).toBe(3);
		await expect(ringingScreen(page)).toContainText('Eggs is done');
		// And it clears itself 30 minutes after it finished.
		await page.clock.setFixedTime(seconds(60 + 30 * 60));
		await expect(ringingScreen(page)).toBeHidden();
		await expect(page.locator('header .timer')).not.toContainText('Done');
	});

	test('rings again when the page comes back after a reload', async ({ page, request }) => {
		await start(request, 1, 'Eggs');
		await page.clock.setFixedTime(seconds(70));
		await page.goto('/');
		await expect(ringingScreen(page)).toContainText('Eggs is done');
		await expect.poll(() => count(page)).toBe(1);
		await page.reload();
		await expect(ringingScreen(page)).toContainText('Eggs is done');
		await expect.poll(() => count(page)).toBe(1);
	});

	test('Stop removes the timer; +1 min restarts it for a minute', async ({ page, request }) => {
		await start(request, 1, 'Eggs');
		await page.clock.setFixedTime(seconds(75));
		await page.goto('/');
		await ringingScreen(page).getByRole('button', { name: '+1 min' }).click();
		await expect(ringingScreen(page)).toBeHidden();
		// The Hub's server counts a minute from its own time, NOW, so 1 minute later than the timer's end.
		const { timers } = (await (await request.get('/api/timers')).json()) as { timers: { endsAt: string }[] };
		expect(timers).toHaveLength(1);
		expect(timers[0]!.endsAt).toBe(at(2).toISOString());
		await page.clock.setFixedTime(seconds(130));
		await expect(ringingScreen(page)).toContainText('Eggs is done');
		await ringingScreen(page).getByRole('button', { name: 'Stop' }).click();
		await expect(ringingScreen(page)).toBeHidden();
		await expect(page.locator('header .timer')).not.toContainText('Eggs');
		expect(((await (await request.get('/api/timers')).json()) as { timers: unknown[] }).timers).toHaveLength(0);
	});

	test('two timers finishing together ring one after the other, earliest first, with the others along the bottom', async ({
		page,
		request
	}) => {
		await start(request, 2, 'Second');
		await start(request, 1, 'First');
		await start(request, 30, 'Oven');
		await page.clock.setFixedTime(seconds(130));
		await page.goto('/');
		const ringing = ringingScreen(page);
		await expect(ringing).toContainText('First is done');
		await expect(ringing).toContainText('1 more finished');
		await expect(ringing).toContainText('Oven · 27:50 left');
		await ringing.getByRole('button', { name: 'Stop' }).click();
		await expect(ringing).toContainText('Second is done');
		await ringing.getByRole('button', { name: 'Stop' }).click();
		await expect(ringing).toBeHidden();
		await expect(page.locator('header .timer')).toContainText('Oven');
	});

	test('the header chip is amber with a bell while it rings', async ({ page, request }) => {
		await start(request, 1, 'Pizza');
		await page.clock.setFixedTime(seconds(70));
		await page.goto('/');
		const chip = page.locator('header .timer.done');
		await expect(chip).toContainText('Done');
		await expect(chip).toHaveCSS('background-color', 'rgb(184, 98, 0)');
	});

	test('in Sleep hours it shows over Sleep in the Sleep colours, and Stop returns to Sleep', async ({
		page,
		request
	}) => {
		// Sleep until 08:30 instead of 06:30, so the Hub's own time (08:15) is asleep; put back afterwards.
		const step = async (delta: number) => {
			for (let i = 0; i < 4; i++) {
				const response = await request.post('/settings?/sleepHours', {
					form: { step: `sleepUntil:${delta}` },
					headers: { origin: TIMERS_URL }
				});
				expect(response.status()).toBeLessThan(400);
			}
		};
		await step(30);
		try {
			await start(request, 1, 'Swimming bag');
			await page.clock.setFixedTime(seconds(70));
			await page.goto('/');
			const ringing = ringingScreen(page);
			await expect(ringing).toContainText('Swimming bag is done');
			await expect(ringing).toHaveCSS('background-color', 'rgb(5, 7, 10)');
			await page.evaluate(() => document.fonts.ready);
			await expect(page).toHaveScreenshot('timer-ringing-sleep.png');
			await ringing.getByRole('button', { name: 'Stop' }).click();
			await expect(ringing).toBeHidden();
			await expect(page.getByRole('button', { name: 'Wake the Hub' })).toBeVisible();
		} finally {
			await step(-30);
		}
	});

	test('the ringing screen, in the Day and Evening themes, as in mockup D', async ({ page, request }) => {
		await start(request, 10, 'Pasta');
		await start(request, 30, 'Oven');
		await page.clock.setFixedTime(seconds(10 * 60 + 12));
		await page.goto('/');
		await expect(ringingScreen(page)).toContainText('Pasta is done');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot('timer-ringing.png');
		await page.goto('/?theme=evening');
		await expect(ringingScreen(page)).toContainText('Pasta is done');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot('timer-ringing-evening.png');
	});
});

test('a timer ringing drops a try at Stop the clock, and it isn’t used up', async ({ page, request }) => {
	const started = await request.post('/api/timers', { data: { minutes: 1 }, headers: { origin: TIMERS_URL } });
	expect(started.status()).toBe(201);
	await page.goto('/games/clock/sam');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
	await page.clock.setFixedTime(at(1));
	await page.locator('#ringing').getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator('#ringing')).toBeHidden();
	await expect(page.getByRole('status')).toHaveText('That try was interrupted, so it isn’t used up.');
	await expect(page.getByText('Try 1 of 3')).toBeVisible();
	await page.goto('/games/clock');
	await expect(page.getByRole('listitem').filter({ hasText: 'Sam' })).toContainText('Not played yet');
});

test('a timer ringing pauses Family Wars with the pie in the air, and it carries on after Stop', async ({
	page,
	request
}) => {
	const started = await request.post('/api/timers', { data: { minutes: 1 }, headers: { origin: TIMERS_URL } });
	expect(started.status()).toBe(201);
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/games/wars');
	await startWars(page, 'Maya', 'Leo');
	await page.clock.pauseAt(at(0.9));

	// Leo hits Maya, then Maya throws high, and the timer rings while the pie is up.
	await pullBack(page, pullThatHits(1));
	await page.mouse.up();
	await page.clock.runFor(4000);
	await expect(says(page)).toHaveText('Maya: pull back and let go');
	await pullBack(page, { x: -20, y: 300 });
	await page.mouse.up();
	await page.clock.runFor(3000);
	const ringing = page.locator('#ringing');
	await expect(ringing).toBeVisible();
	const inTheAir = await picture(page);
	await page.clock.runFor(10_000);
	expect((await picture(page)) === inTheAir, 'nothing moved while it rang').toBe(true);

	await ringing.getByRole('button', { name: 'Stop' }).click();
	await expect(ringing).toBeHidden();
	// Still in the air, on Maya's turn, with the same hearts. Then it comes down, and the turn passes.
	await expect(says(page)).toHaveText('');
	await expect(player(page, 'Maya')).toHaveAttribute('aria-current', 'true');
	await expect(player(page, 'Maya').getByRole('img', { name: '2 hearts' })).toBeVisible();
	await expect(player(page, 'Leo').getByRole('img', { name: '3 hearts' })).toBeVisible();
	await page.clock.runFor(4000);
	await expect(says(page)).toHaveText('Leo: pull back and let go');
	await expect(player(page, 'Maya').getByRole('img', { name: '2 hearts' })).toBeVisible();
});

test('Family Wars isn’t redrawn while a timer has it paused, but for a change of theme', async ({ page, request }) => {
	const started = await request.post('/api/timers', { data: { minutes: 1 }, headers: { origin: TIMERS_URL } });
	expect(started.status()).toBe(201);
	await page.clock.install({ time: new Date(NOW) });
	await countDrawings(page);
	await page.goto('/games/wars?theme=day');
	await startWars(page, 'Maya', 'Leo');
	await page.clock.pauseAt(at(0.95));
	// With a pull under way, so it's drawing at full speed when the timer rings.
	const before = await picture(page);
	await pullBack(page, pullThatHits(1));
	await page.clock.runFor(500);
	expect((await picture(page)) === before).toBe(false);
	await page.clock.runFor(4000);
	await expect(page.locator('#ringing')).toBeVisible();
	await expectStill(page);
	await page.mouse.up();
	await page.locator('#ringing').getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator('#ringing')).toBeHidden();
	await expect(says(page)).toHaveText('Leo: pull back and let go');
	const paused = await picture(page);
	await page.clock.runFor(1000);
	expect((await picture(page)) === paused, 'it carries on').toBe(false);
});

test('a timer ringing holds Snake still, and once stopped it counts down and carries on from the same place', async ({
	page,
	request
}) => {
	const started = await request.post('/api/timers', { data: { minutes: 1 }, headers: { origin: TIMERS_URL } });
	expect(started.status()).toBe(201);
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/games/snake');
	await page.clock.pauseAt(at(0.9));
	await snake.start(page, 'Guest', [[0, 0]]);
	await page.clock.runFor(7000);
	const ringing = page.locator('#ringing');
	await expect(ringing).toBeVisible();
	await page.clock.runFor(100);
	const held = await snake.bodyPixels(page);
	await page.clock.runFor(3000);
	expect((await snake.bodyPixels(page)) === held, 'the snake keeps still').toBe(true);
	await ringing.getByRole('button', { name: 'Stop' }).click();
	await expect(ringing).toBeHidden();
	await snake.countsDown(page, held);
});
