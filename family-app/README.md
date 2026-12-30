# The family app

The Household's app for phones ([ADR 0010](../docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md)): an installable web app, built with SvelteKit like the Hub, served by Azure Static Web Apps' free plan. Open its address in Chrome on an Android phone and tap **Install**. The plan and its slices are in the [design notes](../design/family-app/notes.md).

It installs on a phone, signs in, and shows the Shopping list, which keeps working with no signal, shows changes made elsewhere as they happen, and sorts for the shop you're in (slice 3). Beside it are the To-dos (slice 6), Photos, to add photos for the wall (AB#144) and see and delete the Hub's (AB#147), and Running, for an athlete's personal bests (AB#216), with tabs at the bottom to move between them.

## Signing in

Each Member signs in with their own Google account, through the FamilyHub tenant in Entra External ID ([ADR 0010](../docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md), the [sign-in runbook](../docs/runbooks/sign-in-setup.md)). The backend holds the sign-in, and the app holds a session from it ([ADR 0016](../docs/adr/0016-sign-in-held-by-the-backend.md), the [backend README](../backend/README.md#sessions)). `src/lib/auth.ts`:

- **Sign in with Google** is a full-page trip to the backend's `/auth/sign-in`, which goes on to the tenant, asking which Google account every time. It comes back to the app's `/auth/done` with a one-time code, which the app swaps for a session token, then takes out of the address.
- The session token is kept in the phone's local storage and sent on every call. The backend refreshes the sign-in from Entra itself, so the app stays signed in while the phone's used, and only asks again after 90 days unused, or if the session's been ended (`backend/scripts/sessions.py`).
- When it does ask, and there's a copy of the list on the phone, the list stays usable with the sign-in banner (screen G), keeping changes until the same account signs in. That's also how a phone signed in with MSAL before AB#94 moves over: one sign-in, and nothing waiting is lost. The copy belongs to the account's `<Object ID>.<tenant ID>`, the id MSAL gave it.
- **Sign out** ends the session on the backend (or, with no signal, just forgets it, and the backend lets it run out), then signs out of the tenant and comes back to `/`.
- The app then asks the backend's `GET /me` who it is (`src/lib/session.ts`): one of the Household gets the Shopping list, with the circle and their initial at the top, whose menu has **Sign out** (`design/mockups/family-app/`, screen I). Anyone else gets "Not this account" (screen B), straight from the swap, with **Use another account**, which signs out and goes straight on to choosing an account.
- A sign-in that comes back with an error, as when it's cancelled at the account choice, says signing in didn't finish, with **Sign in again**.

## The Shopping list

Screens C, D, E and H in `design/mockups/family-app/`, through the backend's list API ([backend README](../backend/README.md#the-shopping-list)). `src/lib/shopping.svelte.ts` holds the list; `src/lib/Shopping.svelte` shows it.

- **Items to get, newest first, then those ticked off in the last 10 minutes,** struck through, as on the Hub. The order is the backend's `added_seq`, so ticking or changing an item doesn't move it. A ticked item drops off the phone once its 10 minutes are up.
- **Tap the box to tick or untick. Tap the words to change them, in the row** (`src/lib/ItemEdit.svelte`): Done, or tapping anywhere else, saves; Back or Escape cancels; clearing the text puts the old text back. The add box at the bottom stays open after adding.
- **Swipe an item either way to remove it** (`src/lib/swipe.ts`): it follows the finger, with a red Remove band behind it, and goes when let go past a third of its width, or flicked. A vertical drag still scrolls. Swiping is the only way to remove (AB#79).
- **Sort it for the shop you're in** (AB#86, screens K to N, `src/lib/ShopPicker.svelte`). A pill under the count says how the list is sorted: Newest first, or a Shop, such as Aldi. With a Shop picked, the items it hasn't placed come first, newest first, under "Not placed yet", then the rest in its walking order, under "In Aldi order". Ticked-off items stay below. The pick is kept on this phone, in its copy, and is still picked next time the app opens. **Add a shop** in the pill's menu adds one for the whole Household and picks it here. Back, Escape or tapping elsewhere closes the menu.
- **Hold an item's handle, then drag it, to put it in its place in the shop** (`src/lib/drag.ts`). Only the handle drags, so the words still edit and the row still swipes. Held still for 400 ms (Android's long press, within 8 px), the item lifts with a short buzz where the phone allows it; before that, a thumb moving up or down from the handle scrolls the list and a sideways one swipes the row (AB#140). Once lifted, the others make room, and the list scrolls near its edges. Letting go teaches the Shop with a `place` operation: the item goes straight after the nearest item above it that the Shop knows, or at the start, as when an item not placed yet is dropped just below "In Aldi order". The divider moves with the items making room, so nothing covers it (AB#87). Shops learn item names, matched as the backend matches them (lowercase, trimmed, spaces collapsed, trailing punctuation stripped), so "Milk" bought next week lands in the same place. Shops and their orders come with the backend's catch-up, and adds and places queue like every other change, so it all works with no signal.
- **Regulars, just above the add box, adds the usual items in a few taps** (AB#111, screens AH and AI, `src/lib/Regulars.svelte`). It opens full screen: up to 20, best first, from the backend's `GET /lists/shopping/regulars` (what's been bought in the last 12 weeks), leaving out anything on the list, with nothing ticked. **Add N to Shopping**, at the bottom, adds each ticked one as its own item, in one batch, and goes back to the list, where they show at the top. Back, or Back on the phone, adds nothing. **A long press** stops suggesting one straight away, with Undo for 5 seconds, as a swipe-remove does; `dont_suggest` is sent once the Undo has gone, and the backend offers it again once anyone adds it. The regulars last fetched are kept in the phone's copy, so with no signal the page shows them, less anything on the list, and the adds wait with the other changes.
- **Every tap shows straight away.** Each change is an operation, with its id and a new item's id made on the phone, queued and sent in the background. The phone shows the backend's items with its own unsent changes replayed on top; the backend decides how changes merge.
- **A failed send is tried again,** after 1 second, then twice as long each time up to a minute, and whenever the app comes back to the front or the phone comes back online. Sending an operation again is safe: the backend applies it once.
- **Removing shows Undo for 5 seconds.** The remove waits on the phone until then, or is sent at once if the app is put away, so Undo needs nothing from the backend, which never brings a removed item back.
- **Changes made elsewhere show within about a second** while the app is open and in front (AB#59, `src/lib/live.ts`). It asks the backend's `GET /live` for a Web PubSub URL and connects a WebSocket. Each message says a list changed up to a number, and if that's past what the phone has, it asks the backend for everything after its last number. It also catches up whenever it connects, and after each send.
- **The live connection closes when the app is put away,** and opens again, with a new URL, when it's back in front, which keeps within Web PubSub's free 20 connections. A dropped connection reconnects after 1 second, then twice as long each time up to a minute. If `GET /live` says to sign in again, the list shows the sign-in banner.

## To-dos

The backend's To-dos (AB#120, screens O to R in `design/mockups/family-app/`), through its To-dos API with repeats ([backend README](../backend/README.md#to-dos)). `src/lib/todos.svelte.ts` holds them; `src/lib/Todos.svelte` shows them. **Shopping** and **To-dos** are tabs at the bottom (`src/lib/Tabs.svelte`), and the app opens on Shopping. The Hub still shows the Google Tasks list until it moves to the backend's (AB#121).

- **Grouped by when they're due:** Overdue, each with how late ("3 days late"); Today; No date; then each date coming up, as "Mon 30 Nov". Within a group, by date, then A–Z. "4 due" under the heading counts those overdue and due today. Dates are the phone's own, which are the Household's.
- **A repeating To-do shows once,** at its current date, with the repeat icon and its rule in words, such as "Every month on the first Monday" (`src/lib/repeats.ts`).
- **Tap the box to tick.** A one-off shows done for 10 minutes, then goes. A repeating one shows that occurrence done for 10 minutes, then at its next date; tapping the box again in those 10 minutes puts it back. The tick says which occurrence it was for, so two phones ticking the same one only move it on once.
- **Add a To-do** at the bottom opens a sheet (`src/lib/TodoSheet.svelte`, screen P): the text, then Date, from the phone's own date picker, and Repeat. **Tap a To-do's words** to change its text, date and repeat in the same sheet; Save sends one `edit_todo` with only what changed. Back, Cancel, Escape or tapping the shade closes it and sends nothing.
- **Repeat** lists the presets, worded from the date (screen Q): Doesn't repeat, every day, every week on the date's weekday (or other days, with the day buttons), every 2 weeks, every month on the date, every month on the first to fourth weekday (and the last, in a month's last week), and every year; and below them **Every …**: every N days (up to 365), weeks (up to 52, on the date's weekday) or months (up to 12, on the date's day of the month, only up to the 28th), with − and +, the number typed, the unit and quick picks such as 60 days (AB#171, screen AG). Each counts from the due date, as every repeat does. A repeat needs a date, so picking one with no date sets today, taking the date off stops the repeat, and changing the date moves the repeat with it: a weekly one to the new weekday (or adds it, if it's on several days), a monthly one to the new day of the month, or its weekday and place in the month; every N months stops repeating if the new date is after the 28th. A repeat set elsewhere that isn't offered here, such as every 2 weeks on two days, is shown and kept.
- **Swipe a one-off either way to remove it,** with Undo for 5 seconds, as on the Shopping list. **Swipe a repeating one** and it slides back, with a sheet asking **Skip this one** (with the next date) or **Stop repeating** (`src/lib/RepeatChoice.svelte`, screen R). A To-do shown done can't be swiped or changed until its 10 minutes are up.
- **Like the Shopping list,** every change shows straight away and is queued, sent and tried again, kept in the phone's copy with no signal, marked "waiting", with the same banners; and a change made elsewhere shows when a live update says `todos` changed. How changes are queued and sent is shared by both lists, in `src/lib/synced.svelte.ts`. The phone works out a repeat's next date the way the backend does only to show a change it hasn't sent yet; the backend's answer replaces it.

## Photos

Adding photos for the wall (AB#144, Feature #16, screens S to Z in `design/mockups/family-app/`), through the backend's photos API ([backend README](../backend/README.md#photos)). **Photos** is the third tab (`src/lib/Photos.svelte`): adding them, and under that the Hub's photos (AB#147). `src/lib/photos.svelte.ts` sends them; `src/lib/photo-files.ts` reads and shrinks them.

- **Share photos to FamilyHub** from the Gallery or Google Photos: the installed app is in Android's share sheet, as the manifest's `share_target` says (Chrome offers only installed apps). The share is a POST to `/share`, which the service worker answers (`src/lib/share.ts`): it keeps the files on the phone and opens the app on Photos, which takes them from there. Signed out, they wait until someone signs in.
- **Add photos** opens the phone's photo picker, for several at once.
- **Up to 30 at a time.** Past 30, the first 30 are added and the page says the rest weren't, to share again.
- **Each photo is made smaller on the phone, and never sent as it is.** The SHA-256 of the original is the backend's duplicate check; the date taken is its EXIF date (JPEG), else the file's date. It's drawn upright (`createImageBitmap` applies the EXIF orientation) on a canvas at most 1920 px on the long side, and encoded as a JPEG at about 0.85. A phone can fail to decode its own biggest photos whole (a 50 MP camera's, about 8160 × 6120), so the size is read from the file first (a JPEG's SOF marker, a PNG's IHDR, a WebP's header) and the photo decoded straight to the copy's size; if that fails, an `<img>` decodes it and the canvas scales it, and last it's decoded whole. The file is read once, and the hash and the copy are made from those bytes, one after the other: on Android a picked or shared file is read through the photo app, and reading it again can fail. A phone's decoder can fail once and work the next time, so a failed read, decode or encode is tried again after 200 ms, then 500 ms. If it still fails, the row says so with the error's name and the step, such as "It couldn't be read (InvalidStateError, decode).", and each failure is logged to the console. A canvas knows nothing of the original's EXIF, so the copy has none: no date, camera or GPS. An e2e test checks that the bytes uploaded have no EXIF block. Then it asks `POST /photos/uploads` for a URL, PUTs the copy to Blob storage with it, and sends the `add`.
- **JPEG, PNG and WebP only,** known by their first bytes, not their names. A HEIC isn't sent, as Chrome can't read it: the page says how to switch a Samsung's camera off High efficiency pictures. Anything else gets one line.
- **A photo already on the Hub isn't sent again,** and one deleted at the wall comes back, as the backend restores it.
- **When the Hub is full** (the backend's 5,000), the page says so in the backend's words, and those photos are dropped from the phone, not tried again.
- **Photos wait on the phone** (`src/lib/photo-store.ts`, in IndexedDB, as display copies only) and are sent one at a time, carrying on when the signal's back or the app's opened again, after 1 second, then twice as long each time up to a minute. Each is sent once: a copy already uploaded only needs its `add`, which is safe to send again. With no signal, the banner says how many will send.
- **The rows stay** until the app is closed or more photos are added. **Sign out** clears the photos waiting, as it clears the lists.

### The Hub's photos

Seeing and deleting the photos on the Hub (AB#147, Feature #16, screens AA to AF in `design/mockups/family-app/`), from `GET /photos` and its read URLs. `src/lib/hub-photos.svelte.ts` keeps them, on the lists' sync (`synced.svelte.ts`); `src/lib/PhotoViewer.svelte` shows one.

- **Three across, newest taken first,** as on the wall, under any photos being added, with "N on the Hub" as the count. Each tile is the 1920 px copy, so it loads only as it scrolls into view (an `IntersectionObserver`); there are no thumbnails.
- **A tap opens one,** fitted on black, with the day it was taken and when it was added: "Added by you · 3 days ago" for this phone's Member (by `GET /me`'s id), "Added 3 days ago" for anyone else, as the backend has ids, not names. Swipe or ‹ › for the one before or after; Close, ✕ or Back go back to the grid.
- **Delete asks nothing** and is sent at once, as at the wall, since the backend can restore a photo. Undo shows for 8 seconds and sends `restore`. With no signal, the delete waits, kept on the phone (`localStorage`) until it's sent, once, and the banner says so; an Undo before then sends nothing.
- **Changes made at the wall or on another phone show by themselves,** with live updates for `photos`.
- **Read URLs last an hour,** so coming back to the app after 50 minutes loads every photo again with fresh ones. The phone keeps no copies of photos, so with no signal only the photos already loaded show.

## Running

The PB board (AB#216, boards A to D in `design/mockups/running/`), through the backend's Running API ([backend README](../backend/README.md#running), [ADR 0021](../docs/adr/0021-running-in-the-backend.md)). Written to be read and taught from: the small pieces have their own files and tests.

| Where                                               | What it does                                                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/Tabs.svelte`                               | The fourth tab.                                                                                                                                                |
| `src/routes/+page.svelte`                           | Makes the Running board, hears live updates for it, and shows the screen when the tab is picked.                                                               |
| `src/lib/Running.svelte`                            | The screen: heading, the athlete pill and its list (board B), a card for each event (A), the empty page (C).                                                   |
| `src/lib/ResultSheet.svelte`, `AthleteSheet.svelte` | The Add a result form (D) and the Add an athlete box.                                                                                                          |
| `src/lib/running.svelte.ts`                         | The board: what the phone knows, its unsent changes shown on top, queued and sent as every list is (`synced.svelte.ts`), kept in the phone's copy (`copy.ts`). |
| `src/lib/pbs.ts`                                    | **Working out a PB**, as small functions on plain lists: `personalBest`, `boardFor`, `isNewPb`, `pbWords`. Tests in `pbs.test.ts`.                             |
| `src/lib/marks.ts`                                  | **Reading and showing a mark**: `parseMark` (4:39.80 is 279.8 seconds) and `formatMark` (and back). Tests in `marks.test.ts`.                                  |

- **The backend keeps every result and never a PB.** The board works each PB out from the results every time it's shown, so a PB can't be out of step with them.
- **One athlete at a time.** The pill opens the athletes, each with how many events they have. The board opens on the signed-in Member's athlete (the athlete's `member_id` is the Member's id from `GET /me`), otherwise the last one picked on the phone, which the phone's copy keeps.
- **Add a result** is one `add_result` with its id made on the phone, shown on the board at once and sent in the background, like every other change. A mark that makes no sense can't be saved, and says how to type it.
- **A new PB** is one set in the last 14 days (`NEW_PB_DAYS` in `pbs.ts`), green with New PB. Events with the newest result come first.
- Adding an event, one event's results, and changing or removing a result are AB#217.

## With no signal

Shops often have no signal, so the phone keeps its own copy of the list (AB#58, screens F and G).

- **The copy is in IndexedDB** (`src/lib/copy.ts`): the items, Shops and To-dos the phone knows, the Shop picked, the backend's last number, the changes it hasn't sent, and who's signed in. Every change is saved before it's sent, so closing the app loses nothing.
- **The app opens from the copy straight away,** every time there's one for the account that's signed in, then gets a token, checks `GET /me`, catches up and sends what's waiting, in the background (`src/lib/session.ts`). With no copy yet, it loads from the backend.
- **While the backend can't be reached,** a banner says "No signal" and how many changes will send, and each item with a change waiting is marked "waiting". It keeps trying, on the same backoff, and when the phone comes back online.
- **When sign-in has run out** (the token can't be renewed quietly, or the backend says 401), the list stays usable, changes are kept, and a banner asks to sign in again. They send after signing in with the same account. A 403 from `GET /me` goes to "Not this account", and the copy goes.
- **The copy belongs to one account.** Signing in with a different one starts afresh, and **Sign out clears it**, so the next person to use the phone doesn't see the list. If changes haven't sent yet, the circle's menu says how many, and signing out loses them.
- With no copy, as on a first sign-in, the app still needs the signal to open the list.

The settings are built in by the pipeline, from the `familyhub` variable group and the Bicep's outputs. None is secret. Without them, the app says sign-in isn't set up. To sign in on the PC, put them in `family-app/.env`, which Git ignores:

```
VITE_FAMILYHUB_ENTRA_TENANT_ID=<the tenant's ID>
VITE_FAMILYHUB_ENTRA_SUBDOMAIN=<its subdomain>
VITE_FAMILYHUB_APP_CLIENT_ID=<FamilyHub app's client ID>
VITE_FAMILYHUB_API_URL=https://func-familyhub-<suffix>.azurewebsites.net
```

The backend lets the app call it from `http://localhost:5173` as well as its own address (CORS), and signing in may come back to either. The tenant and app IDs are only for signing out of the tenant.

## What's here

- `src/`: the app. `src/routes/+page.svelte` decides which screen to show; the screens and the sign-in code are in `src/lib/`. It's a single-page app with no server (`ssr = false`): Static Web Apps serves the same `index.html` for every path that isn't a file, as `static/staticwebapp.config.json` says.
- `src/service-worker/`: keeps the app's own files on the phone, so it opens in a shop with no signal. Each release gets a new cache, which reaches a phone the next time the app opens. Calls to the backend aren't touched. It also takes photos shared to FamilyHub (AB#144).
- `static/manifest.webmanifest`: what Chrome needs to install it: the name, the icons and full-screen display, and the share target for photos.
- `static/icons/`: the home-screen icons, made from `static/logo.svg` (a copy of `site/logo.svg`) by `npm run icons`. Run it again after changing the logo, and commit the results. The sign-in screens show `static/logo.svg` itself. The wall app keeps a copy as well, at `app/static/logo.svg`, for its browser-tab icon; a test in each app fails if its copy differs from `site/logo.svg`.
- The colours are the Hub's (`app/src/lib/theme.ts`): its Day theme when the phone is set to light, its Evening theme when dark. They're copied rather than shared, until there's enough in common to share (decided 22 November 2026).

## Which version a phone is running

Tap the circle at the top: the line under **Sign out** says when the app was built, in UK time, and its short commit, such as "Version 2 Dec 06:45 · 2b82687" (AB#155). It's built into the app (`src/lib/version.ts`), so it's the version the phone is running, signal or not. A build with no commit, as on a PC, says "Development build"; the pipeline sets it, as `FAMILYHUB_COMMIT`.

To see whether the phone is behind, open `/_app/version.json` at the app's address: it has the live version's build time, in UTC, and commit. A phone that's behind downloads the new version when the app is opened, and runs it the next time.

## Run it on the PC

You need Node 24, as CI uses.

```
cd family-app
npm install
npm run dev
```

Then open <http://localhost:5173>. The service worker only runs in a build: `npm run build`, then `npm run preview`.

## Checks

`npm run check` (types), `npm run lint` (Prettier and ESLint), `npm test` (Vitest), `npm run build`, and the e2e tests, `npx playwright test` (Playwright, once `npx playwright install chromium` has fetched its browser). The e2e tests build the app with sample settings and play the backend themselves (`e2e/backend.ts`), Blob storage included, so they never reach the real one. The photos tests use made-up images drawn by `e2e/samples.ts`, and `e2e/share.spec.ts` runs the service worker, to share to it. GitHub Actions CI runs them all in its `family-app` job. `SCREENSHOTS_DIR=<folder> npx playwright test screens` saves the To-dos, Photos and the Hub's photos screens in each theme, with sample To-dos and made-up photos.

## Deploying

A merge to `main` that touches `family-app/` or `infra/` runs the Azure DevOps pipeline ([`infra/azure-pipelines.yml`](../infra/azure-pipelines.yml)). Its Check stage tests and builds the app. Its Deploy stage deploys the Bicep, which makes the Static Web Apps resource, then builds the app with its settings (the API's address comes from the Bicep), reads the resource's deployment token, and uploads the build with the Static Web Apps CLI. The token is used straight away and never stored. The app's address is the Bicep's `familyAppUrl` output, at `*.azurestaticapps.net`.
