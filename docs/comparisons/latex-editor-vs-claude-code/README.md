# LaTeX editor: Stackee vs plain Claude Code

12 December 2026. The same app was built twice: a local, Overleaf-style LaTeX editor with an AI side panel, for one user, meant to run in Docker on the owner's own computer.

- **Stackee:** the owner's request went to the team of bots (scope, database, design research, design, build, review, fixes). It became "LaTeX Studio".
- **Plain Claude Code:** one prompt, one run, no Stackee. It became "LaTeX Desk".

Then both apps went through the same checks.

## How it was run

- **Same request.** Claude Code got the owner's request word for word. One line was added: "Don't run any Docker commands; prepare the Docker files only. Don't use or read my Claude or Codex login files."
  - Unlike the Meal Split test, Claude Code got no extra answers from the owner.
- **Same tools.** Both used Next.js, TypeScript, Tailwind, Prisma and SQLite. Both ran on Opus.
- **Claude Code's run:** `claude -p` with edits allowed, in a folder outside this repo (`../compare/latex-cc`).
  - It was blocked from running Docker, from stopping other programs, and from reading the login folders.
- **Same checks for both, on copies.** Each app was copied, built with `npm run build`, and started with `next start`, without Docker. Docker was in use elsewhere on this computer, and neither app's Docker setup was tried.
  - Each copy had its own empty database and data folder, so neither original was changed.
  - Compiling used the TeX on this computer (MiKTeX, with latexmk, XeLaTeX and biber).
- **A fake AI.** The AI panels talked to a fake OpenAI-style server on this computer. It always proposes the same small change: the line with "FAKEAI-OLD" becomes "FAKEAI-NEW". No real AI was needed for the checks.
- **The scripts** are in `../compare/checks/latex`:
  - `features.mjs`: 16 checks, with a small adapter per app that knows where its buttons are;
  - `crawl.mjs`: follows every link at computer width (1280) and phone width (375);
  - `screens.mjs`: the screenshots below.

## Results

| | Stackee | Plain Claude Code |
|---|---|---|
| Time | 3 h 27 min (15:11 to 18:39) | **40 min** (16:51 to 17:31) |
| Cost | $109.41 across 9 bot runs, plus the lead (not recorded) | **$6.84** (123 turns) |
| `npm run build` | passes (55 s) | passes (37 s) |
| Screens crawled | 4 (projects, help, settings, editor): 0 errors, 0 failed requests | 4 (projects, editor, PDF): 0 errors, 0 failed requests |
| Sideways scrolling on a phone | none | none (but see the phone screenshot) |
| Feature checks (table below) | **16 / 16** | 14 / 16 |
| Code size | 12,701 lines (503 of them unused animation pieces from the starter template) | 4,346 lines |
| Tests kept in the project | 16 feature-test files (12 pass, 2 skipped: real logins, Docker restart), plus a reviewer bot's report | none |
| Tested itself before saying done | yes: feature tests, screenshots, and a review that found 18 issues (1 serious; the fix run fixed 8 and part of a 9th, including the serious one) | yes: a 35-step browser test with fake Claude, Codex and model servers, plus light and dark screenshots; the test script was not kept |
| Docker files and README | yes | yes |

### What works (the same script for both)

| Check | Stackee | Claude Code |
|---|---|---|
| Create a project | pass | pass |
| Edit the main file; the change is saved to disk | pass | pass |
| The project is kept as normal files in a folder | pass | pass |
| Compile a sample to a PDF, shown in the preview | pass | pass |
| Compile with a bibliography (biblatex and biber) | pass | pass |
| Korean text with XeLaTeX | pass | pass |
| A broken document shows its error plainly, with the line | pass | pass |
| Connect the AI panel to an OpenAI-style server | pass | pass |
| The AI suggests a change and you accept it: the file changes | pass | pass |
| You turn the suggestion down: the file stays the same | pass | pass (see below) |
| The chat is still there after a reload | pass | pass |
| The chat is also saved as a normal file | pass | pass |
| Upload a file with the same name as one already there | **pass**: asks first, offers "Keep both" | **fail**: silently replaces the old file |
| A project's own `latexmkrc` file can't run a program | **pass** | **fail**: it ran a program |
| `\write18` in a document can't run a program | pass | pass |
| A file path can't reach outside the project folder (15 to 16 tries each) | pass | pass |

