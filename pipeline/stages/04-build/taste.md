

## Design quality, adapted (applies to every page you build)
The design rules above are how UI Design decided this website: from the kind of each page,
the kind of website, references and the owner's brand, with the motion its skills give. Keep the
built site at the same level: it must not slide back into templated defaults (a hero on a
tool's main screen, six-line headings in narrow columns, rows of three identical icon
cards, meta-labels like "SECTION 01", empty gaps in grids, invisible button text).

What wins, in order:
1. The approved design: `docs/03-design/pages/*.html`, `components.html` and
   `tokens.json`. Key pages match their mockups closely. Never "improve" an approved
   page into something different.
2. The owner's colours, logo, "avoid" notes and the plan.
3. The guide for each page's kind and the website's kind (`docs/03-patterns/`): every
   page without a mockup is built the way its kind is laid out there, from the same
   components, in the approved style.
4. The overrides below, then the design rules' quality bar.

Small-business overrides:
- A visitor understands in five seconds what the business is and how to do the main
  action. A tool's first screen (a chatbot, a database, a portal) is the tool itself.
- Text on a photo stays readable whatever the photo is: a solid or near-solid panel,
  or a dark gradient of at least 75% behind it; otherwise put the text beside the photo.
- Sizes, spacing, controls and tables follow "DEFAULT SCALE" exactly: compact and
  enterprise-grade (body 14-16px, sections `py-12 md:py-16`, 32-36px controls, real
  tables with pagination). Match the approved mockups, which use the same scale.
- No marquees or tickers unless they carry something visitors need. Never "trusted
  partners", fake testimonials, awards or statistics.
- No picsum.photos, and no stock photo presented as the business itself; no heavy
  filters (grayscale, luminosity blend) on food, drink or product photos. Images come
  from `brand/`, the owner's chosen samples (labelled "Sample photo"), the design's
  licensed photos in `docs/03-design/imagery/` (with credits), or labelled placeholders.
- Do the design rules' checks silently. Your chat replies stay plain and short.
- Admin and owner-only pages get a simple, functional layout, but still designed:
  clear hierarchy, colour coding where the design has it, one main action per row.
- A page about something with a status (a booking, an order, a request, a ticket) shows only
  what fits its current status. Once it is cancelled, refunded, finished or rejected, the
  earlier status's next steps, amounts to pay, reminders and buttons go; keep a short record
  (what, when, the status) and the one action that now makes sense (book again, find a
  similar item). Check each status's page, not only the first one.
- Seed data and page text are realistic for this business (believable names, titles,
  prices, dates that add up), never wireframe text like "Item 1", "Example author A"
  or sentences describing the layout.
