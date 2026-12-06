# Research notes: DOCS-KNOWLEDGE (team wiki, docs and knowledge bases)

Scope: Notion, Confluence (Cloud, new navigation), Slite, GitBook, Outline, Coda.
Researched December 2026 from public help centres, changelogs and community posts.
No product was signed into. Numbers marked "convention" are common practice across the
products or our own synthesis, not an official spec.

## Sources
- [NOTION-SIDEBAR] Notion Help, "Navigate with the sidebar": https://www.notion.com/help/navigate-with-the-sidebar
- [NOTION-SHARE] Notion Help, "Sharing & permissions": https://www.notion.com/help/sharing-and-permissions
- [NOTION-VIEWS] Notion Help, "Views, filters, sorts & groups": https://www.notion.com/help/views-filters-and-sorts
- [NOTION-TRASH] Notion Help, "Duplicate, delete and restore content": https://www.notion.com/help/duplicate-delete-and-restore-content
- [NOTION-TEAMSPACES] Notion Help, "Intro to teamspaces", "Create, join & leave teamspaces", "Manage teamspaces": https://www.notion.com/help/intro-to-teamspaces , https://www.notion.com/help/browse-join-and-create-teamspaces , https://www.notion.com/help/manage-teamspaces
- [CONF-NAV] Atlassian Support, "What is the new navigation in Confluence?": https://support.atlassian.com/confluence-cloud/docs/what-is-the-new-navigation-in-confluence
- [CONF-COMMUNITY] Atlassian Community, "Confluence's new navigation is here" (2025): https://community.atlassian.com/forums/Confluence-articles/Confluence-s-new-navigation-is-here/ba-p/2958741
- [SLITE-VERIFY] Slite Help, "Doc Verification": https://slite.com/help/F9erHftuXmOHY0/Doc-Verification
- [SLITE-HEALTH] Slite Help, "Keep your docs healthy": https://slite.com/help/8asbrkQaX8aQou/Keep-your-docs-healthy
- [GITBOOK-STRUCT] GitBook Docs, "Content structure": https://gitbook.com/docs/creating-content/content-structure
- [ATL-EMPTY] Atlassian Design System, "Empty state" messages: https://atlassian.design/foundations/content/designing-messages/empty-state
- Outline and Coda: their public docs index pages could not be read in detail; observations
  about them below are marked (inferred) from general product knowledge.

## Findings

### App shell and sidebar
- Notion's sidebar holds: a workspace switcher (the workspace name, with switch, create,
  add account, log out, settings), Search, Home, Inbox, then sections Favorites,
  Teamspaces, Shared, Private; Settings, Templates and Trash at the bottom (src: [NOTION-SIDEBAR]).
- Sections only appear when they have content: Favorites after the first favourite,
  Shared after the first invite (src: [NOTION-SIDEBAR]).
- Nesting has no depth limit; toggles (chevrons) expand children; drag a page onto
  another to nest it (src: [NOTION-SIDEBAR]).
- Hover actions: "+" beside a section or page creates a page inside it; "..." gives
  Move to Trash / Remove from Favorites; on sections, sort (Manual / Last edited) and how
  many to show (5 up to all) (src: [NOTION-SIDEBAR]).
- Sidebar is resizable by dragging its edge and collapses with a "<<" control or
  Ctrl/Cmd+\ ; search is Ctrl/Cmd+K (src: [NOTION-SIDEBAR]).
- Dragging a page into Private removes other people's access: moving between places
  changes who can see it (src: [NOTION-SIDEBAR]). A confirm for that is our recommendation (inferred).
- Confluence moved Home, Recent, Starred and Spaces from the top bar into a left sidebar
  in 2025; with no space open the sidebar shows starred spaces, with a space open it shows
  that space's contents (page tree) (src: [CONF-NAV], [CONF-COMMUNITY]).
- Confluence keeps Search and Create in the top bar, with Notifications, Settings and
  Account at the right; sidebar items are customisable per person; Ctrl+[ collapses it
  (src: [CONF-NAV]).
- GitBook: organisation > sites > sections > pages; "the structure you see while
  editing is the same structure your visitors see" (src: [GITBOOK-STRUCT]).
- Shared pattern across all: left tree of places -> pages, top bar with breadcrumb and
  page actions, the page itself in a centred column (inferred, consistent with all sources).

### Places and access
- Teamspaces are Open (anyone joins), Closed (visible, join by invite or Request), or
  Private (hidden from non-members) (src: [NOTION-TEAMSPACES]).
- Default teamspaces auto-include every member; Notion advises one, at most three
  (src: [NOTION-TEAMSPACES]).
- Share menu has a Share tab and a Publish tab. Invite by name, group or email; email
  outside the company domain becomes a guest (src: [NOTION-SHARE]).
- Permission levels: Full access, Can edit, Can edit content (databases), Can comment,
  Can view (src: [NOTION-SHARE]).
- General access: Only people invited / Everyone at the workspace / Anyone on the web
  with the link (with optional expiry) (src: [NOTION-SHARE]).
- Someone without access sees a No access page with a request button; owners handle
  requests from their Inbox (src: [NOTION-SHARE]).

### Databases and views
- One database, many views: Table, Board, Timeline, Calendar, List, Gallery, Chart
  (src: [NOTION-VIEWS]).
- View tabs above the database with "+" to add; each view keeps its own layout, visible
  properties, filter, sort, group (src: [NOTION-VIEWS]).
- Rows open as side peek (default for table, board, list, timeline), centre peek
  (gallery, calendar) or full page (src: [NOTION-VIEWS]).
- Filters and sorts are personal until "Save for everyone" (src: [NOTION-VIEWS]). This
  is the important collaboration detail: changing a shared view should be deliberate (inferred).
- Frozen first column and in-database search exist (src: [NOTION-VIEWS]).

### Trust, freshness and recovery
- Slite statuses: Verified, Verification expired, Outdated, Verification requested, No
  status; the status bar sits at the top of the doc; owners are notified when it expires
  or is flagged (src: [SLITE-VERIFY]).
- Verified docs rank higher in search; outdated ones are pushed down; the knowledge base
  can be filtered by outdated / unowned / expired for bulk clean-up (src: [SLITE-HEALTH]).
- Confluence also offers page verification on higher plans (inferred).
- Trash keeps pages 30 days by default; trashed pages cannot be edited until restored;
  restore returns to the original place; Trash is searchable and filterable by editor and
  location (src: [NOTION-TRASH]).
- Version history: a version every 10 minutes while editing; select a version to see
  highlighted changes; Restore is itself reversible; retention 7 to 90+ days by plan
  (src: [NOTION-TRASH]).

### Messages
- Empty state: short title, one or two sentences on why and what next, one verb-first
  action; separate "blank slate" (never used) from "empty" (cleared) (src: [ATL-EMPTY]).

### Where products differ, and the better choice for a small team
- Notion: everything is a page, infinitely nested; flexible but sprawls (inferred).
- Confluence: spaces as hard containers; clearer ownership, heavier chrome (inferred).
- Slite / Outline: fewer features, collections + docs, a calmer writing surface, and
  explicit freshness signals (inferred).
- For a small or mid-size team: Notion-style tree and databases, Confluence-style
  clear spaces with owners, Slite-style verification and freshness. (inferred)
