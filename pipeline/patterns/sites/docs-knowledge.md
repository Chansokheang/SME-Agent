# Site guide: DOCS-KNOWLEDGE (team wiki, docs, knowledge bases and project databases)

Studied: Notion, Confluence, Slite, GitBook, Outline, Coda

People come to a team knowledge site to find an answer someone already wrote, to write
or update a page, and to track shared work in a database (tasks, releases, meetings).
The leading products put a tree of places on the left (shared spaces first, then pages
shared with you, then your private pages), a search that is one key away, and a page
that is a quiet, centred writing column which saves as you type. Who can see a page is
always one click away (Share, top right), and the products that are best for trust also
show whether a page is still current. Sources: `out/research/docs-knowledge-research.md`
(researched Dec 2026).

## What the first screen shows
- **The app shell, not a dashboard of widgets**: sidebar left (240-280px, resizable,
  collapsible with Ctrl/Cmd+\), a slim top bar (44-48px) and the content area.
- **Home** in the content area, a centred column of 760-900px:
  1. A one-line greeting or the date (small, muted), nothing bigger.
  2. **Recently visited**: 4-8 pages as small horizontal cards or rows (icon, title,
     place, "edited 2h ago"), the most useful thing on the screen.
  3. **Needs you**: unread mentions, access requests, pages to re-check (only when there
     are some; hidden otherwise).
  4. **Upcoming / My tasks**: rows from databases assigned to me, due soonest first.
  5. A quiet link row: "Browse teamspaces", "Templates".
- **Brand-new workspace**: Home shows 3-4 starter pages already made (Welcome, Team
  handbook, Meeting notes, Projects) and a short "Invite your team" card; never an
  empty white screen.

## The main flow, step by step
1. **Find**: Ctrl/Cmd+K opens a centred search dialog (560-680px) that shows recent
   pages immediately, then title and content matches as you type, with the matched words
   highlighted, the page's place shown under each title, and filters (in teamspace,
   edited by, date) on demand.
2. **Read**: the page opens with a breadcrumb in the top bar (Teamspace / Parent / Page),
   a large title, an optional icon and cover, a muted meta line (owner, last edited,
   verification status), then the content.
3. **Write**: click and type; "/" opens the block menu; Markdown shortcuts work; a small
   "Saving..." / "Saved" status, no Save button. Multiple people edit live, with their
   avatars in the top bar and coloured cursors.
4. **Discuss**: select text -> Comment; type "@" to mention a person, page or date; the
   mention lands in their Inbox.
5. **Share**: Share (top right) -> invite people or groups with a role, set general
   access (only invited / everyone in the workspace / anyone with the link), copy link.
6. **Organise**: drag in the sidebar to nest or move; "..." > Move to; Favourite to pin
   it to the top of the sidebar.
7. **Track work**: a database shows the same rows as a table, board or calendar; click a
   row to open it as a side panel, then expand it to a full page.

## Navigation and structure
- **Sidebar, top to bottom**: workspace switcher (icon + name, opens: switch workspace,
  settings, invite, log out); Search; Home; Inbox (with an unread count); then sections:
  **Favourites** (only once there are some), **Teamspaces** (each with its own page tree),
  **Shared** (pages shared with me directly; only when there are some), **Private**
  (only me, labelled as such); bottom: Templates, Trash, Settings, "Invite members".
- **Sections and rows**: section headers are small muted labels that collapse on click;
  rows are 28-32px high, an icon, the title (one line, truncated), a chevron for children;
  on hover "+" (new page inside) and "..." (rename, duplicate, move, copy link, delete).
  The open page is highlighted with a tint; its ancestors are expanded.
- **Top bar**: sidebar toggle (when collapsed), breadcrumb, then on the right: who is
  here (avatars), Share, comments toggle, favourite star, "..." (page history, move,
  export, lock, delete).
- **Pages that exist**: Home, Page, Database (with views), Inbox, Search (dialog),
  Templates (large dialog), Trash, Teamspaces directory, Settings (a large dialog or its
  own area with a left list: My account, Preferences, then admin sections), Shared/public
  page, No access, Sign in / Sign up / Invite.
- **Phones**: the sidebar becomes a full-height drawer; Home, Search, Inbox and "New
  page" sit in a bottom bar; pages are read-first with editing on tap; the block toolbar
  rides above the keyboard.

## The key components
- **Page header**: icon (optional, 48-72px) and cover (optional, 200-280px tall) above a
  32-40px title; hover reveals "Add icon", "Add cover", "Add comment"; a meta line in
  12-13px muted text: owner avatar, "Edited 3 Dec by Kim", verification badge.
- **Reading column**: 700-760px by default with a "Full width" option per page; body
  16px, line-height 1.6; blocks: paragraph, headings 1-3, lists, to-do, toggle, quote,
  callout, code, divider, image, table, embedded database, link to page.
- **Block handle**: on hover a drag handle and "+" appear to the left of each block;
  dragging shows a blue drop line.
