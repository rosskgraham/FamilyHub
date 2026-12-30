# FamilyHub requirements

What the Hub must do, how well, and in what order. Terms are defined in the [glossary](../GLOSSARY.md); the reasons behind the bigger choices are in the [ADRs](adr/). Agreed on 25 October 2026.

## Goals

- A wall display the Household actually uses instead of checking phones for the day's plan.
- A build worth doing for its own sake: the journey matters as much as the result, so interesting and challenging work is welcome.
- Held to the same standard as production software at work. Over-engineering is acceptable.

## The Household

Ross, Sam, Maya and Leo. Everyone sees every Event and can use every Quick action; there are no PINs or adult-only features.

## Hardware

- Raspberry Pi 5 running the Hub full-screen in a browser ([ADR 0001](adr/0001-web-app-on-raspberry-pi.md)).
- A 1920×1080 touchscreen, landscape, wall-mounted near a socket, read from 1–3 metres. Provisionally a 21.5″ Waveshare capacitive touchscreen (519 × 301 mm), not bought yet: landscape, it fits the 600 mm-wide wall it's planned for. It must take touch over USB, have built-in speakers and VESA holes, and power its backlight down when the Pi stops sending a picture. Sleep behaviour is tested on the bench before anything is mounted.
- Sound comes from the screen's speakers over HDMI.
- Motion sensor wired to the Pi's GPIO pins (after v1).

## v1 scope

### Calendar

- Reads Google Calendar from the Household's one Google account: each Member calendar plus the Family calendar.
- Events on a Member calendar show in that Member's colour with their initial. Events on the Family calendar belong to Everyone.
- House rule: an Event for one Member goes on that Member's calendar. The Hub never guesses who an Event is for.
- Read-only: Events are created and edited on phones, never at the Hub.
- A change made on a phone appears on the Hub within 1 minute, and straight away when someone touches the Hub after it's been idle.
- A Multi-day event shows as one bar across its days in the Week view, and as "day 2 of 5" in the Today view's coming days.
- The clocks changing and bank holidays come from Google's UK Holidays calendar subscribed to the Family calendar, not from Hub code.

### Shopping

