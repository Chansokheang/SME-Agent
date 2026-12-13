# Meal Split: Stackee vs plain Claude Code

11 December 2026. The same app was built twice:

- **Stackee:** the owner's request went to the team of bots (scope, database, design research, design, images, build, deploy prep).
- **Plain Claude Code:** one prompt, one run, no Stackee.

Then both sites went through the same checks.

## How it was run

- **Same request.** Claude Code got the owner's original message, plus the answers Stackee had to ask the owner for: KRW, build locally first, both split modes, works on phone and desktop. So Claude Code started with information that Stackee had to ask for.
- **Same tools.** Both used Next.js, TypeScript, Tailwind, Prisma and SQLite. Both ran on Opus, on the same Claude account (student02).
- **Claude Code's run:** `claude -p` with edits allowed, in a folder outside this repo (`../compare/meal-split-cc`).
- **Same checks for both.** The scripts are in `../compare/checks`:
  - a browser crawl that signs in, follows every link, and opens each page at computer width (1280) and phone width (375);
  - the split maths: four fixed bills plus 4,000 random ones;
  - a feature script for the checks in the "What works" table.

## Results

| | Stackee | Plain Claude Code |
|---|---|---|
| Time | 1 h 55 min (06:37 to 08:32) | **24 min** |
| Cost | about $28 across 9 bot runs, plus the lead | **$5.73** (145 turns) |
| `npm run build` | passes | passes |
| Pages crawled, signed in | 40 (the cap), 0 errors, 0 failed requests | 20, 0 errors, 0 failed requests |
| Sideways scrolling on a phone | none | none |
| Split maths, fixed bills (₩126,000 galbi, ₩100,000 ÷ 3, tax on top + tip) | exact | exact, **identical to the won** |
| Split maths, 4,000 random bills | 0 wrong | 0 wrong |
| Feature checks (table below) | 10 / 10 | 10 / 10 |
| Code size | 6,457 lines (503 of them unused animation pieces from the starter template) | 4,149 lines |
| Unit tests in the project | none in the site | 11 on the money maths |
| Tested itself before saying done | yes: real browser, screenshots of every page | yes: headless browser at desktop and phone width, and a fake receipt-reading model |

### What works (the same script for both)

| Check | Stackee | Claude Code |
|---|---|---|
| A signed-out visitor is sent to sign-in | pass | pass |
| A wrong password is refused | pass | pass |
| The owner signs in | pass | pass |
| Paid is saved and still there after a reload | pass | pass |
| Paid can be undone | pass | pass |
| The share link opens without signing in | pass | pass |
| The share link is view-only (no owner buttons) | pass | pass |
| The share link shows the amounts | pass | pass |
| A warning when the items don't add up to the total | pass | pass |
| A saved AI key never comes back to the browser (only the last 4 characters) | pass | pass |

The fake test keys were deleted from both databases afterwards, and the payment that was marked was undone.

Not tested on either: reading a real receipt photo, because no vision model is running here. Claude Code tested its receipt reading against a fake model server; Stackee's has not been run at all.

## Design, side by side

**Home, computer:**

![Home, computer](home-desktop.jpg)

Claude Code uses the width: balances sit beside the summary, and recent meals are shown two to a row. Stackee keeps one phone-width column even on a computer. On the other hand, Stackee shows "1 receipt still needs checking" and "Your AI model isn't reachable", and Claude Code has neither.

**Home, phone:**

![Home, phone](home-phone.jpg)

Both look good. In Claude Code, the "Me" label spills out of its round icon.

**Splitting a meal, phone:**

![Split, phone](split-phone.jpg)

This is Stackee's clearest win:

- **Stackee:** a separate split step with "who came" chips, and per dish an "Everyone" button and one button per person. It shows each person's running total at the bottom, offers "Split into single items" for dishes with more than one portion, and has an "I ate too" switch.
- **Claude Code:** typing the items and splitting are one long form.

**New meal:**

![New meal](new-desktop.jpg)

Stackee gives three clear steps (Photo, Check, Split), with a food photo and tips for taking the receipt photo. Claude Code puts everything on one form.

**A meal:**

![A meal](meal-desktop.jpg)

Stackee has "Copy as text" for pasting into a KakaoTalk group, with the bank transfer or KakaoPay line, plus "Who ate what" per person. Claude Code has a tidy receipt panel and a "Who owes what" list.

**Settings:**

![Settings](settings-desktop.jpg)

- **Claude Code:** four AI choices (a hosted open-source model, OpenAI, Claude, a local model), a note on how keys are kept, and a change-password form.
- **Stackee:** two choices (this computer or an online service) and a "Test this model" button. It also has a privacy note: "Photos stay on this computer".

## Verdict

**The app itself is a tie.** From one good prompt, Claude Code made an app that is just as correct (the maths is identical to the won), just as solid (no errors, phone layout fine, view-only links, keys kept on the server), and looks about as good. It did it 5 times faster and for a fifth of the cost. It also tested itself before saying it was done.

**Where Stackee's app is better:** the splitting screen is clearly easier to use. Stackee also adds small owner-minded touches: reminders for unfinished receipts, a model-not-reachable notice, a test button for the AI model, and a "Copy as text" for KakaoTalk with the KakaoPay line. These come from the design research and design steps. They are real, but they are polish, not a different kind of product.

**Where Claude Code's app is better:** it uses a computer screen well, offers more AI choices, has a change-password form, includes unit tests, and has less unused code.

**What this means for Stackee:**

1. Stackee doesn't win on "build the app". For a small, well-described app, plain Claude Code is as good, and much faster and cheaper. Stackee's case rests on what Claude Code doesn't do for a non-developer:
   - asking the owner the questions that shape the system (Claude Code got those answers for free in this test);
   - putting it online on the owner's own accounts;
   - keeping a team, a memory and a chat for later changes;
   - approvals, a daily brief and alerts;
   - no terminal, no accounts and no code for the owner.
2. Stackee's pipeline is too heavy for small apps. Nine stages cost 5 times as much and took 5 times as long for the same result. A fast path, with fewer stages for small projects, would close most of that gap.
3. Design has to be clearly better than a one-shot, or the design stages aren't worth their cost. Here it was a little better on the main screen and a little worse on a computer, where Stackee's site stays phone-width.
4. Stackee's build carried 503 lines of unused animation pieces from its starter template. The build bot should drop what no page uses.