- **Database**: a header (title, description), view tabs ("Table", "Board", "Calendar",
  "+"), and a toolbar on the right: Filter, Sort, Group, search, view settings "...",
  and a primary "New" button. Filters show as removable chips under the toolbar.
  Changes to a shared view are personal until the person clicks "Save for everyone".
- **Table view**: 32-36px rows, sticky header, the title column frozen, property icons
  in headers, "+ New" at the bottom, a calculation row (count, sum) at the very bottom.
- **Board view**: columns per status 260-300px wide with a count; cards show title and
  2-3 properties (assignee, date, tag); drag between columns; "+ New" per column.
- **Calendar view**: month grid with rows as compact chips on their date, "+3 more"
  when a day overflows, Month/Week toggle and Today button; drag to reschedule.
- **Row opening**: side peek (a right panel 40-50% wide) by default for table and board,
  centred dialog for calendar and gallery, "Open as full page" button in the corner.
  Properties sit in a two-column list (name left, value right) above the row's content.
- **Share dialog** (440-480px popover anchored to Share): invite field (people, groups,
  emails), the people list with a role dropdown each (Full access, Can edit, Can comment,
  Can view, Remove), a "General access" row, then "Copy link"; a second tab for publishing
  to the web.
- **Comments**: a margin (or right panel) with threads anchored to highlighted text;
  each thread has replies, Resolve, and "..."; page-level comments sit under the title.
- **Inbox**: a list of notifications (who, what, which page, when), unread first, with
  tabs or filters (All, Mentions, Requests), "Mark all as read", and archive on hover;
  clicking opens the page scrolled to the comment.
- **Verification badge** (the Slite idea, worth having): "Verified by Kim until 3 Mar"
  in the meta line; "Needs review" when it expires; anyone can "Flag as outdated" with a
  note, which tells the owner.

## States and messages
- **Saving**: "Saving..." then "Saved" (muted, top bar). Offline: "You're offline.
  Changes will sync when you reconnect." and the page stays editable.
- **Someone else editing**: their avatar and cursor; never a lock unless the page is
  deliberately locked ("This page is locked. Unlock to edit.").
- **Empty page**: a placeholder in the first line ("Type '/' for commands") and a short
  row of starters: Empty, Use a template, Import.
- **Empty database view**: "No rows match these filters" + "Clear filters"; brand-new
  database: "No rows yet" + "New".
- **Empty Inbox**: "You're all caught up."
- **No access**: a calm page: lock icon, "You don't have access to this page", the
  owner's name if allowed, "Request access" (with an optional note) and "Go home".
  After requesting: "Request sent. You'll get an email when Kim responds."
- **Deleted**: "Moved to Trash - Undo" toast; Trash lists pages with original place,
  who deleted and when, Restore and Delete forever; "Pages in Trash are deleted after
  30 days." Opening a trashed page shows a banner with Restore.
- **Page history**: list of versions by time and author on the right, the chosen version
  in the middle with changes highlighted, "Restore this version" (reversible).
- **Moving to Private or to a public place**: confirm in plain words: "Move to Private?
  4 people will lose access."
- **Plan limits**: an inline note where the limit applies ("History older than 7 days
  needs the Business plan"), never a blocking pop-up.

## What the leaders get right
- No Save button; save status visible but quiet; nothing is ever lost on a network blip.
- Search is everywhere and shows recent pages before you type.
- Places are clear: teamspaces, shared with me and private are separate, named sections.
- Sharing is always the same button in the same corner, with roles in plain words.
- The page is calm: a narrow column, little chrome, tools appear on hover.
- One database, many views; rows open beside the list so people keep their place.

## Common mistakes to avoid
- A dashboard of charts or tiles as the home page of a wiki.
- A fixed 20-icon formatting toolbar over every page.
- Deep, unlabeled nesting; no breadcrumb; the sidebar not following the open page.
- Full-width text lines on wide monitors.
- Permissions hidden in settings instead of on the page; "public link" without saying
  who can now see it.
- Stale pages with no owner and no sign of age; search that ranks them first.
- Modals stacked on modals (a row dialog that opens a share dialog that opens a picker).

## Style: what this kind usually looks like, and where there is room to be different
- Near-monochrome and paper-like: white or warm off-white page, a faintly tinted
  sidebar, hairline dividers, almost no shadows except floating menus and dialogs.
- One accent colour in small places: links, selection, focus ring, the primary "New"
  and "Share" buttons, unread dots.
- UI text 14px, page body 16px, headings only modestly larger; a clean sans for the
  interface. A serif for page body is an accepted choice for a "reading" feel.
- Radii 6-8px on buttons and menus, 10-12px on dialogs; emoji or simple icons as page
  icons are the norm, chosen by the user.
- Room to be different: the reading typeface, the paper tone, the home page voice,
  the empty states, a distinctive accent and dark mode. Keep the sidebar order, the Share
  placement, Ctrl/Cmd+K and always-on autosave.
