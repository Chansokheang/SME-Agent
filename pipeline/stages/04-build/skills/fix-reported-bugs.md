# Skill: fix a reported bug (reproduce, find the cause, fix, prove)

Use this whenever your task is a bug the owner (or a reviewer) reported: something shakes, jumps,
breaks, shows an error, looks wrong or does nothing. A fix you haven't seen fail first is a guess.

## 1. Make it happen
- Turn the report into exact steps: which page, which screen size, what to click or type, what
  happens and what should happen. Fill gaps from the plan and the code, and say what you assumed.
- Do the steps yourself in your browser on the local preview, at the size the owner likely used
  (a laptop is about 1440 x 900; try a phone width too when the page changes with width). Watch for
  the bug. For movement (shaking, jumping, flicker), measure it: read the moving element's size and
  position a few times while it happens, so you have numbers, not an impression.
- Can't make it happen after a real try? Say exactly what you tried and what you saw, and ask the
  owner one short question (which page, which browser, a screenshot). Don't change code on a hunch.

## 2. Find the cause
- Follow it to the line that is wrong. Name the cause in one sentence a non-developer can follow
  ("opening the panel adds a scrollbar, which makes the preview narrower, which reflows the page,
  which closes the scrollbar again", for example).
- Fix the cause, not the symptom: no hiding the element, no delays or retries around it, no
  `!important` piled on top, no wider limits that only make it rarer.

## 3. Fix it, small
- The smallest change that removes the cause, in the shared place it comes from, so every page with
  the same part is fixed too. Leave unrelated code alone.

## 4. Prove it
- Do the same steps again in your browser: the bug is gone, with the same numbers to show it (the
  element's size stays the same, say). Check the nearest neighbours: the same part on other pages,
  the other screen size, opening and closing twice.
- Run `site:typecheck` and the one test that covers this bug: its feature test (`npm run site:features
  -- F2`, after adding the bug's case to it) or the quick check of the pages you changed (`npm run
  site:check -- /page`). Quote what they said. Not the full `site:check`, `site:build` or every feature
  test: they take many minutes and prove nothing more about this bug. The owner asks when they want those.

## 5. Three tries
If a third fix still doesn't hold, stop changing code. Report the cause as far as you found it, what
you tried, and what you need, so the lead can decide.

## Your report
For the owner, in plain words: what was wrong (the cause, one sentence), what you changed, and how you
checked it is gone (the steps you repeated and what you saw).
