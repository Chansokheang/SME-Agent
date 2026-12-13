# Quick build: a fast path for small projects

Status: built on 11 December 2026 (see "What was built" at the end). It hasn't been measured on a real
project yet.

## Why

On 11 December 2026 the same app, Meal Split, was built two ways. The report is in
`docs/comparisons/meal-split-vs-claude-code/`.

| | Stackee (full team) | Plain Claude Code (one prompt) |
|---|---|---|
| Time | 1 h 55 min | 24 min |
| Cost | about $28 | $5.73 |
| Result | 0 errors, exact maths, 10 of 10 features | the same |

The app came out the same. What made the one-shot good was the prompt: a developer had already settled the technology, security, exact money maths, test data and phone layout. An owner can't write that prompt. Stackee can, from the plan interview.

So in the quick build, Stackee asks the questions, writes the developer-grade prompt, lets one build run make the app, then checks it, puts it online and looks after it. The steps that only produce code (Database Design, design research, UI Design, and the build's 88 KB of design rules) are left out of small projects.

### Where Meal Split's time and money went

| Step | Time | Cost | In the quick build |
|---|---|---|---|
| Plan (two rounds) | 7 min, plus the owner answering | $2.58 | kept |
| Database Design | 5 min | $1.45 | done by the build |
| Design research | 8 min | $1.56 | dropped |
| UI Design | 30 min | $5.80 | dropped; the build picks the look |
| Image maker | 2 min | $0.28 | optional, after the build |
| Build | 42 min | $13.45 | one lean run |
| Ship Bot (getting ready) | 4 min | $2.79 | kept |
| Waiting between steps | about 20 min | | mostly gone, with fewer hand-offs |

The build cost twice the whole one-shot, partly because it resends 88 KB of instructions every turn. Its system prompt plus 10 design and security files add up to 88 KB. The one-shot's prompt was 2 KB.

## What the owner sees

1. **The Chief picks the team.** The owner talks to the Chief as today. For a small app, the handover card offers the **Quick build** team: Plan, Build team, Ship Bot. The card says about how long and how much ("about 30 minutes, about $8"), with a "Use the full team" switch.
2. **The plan interview is unchanged.** The Plan bot asks what it needs to, in plain words. This is where the owner's decisions are made: currency, who signs in, payments, which API.
3. **One build.** After the owner approves the plan, the Build team builds the whole app in one run: data, look, pages, test data and a test account. It then runs Stackee's self-test until it passes.
4. **Then as today:** the lead's "it's ready, here's how to try it" answer, the preview, Ship Bot, changes in the team chat, the daily brief and alerts.
5. **Upgrading later.** A quick project can add UI Design or Database Design at any time, for example "I want a more distinctive look". The plan stays, and those bots work from what was built.

## When a project counts as small

The Chief decides from what the owner said; the Plan bot can recommend switching to the full team. A project gets a quick build when all of these hold:

- **Pages:** about 10 or fewer, and 1 or 2 kinds of user (for example, owner plus visitors).
- **Payments:** no taking money online. A link to KakaoPay or a bank transfer is fine.
- **Accounts:** no customer accounts with roles. An owner sign-in is fine.
- **Integrations:** none beyond one API. An AI model counts as one.
- **Look:** the owner hasn't asked for a standout, art-directed look.

Otherwise the project gets the full team, as today. "Never shrink a project because it's big" still holds: big projects keep every step.

## How it works

### 1. The plan becomes the build brief (code, not a bot)

When the plan is approved, Stackee writes `docs/quick-brief.md` from `docs/01-scope.json`. This is deterministic, with no extra model call. It has three parts:

- **The owner's request, in their words:** from `docs/01-sources` and the handover brief.
- **What the plan decided:** pages, who uses it, what it stores, the business rules (for example how money is split), integrations, the owner's answers, and what's ruled out.
- **The fixed technical frame:** the same in every quick build, kept in `pipeline/stages/04-build/quick.md`:
  - the stack, which is today's;
  - secrets kept on the server only;
  - exact money maths;
  - phone and computer layouts;
  - test data and a test account in the seed;
  - `npm run site:build` and `npm run site:check` must pass;
  - write down what's not done.

### 2. Database Design and UI Design are marked skipped

This mirrors how a landing page skips UI Design today (`submit_landing_brief`, `skip_design`):

- both steps are marked as skipped for a quick build;
- the gate in `require_earlier_approved` stops waiting for them;
- Ship Bot already copes without a database plan: `deploy_runner.has_database` falls back to the site's own `prisma/schema.prisma`.

### 3. A lean build run

There's a new build variant, `quick_stage()`, next to `landing_stage()` in `backend/app/stages.py`:

- **Instructions:** `quick.md` plus `skills/secure-by-default.md` plus the short accessibility rules. That's about 15 KB instead of 88 KB.
- **Tools:** the same as today: only `npm run site:*`, no web and no free shell. The self-test (`site_check.py`) stays the gate.
- **Turns:** about 150, down from 250.
- **Its job:** design the data, choose a clean look, build every page, seed test data, run the self-test, and list anything not done.

### 4. After the build

- **The "not done" list:** each item becomes an ask for the owner (for example "add your AI key in Settings") or a task, never a silent gap.
- **Pictures:** an optional Image maker task after the build, about $0.30. It's off by default for apps and on for sites that show off a business.
- **Ship Bot:** unchanged.

## The work

| Part | Files |
|---|---|
| Quick build instructions | `pipeline/stages/04-build/quick.md` (new) |
| Build variant | `backend/app/stages.py`: `quick_stage()` |
| Plan into brief | `backend/app/quick_brief.py` (new), called when the plan is approved |
| Skip Database and UI Design; the setup value `quick` | `backend/app/main.py`: `BuildSetup`, `require_earlier_approved`, a skip like `skip_design` |
| Ready-made "Quick build" team, and when the Chief picks it | `backend/app/main.py` (built-in templates), `backend/app/chief.py` (rules, card) |
| Card and team view: time and cost estimate, "Use the full team", "Add UI Design later" | `web/src/components/v2/ChiefChat.tsx`, team view, `web/src/lib/ko/*` |
| Tests | the brief writer, the skips, the gate, the Chief's choice |

## How we'll know it worked

Run Meal Split again through the Quick build team, starting from the owner's own first message only, with no developer prompt. Then put it through the same checks as the comparison: the crawl, the 4,000-bill maths, the 10 feature checks, and phone layout.

- **Targets:** about $8 or less and about 40 minutes or less of bot time, with every check passing as before.
- **A second, different small project:** for example a booking page with an owner sign-in, to make sure the quick build isn't tuned to one app.
- **This doubles as the owner's-words test.** If the quick build gets a working site from the owner's own words and plain Claude Code given the same words doesn't, that gap is Stackee's reason to exist.

## Decisions for the owner

1. **Who picks quick or full?** Recommended: the Chief picks, and the card offers a switch. Alternative: always ask.
2. **Pictures in a quick build?** Recommended: off for apps, on for business showcase sites.
3. **The size rule above.** Is it the right line, or should more projects go quick?

## What was built

It differs from the plan above in four places.

- **No separate brief file.** The build already reads the whole plan (`docs/01-scope.json`) and the owner's own words (`docs/01-sources/`). So the developer-grade parts went into the quick-build instructions instead, and `quick_brief.py` was left out.
- **About 51 KB of instructions, not 15 KB.** The quick build keeps the build's main instructions (`system.md`), because they hold the rules Stackee depends on: the allowed commands, the self-test, `docs/04-build.json`, keys and logins. It drops the eight design-guide files and adds `quick.md`. That brings it from 88 KB to about 51 KB. Rewriting `system.md` shorter is a possible next step once a quick build has been measured.
- **The owner answers the database and API questions.** Whether the system keeps information (a database) and whether other programs reach it (a separate API) are always the owner's to decide, never a bot's:
  - the Chief asks both before it hands a project over;
  - the Plan bot asks both for every project, even a one-page site, and records the owner's answer in `owner_said`;
  - the plan can't be approved until both answers are the owner's, and the refusal says "Waiting for the owner's answer";
  - the lead hands database questions back to the owner, as it already did for API and payment questions.
- **The Chief offers both teams.** For a small project the Chief designs the quick team and offers the full team as the other choice on the same card; for a big one it's the other way round. The owner picks.

Files:

- `pipeline/stages/04-build/quick.md`: the quick-build instructions.
- `backend/app/stages.py`: `quick_stage()` and `DESIGN_GUIDES`.
- `backend/app/site_runner.py`: `is_quick()`, which is true when the project has no UI design and isn't a landing page.
- `backend/app/main.py` and `backend/app/build_team.py`: use the quick variant for the build. `main.py` also has `quick_template()` (ready-made team "quick-build") and `owners_answers()`, which blocks plan approval until the owner has answered, with its message.
- `backend/app/chief.py`:
  - the rule for choosing quick or full, and the rule to ask the database and API questions;
  - no design researcher or Image maker added automatically to a team without a UI designer.
- `backend/app/lead.py`:
  - database questions added to `HOW_BUILT`;
  - `not_done()`, which passes the build's "Not done yet" list into the lead's final answer.
- `backend/app/scope.py`: `data_storage.owner_said`.
- `pipeline/stages/01-scope/system.md`: always ask both questions and record the owner's answers.
- `web/src/lib/ko/settings.ts` and `web/src/lib/ko/stages.ts`: Korean wording.
- `backend/tests/test_quick_build.py` (20 tests), plus an updated `test_design_helpers.py`.
