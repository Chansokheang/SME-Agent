# Site guide: INCIDENT MANAGEMENT (declaring, running and closing incidents)

Studied: PagerDuty, incident.io, FireHydrant, Rootly, Datadog

People come to an incident tool under stress: something is broken and they need to know
who is on it, what is known, and what to do next, or they need to declare an incident and
pull the right people in. The leading products make the OPEN incidents the default view,
give every incident one page with its status, severity and lead at the top and a running
timeline in the middle, and keep one obvious next action ("Post update", "Resolve") always
in reach. Research notes: `out/research/incident-management-research.md` (December 2026).

## What the first screen shows
- **The incidents list, filtered to open incidents** (everything not Resolved / Closed),
  newest or most severe first. A scope switch above it: "Mine / My team / All".
- **One primary button, "Declare incident"**, top right, always visible.
- If someone has asked you to join an incident, a short request row at the very top with
  "Join" and "Decline".
- When nothing is open: "No open incidents" with when the last one closed and a link to
  past incidents. No illustration needed.

## The main flow, step by step
1. **Declare**: a short dialog (not a page): title (required), severity (with one-line
   descriptions next to each level), affected services (multi-select), a short "what is
   happening" field, and "Make me the lead" checked by default. "Declare" creates it and
   opens its page. Under 30 seconds to fill.
2. **Triage**: the page opens in Investigating; the lead sees who is on call for the
   affected services and adds responders and roles from the side panel.
3. **Work and record**: responders add notes to the timeline; status moves Investigating ->
   Identified / Fixing -> Monitoring; each change asks for an optional one-line note and is
   stamped with time and person.
4. **Communicate**: "Post update" writes a stakeholder update (status, what we know, next
   update by) that is kept separate from internal notes and can go to the status page.
5. **Resolve**: "Resolve" asks for a short resolution summary and confirms the end time
   (editable, since impact often ended earlier).
6. **Follow up**: after resolving, the page offers "Start review": a postmortem draft built
   from the timeline, plus follow-up tasks with owners.

## Navigation and structure
- **Pages**: Incidents (list), Incident detail, Declare (dialog), Reviews / Postmortems,
  On-call, Services, Settings (severities, statuses, roles, members).
- **Sidebar** like the rest of an ops console, with an open-incident count on "Incidents".
- **Incidents list toolbar**: search (title or number, "#123" jumps straight to it), status
  chips (Open by default, plus Investigating, Fixing, Monitoring, Resolved, All), severity
  chips, service and team filters, a time range ("Last 30 days"). Filters live in the URL
  so a filtered view can be shared.
- **Incident page**: breadcrumb "Incidents / #214", then the header, then a two-column
  body: timeline (centre, about 640-720px) and details panel (right, about 320-360px).
  Tabs above the timeline if the product has more: Timeline, Updates, Tasks, Review.
- **Mobile**: the list becomes cards (severity, title, status, duration, lead avatar); the
  incident page stacks header, then a "Details" disclosure, then the timeline; the primary
  actions sit in a sticky bottom bar ("Post update", "Change status").

## The key components
- **Incident row**: number (#214), severity badge, title (one line, truncated), status
  word with a coloured dot, affected services (first two, then "+3"), lead avatar and name,
  started ("23 min ago", exact time on hover), duration. Row height 48-56px. Checkbox for
  bulk actions: change status, assign lead, merge, add note.
- **Severity badge**: a short label with a strength scale (for example SEV1 Critical, SEV2
  Major, SEV3 Minor). The most severe is the strongest colour; keep it to 3-4 levels and
  show the written criteria in a tooltip and in the declare dialog.
- **Status**: a small fixed set, in plain words: Triage (optional), Investigating, Fixing,
  Monitoring, Resolved (Closed after review). Show as a stepper in the header so progress
  is visible, each step with its timestamp.
- **Header**: title (editable inline), number, severity selector, status selector, lead,
  "Open for 47 min" live duration, affected services, and the primary action on the right
  ("Post update"; becomes "Start review" after resolving), with a "..." menu (merge,
  make private, delete).
- **Timeline**: a vertical list, newest at the bottom like a log (or newest first with a
  toggle; pick one and keep it), each entry with time (24h with seconds on hover), actor
  avatar and name, and content. Entry kinds look different: status and severity changes as
  compact system lines; human notes as text blocks; stakeholder updates highlighted with a
  tinted panel; alerts with the monitor name and value. Filters: "All / Notes and updates
  / System". Pin or star key entries; pinned ones also appear in a summary at the top.
- **Note composer**: at the bottom of the timeline, a growing text box with "Add note"
  and a switch "Internal note / Stakeholder update"; Ctrl/Cmd+Enter submits.
- **Details panel**: Roles (Lead, Communications, Responders; "Assign" for empty roles),
  Affected services with their live health, Timestamps (Started, Detected, Acknowledged,
  Mitigated, Resolved; editable), Links (chat channel, call, status page, ticket), Tags.
- **Key-number summary** on the incident list or reports: open now, MTTA and MTTR for the
  period, incidents by severity. Small, secondary.

## States and messages
- **No open incidents**: "No open incidents. Last one resolved 3 days ago." with a link.
- **Unassigned lead**: a warning in the header "No lead yet" with "Take lead".
- **No update for a while**: a quiet nudge "No stakeholder update in 30 min" near
  "Post update" (the interval set per severity).
- **Status change**: confirm only when it is big (Resolve, or lowering severity); otherwise
  change instantly with an Undo for a few seconds.
- **Someone else edited**: live updates; when two people edit the same field, show who
  changed it and keep the newest, never a silent overwrite.
- **Resolved**: the header turns calm, the duration freezes ("Lasted 1 h 12 min"), and the
  page offers "Start review" and "Reopen".
- **Errors**: inline where the action failed ("Could not post update. Retry"), keeping the
  typed text.
- **Permission**: viewers see everything but buttons read "Ask to join" instead of editing.

## What the leaders get right / the common mistakes to avoid
Right:
- Open incidents are the default view; resolved ones are one click away, not mixed in.
- One person is clearly in charge, shown in the header.
- Every change is recorded with who and when, so the review writes itself.
- Declaring is fast and forgiving: few required fields, everything editable later.
- Internal notes and stakeholder updates are clearly different.
Mistakes:
- Long declare forms with ten required fields: people stop declaring.
- Severity labels with no criteria, so every incident becomes "high".
- A timeline that mixes hundreds of system events with the human notes and has no filter.
- Hiding the resolve and update actions in menus.
- Times without time zone or relative time; always show "14:32 (23 min ago)" and the
  viewer's zone on hover.

## Style: what this kind usually looks like, and where there is room to be different
- Usual: the same calm neutral console shell as monitoring tools, dense lists, one
  sans-serif with tabular numbers, severity and status as the only strong colours, a
  serious and steady tone with short sentences.
- Severity colours must stay distinct from the brand colour and from health colours used
  for services (a SEV badge is about the incident, a dot is about a service).
- Room to differ: a readable, more generous timeline (the page people stare at for an
  hour), a well-designed print / export view for reviews, humane wording in empty and
  resolved states, and the owner's type and colour in the shell. Keep the structure
  familiar: people use these tools at 3 a.m.
