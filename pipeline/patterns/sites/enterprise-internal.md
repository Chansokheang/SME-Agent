# Site guide: ENTERPRISE-INTERNAL (internal business systems, back offices and admin areas)

Studied: SAP Fiori, Salesforce Lightning, Microsoft 365 admin center, Atlassian, Linear, Stripe Dashboard, IBM Carbon

People use an internal system to look up a record, change it correctly, and handle what
is waiting for them, often all day and often in a hurry. The leading products all reduce
it to two page types: a **list** (a table with saved views, filters and bulk actions) and
a **record** (a header with the key facts and actions, sections, related items and
history), plus a home that shows what needs attention. They value speed, clear roles and
a record of who changed what, over decoration. Sources:
`out/research/enterprise-internal-research.md` (researched Dec 2026).

## What the first screen shows
- **Home = "what needs me"**, not a wall of charts:
  1. A one-line title ("Home" or "Good morning, Kim").
  2. **My work**: items assigned to me or waiting for my approval, oldest or most urgent
     first, each a row with status and due date; "View all" to the full list.
  3. **Alerts**: problems the person can act on (failed sync, expiring access, payment
     failed for admins), each with its fix action. Hidden when there are none.
  4. 2-4 **key numbers** at most, each clickable to the list behind it.
  5. **Recently viewed** records.
- For admins, the admin home adds: seats or users in use, pending invites or requests,
  security posture items ("2 admins without two-step sign-in"), and recent audit events.
- Content width: lists use the full width; home and forms use a 960-1200px column.

## The main flow, step by step
1. **Find**: open an area from the sidebar (lands on its list with the last used view) or
   type in global search / Ctrl/Cmd+K (records, people, settings and actions together).
2. **Narrow**: pick a saved view tab ("My open", "All", "Needs approval"), add filters as
   chips, sort a column; the URL holds the state so it can be shared.
3. **Open**: click a row: a side panel (400-560px) for quick look and small edits, or
   the full record page for real work. Arrow keys / J and K move to the next row while the
   panel is open.
4. **Act**: change fields in place or press Edit; save; the header status updates; a
   short toast confirms with Undo where possible.
5. **Bulk**: select rows -> the toolbar becomes a batch bar "3 selected: Assign, Change
   status, Export, Delete, Cancel".
6. **Check**: the record's Activity tab shows who changed what and when.

## Navigation and structure
- **Top bar (48-56px)**: product or company name and environment on the left (a clear
  "Test" / "Sandbox" badge when not live), global search in the middle or left, then
  notifications, help, and the account menu.
- **Sidebar (220-260px, collapsible to an icon rail)**: Home, then the business areas
  grouped under small labels (e.g. "Work", "People", "Reports"), then Settings / Admin at
  the bottom, visible only to those allowed. Active item highlighted; counts for queues
  ("Approvals 4").
- **Breadcrumb** on record pages: Area / List view / Record.
- **Admin area**: its own section with a left list: General, Members (or Users), Groups,
  Roles and permissions, Teams/Spaces, Security, Integrations, Billing, Audit log. A
  search box that also finds settings.
- **Pages that exist**: Home, List per area, Record, Create (form), Reports, Inbox /
  Approvals, Admin pages, Audit log, Profile and preferences, No access, Not found.
- **Phones**: lists become stacked rows (title, status, one key field), record pages
  stack sections, the header actions collapse into a "..." menu; bulk editing and admin
  are desktop-first, but approvals and look-ups must work on a phone.

## The key components
- **Data table**: title with count, view tabs, toolbar (search, filter, columns, density,
  export, primary "New"); rows 40px default (32px compact, 48px comfortable); header
  sticky and the first column frozen; numbers right-aligned with tabular figures; status
  as a small coloured pill with a word (never colour alone); row hover shows "..." with
  the 2-4 common actions; checkbox column for bulk; sort arrow only on the sorted column;
  pagination or "Load more" with the total ("1-50 of 1,240").
