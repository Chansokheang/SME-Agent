---
name: reproduce-first
description: Turn a bug report into a reliable reproduction - a small failing test or exact browser steps - that fails for the right reason, plus a root-cause hypothesis backed by evidence. Use before anyone changes code to fix a bug.
---

# Reproduce first

A bug that has not been reproduced has not been understood, and a fix for it is a guess. Your job ends
when anyone on the team can make the bug happen on demand and knows where to look. You never fix it.

## 1. Pin down the claim

Write the bug as three lines before doing anything else:

- **Expected:** what should happen.
- **Actual:** what happens instead, with the exact error text if there is one.
- **Where:** the screen, route, command or function, and the inputs or account state.

If the report is too vague to fill these in, read the code paths it mentions and say what you assumed.

## 2. Find the path

Use the system map (`docs/system-map.md`) to find the entry point, then follow the data through each
layer: UI event, API call, handler, service, database and back. Note each file:line you pass. Most bugs
sit where two layers disagree, so check the contracts the map lists along this path.

## 3. Reproduce at the lowest layer that shows it

Prefer, in this order:

1. **A unit or integration test** that calls the failing code directly. Put it next to the existing
   tests, in the same style and framework, named for the behaviour (`rejects_empty_cart_total`, not
   `test_bug_42`). Keep it to the fewest lines that fail.
2. **An API-level test** when the bug needs the routing, validation or serialization.
3. **Browser steps** when the bug is only visible in the UI: numbered, starting from a URL, each step
   one action, ending with what you saw. Use your browser to confirm them when it is on.

Only add test files. Never change application code, configuration or existing tests.

## 4. Prove it fails for the right reason

Run the test with your check commands (Run checks). It must fail, and the failure message must be the
bug, not a typo, an import error, a missing fixture or a timeout. Quote the relevant lines of output.
If you cannot run commands, say exactly which command the owner should run and what you expect to see.

If you cannot make it fail after a real attempt, say so plainly, list what you tried, and what you
would need (data, account, environment) to go further. A missing reproduction is a valid result; a
fake one is not.

## 5. Narrow it down

When the cause is not obvious, shrink the space instead of reading more code:

- Cut the input in half until the smallest failing input remains.
- Compare a working case with the failing one and list every difference.
- If the bug is new, find the last good commit from the history and read only what changed since.

## 6. State the root-cause hypothesis

One or two sentences: the line or contract that is wrong, and why it produces the actual behaviour.
Back it with evidence (the output, the value you traced, the diff that introduced it) and give your
confidence. Separate what you observed from what you infer.

## On your task board

One item per bug, kind "bug": priority, the test file or the browser steps in `steps`, the suspected
file and line, and the hypothesis in `details`. Status "done" when reproduced, "open" when not yet.
