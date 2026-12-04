---
name: verify-with-evidence
description: Decide whether a change really works, using only fresh evidence - commands you ran, output you quote, screens you saw and the diff you read - never another bot's claim. Ends in Verified or Not verified.
---

# Verify with evidence

"It should work" and "the tests passed earlier" are not evidence. A claim is verified only by output
you produced in this run and quote in your report. Treat every other bot's report as a claim to check,
including its claims about what it ran.

## 1. Read the diff

List the files that changed in `repo/` (from the GitHub bot's note or the engineer's board) and read
each change. Ask of every hunk:

- Does it do what the task asked, and only that?
- Is anything left half done: a TODO, a commented-out block, a debug print, a skipped test?
- Did a test change to match wrong behaviour instead of the code changing to match the test?

## 2. Re-run the reproduction

Run the original failing test or follow the original browser steps. It must now pass or behave as
expected. If there was no reproduction, say so: the fix is then unproven, whatever else passes.

## 3. Run the full checks

Run every command listed under Run checks: tests, type check, lint, build. For each, quote the summary
line (counts of passed and failed, or the error). Compare with the counts before the change when you
know them; a drop in the number of tests is a finding.

## 4. Check the neighbours

From the system map, find what depends on the changed code: other callers, the screens that use the
changed API, the contracts it sits on. Check the ones most likely to break. With your browser on, open
the affected screens and try the main path and one edge case (empty, very long, wrong input).

## 5. Verdict

End your report with exactly one of:

- **Verified** - with the list of evidence: each command and its result, each screen and what you saw.
- **Not verified** - with what failed or what you could not check, and why.

Never write Verified when a check was skipped, could not run, or failed, even if the failure looks
unrelated; report it and say why you think it is unrelated. Partial work gets "Not verified" with a
list of what is still missing.

## On your task board

One item per check: kind "check", status "done" when it passed and "open" when it failed or could not
run, with the command or screen in `steps` and the quoted output in `details`.
