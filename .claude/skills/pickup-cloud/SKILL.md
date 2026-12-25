---
name: pickup-cloud
description: In a Claude Code cloud session, pick up the top Refined FamilyHub card tagged "cloud", implement it on a branch, open the PR and post the evidence on the card. Use only when asked for /pickup-cloud, or to pick up a card in the cloud; on Ross's PC, use /pickup.
---

# Pick up a card in the cloud

Follow [docs/ways-of-working.md](../../../docs/ways-of-working.md), above all its "In the cloud" section; it's the source
of truth. You implement, on your own, and Ross may not be watching. Never merge, never move a card to Done, never start
a review and never review your own work.

This is for a cloud session: if `echo $CLAUDE_CODE_REMOTE` isn't `true`, stop and suggest `/pickup`.

The board's sign-in is added by the network, so never ask for a token, and never print credentials or environment
variables' values. If the board refuses a request, say what it answered and stop.

## 1. Pick the card

- Run `node scripts/board.mjs next Refined --tag cloud` and take the top one. Take only that card: not the next one
  down, not one without the tag, and not one from another column. If there's nothing, say so and stop.
- Read it: `node scripts/board.mjs show <id>`. If it doesn't meet the Definition of Ready, or can only be built or
  checked with something the cloud doesn't have, go to "When a decision is Ross's".

## 2. Start

- Branch from the latest main: `git fetch origin main && git switch -c ab<id>-<short-name> origin/main`. This skill is
  Ross's permission to push that branch, whatever branch the session was given. There's no need for a worktree.
- Check it can be pushed, before the card moves: `git push --dry-run origin HEAD`. If GitHub refuses it, tell Ross what
  it said and stop, leaving the card in Refined.
- `node scripts/board.mjs move <id> Develop`, then post a **Started** comment (the branch, that it's a cloud session with
  no dev server, and the plan in a few lines) with `node scripts/board.mjs comment <id>` reading HTML from stdin.

## 3. Build

- Work through the acceptance criteria. Each says how it's checked; write or update that test as you go.
- Run what CI runs for the parts you touched:
  - in `app/`: `npm ci`, then `npm test`, `npm run check` and `npm run lint`;
  - the e2e and screenshot tests, in CI's own image, as in "Screenshots" below;
  - in `backend/`: `uv sync --frozen --python 3.12`, `uv run pytest`, `uv run ruff check` and
    `uv run ruff format --check`;
  - in `family-app/`: `npm ci`, then `npm test`, `npm run check`, `npm run lint` and `npm run build`;
  - for `scripts/`: `node --test 'scripts/**/*.test.mjs'`.
- Never start a dev server with `card-dev.mjs`: it needs the PC's settings and data.
- Update the root README if what the Hub does changes, the glossary for new terms, and an ADR if the card says one is
  needed.
- Anything out of scope: create a new card in New with `node scripts/board.mjs create`, rather than doing it.

### Screenshots

If anyone can see the change, take screenshots with sample data, in each theme it affects. The e2e tests run the Hub
with sample data only, and a cloud session can run them in the image CI uses. `npm run test:screenshots` can't install
its packages here, so after `npm ci` in `app/`, run this from the repo's root:

```
docker info >/dev/null 2>&1 || { nohup dockerd >/tmp/dockerd.log 2>&1 & sleep 10; }
image=$(grep -o 'mcr.microsoft.com/playwright:[^ ]*' .github/workflows/ci.yml)
docker run --rm --ipc=host -e HOME=/root -v "$PWD:/work" -w /work/app "$image" npx playwright test <spec> --trace off
```

Add `--update-snapshots` when the change is meant to change them. The results are in `app/e2e/__screenshots__/`: look
at every one that changed. For something they don't show, use `page.screenshot` in a temporary spec, and don't commit
it. If Docker won't start, leave the screenshot tests to CI and say so in the evidence.

## 4. Open the PR

- A card's sender (a `from-kids` card says who sent it) never goes in the repo: not in a commit, the PR, the branch
  name, a test, a doc or anything else.
- Commit with `AB#<id>` in every message (and the attribution lines from the session's instructions), and push the
  branch.
- `gh pr` doesn't work in a cloud session. Open the PR with the session's built-in GitHub tools if it has them, or with
  the REST API, with the description in a file outside the repo:

  ```
  gh api repos/rosskgraham/FamilyHub/pulls -f title="<title> (AB#<id>)" -f head=ab<id>-<short-name> -f base=main \
    -F body=@<file> --jq .html_url
  ```

  Its description has `AB#<id>`, what changed and why, and the evidence (step 5). Use `Fixes AB#<id>` only if nothing
  needs checking after the merge.

- Wait for CI on the latest commit, and fix anything red before handing over:

  ```
  gh api "repos/rosskgraham/FamilyHub/commits/$(git rev-parse HEAD)/check-runs" \
    --jq '.check_runs[] | "\(.name): \(.conclusion // .status)"'
  ```

## 5. Post the evidence

Post an **Evidence** comment on the card (HTML on stdin to `node scripts/board.mjs comment <id>`):

- the PR link and its latest commit;
- that it was built in a cloud session, so there's no dev server to try;
- a table of each acceptance criterion and its proof: test names and results, commands and what they showed;
- **what wasn't checked, and why**, including everything in "What the cloud can't check" that the card touches;
- whether the README changed, and why or why not.

Attach the screenshots with `node scripts/board.mjs attach <id> <file> "<caption>"`. Never claim a check that didn't
happen.

## 6. Hand over

- `node scripts/board.mjs move <id> Test`, as Ross reviews it there until the squad has a tester (AB#185).
- Tell Ross the PR is ready and what's left for him to check, then stop. Don't pick up another card.

## When a decision is Ross's

Anything the card doesn't settle that's Ross's to decide, such as scope, behaviour or a trade-off, isn't yours to
guess, and nobody may be there to answer. At any step:

1. If there's work worth keeping, commit it and push the branch. Don't open a PR.
2. Post the question on the card, headed **Question**, with `node scripts/board.mjs comment <id>`: what has to be decided, the options with
   your recommendation, and the branch if there is one.
3. `node scripts/board.mjs move <id> New`, tell Ross, and stop. Don't pick up another card.
