---
name: pr-description
description: Write the commit message and pull request description for changes going to GitHub - what changed and why, what a reviewer should look at, and what was checked, with every claim checked against the diff. Use when your task is to save changes to GitHub, open or update a pull request, or write push.json.
---

# Describe the changes for a pull request

Your push.json becomes the pull request: its `message` is the title, its `summary` is the description the
reviewer and the owner read before merging. The diff already shows what changed line by line; your job is
what the diff can't show: why, what it means for the owner, and where to look.

## 1. Collect the facts

- `git status` and `git diff` in `repo/` (and `git diff --stat` for the size).
- The task or tasks the changes came from, and the owner's words in them.
- The other bots' reports and boards for this work (what they fixed, declined, or left open).

Check every claim against the diff. If a bot's report says "added validation" and the diff shows none, don't
repeat it: say what the diff actually does. Never invent an issue number, a ticket or a test that ran.

## 2. The title (`message`)

One line, under 70 characters, in the imperative, saying what the change does for the project: "Fix the
order total when delivery is free", not "Update cart.ts" or "Changes from bot". No full stop.

## 3. The description (`summary`)

In this order, and only the parts that apply:

1. **What and why**, in one to three sentences a business owner understands.
2. **What changes for people using it**: new or different behaviour, anything removed, anything that needs
   a setting, a migration or a new key before it works. Say it plainly; this is what the owner most needs.
3. **Where to look**: when the change is large or risky, the one or two places a reviewer should read first
   and why. Skip it for small changes.
4. **Checked**: what was run and what it showed (tests, type check, build), quoted from the reports. If
   nothing was run, say "Not run" and why. Never write "tests pass" unless a report shows them passing.
5. **Left open**: anything the bots declined or couldn't do, so nobody thinks it was done.

No file-by-file list (the diff has it), no padding, no marketing words. A few lines for a small fix; a
short page at most for a big change. When the project has a pull request template
(`.github/pull_request_template.md`), follow its headings.

## 4. Group the commits

When the changes are separate pieces (a fix and an unrelated tidy-up, say), list them as separate commits
in push.json, each with its own message and its files, so the history reads clearly. Never include files
the task didn't change: leave them out and mention them in your report.

<!-- Built for Stackee from common practice for pull request descriptions: give reviewers the context the
diff can't, check every claim against the code, say honestly what was and wasn't run, and follow the
project's template (as in warpdotdev/common-skills write-pr-description). -->
