# Page guide: DOCS (a documentation or help article)

Studied: Stripe Docs, Mintlify, GitBook, Docusaurus, MDN Web Docs, Fumadocs, Nextra

How the leading documentation sites lay out a single article: navigation tree on the left,
the article in a readable centre column, an "On this page" outline on the right. People
already know this layout from Stripe, MDN and the thousands of product docs built on
Mintlify, GitBook, Docusaurus, Fumadocs and Nextra: follow it, then make it the owner's own
through STYLE (colours, type, shape), never by inventing a new layout. Sources:
`out/research/docs-research.md` (researched December 2026). Never copy a product's name,
logo, wording or exact look.

## Layout (desktop)
- **Overall width capped at about 1400-1550px**, centred; beyond that the background just
  extends.
- **Top bar, 56-64px, sticky**: logo and "Docs" label on the left; section tabs (for
  example Guides, Reference, Changelog) when the docs have 2-5 big sections; search in the
  middle or right showing the shortcut (Ctrl K / Cmd K); on the right a theme toggle and
  one primary button back to the product (Sign in / Open app). A hairline under it.
- **Left sidebar, 240-280px, sticky, scrolls on its own**:
  - At the top, optional pinned links (Home, Status, Community) and a version or product
    switcher if there is more than one.
  - Then the tree: group titles as small, muted, non-clickable labels; pages as 14px
    links in 32-36px rows; nested groups with a chevron, collapsed except the path to the
    current page. The current page is highlighted (tinted background or a 2px bar plus
    stronger text) and scrolled into view on load.
  - Can be hidden on medium screens (a toggle in the top bar).
