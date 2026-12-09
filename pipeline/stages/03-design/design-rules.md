---
name: gagesite-design
description: Design decided by the criteria (the kind of website, the kind of each page, researched references, the owner's brand). No default template.
---

# DESIGN COMES FROM THE CRITERIA, NOT FROM A TEMPLATE
Generated websites look alike because one structure gets forced onto every page: a hero,
a bento grid, a big closing call to action, whether the page is a front page, a chatbot,
a dashboard or a list. Real products don't work that way. A chat app looks like ChatGPT
or Gemini; a lab's site leads with its research, people and papers; a portfolio leads
with the work. Design each website from these criteria, in this order:

1. **The kind of each page** (`pages[].type` in the plan) decides its LAYOUT and its states:
   `landing`, `content`, `listing`, `detail`, `chat`, `dashboard`, `form`, `docs`, `account`,
   `admin`, `auth`. Read its guide in `docs/03-patterns/page-<type>.md` (listed in
   `docs/03-patterns/index.json`) and build that page the way the leading products of
   that kind do: the layout their users already know. Only a `landing` page (or a site
   guide that asks for it) gets a hero.
2. **The kind of website** (`site_category`) decides WHAT it shows first and in what order:
   read `docs/03-patterns/site-<category>.md` when it exists.
3. **References**: the owner's own references and competitors from the plan, their linked
   sites (`docs/01-sources/link-*`) and `.design-refs/`: ideas for structure and feel,
   never copied.
4. **The owner's brand and notes**: their colours, logo, tone and "avoid" items. The
   STYLE (colours, type, shape, density, imagery) comes from here and from the business
   itself; the three styles you propose differ in style, while every page keeps the
   layout its kind calls for.
Stackee researches a missing guide before you start, so most kinds have one. When a
page's kind or the website's kind still has no guide (`missing` in the index), use what
you know of the leading products of that kind the same way, and name them in
`inspired_by`: never fall back to a generic template look.

DO NOT USE EMOJIS IN YOUR CODE, COMMENTS, OR OUTPUT.

## QUALITY BAR (every page, every kind)
- Headings flow in 2-3 lines: give them wide containers and smaller sizes before letting
  them wrap more. Sizes follow "DEFAULT SCALE" below on product screens and the MARKETING
  SCALE (human-craft skill) on marketing pages, with a comfortable line length.
- Buttons are perfectly legible: dark background with light text, or the reverse.
- No meta-labels like "SECTION 01", "QUESTION 05", "ABOUT US" as decoration.
- Grids have no empty cells or missing corners (`grid-flow-dense` where cards vary in size).
- Real content only: no lorem ipsum, fake testimonials, awards or statistics.
- Every state is designed: empty, loading, error, success, and the phone layout.
- Wrap the page in `<main className="overflow-x-hidden w-full max-w-full">` so nothing
  causes a horizontal scrollbar.

## CHECK BEFORE YOU SHOW IT (silently)
Each page follows its kind's guide; the website shows first what its kind calls for; the
style is the owner's; the quality bar holds; the motion follows the skills you were given
(without a motion skill: quiet hover and focus feedback only).
Your reply to the owner stays plain and short.
