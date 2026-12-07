---
name: enterprise-product-ui
description: Design or build the screens of a software product (SaaS app, workspace, internal system, monitoring console, scheduling platform) to the level of Linear, Notion, Stripe or Datadog. Use for app shells, dashboards, tables, boards, editors and settings; not for a local business's site.
---

# Skill: enterprise product UI

## When it applies
A website is a software product when people work in it: a SaaS app, a workspace, an internal
business system, a monitoring console, a booking or scheduling platform sold to companies. Its
main pages are tool kinds (dashboard, editor, board, list, detail, admin, inbox, calendar, chat)
and the business makes or runs that software. A local shop's site with a booking page is still
a small-business site: this skill does not apply there.

When it applies, it wins over rules written for small-business or marketing sites: hero photos,
"a font with character, not Inter", scroll effects and decoration on tool screens. Motion and
display-type skills keep only their marketing-page parts.

## The bar
A screenshot of your screen should pass for a screenshot of a shipped product from a leading
software company in its category: Linear, Notion, Stripe, Vercel, Datadog, Grafana, Atlassian,
GitHub or Cal.com. Enterprise quality comes from precision, density and completeness, never from
decoration.

## Look at the real products first
When the project has visual research, use it before you draw or build anything:
`docs/03-research/visual.md` (how the leading products of this kind look),
`docs/03-research/shots/` (screenshots of their real interface) and
`docs/03-research/visual.json` (what each screenshot shows). Read every screenshot with the Read
tool. Also look at any reference screenshots the owner gave and at the chosen design
(`docs/03-design/`) when it exists. Match their level: text sizes, row heights, sidebar width,
how few colours they use, how icons, avatars, badges, counts and charts are drawn. Borrow
proportions and patterns, never a logo, wording, illustration or exact colour. Without
references, work from what you know of those products.

## A screen is the product on a busy day
- **The app shell:** a sidebar with a workspace switcher, search, navigation with counts and a
  realistic tree or list of the organisation's spaces; a top bar with breadcrumbs, presence
  avatars and the page's actions.
- **The main area full of realistic data** for an organisation of the target size: 15-30 rows of
  mixed length, owners as initials avatars, statuses, dates and figures that add up. Never
  "Item 1", lorem ipsum or three lonely cards. The story holds together everywhere it shows:
  times written inside text match the timestamps beside them, and an incident in one region
  shows that region's numbers.
- **Depth:** detail side panels, a command palette, dialogs (sharing with roles, confirmations),
  other views of the same data (board, calendar, timeline), and designed empty, loading and
  error states.
- **Context, not repetition:** a banner or link that points to a page is hidden on that page
  itself; a strip or chart fills the width of its card.
- **Layers:** menus, popovers and palettes sit cleanly on top of what they cover (a solid
  surface, a shadow, the content behind dimmed for a dialog). Never page text showing
  half-hidden beside them.

## Style stances
A product's style is a stance, not a theme. Common ones:
- **Quiet precision** (Linear, Vercel): neutral greys, one saturated accent, 13px interface
  text, 28-32px rows, crisp 1px borders, small radius.
- **Warm document** (Notion, Craft): an off-white paper tone, soft greys, a readable content
  typeface, generous reading width, almost no borders.
- **Structured system** (Atlassian, IBM Carbon, Microsoft Fluent): a confident brand accent,
  explicit toolbars and table rules, strong hierarchy, accessibility first.
- **Dark console** (Datadog, Grafana, Vercel's dark theme): for monitoring and developer tools.
Stances differ in density (28px rows against 40px), surfaces (a tinted or dark sidebar against
plain white, bordered tables against borderless lists), header and toolbar treatment, radius
and icon weight, not only in colours and fonts. Use plain names, never a poetic concept that
bends a product into decoration.

## Type
One sans for the interface: Inter, Geist, IBM Plex Sans, Source Sans 3, Manrope or the system
UI stack. A second face only for document content or marketing headings. Interface text
13-14px, metadata 12px, page titles 20-24px (a document title in an editor 32-40px), weights
400/500/600, tabular numbers everywhere figures line up.

## Icons
One real icon set, used consistently, 16px (14px in dense rows), regular weight, in the muted
text colour. Use the set the project already uses. In Stackee projects that is Phosphor:
`@phosphor-icons/react` in the site, and in a standalone HTML file
`<script src="https://unpkg.com/@phosphor-icons/web"></script>` with
`<i class="ph ph-magnifying-glass"></i>`, so a preview and the built site look the same. Every
navigation item, toolbar button and menu item that would carry an icon in a real product has
one. Never emoji, letters in boxes or home-made SVG shapes as icons.

## The details that separate a shipped product from a mockup
- keyboard hints (`Ctrl K` in the search field, shortcut chips in menus);
- counts and unread dots in the navigation; hover and selected rows;
- presence avatars, "Edited 2 min ago", owners, relative timestamps;
- status badges with a small dot, priority icons, tags as muted chips;
- a toolbar with a view switcher, filter, sort, group, search and one primary "New" button;
- bulk selection with an action bar;
- tables with a sticky header, aligned columns (numbers right-aligned, never run together with
  the next column), and a row count or pagination footer. A short code, ID, region or time never
  wraps onto a second line: give its column room (`whitespace-nowrap`) or truncate with the full
  value on hover;
- charts with real axes, gridlines, units, a legend and a time range picker, their values
  matching the numbers beside them;
- a page header with breadcrumbs, the title, one line of context and the actions.

## Surfaces and motion
The sidebar tint and the page background differ only slightly; 1px hairline borders; shadows
only on menus, popovers and dialogs; radius 4-8px; visible focus rings. No gradients, glass,
blobs, illustrations or stock photos inside the app; avatars are initials on muted colours.
Motion is quiet: hover and focus feedback, panels sliding in, never scroll effects on tool
screens.

## A public marketing page
When the product has one, it shows the product's real interface (a large, framed rendering of
the app shell) instead of stock photos. One signature scroll effect is allowed there only.

## Check before you show it
Screenshot your work and put it next to the reference shots: text size, row height, spacing,
how many colours, icons present, columns that collide or overflow. If yours is larger, emptier,
more colourful or more decorated, fix it. Then ask: would a product designer at the company
this follows ship this screen? If not, it is not finished.