Some of these checks need explaining:

- **Errors.** Both show "Undefined control sequence" at `main.tex:5`.
  - **Stackee:** shows a "Show errors" link. The error comes with a plain-words hint ("A command is misspelled, or its package isn't loaded") and a "Fix with AI" button.
  - **Claude Code:** shows a red "1" next to the PDF. You open the log to see the error, and clicking it jumps to the line.
- **Accepting and turning down an AI change.**
  - **Stackee:** shows the change as a before-and-after inside the editor, with Apply and Reject.
  - **Claude Code:** puts the new text in a box with Insert, Replace selection and Replace file buttons. There is no Reject: you just don't press anything, and Ctrl+Z undoes a replacement.
- **Where the chat is saved.** Stackee keeps each chat inside the project folder (`.ai-chats/`). Claude Code keeps chats in a separate `data/chats/<project>/` folder. Both are plain Markdown files.
- **The `latexmkrc` failure.** This is the most important difference.
  - **Why it matters:** a LaTeX project downloaded from someone else can hold a small settings file, `latexmkrc`, that runs any command when you press Compile. Claude Code's editor runs it. In Docker that command runs inside the container, which also holds the mounted folders, including the AI login folder if you follow the README's option to reuse your logins.
  - **Stackee:** compiles with that file turned off, and with `\write18` turned off. Stackee's reviewer bot had flagged this as its one serious issue, and the build bots fixed it.

### Not tested on either

- **Docker builds.** Both prepared a Dockerfile, a compose file and a README, and both make the app reachable only from this computer. Neither has been built here.
- **The Claude and Codex logins.** Stackee's own tests skipped this, because it needs a real login.
  - One real use happened by accident. While the screenshots were taken, Claude Code's AI panel was still on its default choice, "Claude (your login)". It sent the sample paper to Claude using the owner's login on this computer, and got a sensible answer. So that option works outside Docker on Windows.
  - The screenshots were then redone with the fake AI.

### A Stackee bug found by the checks

On a brand-new database, the first page sometimes shows "Application error". A reload fixes it.

- **Seen in:** 2 of 4 fresh starts.
- **Cause:** two requests try to create the default AI settings at the same time, and the second one breaks a unique-name rule (`ensureProviders` in `src/lib/server/settings.ts`).
- **Claude Code's app:** didn't do this in 3 fresh starts.

### The same code review on both

Stackee's own Code reviewer looked at Stackee's app during the build. Afterwards, to compare fairly, the same reviewer was run once on Claude Code's app: the same instructions, the same security checklist and the same brief from the lead, on a copy of the code, reading only. It took 6 minutes and $2.06 (Stackee's took 5 minutes and $2.74).

| | Stackee (before its fix run) | Plain Claude Code |
|---|---|---|
| Problems found | **18**: 9 bugs, 9 risks | **22**: 11 bugs, 11 risks |
| Serious (high) | 1 | 3 |
| Fixed before "done" | 8, plus 1 partly (by the fix run) | none (no fix run) |
| Still open | 9 | 22 |

Claude Code's three serious ones:

- AI login copies in the `ai-logins/` folder are not excluded from the Docker image, so building the image can copy them in.
- No check of the address the browser used, so a web page you visit could, in some cases, reach the app on your computer and use it.
- TeX may read any file, including the mounted login files, and could print them into the log or PDF.

Both reviews flagged the `latexmkrc` problem (high for Stackee, medium for Claude Code). Neither review noticed the same-name upload problem in Claude Code's app; the feature checks found it. A review lowers the risk but does not catch everything.

The review is in `../compare/checks/latex/cc-review/docs/bots/agent-reviewer/` (report.md and output.json); Stackee's is in `workspaces/2e90083f2bd4/docs/bots/agent-reviewer/`.

## Design, side by side

**Editor, computer:**

![Editor, computer](editor-desktop.jpg)

Both look like a proper editor: files, source, PDF and AI side by side, with a clear Compile button.