- **Filters**: "Filter" opens a property picker; each active filter is a chip ("Status
  is Open x"); "Clear all"; saved views store filters, sort, columns and grouping;
  personal vs shared views are labelled.
- **Record header**: object type label (small), title, status pill, 3-7 key facts in a
  row (owner, dates, amount, ID with copy), and actions on the right: the primary
  (Edit / Approve), 1-2 secondary, "..." for the rest.
- **Record body**: sections or tabs (Details, Related, Activity, Files); details as a
  two-column label/value grid on desktop; related items as small tables with "View all";
  an activity timeline (comments and changes mixed, newest first, with a comment box).
- **Edit mode**: either inline (click a value, edit, Enter to save, Esc to cancel) or a
  page edit mode with a sticky footer: "Cancel" and "Save" (primary) on the right,
  unsaved-changes warning on leaving. Pick one per system.
- **Forms**: one column, labels above fields, required marked, help text under the field,
  sections with titles, the primary action bottom-right, validation on leaving a field and
  a summary at the top on submit.
- **Members / users admin**: table with avatar, name, email, role, groups, status
  (Active, Invited, Suspended), last active; "Invite" primary; row "..." for Change role,
  Resend invite, Suspend, Remove; a side panel with details, groups and sign-in methods.
- **Roles and permissions**: a list of roles with a plain one-line description each and
  member count; a permission matrix (rows = capabilities, columns = roles, checkboxes)
  for custom roles only.
- **Audit log**: table of time, actor, action, target, IP/location; filters by actor,
  action type and date range; export CSV; rows expand to show before/after values.
- **Approvals**: a queue list with "Approve" and "Reject" on each row or in the record
  header; reject asks for a reason.

## States and messages
- **Loading**: skeleton rows in the table's shape; keep the toolbar usable; never block
  the whole screen.
- **Empty list**: "No open requests" + one action; filtered empty: "No results for these
  filters" + "Clear filters". First use: explain what will appear here and how to add it.
- **Saving**: the button shows a spinner and stays the same width; success toast
  "Saved" (or "Request approved - Undo"); failure inline at the field or a banner at the
  top of the form, the typed values kept.
- **Conflict**: "Kim changed this record 2 minutes ago. Review their change" with the
  options to reload or keep editing; never overwrite silently.
- **No permission**: hide what the person cannot use; where a link leads somewhere they
  cannot see: "You don't have permission to view this. Ask an admin (Lee, Park)." Disabled
  buttons get a tooltip saying why.
- **Destructive and bulk**: confirm with the count and effect ("Suspend 3 users? They
  lose access immediately."); typing the name for irreversible deletes.
- **Long jobs**: imports and exports run in the background with progress and a
  notification when done.
- **Session**: warn before an inactivity timeout and keep unsaved input.

## What the leaders get right
- Two page types, used everywhere: once you learn one list and one record, you know them all.
- The record header answers "what is this, what state, what can I do" without scrolling.
- Saved views and shareable URLs, so teams agree on "the list".
- Bulk actions for anything done more than a few times a day.
- Every change is attributed and recoverable: activity on the record, audit log in admin.
- Roles in plain words; things you cannot use are hidden or explained.

## Common mistakes to avoid
- A dashboard of decorative charts as home, with the real work three clicks away.
- Tables without sticky headers, without counts, with action buttons repeated on every row.
- Status shown only by colour; tiny grey text that fails contrast.
- Forms in three columns; Save at the top of long forms only; losing input on error.
- Modals for full editing of large records; nested modals.
- Settings scattered across the app; admin pages visible to everyone and then failing.
- No sign of test vs live environment.

## Style: what this kind usually looks like, and where there is room to be different
- Dense, neutral and steady: light grey page background, white panels or none, hairline
  borders, almost no shadows; a dark mode for people who use it all day.
- UI text 13-14px, tables 13-14px with tabular figures, page titles 20-24px; a plain,
  highly legible sans.
- Colour has meaning: one brand accent for primary actions and selection; status colours
  (green done, amber waiting, red problem, blue info, grey draft) used consistently and
  always with a word.
- Radii 4-8px; 32-36px controls; 8px spacing grid; compact and comfortable density
  options.
- Room to be different: the accent, the header and sidebar tone, icon style, empty-state
  voice and a friendlier home. Keep the list/record structure, the table behaviour, the
  status semantics and the audit trail.
