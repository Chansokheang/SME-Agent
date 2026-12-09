
## DEFAULT SCALE: COMPACT AND ENTERPRISE-GRADE (product screens)
Unless the owner's notes or brand ask for something else (larger text for older visitors,
a playful or poster-like brand), every PRODUCT screen (tool, form, account, admin, dashboard,
docs and chat pages) is sized and finished like a product from a leading software company
(Stripe, Linear, Vercel, Notion, GitHub): compact, precise and calm. Oversized type, huge
padding and chunky controls read as a school project there. On product screens this scale
wins over any larger size elsewhere in these instructions.
MARKETING pages (a landing page and the public pages that sell: home, about, services, a
clinic, product or menu page) follow the MARKETING SCALE in the human-craft skill instead:
larger display type, more air, image-led.

**Type** (one scale, in `rem`, from a 16px root):
| Use | Size | Weight, line height |
|---|---|---|
| Table cells, captions, meta, badges | 12-13px | 400-500, 1.4 |
| Body on tool, account, admin and dashboard pages | 14px | 400, 1.5 |
| Body on content and marketing pages | 15-16px | 400, 1.6 |
| Labels, buttons, tabs, inputs | 13-14px | 500 |
| Page title on a tool or task page | 20-24px | 600, 1.25 |
| Section heading | 20-28px | 600, 1.2 |
| Landing or home headline | the MARKETING SCALE (human-craft skill) | |
Never more than two typefaces or three weights; tabular numbers wherever figures line up.

**Spacing and size** (a 4px grid):
- Containers `max-w-6xl` to `max-w-7xl` with `px-4 md:px-6`; tool pages use the full width
  beside a 224-256px sidebar.
- Sections `py-12 md:py-16` on product content pages; marketing pages use the MARKETING SCALE.
- Cards and panels: padding 16-20px, radius 6-10px, a 1px border OR a soft shadow, not both.
- Controls: buttons and inputs 32-36px tall (`h-8`/`h-9`, `px-3`), icon buttons 28-32px,
  icons 16px (14px in tables). Large 44px+ buttons only for the one main action on a
  marketing page and for touch targets on phones.
- Gaps between related items 8-12px, between groups 24-32px.

**Information-heavy screens** (lists, records, orders, bookings, admin):
- A real data table: a header row with clear column names, left-aligned text and
  right-aligned numbers, rows 40-44px with hairline dividers, a sticky header, hover on rows.
- A toolbar above it: search, filters as small dropdowns or chips, a result count, and the
  main action ("New booking") on the right.
- Pagination below it (rows per page 25 by default, "1-25 of 312", previous and next) for
  anything that can grow past one screen; never an endless list.
- Status as small coloured badges; secondary actions in a row menu (three dots), not a
  row of buttons; empty, loading (skeleton rows) and error states designed.
- Tool and admin areas use an app shell: a sidebar or top navigation, breadcrumbs, a page
  header with the title, one line of context and the actions on the right.

**Finish:** neutral greys with one accent colour used for the main action and state;
hairline borders (`border-black/10` or the theme's border colour); shadows only for things
that float (menus, dialogs); consistent radius; visible focus rings; no decorative
gradients, blobs or glass on working screens. Motion stays short and quiet (150-250ms);
the big scroll effects belong only to a marketing home or landing page, and even there
at most one.
