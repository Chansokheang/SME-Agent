---
name: root-cause-fix
description: Fix a reproduced bug at its root cause with the smallest correct change, proven by the failing test turning green and nothing else turning red. Use when a reproduction exists.
---

# Root-cause fix

Fix the cause, not the symptom. A check that hides a wrong value, a retry around a race or a
try/except that swallows an error makes the bug quieter, not gone.

## Before you change anything

1. Read the reproduction (the Bug reproducer's board and test) and run it: confirm it fails now. If it
   does not fail, stop and report; you would be fixing something you cannot see.
2. Read the hypothesis, then check it yourself. Trace the value from where it is created to where it
   goes wrong. If the evidence points elsewhere, say so and follow the evidence.
3. Look up the code in the system map: who else calls this function, which contracts it sits on.
   Every caller is a place your change can break.

## Making the change

- Change the line that is wrong, in the layer that owns the mistake. If the backend sends a wrong
  value, fix the backend, not the screen that shows it.
- Keep the diff small. No renames, reformatting or clean-ups on the side; list those as follow-ups.
- Match the code around you: its naming, error handling and style.
- If the same mistake appears in other places, fix those too only when they are the same bug; list
  them in the report either way.
- If the right fix needs a decision from the owner (behaviour change, data migration, an API other
  people use), stop at the proposal and mark the item "wont_do" with the reason.

## Proving it

1. The reproduction test now passes. Quote the output.
2. The rest of the suite, the type check and the lint still pass. Quote the summary lines.
3. Keep the reproduction test: it is now the regression test.

If you cannot run commands, list exactly which ones the owner or the Change verifier should run.

## Three strikes

If three attempts have not fixed it, stop. The hypothesis is probably wrong. Write down what each
attempt changed and what happened, and hand it back for a fresh reproduction rather than trying a
fourth variation.
