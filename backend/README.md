# FamilyHub API

The family app's backend ([ADR 0010](../docs/adr/0010-shared-lists-in-an-azure-backend-with-an-installable-family-app.md)): a Python FastAPI app, run in Azure by Functions Flex Consumption ([ADR 0011](../docs/adr/0011-backend-runs-on-functions-flex-consumption.md)). The plan and its slices are in the [design notes](../design/family-app/notes.md).

So far it's the skeleton from slice 1 (`/health`, sign-in, and `/me`, deployed by the pipeline) and slice 2's Shopping list: its operations, log, catch-up and live updates, and its Shops, each learning a walking order (#84).

## Sign-in

Members sign in with their own Google account through Microsoft Entra External ID. The backend holds their sign-in as a confidential client, and gives each phone a FamilyHub session token ([ADR 0016](../docs/adr/0016-sign-in-held-by-the-backend.md), below). Scripts can call with an Entra access token for the `Lists.ReadWrite` scope instead. The Hub signs in as itself, with a certificate, and its app-only token carries the `Hub` app role. The API checks each token's signature against the FamilyHub tenant's keys, its issuer, audience and expiry, then the scope or role. A Member must also have an item in Cosmos DB's `accounts` container, from their Object ID to their Member id on the Hub ([ADR 0014](../docs/adr/0014-household-accounts-in-cosmos-db.md)).

- A session token is checked against Cosmos DB's `sessions` container, by its hash, and stands for the Member whose account it is. Either way, the account must still be on the list, on every call.
- `GET /me` says who the caller is: `{"kind": "member", "member_id": "…"}` or `{"kind": "hub", "member_id": null}`.
- No token, or a bad one, is a 401. A good token for an account not on the list, or without the scope or role, is a 403. Before the tenant's details are set (the app settings `ENTRA_TENANT_ID`, `ENTRA_SUBDOMAIN` and `API_CLIENT_ID`), it's a 503.
- `/health` needs no sign-in. Its `hub` is the release the Hub last reported, `{"version": "2026.11.20.73", "reported_at": "…"}`, or null if it never has or the store can't be read within 3 seconds (#188). It's remembered for a minute, and a new report shows at once.
- `PUT /hub/version` takes `{"version": "2026.11.20.73"}` and answers 204. Hub only: a Member gets a 403. Anything that isn't a release's name is a 422.
- The family app calls from another origin, its Static Web Apps address, so the API answers CORS for that and `http://localhost:5173` only. In Azure that's the function app's own CORS setting, in `infra/backend.bicep`: the Functions host answers the browser's preflight itself, before FastAPI sees it. On a PC, set `ALLOWED_ORIGINS` (comma-separated) and FastAPI answers instead, allowing `GET`, `POST` and `DELETE` with `Authorization`. Never both, as the header would be sent twice, and never cookies.

### Sessions

The FamilyHub app registration signs Members in as a confidential client, with its secret from the Key Vault (the app setting `APP_CLIENT_SECRET` is a Key Vault reference, and `APP_CLIENT_ID` is its client ID). Without either, or Cosmos DB, the routes below say 503.

- `GET /auth/sign-in?return_to=<the family app's origin>` sends the browser to the tenant, with an authorisation code flow and PKCE, asking which Google account. `return_to` must be one of `FAMILY_APP_ORIGINS` (on a PC, `ALLOWED_ORIGINS` too), or it's a 400.
- The tenant posts the code to `/auth/callback`, at the API's own address (`WEBSITE_HOSTNAME` in Azure; on a PC, wherever the request came). It redeems the code with the secret and sends the browser to `<return_to>/auth/done?code=<one-time code>`, or `?error=<why>` when it was cancelled or failed. A state works once, for 10 minutes.
- `POST /auth/session` with `{"code": "…"}` swaps the code, once and within 2 minutes, for `{"kind": "member", "token": "fhs_…", "object_id": "…", "email": "…", "name": "…", "given_name": "…"}` (who signed in, from the ID token, for the app to keep its copy under and greet them by), or `{"kind": "refused", "email": "…"}` for an account that isn't the Household's, with no session and none of its tokens kept.
- At most once a day, a call with a session refreshes its tokens from Entra. If Entra says the sign-in is over (90 days unused, or revoked in the tenant), the session ends and the call is a 401. If Entra can't be reached, or turns down the backend's own secret, the call goes ahead and it's asked again next time.
- `DELETE /sessions/current` ends the session in the `Authorization` header: 204, even if it had already gone.
- `scripts/sessions.py` lists a Member's sessions and ends one or all of them, for a lost or replaced phone.

The tenant is set up by hand, as the [sign-in runbook](../docs/runbooks/sign-in-setup.md) says. `scripts/whoami.py` signs in as a Member or the Hub and calls `/me`, to check it by hand. `scripts/accounts.py` lists, adds and removes the Household's accounts, finding each one in the tenant by its Google address.

## The Shopping list

Both endpoints need sign-in, as a Member or the Hub, and either can do everything.

- `POST /lists/shopping/operations` takes `{"operations": [...]}`, at most 100, each one of:
  - `{"id": "<uuid>", "type": "add", "item_id": "<uuid>", "text": "Milk"}`
  - `{"id": "<uuid>", "type": "tick" | "untick" | "remove", "item_id": "<uuid>"}`
  - `{"id": "<uuid>", "type": "rename", "item_id": "<uuid>", "text": "Oat milk"}`
  - `{"id": "<uuid>", "type": "add_shop", "shop_id": "<uuid>", "name": "Aldi"}`: a Shop the list can be sorted for (#84). The name is trimmed and must be 1 to 50 characters. A shop id already used isn't added again.
  - `{"id": "<uuid>", "type": "place", "shop_id": "<uuid>", "name": "Plasters", "after": "Cheddar"}`: teaches a Shop its walking order. The name is taken out of the Shop's order and put back straight after `after`, or at the start if `after` is left out or isn't in the order yet. Placing in a Shop that doesn't exist, or a place that leaves the order as it was, changes nothing. A Shop keeps at most 500 names; placing one more drops the name placed longest ago.
  - `{"id": "<uuid>", "type": "dont_suggest", "name": "Milk"}`: stops a name being offered as a regular (#109), for the whole Household, until an item with a matching name is added again.

  Names in a Shop's order are matched lowercase, trimmed, with runs of spaces collapsed and trailing punctuation stripped, so "Milk", " milk " and "Milk." are one name. Plurals aren't merged. The ids are made on the device. Text is trimmed and must be 1 to 200 characters. They're applied in order, and the answer is `{"results": [{"id": "…", "seq": 12, "changed": true}, ...]}`. Sending an operation again gets the same answer and changes nothing. Anything invalid is a 422, and none of the batch is applied.
- `GET /lists/shopping/items?after=N` answers `{"items": [...], "shops": [...], "seq": 14}`: every item changed after sequence number N, each with its `id`, `text`, `ticked_off`, `ticked_off_at`, `removed`, `seq` and `added_seq`, the number it was added at, which devices order the list by, newest first (items stored before it was kept give their `seq`). A removed item comes as a marker, with `removed` true, for devices to drop. With `after=0`, it's what a device starting from nothing needs: the items still to get, and those ticked off in the last 10 minutes. It also gives the Shops changed after N (every Shop with `after=0`), each with its `id`, `name`, `order` (the matched names, first to last) and `seq`. Ask for everything after `seq` next time. An item or Shop may come twice, which does no harm.
- `GET /lists/shopping/regulars?limit=N` answers `{"regulars": [{"name": "Milk"}, ...]}`: the names bought most, and most recently, best first, at most N (1 to 50, 20 if left out), each as it was last spelled (#109). It's worked out from the log on each request: every item from the last 12 weeks counts once, dated by its tick-off, or its add if never ticked off, and counts half as much every 3 weeks. Removed items don't count. Names on the list and not ticked off, names ticked off in the last 10 minutes and `dont_suggest` names are left out.

The server decides how operations merge. Removing beats anything later: a removed item never comes back. Ticked-off and the text are separate, so changing one never undoes the other. Otherwise the latest to arrive wins.

Everything is in Cosmos DB's `lists` container, one partition per list (`listId` `shopping`): a counter, an item per item, a document per Shop, and the log of every operation with its number, when it arrived and who sent it (`sentBy`: a Member's id, or `hub`). Each operation is written with the counter and the item or Shop in one transactional batch, and tried again if another request wrote first. If Cosmos DB can't be reached, or is too busy, it's a 503. The operations before the one that failed are kept, so a client resends the whole batch, which is safe: the ones already applied aren't applied again.

## Meals and the plan

Saved Meals and the dinner Plan (#97, [ADR 0017](../docs/adr/0017-meals-and-the-plan-in-the-backend.md)), for the Hub's meal planner, kept like the Shopping list in the same container, in their own partition (`listId` `meals`). The Hub and Members can both use them.

- `POST /meals/operations` takes `{"operations": [...]}`, at most 100, each one of:
  - `{"id": "<uuid>", "type": "add_meal", "meal_id": "<uuid>", "name": "Chicken curry", "ingredients": ["Chicken thighs", "Rice"]}`: the ingredients in order, at most 50, each trimmed and 1 to 200 characters, like the name. None is fine, for a one-off such as a takeaway. A meal id already used isn't added again.
  - `{"id": "<uuid>", "type": "edit_meal", "meal_id": "<uuid>", "name": "...", "ingredients": [...]}`: replaces the name, the whole ingredient list, or both. One of them is needed.
  - `{"id": "<uuid>", "type": "remove_meal", "meal_id": "<uuid>"}`: a removed meal never comes back. Plan days that name it keep pointing at it, and devices show them as empty.
  - `{"id": "<uuid>", "type": "plan", "date": "2026-11-30", "meal_id": "<uuid>"}`: one meal per date, the Household's local date as YYYY-MM-DD. Planning a date again replaces its meal. Planning a meal id that was never added, here or earlier in the batch, is a 422, and then nothing in the batch is applied.
  - `{"id": "<uuid>", "type": "unplan", "date": "2026-11-30"}`

  Each answers as Shopping operations do, with its `seq` and whether it `changed` anything, and sending it again gets the same answer.
- `GET /meals?after=N` answers `{"meals": [...], "plan": [...], "seq": 14}`: every meal changed after N, each with its `id`, `name`, `ingredients`, `removed` and `seq`, and every plan day changed after N, each with its `date`, `meal_id` (null once unplanned) and `seq`, in date order. With `after=0` it's the meals not removed and the days with a meal planned, past days included.
- After a batch that changed something, live updates send `{"list": "meals", "seq": 12}`.

`scripts/meals.py` signs in as `whoami.py` does and lists the meals and the plan, or runs through a test meal (`check`) planned on 31 December 2099, removing it again after.

## Running

Athletes, events and results for the Running section (#215, [ADR 0021](../docs/adr/0021-running-in-the-backend.md)), kept like the Meals in the same container, in their own partition (`listId` `running`). The Hub and Members can both use them. Personal bests aren't kept: the family app works them out from the results.

- `POST /running/operations` takes `{"operations": [...]}`, at most 100, each one of:
  - `{"id": "<uuid>", "type": "add_athlete", "athlete_id": "<uuid>", "name": "Alex", "member_id": "<Member id>"}`: `member_id` is optional, for an athlete with an account. An athlete id already used isn't added again.
  - `{"id": "<uuid>", "type": "rename_athlete", "athlete_id": "<uuid>", "name": "Alexis"}`
  - `{"id": "<uuid>", "type": "add_event", "event_id": "<uuid>", "name": "High jump", "kind": "distance", "spec": "84cm", "place": "indoor"}`: `kind` is `time` (seconds, lower wins) or `distance` (metres, higher wins). `place` is `outdoor`, `indoor` or `road`. `spec` is optional free text. Events are only added, and an event id already used isn't added again.
  - `{"id": "<uuid>", "type": "add_result", "result_id": "<uuid>", "athlete_id": "<uuid>", "event_id": "<uuid>", "mark": 12.34, "date": "2026-06-14", "meeting": "Club night", "age_group": "U16"}`: the mark is a number above zero, the date a real date as YYYY-MM-DD, and `meeting` and `age_group` are optional. A result for an athlete or event that was never added, here or earlier in the batch, is a 422, and then nothing in the batch is applied.
  - `{"id": "<uuid>", "type": "change_result", "result_id": "<uuid>", "mark": 12.1, "date": "...", "meeting": "...", "age_group": "..."}`: replaces what it names, at least one of them. The athlete and event stay.
  - `{"id": "<uuid>", "type": "remove_result", "result_id": "<uuid>"}`: a removed result never comes back.

  Each answers as Shopping operations do, with its `seq` and whether it `changed` anything, and sending it again gets the same answer. Any invalid field is a 422, and nothing in the batch is applied.
- `GET /running?after=N` answers `{"athletes": [...], "events": [...], "results": [...], "seq": 14}`: everything changed after N, each with the fields above, its `seq`, and for results `removed`. With `after=0` it's everything except removed results.
- After a batch that changed something, live updates send `{"list": "running", "seq": 12}`.

`scripts/running.py` signs in as `whoami.py` does and lists what's kept, or `add` an athlete, an event and a result from the names and mark given as arguments, then `remove` that result. See its docstring.

## To-dos

The family's To-dos (#118, slice 6), one shared list kept like the Shopping list in the same container, in their own partition (`listId` `todos`). The Hub and Members can both use them. A To-do with a due date can repeat (#119). The family app (AB#120) and the Hub (AB#121) use them.

- `POST /lists/todos/operations` takes `{"operations": [...]}`, at most 100, each one of:
  - `{"id": "<uuid>", "type": "add_todo", "todo_id": "<uuid>", "text": "Put the bins out", "due": "2026-11-30", "repeat": "FREQ=WEEKLY;BYDAY=MO"}`: the due date is the Household's local date as YYYY-MM-DD. Leave it out for a To-do with no date. Leave `repeat` out for a one-off; a repeat needs a due date. A To-do id already used, even by a removed one, isn't added again.
  - `{"id": "<uuid>", "type": "edit_todo", "todo_id": "<uuid>", "text": "...", "due": "2026-12-01", "repeat": "FREQ=DAILY"}`: changes the text, the due date, the repeat, or any of them, and one is needed. `"due": null` takes the date off and `"repeat": null` stops it repeating; leaving either out keeps it.
  - `{"id": "<uuid>", "type": "tick" | "untick" | "remove", "todo_id": "<uuid>"}`
  - `{"id": "<uuid>", "type": "skip_occurrence" | "stop_repeating", "todo_id": "<uuid>"}`: for a repeating To-do, below.

  A `tick` or `skip_occurrence` may carry `"occurrence": "2026-11-30"`, the date the device showed; if it isn't the current occurrence any more, it changes nothing, so two devices ticking the same occurrence don't tick the next one too.

  Text is trimmed and must be 1 to 200 characters. Each answers as Shopping operations do, with its `seq` and whether it `changed` anything, and sending it again gets the same answer. Anything invalid is a 422, and none of the batch is applied.
- `GET /lists/todos/items?after=N` answers `{"todos": [...], "seq": 14}`: every To-do changed after N, each with its `id`, `text`, `due` (null for none), `repeat` (null for a one-off), `ticked_off`, `ticked_off_at`, `done_occurrence` and `done_at` (for repeats, below), `removed` and `seq`. A removed To-do comes as a marker, for devices to drop. With `after=0`, it's the To-dos not done, and those ticked off in the last 10 minutes.
- After a batch that changed something, live updates send `{"list": "todos", "seq": 12}`.

They merge as Shopping items do: ticked-off, the text, the due date and the repeat are separate fields, so changing one never undoes another, and otherwise the latest to arrive wins. Removing beats anything later.

### Repeats

A repeat is one of the presets, as an RFC 5545 RRULE without `RRULE:`, read with python-dateutil:

| Preset | `repeat` |
| --- | --- |
| Every day | `FREQ=DAILY` |
| Every week on chosen days | `FREQ=WEEKLY;BYDAY=MO,TH` |
| Every 2 weeks, on chosen days | `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO` |
| Every month on a date | `FREQ=MONTHLY;BYMONTHDAY=31` (1 to 31; a month without that date is skipped, as RFC 5545 says) |
| Every month on a weekday | `FREQ=MONTHLY;BYDAY=1MO` (`1` to `4` for the first to fourth, `-1` for the last) |
| Every year | `FREQ=YEARLY` (on the due date's day) |
| Every N days (#171) | `FREQ=DAILY;INTERVAL=60` (2 to 365) |
| Every N weeks, on chosen days | `FREQ=WEEKLY;INTERVAL=3;BYDAY=MO` (3 to 52; 2 is the preset above) |
| Every N months on a date | `FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7` (2 to 12, on the 1st to the 28th only: every 2 months from the 31st would skip to August) |

Any other rule is a 422, so every repeat can be shown in words. The server keeps one spelling (keys in that order, days Monday first) and answers with it. An edit that would leave a repeating To-do without a due date, by adding a repeat to an undated To-do or taking a repeating To-do's date off, changes nothing (`changed: false`), and the rest of the batch applies. It isn't a 422, as it depends on what's stored, and a 422 would refuse a batch queued offline every time it's sent. An edit that sends `"due": null` with a repeat in the same operation is a 422.

- **One To-do, due on its current occurrence.** The repeat counts from its due date. A one-off with a due date can be given a repeat, which counts from that date.
- **`tick`** records that occurrence as done, in the log with its date (`occurrence`), and moves the To-do to its next date: the first in the rule after the current one that isn't before the Household's today (UK time), so missed days don't pile up. A daily To-do due three days ago, ticked today, is due today; ticked again, tomorrow. For 10 minutes, the catch-up shows the occurrence just done as `done_occurrence` and `done_at`, as a one-off shows ticked off, and `untick` puts it back. A repeating To-do itself is never `ticked_off`.
- **`skip_occurrence`** (Skip this one) moves it to its next date the same way, without counting it done.
- **`stop_repeating`** (Stop repeating) removes it, as `remove` does. It changes nothing on a one-off.
- **`"repeat": null`** ends it after the current occurrence, which stays as a one-off on its due date.

`scripts/todos.py` signs in as `whoami.py` does and lists the To-dos, or runs through test To-dos (`check`) due on 31 December 2099: a one-off it adds, edits, ticks and removes, then one repeating every year, which it checks a non-preset rule is refused for, ticks (to 2100), skips (to 2101) and stops repeating.

## Photos

The Household's photos (#143, [ADR 0019](../docs/adr/0019-photos-in-a-blob-storage-account-of-their-own.md)), shared from phones and shown on the wall. Each is a JPEG display copy, made on the phone, in a Blob storage account of its own as `<photo id>.jpg` in the `photos` container, and a record in the lists container's `photos` partition, kept like the Meals. The Hub and Members can both use them. Nothing ever holds a key to the account: phones upload and the Hub reads with short-lived user-delegation SAS URLs the API signs, with a user delegation key it gets with the function app's managed identity (Storage Blob Data Contributor on that account alone).

- `POST /photos/uploads` takes `{"photo_id": "<uuid made on the phone>", "sha256": "<64 lowercase hex characters, of the original>", "size": 412345, "taken_at": "2026-11-28T14:03:00"}` (`taken_at` is optional, ISO 8601, kept as written) and answers `{"photo_id": "…", "url": "https://…/photos/<photo id>.jpg?…", "expires_at": "…", "restored": false}`. The URL can create that one blob and nothing else (`sp=c`) for 15 minutes: PUT the JPEG to it with `x-ms-blob-type: BlockBlob`. It can't overwrite the blob once it's there, read it, or reach any other blob.
  - A photo whose original (by its SHA-256) is already there and not deleted, or whose id is taken, is a 409 with `{"detail": {"message": "…", "photo_id": "<that photo>"}}`.
  - One whose original matches a deleted photo restores that photo instead, and answers `{"photo_id": "<that photo>", "url": null, "expires_at": null, "restored": true}`.
  - A size over 3 MB is a 413. Once there are 5,000 photos not purged (deleted ones count until they're purged), it's a 507 saying so, until one is purged.
  - An add whose blob isn't there is a 422 with `detail.reason` `missing` (the others are `too_big` and `not_a_jpeg`); the family app uploads its queued copy again and adds it.
- `POST /photos/operations` takes `{"operations": [...]}`, at most 100, each one of:
  - `{"id": "<uuid>", "type": "add", "photo_id": "<uuid>", "sha256": "…", "taken_at": "…", "width": 1920, "height": 1440}`: once the upload is done. It checks the blob is there, at most 3 MB and starts with JPEG's magic bytes (`FF D8 FF`), so PNG and WebP are refused too: the phone converts them. If not, or if its original is already there, or it would go past 5,000 photos, the blob is deleted, so the phone can upload again, and it's a 422 (409 for the original, 507 for the cap) with the photo's id, and nothing in the batch is applied. Adding a photo already added changes nothing.
  - `{"id": "<uuid>", "type": "delete", "photo_id": "<uuid>"}`: it can be restored for 30 days.
  - `{"id": "<uuid>", "type": "restore", "photo_id": "<uuid>"}`: undoes a delete, until it's purged.

  Each answers as Shopping operations do, with its `seq` and whether it `changed` anything, and sending it again gets the same answer.
- `GET /photos?after=N` answers `{"photos": [...], "seq": 14}`: every photo changed after N, in order, each with its `id`, `sha256`, `taken_at`, `width`, `height`, `added_by`, `added_at`, `deleted`, `deleted_at`, `purged`, `seq` and `url`. A photo that isn't deleted has a `url` that can read it, and nothing else (`sp=r`), for an hour; a deleted or purged one has none. With `after=0` it's the photos not deleted.
- After a change, live updates send `{"list": "photos", "seq": 12}`.
- Every day at 03:30 UTC, a timer (`purge_photos` in `function_app.py`) removes the blob of each photo deleted more than 30 days ago and marks it `purged`, which the catch-up then reports. A purged photo is gone for good.
- After the purge, the same timer sweeps: it deletes each `<uuid>.jpg` blob created more than 7 days ago that has no photo record in any state (shown, deleted, or purged), which is an upload whose add never came. Nothing is deleted if the container or the photos log can't be read, or if more than 50 blobs would go in one run (an error is logged instead). The sweep runs even if the purge failed, and logs how many it deleted.
- Without `PHOTOS_BLOB_URL`, as on the PC, these say 503, "Photos aren't set up yet".

`scripts/photos.py` signs in as `whoami.py` does and lists the photos without their URLs, or runs through a test photo (`check`): it uploads a tiny JPEG with its upload URL, checks that a second PUT, a GET and a PUT to another blob with that URL are refused, adds it, reads it with its read URL, and deletes it, leaving a deleted record that the timer purges 30 days later.

## Ideas

The Household's ideas and bug reports from the wall, on the private Azure DevOps board (#115, [ADR 0018](../docs/adr/0018-the-backend-talks-to-azure-devops-with-a-key-vault-token.md)). Only the Hub can call these: a Member's token or session gets a 403. The backend only ever creates cards in New, and only ever changes or reads cards tagged `from-kids`.

- `POST /ideas` takes `{"kind": "idea" | "bug", "text": "…", "sender": "…", "part": "…"}` and answers 201 with `{"id": 123}`, the card's id. An idea is a User Story and a bug a Bug, created in New and tagged `from-kids`, titled with the text, with the text, who sent it and the part in its description (and a Bug's repro steps), HTML-escaped. The text is trimmed and must be 1 to 200 characters; the sender and the part 1 to 50. A bug needs its part. Anything else is a 422, and nothing is created.
- `PUT /ideas/{id}/votes` takes `{"count": N}`, 0 to 999, and answers 204. It leaves exactly one `me too: N` tag on the card, or none for 0, and keeps its other tags. If the card changed in between, it reads it again and tries again. A card not tagged `from-kids` is a 403 and is left alone; one that doesn't exist is a 404.
- `GET /ideas` answers `{"ideas": [{"id": 123, "column": "Refined", "state_changed_at": "2026-11-28T09:30:00Z"}, ...]}`: every `from-kids` card, by id, with its column and when it last changed state. The column is by the name the Hub knows (Idea, Refined, Active, In review, Done or Removed), which isn't always the board's: New is Idea, Develop is Active, and Develop Done, Test and Test Pass are In review.

It signs in to Azure DevOps with a personal access token, Work Items (Read & write) only, from the Key Vault (`DEVOPS_TOKEN`, a Key Vault reference), on the board at `DEVOPS_ORGANIZATION_URL` and `DEVOPS_PROJECT`. Until the token is there ([the ideas runbook](../docs/runbooks/ideas-setup.md)), these say 503, "Ideas aren't set up yet". If Azure DevOps can't be reached, or refuses the token, as when it's expired, it's a 503 and the log says why.

## Alexa

`POST /alexa` answers the private "Family Hub" Alexa skill ([ADR 0020](../docs/adr/0020-alexa-through-a-private-custom-skill-on-the-backend.md)), so "Alexa, ask Family Hub to add milk", or "Alexa, open Family Hub", then "eggs", "and bread", "that's all", puts them on the Shopping list, and "remove milk" ticks it off. It needs no sign-in, as Alexa can't give one; instead every request is checked as Amazon's "Host a custom skill as a web service" requires:

- The `SignatureCertChainUrl` header must be https, host `s3.amazonaws.com` (any case), port 443 if given, and a path that, once normalised, starts `/echo.api/` (case-sensitive). Only then is the chain fetched. Its certificate must be in date, carry `echo-api.amazon.com`, and chain to a root in certifi's bundle. Verified certificates are kept by URL until they run out.
- The `Signature-256` header must be the base64 RSA SHA-256 signature of the raw body by that certificate.
- The request's `timestamp` must be within 150 seconds of now, either way.
- Any of those failing is a 400. Then, until the app setting `ALEXA_SKILL_ID` is set (the Bicep parameter `alexaSkillId`, from the pipeline variable `FAMILYHUB_ALEXA_SKILL_ID`), it's a 503, "Alexa isn't set up yet". A request for another skill (`context.System.application.applicationId`) is a 403.

It's a conversation: after each add, Alexa says so briefly ("Added Eggs. Anything else?") and keeps listening, asking for `AddItemIntent`'s `item` slot (`Dialog.ElicitSlot`), so a bare "eggs" is the next item. It ends, with "Okay, bye.", on `DoneIntent` ("that's all", "nothing else", "no thanks"), `AMAZON.NoIntent`, stop or cancel, on one of those heard as the item, or when Alexa ends the session itself (`SessionEndedRequest`). When a conversation starts (the session's first request) and ends, every live connection hears `{"alexa": "started"}` or `{"alexa": "ended"}`, so the wall can show the list while someone adds by voice; clients that don't know it ignore it.

`AddItemIntent` adds its `item` slot as an add operation by `alexa`, through the Shopping list's own operations, so the wall and phones hear of it live. The item is kept as Alexa heard it, less a leading "and", "also", "add" or "put" and, after "add" or "put", a trailing "to/on the (shopping) list" (while the skill asks for the item, "add coffee" can land in it whole), then trimmed, its first letter capitalised and cut to 200 characters. Its operation and item ids are made from Alexa's `requestId`, so a retried request is the same operation and adds nothing more. If a matching name (as Shops match them) is still to get, nothing is added, and Alexa says it's already there. The launch phrase asks what to add or remove; help and fallback answer briefly and keep listening; `SessionEndedRequest` gets an empty answer. Alexa speaks every answer, so Cosmos DB failing is a 200 that says so, and ends the conversation. Logs never carry the request body, the item or the Alexa user id.

Removing ticks off (#165): "remove cheese", "delete cheese", "take cheese off", "take off cheese", "cross off cheese" or "tick off cheese", optionally with "from/off the (shopping) list" after, ticks off every item still to get whose name matches (by `match_name`, so plurals aren't merged), as Tick operations by `alexa`, and Alexa says "Ticked off Cheese. Anything else?" and keeps listening. It arrives as `RemoveItemIntent`, or as `AddItemIntent` whose item starts with one of those phrases (perhaps after "and" or "also"), since while the skill asks for `AddItemIntent`'s item the whole utterance can land in it; one list of phrases in `alexa.py` serves both, and the tests check every `RemoveItemIntent` sample is in it. Nothing still to get by that name: "Cheese isn't on the list", or "Cheese is already ticked off" if it was ticked off in the last 10 minutes; nothing changes. "Remove" alone gets a hint. Each tick's operation id is made from the `requestId` and the item's id, so a retried request ticks nothing more (and, its ticks done, answers that it's already ticked off).

The skill's interaction model, en-GB, is [alexa/interaction-model.en-GB.json](alexa/interaction-model.en-GB.json), to paste into the developer console.

## Live updates

Devices hear about a change made elsewhere within about a second, through Azure Web PubSub, rather than asking over and over.

- `GET /live`, signed in as a Member or the Hub, answers `{"url": "wss://…"}`: a Web PubSub client URL for the `familyhub` hub, with an access token that lasts 60 minutes. Connect a plain WebSocket to it. To reconnect, ask for a new URL.
- After a batch of operations that changed something, every connection gets one message: `{"list": "shopping", "seq": 12}`, the highest number the batch changed. Then fetch `GET /lists/shopping/items?after=<your last seq>`. Ignore lists you don't show.
- A batch that changed nothing, such as a resend, sends nothing. A batch that failed partway still sends a message for what it saved.
- The message is never the change itself, so a missed one costs nothing: the next catch-up gets it. Sending it has a 5-second timeout and no retry, and if it fails, the batch is still saved and answered, and the failure is logged.
- Without `WEBPUBSUB_ENDPOINT`, as on the PC, `GET /live` is a 503 and no messages are sent.

Web PubSub's keys are off, so the API makes each token through Web PubSub's own API, with the function app's managed identity and its Web PubSub Service Owner role. The free tier allows 20 connections at once and 20,000 messages a day, each message to each connection counting once. Past a limit, connections or messages are refused, not charged for.

`scripts/shopping.py` signs in as `whoami.py` does, and lists the Shopping list, runs through every operation with test items, or listens for live updates while making a change (`live`), to check it by hand. `clear` removes every item and keeps Shops, to start the list again (AB#103). `regulars [N]` lists the regulars, best first, 24 unless N (AB#109).

## What's here

- `familyhub_api/`: the FastAPI app, with no Azure Functions in sight, so it runs and is tested as a plain FastAPI service. `main.py` has the routes, `auth.py` checks tokens, `sessions.py` signs Members in and keeps their sessions, `accounts.py` reads the Household's accounts from Cosmos DB, `lists.py` has the lists' operations and rules, `meals.py`, `running.py`, `todos.py` and `photos.py` the Meals', Running's, the To-dos' and the photos', `cosmos_lists.py` keeps them in Cosmos DB, `photo_blobs.py` signs the photos' SAS URLs and checks their blobs, and `live.py` sends live updates through Web PubSub. `alexa.py` checks and answers the Alexa skill's requests.
- `function_app.py`: the Azure Functions entry point. `AsgiFunctionApp` hands every HTTP request to the FastAPI app, and a timer purges the photos deleted more than 30 days ago, every day.
- `host.json`: the Functions host's settings. Routes have no `/api` prefix, so it's `/health`, not `/api/health`.
- `tests/`: pytest tests, run with FastAPI's test client. Sign-in's tests sign their own tokens with a key made for the test. The tests use stand-ins for Cosmos DB, the lists' one refusing clashing writes as a transactional batch would.
- `scripts/`: tools for checking and running the backend by hand, not deployed.
- `pyproject.toml` and `uv.lock`: the dependencies, managed with [uv](https://docs.astral.sh/uv/). The pipeline makes `requirements.txt` from `uv.lock` for the deploy, as Flex builds the app from that.

## Run it on the PC

You need Python 3.12, as the function app runs, and uv.

```
cd backend
uv sync
uv run pytest
uv run --with "fastapi[standard]" fastapi dev familyhub_api/main.py
```

Then <http://127.0.0.1:8000/health> answers, and it reloads when the code changes.

## Lint and formatting

[Ruff](https://docs.astral.sh/ruff/) lints and formats the code, with the rules in `pyproject.toml`. It's enforced in three places:

- **Before each commit,** by a [pre-commit](https://pre-commit.com) hook ([`.pre-commit-config.yaml`](../.pre-commit-config.yaml)) that runs ruff on staged backend files, fixing what it can. A commit it fixes stops, so the change can be checked and added. Set it up once per clone, from the repo root:

  ```
  uv tool install pre-commit
  pre-commit install
  ```

- **On every pull request,** by the `backend` job in GitHub Actions CI, a required check, so a pull request with lint errors can't merge.
- **Before deploying,** by the Azure DevOps pipeline.

The hook runs ruff through uv, so it's the version locked in `uv.lock`, the same as CI. To run it by hand: `uv run ruff check .` and `uv run ruff format .`.

## Deploying

A merge to `main` that touches `backend/` or `infra/` runs the pipeline ([`infra/azure-pipelines.yml`](../infra/azure-pipelines.yml)): it deploys the Bicep, then zips this folder's source with `requirements.txt` and deploys it to the function app, which builds it. Then it checks that `/health` answers.

## Measuring cold starts

Flex scales to zero after a quiet spell, and Microsoft doesn't say how long that takes, or how long a cold start is. `/health` returns `started_at`, when the process started, so a new `started_at` means that request had a cold start. To measure:

- **The wait before scaling to zero:** call `/health` after longer and longer quiet spells (5, 10, 15, 20, 30 minutes), and note the shortest one after which `started_at` changes.
- **The cold start:** time the requests whose `started_at` changed, against ones that didn't. For example: `curl -s -o /dev/null -w '%{time_total}\n' https://<function app>.azurewebsites.net/health`.