- The Shopping list is a Google Tasks list in the Household's account, replacing the Keep note ([ADR 0003](adr/0003-shopping-list-in-google-tasks.md)).
- At the Hub: add a Shopping item with the on-screen keyboard, Tick off with a tap (struck through for 10 minutes, so it can be undone; items ticked off in the shop don't come back on the wall), and Remove with a swipe or long press.
- Phones use the Google Tasks app, which works offline in the shop.
- A change made in the shop appears on the Hub within 1 minute.
- **Regulars** (Feature #15): the usual items, added in a few taps instead of typed, up to 24 at the Hub and 20 on a phone. The backend ranks them from what's been bought in the last 12 weeks, where a purchase counts half as much every 3 weeks. It leaves out what's already on the list, and anything marked Don't suggest until it's added again. The backend part is #109; the Hub's and the family app's panels follow.

### Layout and navigation

- The Today view is home: what's next, the rest of today, the coming days and the weather. The Shopping list isn't on it: it's in the Shopping Section, reached from the bar along the bottom.
- Sections: Calendar (Day view and Week view; no Month view), Shopping and, after v1, Watch.
- A bar along the bottom switches between the Today view and the Sections.
- After about 2 minutes without a touch, the Hub returns to the Today view, unless something is playing in Watch.
- The [mockups](../design/mockups/) are the visual reference.

### Weather

- From Open-Meteo, for home only, in °C.
- Current conditions, today's high and low, and the chance of rain for the next few hours.

### Sleep

- Sleep overnight, during hours chosen in Settings (22:00–06:30 unless changed): a dim clock and the next Event.
- A touch wakes the Hub; it goes back to Sleep after about 2 minutes untouched.
- Lights out: during hours inside Sleep, also chosen in Settings (00:00–06:00 unless changed, and it can be turned off), the screen is dark with its backlight off. A touch lights it and wakes the Hub, and it goes dark again 2 minutes after the last touch.

### Look and locale

- Day theme from sunrise until sunset, Evening theme after, with sunrise and sunset times from Open-Meteo, unless Light or Dark is chosen in Settings.
- Settings shows the Pi's CPU temperature and the highest since the Hub started, to tell whether the Pi needs a fan.
- UK time zone, a 24-hour clock unless 12-hour is chosen in Settings, British date formats and English, °C, weeks start on Monday.

### Legibility (tested)

- Text meets WCAG AA contrast in both themes.
- No text smaller than about 20px at 1080p.
- A Member is never shown by colour alone; their initial is always there too.
- Touch targets are at least 64px.

### When things go wrong

- With no internet, the Hub keeps showing what it last loaded, labelled "last updated 14:02", and queues Quick actions until it reconnects.
- If the Google sign-in is withdrawn or a sync has failed for a long time, the Hub shows a plain banner such as "Calendar needs signing in again, ask Ross" and alerts Ross.
- The Household never sees raw error messages.

## After v1

1. **Watch:** YouTube from a "Kitchen" playlist that Members add to from their phones. Search with an on-screen keyboard comes later. Ads play without YouTube Premium.
2. **Motion sensor:** wakes the Hub on approach, and lets it sleep in the daytime when nobody's around.
3. **Alexa:** adding Shopping items by voice.
4. **Chores**, after its first slice (milestone 7): a lane per child of Chores grouped into Routines, ticked off at the Hub on trust. Ticks earn Stars to swap for personal Rewards; a marble goes in the family jar on each day every child finishes; streaks survive one missed day; finishing a Routine plays a chime and an animation. Design and open questions: [chores notes](../design/mockups/chores/notes.md).
5. **Energy**, brought forward to milestone 11 while the Pi is on order: an Energy Section and a Today view card for the Household's Intelligent Octopus Go tariff. The price now, Peak or Off-peak; the next cheap time, whether the Off-peak window or a Smart-charging slot; when to run the dishwasher, washing machine and tumble drier so they finish while it's cheap; Live demand and the Car's state from the Zappi; and today's and each day's House use and Car charging, each Half-hour costed at the rate it fell in, usage only. Read-only: the Hub never controls the Zappi or the car's charging ([ADR 0007](adr/0007-energy-from-octopus-rates-and-the-zappi.md)). Design and open questions: [energy notes](../design/mockups/energy/notes.md).
6. **To-dos:** the Household's one-off and repeating jobs, from a Google Tasks list, in a To-dos Section and on a Today view card. Repeats are set up on phones; the Hub shows what's due and overdue, and ticks To-dos off. Not scheduled yet. Design and open questions: [To-dos notes](../design/mockups/todos/notes.md).
7. **Photos:** browse the Household's Google Photos at the Hub, and a slideshow. Not scheduled yet. Open questions: since March 2025 Google only lets an app read photos it uploaded itself or ones someone picks for it in Google's Picker, so the Hub can't just follow an album as it grows. Is picking on a phone, with the Hub keeping its own copies on the Pi, good enough? And does the slideshow replace the dim clock in Sleep, play when the Hub is idle, or only play when asked?
8. **Meal planner** (Feature #96): what's for dinner each day for today and the next 6 days, on the Today view and in its own Section. Saved meals each list their ingredients. Meals and the plan live in the backend, shared like the Shopping list, with an offline copy on the Hub ([ADR 0017](adr/0017-meals-and-the-plan-in-the-backend.md)). The Hub doesn't track what's in the cupboard, since an inventory would be wrong within a week. Instead, a planned meal's ingredients show as a checkbox list to add to the Shopping list in a few taps:
   - Nothing is ticked to start with: the Household knows what's in the cupboard.
   - Anything already on the Shopping list is shown as on the list, and never added twice.

Parked: **portrait orientation**, with the screen mounted the tall way ([mockups and open questions](../design/mockups/portrait/notes.md)). Until it's decided, the screen and mount for v1 should be able to rotate, with touch that still works rotated.

Planned: **the family app**, the Hub's own app at phone size, installed from Chrome to the home screen, not a store app. It reaches a backend in Azure rather than the Pi, so the Pi stays closed to the internet ([ADR 0010](adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md), [design notes](../design/family-app/notes.md)). The Shopping list and To-dos come first. Planning meals and more away from home can follow.

Out of scope: Spotify (Alexa already handles it), the Month view, and creating or editing Events at the Hub.

## Architecture and operations

- **Software:** SvelteKit with strict TypeScript, providing both the screen and a small server.
- **Where it runs:** everything runs on the Pi, and nothing is reachable from the internet ([ADR 0002](adr/0002-everything-runs-on-the-pi.md)). Google, Open-Meteo, Octopus, myenergi and Škoda are checked for changes rather than pushing them.
- **Google:** one free Google Cloud project, used only for the sign-in. It asks for read-only calendar access, read-write Tasks access, and access to the Drive files it creates itself (for backups), and is set to "In production" so the sign-in doesn't expire every 7 days. A runbook in the repo covers the setup.
- **Data the Hub owns:** Chores live in SQLite on the Pi's writable partition. It records what happened, and Stars and streaks are worked out from that. A snapshot goes to Google Drive nightly, and a rebuild restores the latest one ([ADR 0006](adr/0006-hub-owned-data-in-sqlite.md)).
- **Releases:** every merge to `main` builds a versioned release. The Pi pulls it, checks it's healthy, and rolls back automatically if not ([ADR 0004](adr/0004-pi-pulls-releases.md)).
- **Pi setup:** built entirely from Ansible scripts in the repo, so a dead SD card means re-running one command. The system disk is read-only so a power cut can't damage it, with a small writable partition for the Google sign-in and the Hub's own data, a watchdog restarts the app if it crashes or hangs, security updates are automatic, and SSH is by key only.
- **Settings:** the repo is public, so settings are split by whether they're personal.
  - Personal settings stay out of the repo. The Household's names and colours, whose each Google Calendar is, and which Tasks lists are the Shopping list and To-dos are chosen in Settings at the Hub and kept in its database, backed up nightly ([ADR 0012](adr/0012-household-and-settings-in-the-hub-database.md)). The Household part of Settings is locked until held for a second.
  - Secrets and settings that differ between environments, such as API keys and home's location, are in `app/.env` on the PC and in the Key Vault for the Pi, which the setup scripts copy from Ross's PC.
  - The Sleep and Lights out hours are chosen in Settings too, and kept in the same database.
  - Everything else lives in the repo, so changing it is a pull request.
  - Settings also chooses a 24-hour or 12-hour clock, and says which version is running.
- **Azure:** the Key Vault, Log Analytics and Application Insights are built from Bicep in the repo by an Azure DevOps pipeline ([ADR 0008](adr/0008-azure-resources-from-bicep-through-azure-devops.md)). Every resource uses a free tier or stays inside a free allowance unless Ross approves otherwise; Key Vault Standard is approved.
- **Secrets:** stored in Azure Key Vault (Standard tier, which costs effectively nothing). The setup scripts run from Ross's PC, read the secrets with his Azure sign-in, and place them on the Pi. The Pi holds no Azure credentials apart from the Application Insights connection string, and, once the family app's backend is built, the certificate it signs in to the backend with ([ADR 0010](adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md)). The Google sign-in token is created on the Hub and lives only there. Energy adds the Octopus account number and API key, the Zappi's serial and myenergi API key, and the car's Škoda API key and VIN. No secret is ever in the repo.
- **Monitoring:** the app uses OpenTelemetry for traces, metrics and logs, sent through an OpenTelemetry Collector on the Pi to Azure Application Insights ([ADR 0005](adr/0005-telemetry-via-otel-collector-to-app-insights.md)). The screen's browser code reports through the server. The Collector strips Event titles, Shopping items and names before anything leaves the house, and this is tested. Alerts go from Azure Monitor to Ross when a sync has failed for over an hour or the Hub stops reporting.

## Engineering practice

FamilyHub is held to the same engineering standards as production software at work. From the Tests and CI milestone on, every change comes with its tests and passes CI. Practices that only matter once the Hub runs unattended, such as Renovate, arrive with the milestone that needs them.

- Strict TypeScript, linting and auto-formatting.
- Vitest unit tests on the logic that's easy to get wrong: turning Google and Open-Meteo data into Events, Shopping items and weather, fitting Events into columns, the offline queue, Sleep and theme timing, and adding up and costing energy by Half-hour, clock-change days included.
- Playwright end-to-end tests of every view, including screenshot comparisons.
- GitHub Actions runs all checks on every pull request. Work goes in small pull requests, even solo.
- Renovate keeps dependencies up to date.
- Fake data is the default on the PC, in CI and in screenshot tests. A "FamilyHub Test" calendar and "Test shopping" Tasks list are used only for deliberate checks against the real APIs. Only the Pi uses the Household's real data.
- The repo is public, so nothing personal is committed: the Household's names, home's location, Google credentials and sign-in, and anything read from Google stay in files Git ignores. Sample data is all the repo, CI and screenshots ever show.
- New terms go in the glossary, and decisions that are hard to reverse and surprising get an ADR.

## Milestones

1. Repo, requirements and mockups.
2. The Today, Day and Week views on the PC with fake data, checked against the mockups.
3. Google Calendar.
4. Google Tasks.
5. Weather.
6. Tests and CI: Vitest unit tests and GitHub Actions, then Playwright screenshot tests of every view.
7. Chores, first slice: a lane per child, Routines, ticking off, Stars, the chime and animation, and the midnight reset, stored as ADR 0006 describes.
8. Sleep and the Day and Evening themes, on the PC.
9. Offline resilience.
10. Releases: every merge to `main` builds a versioned release.
11. Energy, on the PC: rates and Smart-charging slots from Octopus first, then usage from the Zappi.
12. A Pi set up from scripts, showing the Hub full-screen, pulling releases, and powering the screen down for Sleep.
13. Mounted on the wall: **v1**.
14. Watch.
15. Motion sensor.
16. Chores, the rest: streaks, the family jar, Rewards, grown-up overrides, the week view, and the Today view card.
17. Alexa.

Everything up to the Pi can be built and tested on the PC, so it comes first. The first slice of Chores comes first of all, to have something to show while the hardware is on order, and Energy is brought forward for the same reason. The screen's Sleep behaviour is tested on the bench at milestone 12. The README's progress table shows where things stand.

## v1 is done when

- It's on the kitchen wall and the Household has used it for two weeks.
- Nobody goes back to checking their phone for the day's plan.
- Calendar, Shopping, weather and Sleep all work.
- It survives a network drop, and after a power cut it comes back up by itself.

There's no deadline. The aim is something on the wall, even rough, within a month or two.
