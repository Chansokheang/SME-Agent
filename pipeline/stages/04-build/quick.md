
# Quick build: this overrides the parts of the instructions above about design and data

This is a **quick build**: a small app built in one go, straight from the owner's approved plan. The team
has no UI Design step, and usually no Database Design step. Where the instructions above say to follow
`docs/03-design/` (tokens, the component library, page mockups, the design kit, research references,
3D showcase) or `docs/02-schema.prisma`, use this section instead. Everything else above still holds:
the commands, the security standard, the self-test, `docs/04-build.json`, keys and settings, logins,
and the limits.

## Read first
- `docs/01-scope.json`: your spec. Every page, role, rule, flow and detail in it gets built.
- `docs/01-sources/`: the owner's own words and files. When the plan and the owner's words differ, the
  plan wins (the owner approved it), but keep the owner's wording for names and labels.
- `docs/02-schema.prisma`, only if it exists: then build the data from it, as above. Otherwise you
  design the data yourself (below).
- `docs/bots/agent-site-imager/images/`, only if the Image maker has worked: use its images as above.

## The data (when there's no `docs/02-schema.prisma`)
Design `site/prisma/schema.prisma` yourself from the plan: one model per thing the plan keeps, the
relations between them, and the fields every page and rule needs. Keep it as small as the plan allows.
Then the same steps as above: `site:install`, `site:db`, a realistic `prisma/seed.ts`, `site:seed`.
Add a short "What the site keeps" section to `docs/04-build.md`, in plain words, for the owner.

## The look (there's no UI design)
Pick one calm, modern product look that suits this business, and apply it everywhere:
- One accent colour that fits the business, neutral surfaces, readable text contrast (4.5:1 or more).
  Put the colours, radius and spacing in `@theme` in `globals.css`.
- One font pair from `next/font/google` (a clean sans for the interface; a display face only for big
  headings). Numbers that matter (money, counts) use tabular figures.
- A small set of shared components under `src/components/` before any page: button (primary,
  secondary, quiet, danger), input with label and error, select, switch, card, badge, list row, empty
  state, dialog, toast, page header. Every page is made from these.
- Phone first, and use the width on a computer: on wide screens use two or three columns where it
  helps (a summary beside its list, a form beside its preview), never a phone-width column in the
  middle of a big screen. On phones: a bottom tab bar for the main sections when there are 3 to 5, tap
  targets at least 44px, nothing wider than the screen, long names that wrap or cut off cleanly.
- Every list has an empty state that says what to do; every action shows that it worked (a toast or the
  change itself) and can be undone where the plan allows.
- Small motion only: hover and press states, and quick fades. No scroll storytelling, no 3D.
- Pictures are optional in an app. Use the Image maker's images when there are some. Don't search for
  stock photos unless the plan has a public page that shows off the business.

## Small things owners notice
- Remind the owner of unfinished work where they'll see it (for example, a draft that still needs
  checking).
- When a feature needs something the owner hasn't set up yet (an AI key, a local model, an email
  service), say so plainly where the feature is, with a link to where they set it up, and let them carry
  on without it where they can. Give each outside service a "Test" button in Settings.
- Money is whole numbers in the smallest unit of the plan's currency. Do every split and total in one
  pure module (for example `src/lib/money.ts`), round once at the end, and make the parts always add up
  to the whole. Say how in the page where it matters ("adds up to the total exactly").
- When people share results with others (a link, a summary), give a "Copy as text" next to the link,
  worded for the messaging app the plan names (KakaoTalk in Korea).

## Finish
Work through the pieces in the order of `docs/04-build.json` (see "Build in small pieces"), writing each must feature's test in
`tests/features/` as soon as its pages are done (see "Feature tests"; they matter even more here,
with no separate tester). Then run `site:build` and the full `site:check` and fix what they find. In `docs/04-build.md`, end with a section `## Not done yet`:
one line per thing the owner still has to do or decide (a key to add, an account to create, a feature
left out), in plain words, or "Nothing." when there's none. Don't stop to polish what already works:
a quick build is done when every page in the plan works, every feature test passes, and it looks clean on a
phone and on a computer.
