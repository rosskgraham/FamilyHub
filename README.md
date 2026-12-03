# FamilyHub

**A family wall display for the kitchen.** One glance at a touchscreen by the kettle shows what's on today and who it's for, the week ahead, the jobs that are due, and what the electricity is costing. Nobody has to ask, shout up the stairs, or check four phones.

![The Today view: the inside temperature with the heating on beside the outdoor weather, the next Event with a countdown, the rest of today, the next four days, an Energy card with what the house is using, today's cost so far, a car icon showing it plugged in, and a Smart-charging slot, tonight's dinner, and the To-dos due today followed by one with no date](docs/images/today-view.png)

<sub>The Today view, running on a PC with sample data.</sub>

FamilyHub is a personal project, built by one family for its own kitchen. Building it is as much the point as using it. It aims to end up as well-engineered as production software at work, and gets there a step at a time.

## What it does

- **Shows everyone's day at a glance.** It reads the Household's Google Calendars: one per person, plus a shared Family calendar. Each person has a colour and an initial, so you can tell whose an Event is from across the room, and the colours include Google Calendar's own, so they can match everyone's phones. Tap any Event to see its full title and times.
- **Keeps the shopping list on the wall.** Add or tick off items on the screen, and in the shop on your phone. The list lives in the Hub's own backend, and phones use the family app, which works with no signal in the shop. The wall lists items A–Z, what's still to get first, and a new item flashes in its place so you can see where it went. Tap to tick off, long-press to remove.
- **Keeps the family's To-dos in view.** One-off and repeating jobs, the same list the family app shows on phones. The Today view shows what's overdue and due today, then the jobs with no date, which anyone can pick up. The To-dos Section shows each repeating job once, at its next date, with its repeat in words. Add a To-do at the screen, or long press one to change its words, date or repeat, skip that one or stop it repeating, with a month calendar and the same repeats the phones offer. Tick them off at the screen or on a phone.
- **Makes chores a game for the kids.** Each child has a lane of Chores for the morning, after school and the evening, ticks them off at the screen, and earns Stars. Bonus jobs are up for grabs for extra Stars, and children who do one together each get them. Finishing a Routine gets a chime and a burst of stars.
- **Has games for everyone.** Word of the day: a new five-letter word each day, the same for the whole Household, with six goes to find it. Each Member taps their name and plays their own game, can stop and carry on later, and the screen never shows anyone's answer: a finished game shows only its colours. Getting the word plays a chime and a burst of stars; missing it after six goes shows the player the word, for 15 seconds or until they tap OK. A game's ending closes only by its button or by itself, so a stray tap on the keyboard can't close it before it's read. Finishing a game each day, found or not, keeps a streak going. Number of the day: six numbers and a target from 101 to 999, the same for everyone each day and always reachable, to make by adding, taking away, multiplying and dividing, with taps only. Each step joins two numbers into a new one, a step that would give a fraction, zero or less is turned down with the reason, and Undo, Start again and Stop for now are always there. Making the target finishes the game with a chime and a burst of stars, or Finish with… settles on the closest number for a quieter "So close!". Either way the player sees their steps beside one of the shortest ways to the target, worked out by the Hub, until the celebration closes, and finishing keeps Number of the day's own streak going. The cards show only "Got it" or how far away, never how. The Games tab opens on a front page with both games, who's played each today, and this week's leaderboard: wins from Monday to Sunday, a win being a solved Word or a Number made exactly, with last week's winner underneath. A visitor can play as a Guest, from the Guest card after the Members on either game's Who's playing page: a practice game from a random earlier day (never today's, so nothing is spoiled), played like a Member's with the same endings but without the streak or the Members' results. Nothing a Guest does is kept, so it never touches a streak, the leaderboard or who's played today. Games earn no Stars.
- **Takes ideas from the kids.** An Ideas tab, after Games, where anyone in the Household taps who they are, chooses "I've got an idea" or "Something's broken" (and which part of the Hub), and types it with the on-screen keyboard, up to 200 characters, 3 a day each. Each one goes to Ross's private board through the backend, and waits on the Hub, "Not sent yet", while the internet is down. The tab lists every idea, the open ones (in Idea or Planned) first, then the rest, each the most wanted first, then the newest, with who sent it, when, and where it is in kid words over five steps, from "Dad's thinking about it" to "It's on the Hub!", read from the board every 15 minutes outside Sleep hours. "Not this time" stays for a week and "It's on the Hub!" for two, then each goes. Anyone can say "Me too" to someone else's idea while it's in Idea or Planned, once each and not to their own, and tap again to take it back; the badges of who's backing it show on the list, with a plain "Me too" until someone has, and the count goes to the idea's card on the board, waiting like an idea while the internet is down.
- **Shows the family's photos, when someone asks.** A Photos tab, after Ideas: every photo shared from a phone through the family app, newest taken first, six across. Tap one to see it whole, with when it was taken and who added it, step through them, or play a Slideshow from it: the whole screen, shuffled, about 10 seconds a photo, with a small clock. A tap pauses it for a few seconds. It never starts by itself, carries on past the two-minute return to Today, and stops when it's closed or Sleep starts. Anyone can delete a photo at the wall, or from the family app's Photos tab, which shows the same photos, with Undo for a few seconds; it goes from the wall and every phone and is gone for good after 30 days. A new photo shows on the tab as soon as the Hub has it. With sample data, the tab shows drawn sample photos.
- **Shows when electricity is cheap, and where it goes.** It reads the Household's Intelligent Octopus Go rates and Smart-charging slots from Octopus, and the Zappi car charger's usage from myenergi. It shows what the house is using now, what today has cost, and when to start the dishwasher, washing machine and tumble drier so they finish while it's cheap. Each half-hour is split into the house and the car.
- **Shows the weather, and a forecast.** The header shows the weather at home now, today's high and low and the chance of rain in the next 3 hours. Tap it, on any view, to open the forecast: now, the next 12 hours hour by hour and the next 7 days, with chances of rain of 40% or more in blue and a mark at sunset. It comes from Open-Meteo ("Weather data by Open-Meteo.com", as its licence asks) in the one request the Hub already makes every 10 minutes, and says when it was updated. Close, a tap outside it or two minutes untouched closes it.
- **Shows how warm the house is.** Beside the outdoor weather, the header shows the inside temperature and humidity from the Nest thermostat, and what the heating is doing: heating to a target, set to one, in Eco or off. If the Nest stops reporting, it says since when rather than show an old temperature. Tap it to turn the heating up or down: − and + change the target half a degree at a time, between 16° and 22°, and it lasts until the Nest's schedule next changes, just like turning the dial. The schedule, Eco and Off stay in the Nest app.
- **Runs kitchen timers.** A Timer button in the header, between the date and the heating, opens the Timers panel on any view: tap 1, 2, 3, 5, 10, 15, 20 or 30 minutes to start one, or set 1 to 180 minutes with − and + and press Start, with an optional name (Pasta, Eggs, Oven, or typed on the Hub's keyboard). Up to 4 run at once, each with +1 min and Stop. The soonest counts down in the header, with its name and how many more, and a finished one rings: the whole screen, over any view, panel, the keyboard and Sleep (in Sleep's dim colours), with its name, how long ago it finished, a large Stop and +1 min, and the ring sound every few seconds for 2 minutes, then silently until Stop (it clears itself after 30 minutes). The header chip turns amber with a bell. Two finishing together ring one after the other. While a timer runs or rings, the screen stays lit in Lights out hours, and the Hub doesn't reload for a new release. The Hub's server keeps them, so a reload or a new release doesn't lose them.
- **Fits a busy day without scrolling.** Busy days switch to compact rows, and anything that still doesn't fit goes behind a "+N more" that opens the full day. Nothing is cut off silently.
- **Types at the wall.** Its own on-screen keyboard opens for any box, and slides the page up so the box stays in view.
- **Counts down to Christmas.** From 1 to 24 December a Christmas tree and the number of days left (24 on 1 December, 1 on Christmas Eve) show in the header, between the Timer button and the heating, on every view; on Christmas Day the tree shows with "Today", and from 26 December it's gone until next December. It's only a picture and a number, not a button, and screen readers hear "15 days to Christmas". It never squeezes anything: while a timer runs or rings it steps aside, and if the header has no room for it (a long heating summary on a Wednesday), it isn't shown. The day changes at midnight UK time ([mockups](design/mockups/christmas/)).
- **Is set up at the wall.** A gear in the bottom bar opens Settings: a 24-hour or 12-hour clock, a Light, Dark or Auto theme (Auto follows sunrise and sunset), the Household's Members with their colours and Calendars, the Birthdays calendar, the Hub's Google account and the Nest, locked until held for a second. It opens straight away, and Google's Calendars show Loading… until Google answers. It also shows which version is running, when it was built, how long it's been up, how warm the Pi is, to tell whether it needs a fan, and which network it's on. Test sound plays the sound timers will ring with, once, to set the screen's volume by; the Hub can play sound on the wall without anyone tapping it first ([ADR 0009](docs/adr/0009-kiosk-is-chromium-in-cage.md)).
- **Looks after itself.** It's on the home network by its cable, with its Wi-Fi and Bluetooth switched off ([ADR 0015](docs/adr/0015-the-pi-is-wired-only.md)), keeps showing the last plan if the network drops, says when it last updated, and tells the family in plain words when it needs attention. When something needs Ross, a count on the Settings cog says how many, red if anything needs doing and amber if it only needs watching, and Settings opens with a Needs attention card listing each one, what to do and since when: a source failing for an hour, the internet down, the internet dropping for a few seconds again and again (amber, until an hour without a drop), Google or the backup needing signing in again, no backup for 2 days, or the Pi warm from 70 °C (the highest in the last hour). Each goes away by itself once fixed.
- **Stays at home.** It runs on a Raspberry Pi in the kitchen, and nothing on the internet can reach it.

## Screenshots

| Week view | Day view |
|---|---|
| ![The Week view: the next seven days of Events from today, Wednesday, with a busy Saturday in compact rows and "+3 more"](docs/images/week-view.png) | ![The Day view: one day's Events with start and end times, in two columns](docs/images/day-view.png) |
| The next seven days at a glance, starting with today. A busy day switches to compact rows, and "+3 more" opens the full day. All-day Events (outlined, like "Bin day") sit above timed ones (filled, led by their time). | Every Event in one day, in two columns when it's busy. Opened from "+N more" or any day's heading on the Today and Week views; its arrows step a day either way. |

| Chores | Finishing a Routine |
|---|---|
| ![The Chores section: a lane each for Maya and Leo with their Morning Chores ticked off and their Stars, and Up for grabs beside them with the dishwasher done by Leo and Maya together](docs/images/chores-view.png) | ![A celebration over the Chores section: "Morning done, Maya!" with her badge in a ring of stars and "+3 Stars"](docs/images/chores-celebration.png) |
| A lane per child, with the Routine whose time it is open and the rest folded away. A tap ticks a Chore off and earns its Stars. Bonus jobs are up for grabs for whoever does them first. | Ticking off the last Chore of a Routine plays a chime and shows a burst of stars, which closes by itself. |

| Energy | To-dos |
|---|---|
| ![The Energy section: the price now, what the house is using with the car plugged in, and the next cheap time, a chart of today's half-hours with the car's overnight charging over Peak, Off-peak and a Smart-charging slot, the best time to run three appliances, and yesterday's cost split into house and car](docs/images/energy-view.png) | ![The To-dos section: To-dos grouped as overdue, today, tomorrow, later days and no date, with Add to-do](docs/images/todos-view.png) |
| The price now, what the house is using, and the next cheap time. Today's half-hours show the car's charging stacked on the house's use, over which were Peak, Off-peak or a Smart-charging slot. Each appliance gets a window to start in so it finishes while it's cheap, and yesterday's cost is split into the house and the car. | Every To-do, grouped by when it's due. To-dos can be added and edited at the screen, with a date from a month calendar and a repeat from the same presets the family app offers. |

| Tapping an Event | The on-screen keyboard |
|---|---|
| ![The Week view dimmed behind a card for Maya's "Swimming lesson", 09:00–10:00 on Saturday 31 October](docs/images/event-detail.png) | ![The Shopping list slid up above the on-screen keyboard, with "Oat milk" typed into the new item box](docs/images/keyboard.png) |
| Titles are often cut short on the views. A tap shows the whole title, whose it is, its day and its times. | Opens for any box. Numbers along the top, £ in the symbols, and Enter says what it'll do, such as "Add". |

| Settings |
|---|
| ![Settings, unlocked: the clock as 24-hour or 12-hour, and Household and Google with the Family calendar's colour, a row to add a Member with a name and a colour, and a note that Google isn't set up](docs/images/settings-view.png) |
| A 24-hour clock unless 12-hour is chosen, for every time on the screen. Below it, the Household: each Member's name, colour and Calendar, the Family calendar, the lists and Google, locked until held so nobody changes it by accident. About this Hub says what's running, to check a release reached the Pi. Check for updates there installs a new release straight away, rather than at the Pi's next look, and Load now shows it without waiting for the Hub to be left alone. |

| Games | Word of the day |
|---|---|
| ![The Games front page: Word of the day and Number of the day, each with the Members who've played it today, and this week's leaderboard: Maya first with 4 wins, Leo and Sam joint second with 2, Ross fourth with 1, and last week's winner underneath](docs/images/games-view.png) | ![Word of the day's Who's playing, with an All games link and a card for each Member: Ross and Maya have solved it, shown only as coloured squares, Sam hasn't played and Leo is two goes in](docs/images/word-of-the-day-view.png) |
| The Games tab opens here. Each game shows who's played it today, and This week counts wins from Monday: solving the Word, or making the Number's target exactly. Ties share a place, and last week's winner sits underneath. | Everyone gets the same word each day. A tap on your name starts your game or carries it on. Finished games show only their colours, so nobody sees the word before they've played. |

| Playing Word of the day | Number of the day |
|---|---|
| ![Leo's word of the day: two goes marked in green, orange and grey, a third being typed, and a big keyboard with the letters tried coloured](docs/images/word-of-the-day.png) | ![Number of the day's Who's playing: Ross finished 316 away, Maya got it, Sam hasn't played and Leo is two steps in](docs/images/number-of-the-day-view.png) |
| Green is the right letter in the right place, orange is in the word somewhere else, and grey isn't in it. A word the Hub doesn't know uses no go. | Everyone gets the same six numbers and target each day. Finished games show only "Got it" or how far away they finished, never how. |

| Playing Number of the day |
|---|
| ![Sam's number of the day: the target 424, the numbers left with 53 chosen, "53 × ?" being made, the four signs, and the step 50 + 3 = 53 listed](docs/images/number-of-the-day.png) |
| Tap a number, a sign, then another number: the two become their answer. Closest so far shows the nearest number on the board. |

The screenshots use the app's built-in sample week, sample Chores, sample To-dos, sample energy, sample heating and sample games, and are copied from the screenshot tests. On the real Hub, the corner shows when the Calendars last updated instead of "Sample data".

## Where it's going

The plan is in [docs/requirements.md](docs/requirements.md). Progress so far:

| | Milestone | Status |
|---|---|---|
| ✅ | Repo, requirements and mockups | Done |
| ✅ | Today, Day and Week views | Done, on a PC |
| ✅ | Real Google Calendars | Done, on a PC |
| ✅ | Shopping list from Google Tasks | Done, then moved to the backend |
| ✅ | Real weather (Open-Meteo) | Done, on a PC |
| ✅ | Tests and CI: unit tests, screenshot tests, GitHub Actions | Done |
| ✅ | Chore chart, first slice: kids tick off their Chores for Stars ([design](design/mockups/chores/notes.md)) | Done, on a PC |
| ✅ | Overnight sleep, with its hours chosen in Settings, and a Day and Evening theme, or either all the time | Done, on a PC |
| ✅ | Offline resilience | Done, on a PC |
| ✅ | A versioned release built on every merge | Done |
| ✅ | Home energy: cheap and peak times, when to run the dishwasher, the car’s share, and its charge ([design](design/mockups/energy/notes.md)) | Done, on a PC |
| ✅ | To-dos from Google Tasks, one-off and repeating ([design](design/mockups/todos/notes.md)) | Done, then moved to the backend |
| ✅ | Settings, Google Calendar's colours, and tapping an Event for its details | Done, on a PC |
| ✅ | The Household set up in Settings and kept in the Hub's database, not the Key Vault ([ADR 0012](docs/adr/0012-household-and-settings-in-the-hub-database.md)) | Done, on a PC |
| ⬜ | The heating from the Nest ([ADR 0013](docs/adr/0013-the-nest-through-googles-sdm-api.md), [design](design/mockups/heating/README.md)) | In progress: shown in the header, and the target changed from the Hub. Still to come: the bathroom floor |
| ⬜ | A Raspberry Pi set up from scripts, showing the Hub full-screen | In progress: set up from scripts, pulling its own releases, full-screen, with its secrets from the Key Vault, and an on-screen keyboard. The screen goes dark for Lights out, inside Sleep, and lights at a touch |
| ✅ | Games: Word of the day, with a celebration and streaks ([design](design/mockups/games/notes.md)) | Done, on a PC |
| ✅ | Games: Number of the day, with a celebration, one way to reach the target, and streaks ([design](design/mockups/games/notes.md#number-of-the-day)) | Done, on a PC |
| ✅ | Games: a front page with who's played today and this week's leaderboard | Done, on a PC |
| ✅ | Ideas: the kids send ideas and bugs from the wall and see where each is on the board ([design](design/mockups/ideas/README.md)) | Done, on a PC, with Me too (AB#117) |
| ⬜ | On the kitchen wall: **v1** | |
| ⬜ | The Shopping list and To-dos in a backend of the Hub's own, with a family app for phones ([design](design/family-app/notes.md)) | In progress: the backend's Azure resources and sign-in, with each Member's own Google account, are built ([ADR 0014](docs/adr/0014-household-accounts-in-cosmos-db.md)), and the backend keeps the Shopping list and tells connected devices when it changes. The family app installs on a phone from Static Web Apps, each Member signs in to it once with their own Google account and stays signed in while they use it ([ADR 0016](docs/adr/0016-sign-in-held-by-the-backend.md)), and it shows the backend's Shopping list, to add, tick, change and remove items, with Undo after a remove. It can sort the list in a shop's walking order: pick the shop, drag items into place by their handles, and the shop learns, so the next trip starts sorted. It keeps working with no signal, from a copy on the phone, and sends the changes when the signal's back, and changes made elsewhere show on an open app within about a second. The Hub signs in to the backend as itself, with a certificate, and holds a live connection to it. The Hub's Shopping list is the backend's, so a change made on a phone shows on the wall in under a second, and one made on the wall shows on the phone. At the wall, a Quick Add button beside Add item offers the usual items, worked out by the backend from what's been bought in the last 12 weeks: tick the ones needed and add them in one go, or long press one to stop it being suggested until it's added again. The family app has the backend's To-dos too, beside the Shopping list as tabs at the bottom: grouped as overdue (with how late), today, no date and coming up, each repeat once with its rule in words, added and changed with a date and a repeat from the presets, ticked off, removed with Undo, or for a repeating one, Skip this one or Stop repeating, with no signal as the list does (AB#120). The Hub's To-dos are the backend's too (AB#121), so the wall and the phones show one list: repeats show at their next dates, ticking one off at the wall shows on a phone and the other way round, and a long press offers Skip this one or Stop repeating. To-dos can be added and edited at the wall too, with a date and a repeat, as on a phone (AB#122) |
| ⬜ | Meal planner: saved meals, dinner for the next 7 days, and their ingredients onto the Shopping list ([ADR 0017](docs/adr/0017-meals-and-the-plan-in-the-backend.md), [design](design/mockups/meals/README.md)) | In progress: the backend keeps saved meals and the plan. A Meals tab on the Hub lists this week's dinners, today and the next 6 days, to plan each from the saved meals with a tap, or by holding a saved meal and dragging it onto a day; a planned day's meal can be dragged onto another day to move it, or off the week to clear the day, each with Undo. Beside them are the saved meals A–Z, to add, edit and remove with the on-screen keyboard. The Today view shows tonight's and tomorrow's dinners. A basket on each planned day, or Add to Shopping in a meal's editor, lists the meal's ingredients to tick and add to the Shopping list in one go, with what's on the list already marked, offline too. The Shopping Section's Quick Add panel offers the ingredients of the dinners planned for the next 7 days that aren't on the list first, each with its meal and day |
| ⬜ | Photos from phones, on the wall when someone asks ([ADR 0019](docs/adr/0019-photos-in-a-blob-storage-account-of-their-own.md), [design](design/mockups/family-app/README.md)) | In progress: the backend keeps the photos in Blob storage of their own, up to 5,000 (AB#143). The family app has a Photos tab: share photos to FamilyHub from the phone's photo app, or tap Add photos, and each is made smaller on the phone, a 1920 px JPEG with no EXIF or GPS, then sent, waiting on the phone with no signal. A photo already on the Hub isn't sent again, and HEIC, other types and anything past the 5,000 are refused, saying why (AB#144). The Hub keeps its own copy of every photo on the Pi's data partition, downloaded as each arrives, so the wall won't need the internet to show them; a deleted one is hidden but kept until it's gone for good 30 days later, so Undo will work offline (AB#145). The wall has a Photos tab and a Slideshow, and anyone can delete a photo there with Undo (AB#146). The family app's Photos tab shows the Hub's photos too, three across, newest taken first: tap one to see it, with when it was taken and added, and delete it with Undo, sent at once, or with no signal, once the signal's back (AB#147). Done on a PC; still to check on the Pi |
| ⬜ | Recipe videos from a YouTube playlist | After v1 |
| ⬜ | A motion sensor that wakes it when someone walks in | After v1 |
| ⬜ | The rest of the chore chart: streaks, the family jar and Rewards | After v1 |
| ⬜ | Adding to the shopping list by asking Alexa | Later |

v1 is done when it's been on the wall for two weeks and nobody goes back to checking their phone for the day's plan.

## How it's built

- **App:** [SvelteKit](https://svelte.dev/docs/kit) with strict TypeScript, providing both the screen and a small server behind it, in [`app/`](app/README.md).
- **Data:** Google Calendar (read-only), signed in as the Household's one Google account. The Shopping list, To-dos and meals from the family app's backend. Weather from Open-Meteo.
- **Hardware:** a Raspberry Pi 5 with a 1080p touchscreen, provisionally a 21.5″ Waveshare (not bought yet), running the app full-screen in Chromium inside cage, with no desktop behind it ([why a Pi](docs/adr/0001-web-app-on-raspberry-pi.md), [the kiosk](docs/adr/0009-kiosk-is-chromium-in-cage.md)). The Pi is on its network cable only, as it sits inside the screen's metal housing ([ADR 0015](docs/adr/0015-the-pi-is-wired-only.md)).
- **Hosting:** none. Everything runs on the Pi and nothing is reachable from the internet ([ADR 0002](docs/adr/0002-everything-runs-on-the-pi.md)). The Pi pulls its own releases and rolls back if one is unhealthy ([ADR 0004](docs/adr/0004-pi-pulls-releases.md)).
- **Data:** the Hub's own data lives in SQLite on the Pi, backed up nightly to Google Drive: the Chores' record ([ADR 0006](docs/adr/0006-hub-owned-data-in-sqlite.md)), and the Household and everything chosen in Settings ([ADR 0012](docs/adr/0012-household-and-settings-in-the-hub-database.md)). The Key Vault holds only secrets.
- **Monitoring:** OpenTelemetry to Azure Application Insights, with anything personal stripped before it leaves the house ([ADR 0005](docs/adr/0005-telemetry-via-otel-collector-to-app-insights.md)).
- **Azure:** the Key Vault, Application Insights, and the family app's backend (Azure Functions on Flex Consumption, Cosmos DB, Web PubSub, and Blob storage for photos ([ADR 0019](docs/adr/0019-photos-in-a-blob-storage-account-of-their-own.md)), [ADR 0010](docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md), [ADR 0011](docs/adr/0011-backend-runs-on-functions-flex-consumption.md)) are built from Bicep by an Azure DevOps pipeline, resource group included, in FamilyHub's own subscription, on free tiers unless something billable has been approved ([ADR 0008](docs/adr/0008-azure-resources-from-bicep-through-azure-devops.md)).

## Run it yourself

You need Node.js 24 or later.

```
cd app
npm install
npm run dev
```

Open <http://localhost:5173>. It starts with sample data. To show real Google Calendars and the Shopping list, follow [the Google Cloud runbook](docs/runbooks/google-cloud-setup.md), then choose **Sample data · set up Google** in the corner, unlock Household and Google, sign in, and add the Household. More detail is in [app/README.md](app/README.md), including `node scripts/card-dev.mjs`, which runs a card's work in progress with the real setup at its own address while it's built.

## Find your way around

| Path | What's there |
|---|---|
| [`app/`](app/README.md) | The Hub itself |
| [`ansible/`](ansible/README.md) | The scripts that set up the Pi |
| [`family-app/`](family-app/README.md) | The family app for phones: an installable web app on Static Web Apps, being built |
| [`backend/`](backend/README.md) | The family app's backend: a FastAPI service on Azure Functions, being built |
| [`infra/`](infra/README.md) | The Azure resources, in Bicep, and the pipeline that deploys them |
| [`docs/requirements.md`](docs/requirements.md) | Scope, quality bar, milestones, and what "v1 done" means |
| [`GLOSSARY.md`](GLOSSARY.md) | The words the project uses for things, such as Hub, Member and Section |
| [`docs/adr/`](docs/adr/) | Why the big decisions went the way they did |
| [`docs/runbooks/`](docs/runbooks/) | Step-by-step setup guides |
| [`site/`](site/) | The public [home page](https://rosskgraham.github.io/FamilyHub/) and [privacy policy](https://rosskgraham.github.io/FamilyHub/privacy.html) Google asks for before the Hub's Google app is published |
| [`docs/ways-of-working.md`](docs/ways-of-working.md) | How work moves from an idea to the wall: the private board, evidence, independent review and checking on the Pi |
| [`scripts/`](scripts/) | The board helper and the independent review launcher |
| [`design/mockups/`](design/mockups/README.md) | The original UI mockups. Open `html/index.html` in a browser. The Chores designs are in [`chores/`](design/mockups/chores/README.md), the family app's phone screens in [`family-app/`](design/mockups/family-app/README.md), and the parked portrait designs in [`portrait/`](design/mockups/portrait/README.md). |
| [`design/family-app/notes.md`](design/family-app/notes.md) | The design of the backend and the family app for phones, and its slices |
| [`docs/diagrams/familyhub-pitch.html`](docs/diagrams/familyhub-pitch.html) | A one-page visual pitch of the idea, written for the family. Open it from a local checkout. |
