# Site guide: UPTIME MONITORING (service health, checks, uptime history)

Studied: Better Stack, Atlassian Statuspage, Checkly, UptimeRobot, Datadog

People open an uptime console to answer one question in under five seconds: "Is anything
broken right now, and if so, what?" Then they ask "How has it been lately?" and "Where do I
go to fix it?" The leading products put a plain health summary and a list of services with
the broken ones first on the home screen, a compact uptime history next to each service, and
a one-click path from a failing service to its checks and its open incident. Everything
else (charts, settings, reports) sits one level down. Research notes:
`out/research/uptime-monitoring-research.md` (December 2026).

## What the first screen shows
1. **A one-line health summary** at the top of the content, not a hero: a status dot and a
   sentence such as "2 services down, 1 degraded, 41 operational", or "All services
   operational" when calm. The counts are buttons that filter the list below.
2. **An open-incident strip**, only when there are open incidents: one row per incident
   (severity badge, title, affected services, how long it has been open, the lead) with a
   link to the incident. It sits above the services list because it is the most urgent thing.
3. **The services list**, sorted problems first (Down, then Degraded, then Maintenance, then
   Operational, then Paused), alphabetical inside each state. Each row: status dot and word,
   service name, group or team, a 90-day uptime bar, uptime % for the period, current
   response time, and "checked 12s ago".
4. A toolbar above the list: search by name, filter chips (status, group / team), a period
   switch for the uptime column (24h, 7d, 30d, 90d; default 90d), and a group-by toggle.
Do not put big KPI tiles or a world map on the first screen; a single summary line is
faster
to read and is what the calmer leaders do.

## The main flow, step by step
1. **Glance**: the summary line says all is well, or names what is broken.
2. **Spot**: the broken service is at the top of the list, in the warning or danger colour.
3. **Open the service**: its detail page states the current state and since when ("Down
   for 6 min, failing from 3 of 4 locations"), the last failed check's error, and the
   linked incident.
4. **Act**: "View incident" if one exists, otherwise "Declare incident" (pre-filled with
   the service and the failure); "Pause monitoring" during planned work.
5. **Watch recovery**: the page updates in place; the state goes Down -> Recovering
   (confirming) -> Operational, and the timeline gains a "Recovered after 14 min" entry.
6. **Review later**: the uptime bar and response chart over 30 / 90 days, incidents by
   period, exportable for SLA reports.

## Navigation and structure
- **Pages**: Services (home), Service detail, Incidents, On-call (if the product pages
  people), Status page (public view), Reports or SLA, Settings (members, integrations,
  notifications).
- **Left sidebar, about 224-240px**: workspace name at the top, then the sections above
  with a live count badge on Incidents ("2"), then at the bottom the user, help, and a
  theme toggle. Collapses to a 56-64px icon rail.
- **Header in the content area**: page title, a global search / command menu (Ctrl/Cmd+K),
  and the one primary action of the page ("Add monitor" on Services). A small "Live" or
  "Updated 10s ago" indicator shows the data is fresh.
- **Service detail**: breadcrumb "Services / Checkout API", then tabs or sections:
  Overview, Checks (results), Incidents, Settings.
- **Mobile**: the sidebar becomes a bottom bar or a drawer; the services list becomes
  stacked cards (dot, name, uptime %, a 30-day bar instead of 90). Engineers check this on
  phones when paged, so the summary and the broken services must work at 360px.

## The key components
- **Status indicator**: a 8-10px dot plus a WORD (Operational, Degraded, Partial outage,
  Down, Maintenance, Paused). Never colour alone. Down may pulse gently; nothing else moves.
- **Four-level health scale**: operational (green), degraded (yellow), partial outage
  (orange), major outage / down (red), plus neutral grey for paused or no data and blue for
  maintenance. This is the scale public status pages made familiar; keep it consistent on
  every page and on the public status page.
- **90-day uptime bar**: 90 thin vertical bars (about 3px wide, 2px gaps, 24-32px tall), one
  per day, oldest left, today right, each coloured by the worst state of that day, grey
  where there is no data. Hover or focus shows a card: date, uptime % that day, downtime
  minutes, and incidents that day with links. On narrow screens show 30 or 45 days.
- **Uptime percentage**: two decimals ("99.95%"), tabular figures, right-aligned. Colour it
  only when below the target (for example under 99.9%).
- **Response time chart** (service detail): a line chart over the chosen range with p50 /
  p95 / p99 toggles (p95 on by default), a faint band or marker for incidents and
  deploys, and a range switch: 1h, 24h, 7d, 30d, 90d. Hover shows exact values.
- **Recent checks ribbon**: a strip of the last 50-100 check results as small squares
  (pass / fail / slow) above the chart, so a flapping service is visible at a glance.
- **Locations table**: one row per check region with its state, last response time and
  uptime, so "failing from 3 of 4 locations" is clear.
- **Check results table**: time, location, result, status code, response time, and a
  timing breakdown (DNS, connect, TLS, first byte, download) on expand. Filters for result
  and location.
- **Linked incidents panel**: incidents that touched this service, newest first, with
  severity, duration and status.

## States and messages
- **All good**: "All services operational" with the time of the last check. Calm, no
  celebration.
- **Confirming a failure**: "Failing, confirming from other locations..." before declaring
  Down, so one bad check does not cry wolf.
- **Down**: "Down for 6 min. Last error: connection timed out after 30s (Frankfurt)".
- **Recovering**: "Responding again, confirming recovery..." then "Recovered after 14 min".
- **Paused / maintenance**: grey or blue state with who paused it, why, and until when;
  paused time does not count against uptime and the bar shows it as grey.
- **No data yet**: a new service shows "Waiting for the first check" with a spinner, not
  0% uptime.
- **Stale data / connection lost**: a banner "Live updates paused, reconnecting..." and the
  "Updated" time turns to a warning; never show old green as if it were current.
- **Empty workspace**: one sentence and an "Add your first monitor" button with a URL field
  right there.
- **Errors loading**: inline in the panel that failed, with Retry; the rest of the page
  keeps working.

## What the leaders get right / the common mistakes to avoid
Right:
- Broken things first, always; the order never hides an outage below the fold.
- Words next to colours; the same four-level scale everywhere.
- A failure is confirmed from more than one location before it alarms anyone.
- Every red thing is clickable and leads to the cause and the incident.
- The page updates in place without reloading or jumping the scroll position.
Mistakes:
- Dashboards of big donut charts and "99.99%" hero numbers that bury which service is down.
- Uptime with no period ("99.9%" of what?) or rounded up to 100% when there was downtime.
- Red/green only, with no text or icon (fails colour-blind users).
- Auto-refresh that re-sorts the list under the cursor; freeze ordering while hovering.
- Grids of tiny cards that make 40 services impossible to scan; a table is better.

## Style: what this kind usually looks like, and where there is room to be different
- Usual: a calm neutral app shell (often dark-mode first), dense but airy tables
  (40-48px rows), one sans-serif with tabular numbers, status colours as the only strong
  colour, small radii (6-8px), almost no shadows.
- Keep status colours reserved for status: the brand colour must not be green or red-like
  enough to be mistaken for a state.
- Room to differ: a warmer neutral palette, a distinctive typeface for headings, a
  friendlier summary sentence, a well-designed light mode, and a large-type "wall display"
  view of the home page. The layout itself should stay familiar.