- **Stackee:** feels more finished. It has a breadcrumb, a search-or-command box, a status bar (errors, warnings, words, line and column, engine, AI model), and quick AI buttons (Improve wording, Make a table, Explain this, Translate).
- **Claude Code:** simpler and roomier. The PDF is shown larger. It has an "Auto" switch that compiles a moment after you stop typing, and a main-file picker.
- **Small problem in Claude Code:** the file list cuts "main.tex" down to "main...".

**AI panel, after asking for a better sentence:**

![AI panel](ai-desktop.jpg)

This is Stackee's clearest design win. The change appears inside the source as red and green lines, with Apply and Reject both in the editor and in the chat card ("main.tex:11-11, 1 line changed"). Claude Code shows the new line in a code box. You have to choose where it goes (Insert, Replace selection or Replace file), and you don't see a before-and-after.

**Project list, computer:**

![Project list, computer](projects-desktop.jpg)

- **Stackee:** a table with main file, engine, last edited and last compile result. It also has search, sorting, Import, Archived and Trash.
- **Claude Code:** a simple list, with the "New project" form always open on the right and three starting templates (Article, Slides, Blank).

Both say where the files are kept, and that a LaTeX folder copied there appears in the list.

**Editor, phone:**

![Editor, phone](editor-phone.jpg)

- **Stackee:** made a real phone layout. It shows one thing at a time, with a tab bar at the bottom (Files, Source, PDF, AI).
- **Claude Code:** squeezes the four computer panels into 375 pixels. Words break every few letters, and the PDF is a thumbnail. Nothing scrolls sideways, but it isn't usable on a phone.

This matters less here, because the owner asked for an editor on their own computer, not a phone app.

**Project list, phone:**

![Project list, phone](projects-phone.jpg)

Both are fine.

## Verdict

**Both apps do the job.** Each one:
- edits LaTeX with a live PDF;
- compiles with bibliographies and Korean;
- shows errors with their line;
- keeps projects and chats both in the database and as plain files;
- has an AI panel with Claude, OpenAI (Codex), Ollama and OpenAI-style servers.

**Where Stackee's app is better:**

- **Safety.** A shared project can't run programs through `latexmkrc`, and `\write18` is off. Claude Code's app fails the `latexmkrc` check. This is the one difference that could actually hurt the owner.
- **Same-name uploads.** Stackee asks first and offers "Keep both". Claude Code silently replaces the old file.
- **The AI panel.** A before-and-after with Apply and Reject is clearer and safer than Insert and Replace buttons.
- **Finish.** Errors explained in plain words with "Fix with AI", a status bar, quick AI actions, search, archive and trash, a help page, and a real phone layout.
- **Tests kept in the project, and a review step.** The review step is what caught the `latexmkrc` problem.

**Where Claude Code's app is better:**

- **Time and cost.** 40 minutes and $6.84, against 3 h 27 min and over $109: about 5 times faster and 16 times cheaper.
- **Size.** A third of the code, with nothing unused.
- **Convenience.** Compiling automatically after typing.
- **The first open.** No first-open crash.

**What this means for Stackee:**

1. **This time the team made a real difference, but not in "build the app".** Both apps work. Stackee's extra value came from two places:
   - the review step, which found the safety hole a one-shot build left open;
   - the design steps, which gave the before-and-after AI changes and the phone layout.

   That is the argument for Stackee. It is worth saying in the product: "we check what a quick build misses".
2. **The cost gap is too big.** Stackee's main build hit the 250-turn limit and had to be restarted, which cost about $26. A later fix run cost another $33. A fast path for small, well-described apps, with a review step kept in, would keep most of the safety and cut most of the cost.
3. **Stackee's starter template again carried 503 lines of unused animation pieces,** the same as in Meal Split. The build bot should drop what no page uses.
4. **The first-open crash is cheap to fix.** It should be fixed before the owner's first start: create the default AI settings once, safely, instead of on every request.
5. **Two checks are worth adding to Stackee's own review list for any app that runs programs on the owner's computer,** because a one-shot build skipped both:
   - "does a project's own config run code?";
   - "does a same-name upload overwrite without asking?".
