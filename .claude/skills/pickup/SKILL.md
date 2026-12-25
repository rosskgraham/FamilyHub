---
name: pickup
description: Pick up a Refined FamilyHub card (or one sent back from review, or one merged and waiting to be checked), implement it on a branch, post the evidence on the card, open the PR. Use when Ross asks to pick up, start, build or implement the next card or a given one.
argument-hint: '[work item id]'
---

# Pick up a card

Follow [docs/ways-of-working.md](../../../docs/ways-of-working.md); it's the source of truth. You implement. Reviews run
only when Ross asks, in another session. Never review your own work, never start a review yourself, and never merge.

## 1. Pick the card

- With an id (`$ARGUMENTS`), use it and read it: `node scripts/board.mjs show <id>`.
  - **In Develop with a comment saying what to fix**: address every point, then carry on from step 4.
  - **In Test or Test Pass, and its PR is merged**: go to step 7.
  - **In Test or Test Pass, PR open**: it's waiting for Ross; say so and stop.
- Without one, run `node scripts/board.mjs next Develop --without-tag cloud` for cards sent back first, then
  `node scripts/board.mjs next Refined --without-tag cloud`. Offer the top one. Cards tagged `cloud` are for
  `/pickup-cloud`, so they're only picked up here when given by id.
- Check it meets the Definition of Ready. If it doesn't, stop, suggest `/refine-story <id>`, and move it back to New
  with a comment saying what's missing.

## 2. Start

- Make a worktree from the latest main, so Ross's own checkout is untouched:
  `git fetch origin && git worktree add -b ab<id>-<short-name> .claude/worktrees/ab<id> origin/main`, and work there.
- If the card changes anything on the screen, start its dev server, so Ross can see it while it's built: in the
  worktree's `app/`, `node scripts/card-dev.mjs`. It prints the address, `http://localhost:<6000 + id>`.
- `node scripts/board.mjs move <id> Develop`, then post a **Started** comment (branch, the dev server's address if there
  is one, and the plan in a few lines) with `node scripts/board.mjs comment <id>` reading HTML from stdin.

## 3. Build

- Work through the acceptance criteria. Each says how it's checked; write or update that test as you go.
- Run what CI runs for the parts you touched: in `app/`, `npm test`, `npm run check` and `npm run lint`, and the e2e
  tests with `npx playwright test`; screenshot tests only through `npm run test:screenshots` (needs Docker). In
  `backend/`, `uv run pytest`, `uv run ruff check` and `uv run ruff format --check`. For `infra/`, `az bicep build`. For
  `scripts/`, `node --test 'scripts/**/*.test.mjs'`.
- Update the root README if what the Hub does changes, the glossary for new terms, and an ADR if the card says one is
  needed.
- Screenshots: if anyone can see the change, take them (in each theme it affects) for the evidence. For a UI bug, show
  it fixed. Use sample data for anything going in the PR.
- The card's dev server reloads as files change. A change to `vite.config.ts` or the packages needs
  `node scripts/card-dev.mjs --stop` and starting it again. Tell Ross when there's something new to see on it.
- Anything the card didn't foresee that's Ross's to decide: ask. Anything out of scope: create a new card in New with
  `node scripts/board.mjs create`, rather than doing it.

## 4. Open the PR

- A card's sender (a `from-kids` card says who sent it) never goes in the repo: not in a commit, the PR, the branch
  name, a test, a doc or anything else.
- Commit with `AB#<id>` in every message (and the attribution lines from the session's instructions), push, and open
  the PR with `gh pr create`. Its description has `AB#<id>`, what changed and why, and the evidence (step 5). Use
  `Fixes AB#<id>` only if nothing needs checking after the merge.
- Wait for CI: `gh pr checks <pr> --watch`. Fix anything red before handing over.

## 5. Post the evidence

Post an **Evidence** comment on the card (HTML on stdin to `node scripts/board.mjs comment <id>`):

- the PR link and its latest commit;
- the card's dev server address, if it has one;
- a table of each acceptance criterion and its proof: test names and results, commands and what they showed, what was
  checked by hand;
- **what wasn't checked, and why**;
- whether the README changed, and why or why not.

Attach screenshots with `node scripts/board.mjs attach <id> <file> "<caption>"`. Never claim a check that didn't happen.

## 6. Hand over

- `node scripts/board.mjs move <id> Test`, as Ross reviews it there.
- Don't start a review. Tell Ross the PR is ready, and that he can have it reviewed with
  `node scripts/review-story.mjs <id>` if he wants one.

## 7. After the merge

- Check the change where it runs. The Pi installs each Hub release itself; check `/api/health` reports the release
  (`ssh hubadmin@familyhub.local curl -s localhost:3000/api/health`) and look at the change. Changes under `ansible/`
  need Ross to run the playbook first. Backend changes: after the pipeline's deploy.
- Post a **Verified** comment (what was checked, where, which release, screenshots if visible) and
  `node scripts/board.mjs move <id> Done`.
- If it can't be checked yet, say what's waiting and leave it where it is.
- Update Ross's dev server to what's merged: `node scripts/card-dev.mjs --main` (in any worktree's `app/`). If it says
  the main checkout is changed, on a branch other than main, or diverged, tell Ross rather than touching it.
- Stop the card's dev server, `node scripts/card-dev.mjs --stop` in its worktree's `app/`, then remove the worktree:
  `git worktree remove .claude/worktrees/ab<id>`.