- **Article column, max about 720-760px (65-75 characters per line)**, 32-48px gutter from
  each side column. Top to bottom:
  1. Breadcrumb (Guides / Alerts / Create an alert rule), 13px, muted, each part a link.
  2. Title (h1, 30-36px) and a one-sentence description under it (17-18px, muted).
  3. Page actions on the right of the title row: "Copy page" (Markdown) with a small menu
     (View as Markdown, Open in an AI assistant). Optional: "Last updated" date.
  4. The body: h2 sections with 40-48px above, h3 with 28-32px above; paragraphs 16px,
     line-height 1.6-1.7; every heading has a hover anchor link (#) to copy its URL.
  5. The footer: "Was this page helpful?" Yes / No (then an optional short comment box);
     "Edit this page" and "Last updated" in small muted text; previous and next cards
     (two side-by-side boxes with "Previous" / "Next" labels and page titles).
- **Right outline, 200-240px, sticky**: "On this page" label, the h2 and h3 headings
  (h3 indented 12px), the current section highlighted while reading (scroll-spy), clicking
  scrolls smoothly and updates the URL hash. Under it, optional quiet links: "Report an
  issue", "Back to top". Hidden on pages with fewer than three headings.

## Content blocks (how the leaders draw them)
- **Callouts**: four tones only, Note (info), Tip (success), Warning, Danger; a tinted
  background or a 3-4px left border, an icon, and a bold one-word label; 12-16px padding,
  8px radius. Use sparingly: more than two on a screen and none are read.
- **Code blocks**: monospace 13-14px, a header bar with file name or language label, a
  copy button (shows "Copied" for 2 seconds), line highlighting for important lines,
  horizontal scroll inside the block (never wrapping the page). Language tabs (cURL,
  JavaScript, Python...) remember the reader's choice across the whole site. Inline code
  in a light tinted pill.
- **Steps**: numbered circles on a thin vertical line, each step a heading plus content;
  the clearest way to show a procedure.
- **Tabs** for alternatives (macOS / Windows / Linux; Dashboard / API), also remembered.
- **Variant switch** at the top of a guide when the whole article differs by platform or
  plan, reflected in the URL so links open the right variant.
- **Tables**: compact, header row tinted, scroll sideways inside their own box on small
  screens; parameter tables show name (monospace), type, required, description.
- **Expandable sections** for details most readers skip (full error lists, advanced
  options).
- **Images and screenshots**: full column width, 8px radius, hairline border, a caption;
  click to enlarge. Annotated screenshots beat long descriptions of buttons.
- **Cards** only on landing and group index pages (2-3 per row): title, one line, link.
- **Keyboard keys** in small bordered boxes; UI labels in bold ("Select **Save**").

## Kinds of docs pages (keep them separate; label them in the sidebar or tabs)
- **Get started / tutorial**: prerequisites and "what you will have at the end" at the
  top, then numbered steps, ending with "Next steps".
- **How-to guide**: one task, title starts with a verb ("Create an alert rule"), steps,
  then troubleshooting.
- **Reference**: organised by the structure of the thing (each setting, field, endpoint),
  consistent sections in the same order on every page, heavy use of tables.
- **Explanation / concepts**: prose with diagrams, no steps.
- **Section landing page**: one-paragraph summary, then cards or a list of child pages.
- **FAQ / troubleshooting**: questions as h2 or as expandables, each answer short with a
  link to the full guide.

## First screen
- Above the fold the reader must see the breadcrumb, title, description and the start of
  the body, plus the sidebar with their place in it. No hero images, no banners other than
  a version warning ("You are reading docs for an older version. Go to the latest.").
- The docs home (if this page kind also covers it): a large search box, 3-6 cards for the
  main sections or tasks, popular articles, then a "Still stuck? Contact support" line.

## States
- **Loading**: render pages statically; client navigation keeps the sidebar and top bar in
  place and swaps only the article (with a thin progress bar at the top if slow).
- **Search**: opens as a centred dialog (about 640px wide) with results grouped by
  section, matched words highlighted, the heading inside the page shown under the page
  title, arrow keys to move, Enter to open, Esc to close; recent searches when empty;
  "No results for 'xyz'" with suggestions and a contact link.
- **Not found (404)**: "This page has moved or does not exist", a search box, and links to
  the docs home and the most popular pages.
- **Outdated or beta content**: a small badge next to the title (Beta, Deprecated) and a
  callout explaining what to use instead.
- **Feedback sent**: replace the Yes / No with "Thanks for your feedback" inline.
- **Copied**: the copy button changes its label briefly; no toast.

## Phones and tablets
- Below about 1024px: the right outline disappears, replaced by a "On this page" dropdown
  bar under the top bar (sticky, shows the current section).
- Below about 768px: the sidebar becomes a drawer from a menu button (about 300px, with
  search at the top and the current page highlighted); the article goes full width with
  16-20px padding; previous / next cards stack.
- Code blocks scroll sideways, tables scroll inside their box; nothing makes the whole page
  scroll sideways. Text stays 16px (never smaller on phones).

## Motion
- Hover: links and sidebar rows change tone in 120-150ms; cards lift 1-2px (200ms).
- Sidebar groups expand with a 150-200ms height and chevron rotation.
- Smooth scroll to anchors (respecting reduced motion); the target heading briefly tints
  (600-800ms fade) so the reader sees where they landed.
- Search dialog fades and scales from 98% (150ms). The drawer slides (200ms).
- Easing `cubic-bezier(0.22, 1, 0.36, 1)`. No parallax, no scroll-triggered reveals on
  article content: people come to read, and content must be there instantly.
- With reduced motion: instant scroll and no transforms, keep simple fades.

## Accessibility
- Landmarks: `header`, `nav` (sidebar, labelled "Docs"), `main` (the article),
  `nav aria-label="On this page"` (outline), `footer`. A "Skip to content" link first.
- One h1 per page; headings in order without skipping levels; anchor links named "Link to
  this section: Create an alert rule".
- The current page in the sidebar has `aria-current="page"`; collapsible groups are buttons
  with `aria-expanded`.
- Search opens with Ctrl/Cmd+K and "/", is a labelled dialog that traps focus and returns it
  on close.
- Code blocks: copy buttons labelled "Copy code"; language tabs follow the tabs pattern
  (arrow keys). Callouts start with a visible word (Warning), not only an icon or colour.
- Text at least 4.5:1, including muted descriptions and inline code; links underlined in
  body text, not colour alone; line-height at least 1.5; zoom to 200% without sideways
  scrolling.
- Images have alt text describing what matters in them; diagrams have a text summary.

## Looks cheap: avoid
Full-width text lines on wide screens; a sidebar that resets its scroll on every page; an
outline that lists every h4; walls of callouts; screenshots with no border floating on the
background; code blocks without copy buttons or that wrap; tiny 13-14px body text; grey
text on grey; gradient heroes and stock illustrations on article pages; "Was this helpful"
popups that cover content; chat bubbles that open by themselves; previous / next links that
don't follow the sidebar order; and pages with no date, so readers can't tell if they are
current.
