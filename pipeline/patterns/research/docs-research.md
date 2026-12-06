# Research notes: DOCS pages (a documentation or help article inside a docs site)

Scope: the reading page of product and developer documentation: a navigation tree on the
left, the article in the middle, an "On this page" outline on the right. Studied as of
December 2026: Stripe Docs, Mintlify-built docs, GitBook, Docusaurus (and the sites built on
it), MDN Web Docs, Fumadocs and Nextra (open-source kits copied by many product docs), plus
the Diataxis framework for what kinds of docs pages exist and WCAG for readable text.

## Sources
- [MINT-NAV] Mintlify docs, Navigation: https://mintlify.com/docs/organize/navigation
- [DOCU-SIDEBAR] Docusaurus docs, Sidebar: https://docusaurus.io/docs/sidebar
- [DOCU-TOC] Docusaurus docs, Headings and table of contents: https://docusaurus.io/docs/markdown-features/toc
- [DOCU-PLUGIN] Docusaurus docs, plugin-content-docs options: https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-docs
- [FUMA-LAYOUT] Fumadocs docs, Docs layout: https://www.fumadocs.dev/docs/ui/layouts/docs
- [NEXTRA-LAYOUT] Nextra docs, Layout component: https://nextra.site/docs/docs-theme/built-ins/layout
- [GB-HINT] GitBook docs, Hint blocks: https://gitbook.com/docs/creating-content/blocks/hint
- [STRIPE-LLM] Stripe docs, Building with LLMs: https://docs.stripe.com/building-with-llms
- [STRIPE-KEYNOTE] Stripe Sessions 2026 developer keynote: https://stripe.com/sessions/2026/developer-keynote
- [STRIPE-ACCEPT] Stripe docs, Accept a payment (variants per platform): https://docs.stripe.com/payments/accept-a-payment
- [MDN-TYPES] MDN writing guidelines, Page types: https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Page_structures/Page_types
- [DIATAXIS] Diataxis: https://diataxis.fr/
- [WCAG-148] WCAG 2.2, 1.4.8 Visual Presentation: https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation

Not readable in detail: the Stripe article returned only its variant index (as Markdown);
the Fumadocs page omits page-level actions. Those parts are marked inferred.

## Findings

### Overall frame
- Three columns: left navigation tree, centre article, right "On this page" outline. The
  outline sits top right and lists h2 and h3 by default. (src: [DOCU-TOC])
- Overall layout width capped: Nextra 90rem, Fumadocs 97rem (about 1440-1550px); content
  column and side columns are CSS variables. (src: [NEXTRA-LAYOUT], [FUMA-LAYOUT])
- Top bar: logo, product tabs (Guides, API reference, Changelog...), search, a primary
  button (Sign in / Dashboard). Tabs can be horizontal across the top; anchors are pinned
  links at the top of the sidebar; switchers choose product, version, language. (src:
  [MINT-NAV], [FUMA-LAYOUT])

### Sidebar
- Ordered tree of groups; nested groups collapsible, top-level groups always open; nested
  ones start collapsed except the path to the current page. (src: [MINT-NAV],
  [DOCU-PLUGIN])
- Option to auto-collapse siblings when one opens; option to hide the whole sidebar on
  medium screens. (src: [DOCU-SIDEBAR])
- A group can have its own index page listing its children as cards or a list. (src:
  [DOCU-SIDEBAR], [MINT-NAV])
- On phones the sidebar moves into a header menu (drawer). (src: [FUMA-LAYOUT])

### Page header and footer
- Breadcrumbs above the title, from the sidebar path, on by default. (src: [MINT-NAV],
  [DOCU-PLUGIN])
- Title then a one-sentence description (Stripe: "Securely accept payments online").
  (src: [STRIPE-ACCEPT])
- Page actions: Markdown version of every page (append .md), llms.txt index, a "Copy for
  LLM" button; Stripe reports agent traffic grew to nearly 40% of docs traffic in 2025.
  (src: [STRIPE-LLM], [STRIPE-KEYNOTE], [GB-HINT]) A "Copy page" menu with "Open in
  ChatGPT / Claude" is now common in Mintlify, GitBook and Fumadocs sites. (inferred)
- Footer: "Edit this page" link, "Last updated" date and author, previous / next links
  following the sidebar order; each can be hidden per page. (src: [DOCU-PLUGIN],
  [DOCU-SIDEBAR])
- "Was this page helpful?" yes / no at the end is common across all studied sites
  (inferred; not described on the pages read).
- Versioned docs show a banner on unreleased or unmaintained versions. (src: [DOCU-PLUGIN])

### Content blocks
- Callouts in four tones: info, success, warning, danger, each with an icon. (src:
  [GB-HINT])
- Same article in variants (platform, framework) chosen by a switch, remembered in the URL.
  (src: [STRIPE-ACCEPT])
- Code blocks with a title or file name, language tabs, copy button (inferred, universal).
- Steps, tabs, expandable sections, cards (inferred from Mintlify and GitBook block lists).

### Kinds of docs pages
- Four kinds: tutorials, how-to guides, reference, explanation; keep them separate. (src:
  [DIATAXIS])
- MDN distinguishes reference (organised by the thing's structure), guide (organised by
  the reader's goal) and navigation / landing pages (summary then list of subpages).
  Tutorials start with prerequisites and learning outcomes. Glossary: short definition and
  See also. (src: [MDN-TYPES])

### Readability
- WCAG 1.4.8 (AAA): lines no wider than 80 characters, line spacing at least 1.5, text
  resizable to 200% without horizontal scrolling. (src: [WCAG-148])
- Convention across docs kits: article column about 65-75 characters (roughly 680-760px).
  (inferred)

## Where the products differ
- Stripe puts code in a sticky right-hand column next to the steps for API guides; most
  others put code inline. Inline is simpler and works on phones; the two-column code view
  is worth it only for step-by-step integration guides. (inferred)
- Mintlify and Stripe use top tabs for big sections; Docusaurus uses a top navbar with
  dropdowns. Tabs are clearer for 2-5 sections. (inferred)
- Numbers here (widths, h2-h3 depth) are defaults of the kits, not standards.
