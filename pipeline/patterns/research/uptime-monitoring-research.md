# Research notes: UPTIME MONITORING sites

Scope: consoles that check whether services are up and show their health and uptime history
to an engineering team (and often to the public through a status page).
Products studied: Better Stack (Uptime), Atlassian Statuspage, Checkly, UptimeRobot,
Datadog Synthetic Monitoring. As of December 2026.
Only public help centres, product pages, changelogs and blog posts were read. Nothing behind
a sign-in.

## Sources
- [SP-UPTIME] Atlassian Statuspage, "Display historical uptime of components":
  https://support.atlassian.com/statuspage/docs/display-historical-uptime-of-components
- [SP-COMP] Atlassian Statuspage, "What is a component?" / "Show service status with components":
  https://support.atlassian.com/statuspage/docs/what-is-a-component
  https://support.atlassian.com/statuspage/docs/show-service-status-with-components/
- [JSM-STATUS] Jira Service Management, "View the status page" (uptime formula):
  https://support.atlassian.com/jira-service-management-cloud/docs/view-the-status-page/
- [SP-COMMUNITY] Atlassian community, "How is my overall uptime calculated":
  https://community.atlassian.com/t5/Statuspage-questions/How-is-my-overall-uptime-on-uptime-calculated/qaq-p/1502890
- [BS-DOCS] Better Stack Uptime docs index: https://betterstack.com/docs/uptime/
- [BS-PRODUCT] Better Stack Uptime product page: https://betterstack.com/uptime
- [BS-STATUS] Better Stack status page product page: https://betterstack.com/status-page
- [BS-REPORT] Better Stack reporting: https://betterstack.com/docs/uptime/reporting/get-started
- [CK-REPORT] Checkly reporting dashboard: https://www.checklyhq.com/docs/platform/reporting/overview.md
- [CK-METRICS] Checkly metrics: https://www.checklyhq.com/docs/concepts/metrics.md
- [CK-DASH] Checkly dashboards: https://www.checklyhq.com/docs/communicate/dashboards/overview.md
- [CK-OVERVIEW] Checkly blog, "New check overview": https://www.checklyhq.com/blog/new-check-overview/
- [UR-GROUPS] UptimeRobot blog, monitor grouping:
  https://uptimerobot.com/blog/announcing-monitor-grouping-in-uptimerobot
- [UR-TV] UptimeRobot blog, TV mode: https://uptimerobot.com/blog/new-feature-the-tv-mode
- [UR-APP] UptimeRobot blog, redesigned mobile app: https://uptimerobot.com/blog/redesigned-mobile-app/
- [DD-SYN] Datadog, browser test results:
  https://docs.datadoghq.com/synthetics/browser_tests/test_results/
- [DD-ALERT] Datadog, how synthetic monitors trigger alerts:
  https://docs.datadoghq.com/synthetics/guide/how-synthetics-monitors-trigger-alerts/

## Findings

### The status vocabulary
- Statuspage's component states are a four-step severity scale: Operational (green),
  Degraded performance (yellow), Partial outage (orange), Major outage (red); colours can be
  customised (src: [SP-UPTIME]). Many tools and clones copy this scale; it is the most
  widely recognised public status language (inferred).
- When several incidents affect one component, the component shows the MOST severe state,
  and falls back when that incident closes (src: [SP-UPTIME]).
- Monitoring consoles add internal states the public scale lacks: Up / Down, Paused,
  Maintenance, and a "validating / pending" state before the first check (src: [UR-GROUPS]
  "other states like paused or degraded"; [BS-DOCS] topics on pausing monitors and
  confirmation and recovery periods). Exact names vary by product (inferred).
- Better Stack separates "confirmation period" (how long a failure must last before an
  incident is raised) and "recovery period" (how long it must be healthy before the incident
  closes) (src: [BS-DOCS] topic list). This avoids flapping alerts and is worth surfacing
  in the UI as "Confirming..." (inferred).

