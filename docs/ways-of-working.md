# Ways of working

How work moves from an idea to the wall. The backlog is the private Azure DevOps project
[FamilyHub](https://rossgraham.visualstudio.com/FamilyHub); the code is here. It's private because ideas can carry family
details, and this repo is public, so issues aren't used.

Most work is done by Claude Code sessions, with Ross deciding what matters and merging. Four skills cover the work, and
`scripts/board.mjs` is how they read and update the board.

| Skill                | Picks up                                                                  | Leaves it in                                        |
| -------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| `/refine-story [id]` | the top card in New, or the one given                                     | Refined, or still in New with what's left to answer |
| `/pickup [id]`       | the top card in Refined, or the one given; or a card sent back to Develop | Test                                                |
| `/pickup-cloud`      | the top card in Refined tagged `cloud`, in a cloud session                | Test, or New with a question for Ross               |
| `/review-story [id]` | the card Ross names, only when he asks for a review                       | Test (approved) or Develop (changes requested)      |

## The board

Epics hold Features, Features hold User Stories, and Bugs sit beside stories. Each column's description on the board
repeats its rule from here.

| Column       | State    | Means                                                                                                       |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------- |
| New          | New      | Written down, nothing more; or a question on it for Ross                                                    |
| Refined      | New      | Fully kitted and ready to implement: meets the Definition of Ready                                          |
| Develop      | Active   | Being built, on a branch                                                                                    |
| Develop Done | Active   | Built, and waiting for the tester: a draft PR is open and CI is green                                       |
| Test         | Resolved | Being checked against its acceptance criteria: by the tester, or by Ross for a card built without the squad |
| Test Pass    | Resolved | Passed, its PR marked ready, and waiting for Ross to merge it, check it where it runs and sign it off       |
| Done         | Closed   | Merged and checked                                                                                          |

## How a card moves

Every move by Claude posts a comment on the card saying why. A move without its comment didn't happen properly.

| Move                     | Who                                | Only when                                                           | Comment                                                     |
| ------------------------ | ---------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| New → Refined            | Ross, or `/refine-story`           | It meets the Definition of Ready                                    | **Refined**: what was decided, and anything Ross was asked  |
| Refined → Develop        | `/pickup`, or `/pickup-cloud`      | It's Refined                                                        | **Started**: the branch, and any dev server's address       |
| Develop → Test           | `/pickup`, or `/pickup-cloud`      | A PR is open with `AB#<id>`, CI is green and the evidence is posted | **Evidence** (below)                                        |
| Test → Develop           | Ross, or `/review-story`           | It needs changes                                                    | **Review** (below)                                          |
| Merge                    | Ross only                          | CI is green, and the review is green if Ross asked for one          | —                                                           |
| Test or Test Pass → Done | Ross, or `/pickup` after the merge | It's checked where it runs                                          | **Verified**: what was checked, where, and in which release |
| Refined → New            | Ross, or either pickup skill       | It turns out not to be ready                                        | What's missing                                              |
| Develop → New            | `/pickup-cloud`                    | It needs a decision from Ross once it's started                     | **Question**: the options, a recommendation, and any branch |

The columns are the squad's as well: a small set of agents, being added under AB#181, that take a card tagged `cloud`
from Refined to Test Pass. Cards built without the squad skip Develop Done and go from Develop to Test. So far there are:

- the coder, [`.claude/agents/coder.md`](../.claude/agents/coder.md): Develop → Develop Done;
- the tester, [`.claude/agents/tester.md`](../.claude/agents/tester.md): Develop Done → Test, then Test Pass, or back to
  Develop the first time it fails.

A second fail, or a decision that's Ross's, goes to New with a **Question**.

A squad PR is a draft, which GitHub won't merge, until the tester has passed its latest commit. The coder opens it as a
draft, and turns an open one back into a draft before pushing a fix. On a pass, the tester marks it ready; on a fail or a
**Question**, it stays a draft. Ross can mark one ready himself, with "Ready for review" on GitHub, such as when the
tester passed it but couldn't. `/pickup` and `/pickup-cloud` have no tester, so they don't use drafts.

Ross starts them with [`/deliver`](../.claude/skills/deliver/SKILL.md), the delivery manager, in a cloud session. It acts
on his sign-offs, then takes one card as far as Ross: one sent back first, then one waiting for the tester, then the top
Refined one. `scripts/deliver.mjs` decides, and `/deliver` only starts the agents. It ends with what's waiting for Ross.

No card goes to Done without evidence of a test pass on it: a **Tested: pass** newer than its last change, or **Evidence**
that covers every criterion. If it has neither, it's tested first.

### What agents leave on a card

The card is all that passes from one agent to the next, so each one's comment starts with its heading, in bold, and says
only what the next one needs:

| Heading      | From      | Holds                                                                                                |
| ------------ | --------- | ---------------------------------------------------------------------------------------------------- |
| **Design**   | Architect | The options, the choice and why, and what to build                                                   |
| **Built**    | Coder     | The PR and commit, the plan in a few lines, and what wasn't checked                                  |
| **Tested**   | Tester    | Pass or fail; a result and proof for each criterion; what to fix; what Ross has to check once merged |
| **Question** | Any       | What Ross has to decide, the options and a recommendation, and the branch if there is one            |

### Signing off

A card in Test Pass is Ross's. If its PR is still a draft, `/deliver` says so, and he marks it ready first. He merges it,
checks it where it runs, and signs it off by dragging it to Done, or back to Develop with a comment saying what to fix.
For a card tagged `cloud`, a comment does it too: `OK`, or `Fix: <what's wrong>`, which the next `/deliver` acts on. `OK`
counts only once the PR is merged and the card has a **Tested: pass** newer than its last change. Agents' comments are
posted as Ross, so no agent ever starts one with `OK` or `Fix:`.

A card that turns out not to be needed goes to Removed, with a comment saying why.

### Screenshots

Where a picture shows the problem better than words, it goes on the card with `board.mjs attach`:

- **A UI bug** gets a screenshot of what's wrong when it's raised, and one of it fixed in its evidence. A bug with no
  visible symptom, such as a crash in a log, doesn't need one.
- **A story that changes the screen** gets screenshots of the result in its evidence, in each theme it affects.
- They go on the card, not in the PR, because the board is private and a screenshot of the real Hub can show the
  Household's Events and names. PR screenshots use sample data only, as the screenshot tests do.
- From the Pi: `ssh hubadmin@familyhub.local` and a screenshot of the kiosk, or from a PC: the Playwright screenshot
  tests' images, or a browser at the same 1920×1080.

### Definition of Ready

Refining is the work of moving a card from New to Refined. There's no column for it: a card stays in New until it's
fully kitted, and anything left to answer goes in a comment on it. Refined means this is all true:

- The problem, and who it's for, are written down.
- Every acceptance criterion can be tested, and says how it will be checked: a unit test, an e2e test, a screenshot test,
  on the Pi, on the backend, or by hand. For example: "Settings shows Auto chosen by default. _Checked by: e2e test._"
- If the screen changes, there's a mockup or the card says why one isn't needed.
- It says whether an ADR is needed, and the ADR is part of the work if so.
- It fits in one PR. If it doesn't, it's split; a Feature is split into User Stories.
- Nothing it depends on is unfinished.

### Seeing it while it's built

No change is built blind. Ross sees and tries each card's work on the PC with the Hub's real setup, while it's built:

- A card that changes anything on the screen gets its own dev server when it's picked up. In its worktree,
  `node scripts/card-dev.mjs` (in `app/`) starts it at `http://localhost:<6000 + id>`, such as 6054 for AB#54, with the
  main checkout's `app/.env` and a copy of its `app/data`. The sign-ins, calendars and Nest are real, so trying a change
  does it for real. The Hub's own databases are a copy, so changes to Stars or Settings stay in it. `--fresh-data`
  copies them again.
- The address goes in the **Started** and **Evidence** comments, so Ross can try it before the review.
- Ross's own dev server, on 5173, shows what's merged: after each merge, `node scripts/card-dev.mjs --main` moves the
  main checkout to origin/main (on the main branch, by fast-forwarding it) and restarts it. If anything in the main
  checkout is changed, it's on another branch, or its main has diverged from origin/main, it's left alone and the
  script says so.
- `node scripts/card-dev.mjs --stop` stops a card's dev server, before its worktree is removed.

The servers run on their own, so they outlive the session, and log to `app/data/dev-server.log`.

Cards built in the cloud are the exception: they have no dev server, only screenshots with sample data.

### In the cloud

A card Ross tags `cloud` on the board can be built by a Claude Code cloud session, with his PC off, by running
`/pickup-cloud` there. The tag is Ross's to add, to a card that can be built and checked without the PC, the Pi or real
data.

- `/pickup-cloud` takes only the top Refined card tagged `cloud`. `/pickup` leaves those cards alone unless it's given
  the id.
- It works as `/pickup` does, but with no dev server, and with GitHub's REST API (`gh api`) or the session's GitHub
  tools, as `gh pr` doesn't work there.
- If something is Ross's to decide, it asks on the card, moves it to New and stops. Once it's answered, the card goes
  through `/refine-story` or straight back to Refined.
- It never merges and never moves a card to Done. A cloud card sent back from review, or merged and waiting to be
  checked, is carried on with `/pickup <id>` on the PC.

**The board from there.** The cloud environment holds the Azure DevOps token as a network secret for
`rossgraham.visualstudio.com`, which its proxy adds to each request, so the session never sees it. `board.mjs` uses the
Azure CLI there as it does anywhere. Only when `CLAUDE_CODE_REMOTE` is `true`, it gives the CLI a placeholder token if
there's none, and has `attach` go through the proxy. The environment's setup script has to install the Azure CLI and its
`azure-devops` extension. To push, the Claude GitHub App has to be installed on this repo.

**What the cloud can't check**, so the evidence says it wasn't:

- the change on a dev server with the real sign-ins, calendars, Nest and data;
- anything on the Pi: the kiosk, touch, sound, the real screen, or a release arriving;
- the setup scripts in `ansible/`: their test can't install its packages there, so only CI runs it;
- `infra/`: the network doesn't allow the download `az bicep build` needs, and CI doesn't build it either;
- the backend as deployed, and Alexa, phones and anything else outside the repo;
- `npm run test:screenshots` as it is. The same tests do run there in CI's image, as `/pickup-cloud` describes, and CI
  runs them on the PR.

### Evidence

Posted by `/pickup` when it hands a card to review, and repeated in the PR description:

- the PR and its latest commit;
- **each acceptance criterion, with its proof**: the tests that cover it and their result, commands run and what they
  showed, screenshots, or what was checked by hand;
- **what wasn't checked, and why**, such as screenshot tests when Docker wasn't running, or anything that can only be
  checked on the Pi after release;
- whether the root README changed, and if not, why not;
- for a PR that only changes `docs/`, `design/`, `site/` or Markdown outside `app/`, that CI skipped its checks
  (they show as passed without running), in place of CI being green;
- for a change anyone can see on the screen, **screenshots** of it, and for a UI bug, of it fixed, and the address of
  its dev server.

Unverified is fine if it's said. Claiming something was checked when it wasn't is the one thing that isn't.

### Review

Reviews cost tokens, so they run only when Ross asks for one, on the PRs he chooses. Nothing starts one
automatically, and `/pickup` hands over without one. When he wants a PR reviewed, he runs
`node scripts/review-story.mjs <id>` (or asks a session to), which runs `/review-story` in a new, headless Claude Code
session that didn't write the code:

- It starts in a fresh worktree at the PR's latest commit, with no conversation behind it. The launcher makes it afresh
  every time, removing whatever a failed run left at its path (and nothing outside `.claude/worktrees/review-*`). It
  gets only the card number; it reads the card and the PR itself. The implementing session can't brief it.
- It can read code and run the checks CI runs, but it has no tools to edit files, commit or push. It's not a sandbox:
  running the PR's tests and `scripts/board.mjs` runs the PR's own code, which is reviewed with that in mind.
- It checks each acceptance criterion against the code and the evidence, re-runs the tests it needs rather than trusting
  the evidence, and looks for bugs.
- It sets the `story-review` status on the commit it reviewed, never on whatever is latest when it finishes: green to
  approve, red for changes. It sets the status first, so a run cut off after it still leaves the verdict. `Protect
  main` doesn't require it, so it doesn't block a merge by itself; a red review means don't merge until it's addressed.
  It's a status rather than an approval because GitHub won't let Ross approve his own PRs.
- Then it posts a **Review** comment on the card and the PR: a verdict for each criterion (met, not met or
  unverified), findings with files and lines, and the commands it ran.
- It runs with a fixed list of allowed tools (`scripts/review-story-lib.mjs`): Bash for the checks and the board, not
  PowerShell. Its log goes in `.claude/worktrees/review-logs/`. If its run fails without a verdict, the launcher prints
  why (the exit code and the end of its error output), saves that as the log, and marks `story-review` red.
- The launcher never overwrites a status the reviewer set. If the reviewer set none, it marks it red and says to look
  for a Review comment on the card first, and set the status from it by hand if there is one. If it can't read the
  status after 3 tries, it leaves it as it is (pending, from the start of the run) and says to check with
  `gh pr checks <pr>`.

Ross can also run `/review-story <id>` in a new terminal. Never in the session that wrote the code.

### After the merge

The card stays in Test or Test Pass until it's checked where it runs: on the Pi for the Hub, which installs each release
itself, or on the backend after its deploy. Changes under `ansible/` reach the Pi only when the playbook is run; see
[Pi setup](runbooks/pi-setup.md). The **Verified** comment says what was checked and on which release, and the card
moves to Done. Something that only runs in CI or on a PC is Done at merge, saying so. Either way, Ross's dev server is
updated with `node scripts/card-dev.mjs --main`, and the card's is stopped before its worktree is removed.

## Commits and pull requests

- A card's sender, as on the Household's ideas and bug reports from the wall (cards tagged `from-kids`), never goes in
  the repo: not in a commit, PR, branch name, test, doc or anything else. It's on the card, which is private, and stays
  there.
- Branches are named `ab<id>-<short-name>`, such as `ab38-ways-of-working`.
- Every commit message and PR description mentions `AB#<id>`, which links them to the card. The PR description uses
  `Fixes AB#<id>` only if merging should close the card, which is only when nothing needs checking after the merge.
- Every PR updates the root README when what the Hub does changes.

## scripts/board.mjs

```
node scripts/board.mjs show <id>                 the card: fields, links, comments
node scripts/board.mjs next <column> [type] [--tag <tag>] [--without-tag <tag>]
                                                 cards in a column, top priority first, with their tags
node scripts/board.mjs cards <tag>               the cards with a tag that aren't Done, with their comments, as JSON
node scripts/board.mjs move <id> <column>        to New, Refined, Develop, Develop Done, Test, Test Pass or Done, if its board has it
node scripts/board.mjs comment <id> < body.html  posts HTML from stdin to the card's discussion
node scripts/board.mjs set <id> <title|description|acceptance> < value.html
                                                 replaces a field with HTML (or text) from stdin
node scripts/board.mjs create <type> <title> [parent id] < description.html
                                                 a new card in New, as a child of the parent
node scripts/board.mjs attach <id> <file> [caption]
                                                 attaches a screenshot to the card and shows it in a comment
node scripts/board.mjs columns [board]           each board's columns and their rules
node scripts/board.mjs columns --plan|--apply    what would make the live boards match LAYOUT in board-lib.mjs, or do it
node scripts/board.mjs status <commit> <success|failure|pending> <description>
                                                 the story-review status on the commit that was reviewed
```

To change the columns, change `LAYOUT` and `COLUMNS` in `scripts/board-lib.mjs` in a PR, and run `columns --apply` once
it's merged. The backend turns the names into the ones the Hub's Ideas tab knows (`COLUMN_FOR_THE_HUB` in
`backend/familyhub_api/ideas.py`), so a new or renamed column needs adding there, and deploying, first.

In a cloud session it needs no token; see [In the cloud](#in-the-cloud). Anywhere else, it needs the Azure CLI with the
`azure-devops` extension, signed in, and `gh`. `attach` also needs a personal access token in `AZURE_DEVOPS_EXT_PAT`, as
only the attachments API takes a file and the Azure CLI can only send JSON. Make one in Azure DevOps under User settings
→ Personal access tokens, for the rossgraham organisation only, with **Work Items: Read & write** and nothing else, then
set it for your Windows user:

```
setx AZURE_DEVOPS_EXT_PAT <token>
```

Open a new terminal afterwards. It expires; make a new one when `attach` says it's refused.
