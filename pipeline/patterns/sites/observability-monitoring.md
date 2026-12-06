# Site guide: OBSERVABILITY / MONITORING (metrics, logs, alerts, incidents, on-call, SLOs)

Studied: Datadog, Grafana Cloud, New Relic, PagerDuty, incident.io

People open a monitoring tool for two reasons: to answer "is anything broken right now, and
is it mine?" in a few seconds, and, when something is broken, to go from the alert to the
cause as quickly as possible (alert -> service -> chart -> logs -> fix). The leading
products put a single health status first and reuse it everywhere a service appears, keep
one time range that follows the user from page to page, and make every number a link to the
next, deeper view. Calm, dense, readable screens beat decorative ones: these tools are
read at 3 a.m. by a tired engineer. Sources: `out/research/observability-monitoring-research.md`
(researched December 2026). Never copy a product's name, logo, wording or exact look.

## What the first screen shows
- **Home is "what needs attention", not a welcome page.** Top to bottom:
  1. A one-line status strip: number of open incidents by severity, alerts firing, SLOs
     burning budget fast, and "You are on call until Fri 09:00" (or who is on call now).
  2. **Open incidents** (most severe first): severity, title, impacted service, age,
     assignee, with Acknowledge right in the row.
  3. **Firing alerts** grouped by service, with how long they have been firing.
  4. **Services that are not OK**, then a compact "everything else is healthy (142)" line.
  5. Recently viewed dashboards and services, and favourites, as plain lists.