### The overview / home
- UptimeRobot groups monitors on the dashboard by default; each group has an indicator
  (green all up, orange some down, red all down) and counts of up, down and other monitors;
  groups collapse and the choice is remembered (src: [UR-GROUPS]).
- UptimeRobot's mobile list sorts monitors by status with down monitors at the top
  (src: [UR-APP]). Putting problems first is the shared convention (inferred from
  [UR-APP]; PagerDuty's incident list does the same, see incident-management-research.md).
- A "TV mode" shows up/down counts and latest events, refreshes every minute, and is meant
  for a wall display (src: [UR-TV]).
- Checkly's home dashboard lists every check; clicking one opens its overview
  (src: [CK-OVERVIEW]). Its reporting dashboard shows every check with average, p95 and p99
  response times, and defaults to "Last 24 hours" (src: [CK-REPORT]).

### Uptime history: the 90-day bar
- Statuspage's "uptime showcase" adds a 90-day uptime display per component to the status
  page and a full history on an /uptime page (src: [SP-UPTIME]). The familiar form is a row
  of 90 thin daily bars coloured by the worst state of the day, with the percentage beside
  or under it (src: [SP-UPTIME]; bar colouring per day is the widely copied convention,
  not fully specified in the doc).
- Uptime % = (total time - downtime) / total time x 100 (src: [JSM-STATUS]). Datadog's Global
  Uptime is the same idea: (total period - time in alert) / total period; pausing a test
  changes it, muting does not (src: [DD-ALERT]).
- Statuspage shows per-component percentages, no single overall number (src: [SP-COMMUNITY]).
- Two decimal places (99.95%) is the common display precision (inferred; convention).

### The detail page of one check / monitor
- Checkly's check overview: a "ribbon" of recent results and deployments at the top, then
  availability and response-time over a chosen range and per location, then a filterable
  results table (location, time range, result status) (src: [CK-OVERVIEW]).
- Response time is shown as average, p95 and p99 lines that can be toggled with pills; time
  ranges 1h, 3h, 24h, 7d, 30d (src: [CK-REPORT], [CK-DASH]).
- API check results break response time into phases: DNS, TCP, wait / TTFB, download
  (src: [CK-OVERVIEW]).
- Datadog's test page has tabs Activity (global uptime and alert timeline), Test runs
  (filterable table: status, date, duration, location...), Performance, Properties
  (src: [DD-SYN]).
- Better Stack reporting covers SLA per monitor plus incident counts and MTTA / MTTR
  (src: [BS-REPORT]).

### Status pages and the link to incidents
- Better Stack status page components update from their own monitors automatically
  (src: [BS-STATUS]). Statuspage components are set by incidents (src: [SP-COMP]).
- Every serious product links a monitor's failure to an incident with acknowledge /
  resolve (src: [BS-DOCS] incidents topics). The monitoring console should show "Open
  incident" on the affected service (inferred).

## Shared pattern (synthesis)
1. Problems first: a summary line ("2 services down, 1 degraded, 38 operational"), then a
   list sorted by status. (inferred from [UR-GROUPS], [UR-APP], [UR-TV])
2. One row per service: status dot + name + 90-day bar + uptime % + response time + last
   checked. (inferred from [SP-UPTIME], [CK-REPORT])
3. A four-level colour scale shared with the public status page. (src: [SP-UPTIME])
4. Detail page: current state header, time-range switcher, response-time chart with
   percentiles, uptime by location, a results table, linked incidents. (src: [CK-OVERVIEW],
   [DD-SYN])
5. Near-real-time refresh (about every 30-60s) without page reloads. (src: [UR-TV]; interval
   is a convention)

## Where they differ
- Grouping: UptimeRobot groups by user-made groups; Statuspage by component groups; Checkly
  by tags. For a small team, groups by product area or team are clearest (inferred).
- Density: Datadog and Checkly are dense, chart-heavy; UptimeRobot and Better Stack are calmer
  lists. A calm list with one chart on the detail page suits a small business (inferred).