- When nothing is wrong, say so plainly ("All 142 services are healthy. No open
  incidents.") with the time it was checked, and keep the shortcuts. Never fill the space
  with marketing.
- New organisation with no data: a short checklist (install the agent with an API key,
  connect a cloud account, add a notification channel, invite the team), each step ticking
  itself off when data arrives.

## The main flow, step by step
1. **Get alerted** (Slack, e-mail, phone) -> link opens the incident or alert directly.
2. **Acknowledge** (stops the escalation; it is not "resolve").
3. **See the impact**: the service page with its health, golden-signal charts and recent
   deploys, already set to the time window around the alert.
4. **Narrow down**: click a chart spike -> logs for that service and minute; open a log ->
   host, trace id, surrounding lines.
5. **Coordinate**: incident page with severity, commander, responders, timeline, notes.
6. **Resolve**, then write the postmortem from the timeline; the SLO page shows how much
   error budget the incident used.
Every step must keep the time range and filters (service, env) in the URL so a link pasted
in chat opens exactly the same view.

## Navigation and structure
- **Left sidebar, about 220-240px, collapsible to a 56px icon rail**, grouped by job:
  Home; Monitor (Fleet / Infrastructure, Services, Service map, Dashboards, Metrics);
  Logs (Search, Live tail); Alerting (Alert rules, Incidents, On-call, SLOs); Admin at the
  bottom (Teams, Users, Roles, Integrations, API keys), then the account and organisation
  switcher. An unread / open count on Incidents only.
- **Top bar, slim (48-56px)**: breadcrumb (Services / checkout-api), global search and a
  command palette on Ctrl/Cmd+K that finds services, hosts, dashboards and people, then
  on pages with time-based data the **time range picker and refresh** on the right.
- **Global time range**: relative (Last 15 minutes, 1 hour, 4 hours, 1 day, 7 days, 30
  days), absolute From / To with a calendar, typed shortcuts ("3h"), recently used, time
  zone (local or UTC), auto-refresh (off by default; 10s, 30s, 1m, 5m), "compare to
  previous period". It is carried between pages and stored in the URL.
- **Scope filters** sit just under the page title as chips: env, region, team, service,
  or any tag. Dashboards call them template variables.
- **Every entity is a link**: service names, hosts, teams, people, alert rules, incidents.
  Hovering a service name shows a small card (health, owner team, on-call person).
- **Mobile**: on-call people use phones for acknowledging, reading incidents and checking
  who is on call. Make Home, Incidents, Incident detail and On-call fully usable at 375px
  (sidebar becomes a drawer; tables become stacked rows); charts and editors may simply be
  readable, not editable.

## The key components
- **Health status**: four states only, Ok, Warning, Critical, No data, shown as a small dot
  or pill WITH a word, identical on every page (lists, maps, headers, hover cards). No data
  is grey and must never look like Ok.
- **Time-series chart**: thin lines, light gridlines, the y-axis unit always shown (ms,
  req/s, %), a shared crosshair across all charts on the page, a hover tooltip listing
  series sorted by value, drag to zoom into a range (which updates the global time range),
  deploy markers as thin vertical lines, threshold lines dashed. Legend below or beside,
  clickable to isolate a series. Each chart has a "..." menu: open in explorer, view logs
  for this period, full screen, copy link, add to dashboard.
- **Golden-signal row** on service pages: requests (rate), errors (rate and %), latency
  (p50 / p95 / p99), saturation; requests and errors left, latency right.
- **Stat tiles**: big number, unit, small sparkline, change versus the previous period,
  coloured only when a threshold is crossed.
- **Host map**: hexagon grid, one cell per host or container; "Fill by" a metric with a
  continuous scale and a visible legend; "Group by" tags into labelled clusters; hover for
  host name and value; click opens the host side panel. A table view with the same filters
  next to it (toggle Table / Map).
- **Entity tables**: sticky header, sortable, compact rows (36-40px), status column first,
  numbers right-aligned in tabular figures, inline sparklines, row click opens a side panel
  (keep the list in view), group-by rows with counts and a roll-up status.
- **Log list**: query bar on top (with autocomplete for fields), facets on the left (level,
  service, host, env with counts), a volume histogram stacked by level, then dense
  monospace rows: time, level, service, message. Click opens a right side panel with the
  full message, attributes (each with "filter by" / "exclude"), surrounding logs, and
  links to host, service and trace.
- **Incident row and page**: severity badge (SEV1-SEV3), state (Triggered, Acknowledged,
  Resolved), title, service, assignee, age. The page header holds state and severity
  selectors, commander, responders; the body has a timeline (alerts, state changes, notes,
  deploys, messages) newest at the top or bottom, consistently.
- **On-call timeline**: rows for each rotation layer, an overrides row, and a bold "final
  schedule" row on top that shows who is actually on call; a "now" line; a colour per
  person; gaps marked in red hatching. Header: "On call now: name, until time" and "Next".
- **Service map**: directed graph, users-facing services on the left, databases and
  queues on the right; node ring coloured by health; edge thickness by traffic, edge
  labels for error rate and latency on hover; click isolates a node with its upstream and
  downstream.
- **SLO card**: target (99.9% over 30 days), current value, error budget left (as % and as
  minutes), a burn-down chart of the budget across the window with the ideal line, burn
  rate over a short and a long window.
- **Alert rule editor**: one long page in numbered sections (what to watch, conditions and
  thresholds, no-data behaviour, notify whom, message) with a live chart on top showing the
  metric, the threshold lines and shaded areas where it would have fired.

## States and messages
- **Loading**: chart and table skeletons in place; the time range picker shows a small
  spinner while queries run; old data stays visible (dimmed) while new data loads, so the
  page never flashes empty on auto-refresh.
- **No data in range**: "No data for checkout-api in the last 15 minutes" with "Widen to 1
  hour" and "Check the agent" actions. Distinguish "nothing happened" (zero) from "we
  received nothing" (gap in the line, grey).
- **Query error**: inside the widget, not a toast: what failed and a Retry; other widgets
  keep working.
- **Partial or delayed data**: a small "data delayed 3 min" badge near the time picker.
- **Alert states**: OK, Pending (condition met, waiting out the "for" period), Alerting,
  No data, Error, Muted (with who and until when).
- **Incident states**: Triggered (red, needs someone), Acknowledged (amber, someone has
  it), Resolved (neutral). Acknowledge and Resolve are always one click from the list.
- **Permissions**: show read-only views with a short "Editors can change this" note instead
  of hiding the page.
- **Destructive actions** (delete dashboard, revoke an API key, deactivate a user, delete
  an alert rule): confirm, name the object, and for keys show "last used 2 hours ago".
- **Empty lists** each say what the thing is and give the first action ("No alert rules
  yet. Create one from a metric or start from a template for PostgreSQL, NGINX...").

## What the leaders get right / the common mistakes to avoid
Right:
- One health language and one time range everywhere; every view shareable by URL.
- Drill-down from any number to its source (chart -> logs -> host) without retyping filters.
- Side panels over lists, so context is never lost.
- Monospace for log lines, ids and queries; tabular numbers in tables.
- Keyboard: Ctrl/Cmd+K, "/" to focus search, Esc to close panels, j/k in lists.
Mistakes:
- Red and green as the only signal (colour-blind users; add the word and an icon shape).
- Rainbow palettes on charts, 3D or pie charts for time-based data, gauges everywhere.
- A dashboard of 30 equally loud widgets with no order of importance.
- Auto-refresh that resets scroll, closes open panels or jumps the time range.
- Treating "no data" as healthy.
- Times without a time zone; mixing local time and UTC on one page.
- Hiding Acknowledge behind a menu; confirming acknowledge with a dialog.

## Style: what this kind usually looks like, and where there is room to be different
- **Dark and light themes are both expected**; many engineers live in dark mode, and wall
  screens use it. Design both from the start, with chart colours checked on both.
- Neutral, low-saturation surfaces; colour is reserved for status and data. The brand colour
  appears only in the logo, the active navigation item, links and focus rings, never in a
  way that could be mistaken for a status.
- A categorical chart palette of 8-10 colours that are distinct from the status colours,
  plus one sequential scale for host maps and heatmaps.
- Dense by default (13-14px UI text, 36-40px rows) with a comfortable option.
- A readable UI sans with tabular figures, and a monospace for logs, queries and ids.
- Room to be different: a calmer, more editorial home page; clearer words ("Needs you now"
  rather than jargon); friendlier empty states and onboarding; a distinctive but quiet
  accent colour; good illustrations only in empty and onboarding states, never in the
  working views.
