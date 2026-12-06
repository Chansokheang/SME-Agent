# Research notes: OBSERVABILITY / MONITORING sites (metrics, logs, alerts, incidents, on-call, SLOs)

Scope: logged-in B2B tools where engineering, SRE and platform teams watch the health of
services and hosts, chart metrics, search logs, get alerted, run incidents and track SLOs.
Studied as of December 2026: Datadog, Grafana Cloud (dashboards, Explore, Alerting, IRM /
OnCall), New Relic, PagerDuty, incident.io, plus the Google SRE Workbook as the shared
source of SLO and burn-rate conventions that all of these products follow.

## Sources
- [DD-SVC] Datadog docs, Service Page: https://docs.datadoghq.com/tracing/services/service_page/
- [DD-HOSTMAP] Datadog docs, Host and Container Maps: https://docs.datadoghq.com/infrastructure/hostmap/
- [DD-HOSTMAP-W] Datadog docs, Host Map widget: https://docs.datadoghq.com/dashboards/widgets/hostmap/
- [DD-HOSTMAP-BLOG] Datadog blog, Host Maps part 2 quick guide: https://datadoghq.com/blog/host-maps-part-2-quick-guide
- [DD-SLO] Datadog docs, Service Level Objectives: https://docs.datadoghq.com/service_management/service_level_objectives/
- [DD-INC] Datadog docs, Incident details page: https://docs.datadoghq.com/service_management/incident_management/incident_details/
- [DD-MAP] Datadog docs, Service Map: https://docs.datadoghq.com/tracing/services/services_map/
- [DD-MON] Datadog docs, Metric monitor: https://docs.datadoghq.com/monitors/types/metric/
- [DD-LOGS] Datadog docs, Log Explorer: https://docs.datadoghq.com/logs/explorer/
- [DD-ONCALL] Datadog docs, On-Call schedules: https://docs.datadoghq.com/service_management/on-call/schedules/
- [GF-DASH] Grafana docs, Use dashboards: https://grafana.com/docs/grafana/latest/dashboards/use-dashboards/
- [GF-BP] Grafana docs, Dashboard best practices: https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/best-practices/
- [GF-LOGS] Grafana docs, Logs in Explore: https://grafana.com/docs/grafana/latest/visualizations/explore/logs-integration/
- [GF-ALERT] Grafana docs, Alert rule state and health: https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rule-evaluation/state-and-health/
- [GF-SCHED] Grafana OnCall docs, web schedule: https://grafana.com/docs/oncall/next/on-call-schedules/web-schedule
- [GF-IRM] Grafana Cloud IRM docs, create schedules: https://grafana.com/docs/grafana-cloud/alerting-and-irm/irm/manage/on-call-schedules/create-schedules
- [GF-OVR] Grafana Cloud IRM docs, overrides: https://grafana.com/docs/grafana-cloud/alerting-and-irm/irm/manage/on-call-schedules/shift-swaps-overrides/add-overrides/
- [PD-INC] PagerDuty docs, Incidents overview: https://docs.pagerduty.com/incident-management/incidents/overview
- [PD-SCHED] PagerDuty support, Schedule basics / edit schedules: https://support.pagerduty.com/docs/schedules , https://support.pagerduty.com/docs/edit-schedules
- [PD-SEV] PagerDuty incident response guide, severity levels: https://response.pagerduty.com/before/severity_levels/
- [IIO-SEV] incident.io docs, severities: https://docs.incident.io/incidents/severities
- [NR-HEALTH] New Relic docs, entity health status: https://docs.newrelic.com/docs/alerts/create-alert/examples/view-entity-health-status-find-entities-without-alert-conditions/
- [SRE-WB] Google SRE Workbook, Alerting on SLOs: https://sre.google/workbook/alerting-on-slos/

Not readable or thin: the Datadog Log Explorer overview page describes the explorer only at
a high level (no layout details), and the Grafana OnCall "latest" schedule page has no UI
detail; the log-search layout below therefore leans on Grafana Explore plus inference.

## Findings

### What a "service" page leads with
- Datadog's Service Page order: overall health (Critical / Warning / Ok, combined from
  monitors, incidents and anomaly insights), the monitors attached to the service, anomaly
  insights, summary cards (SLOs, incidents, faulty deployments, new errors), then four
  out-of-the-box graphs: Requests and Errors, Errors, Latency (percentiles), and time spent
  in downstream services. Then a resources / endpoints table, a dependency map, and tabs
  (Deployments, Errors, Infrastructure, Traces, Logs, Profiling, Costs...). Tabs appear only
  when their data exists. (src: [DD-SVC])
- Each graph has a small dropdown to switch its view (by version, per second, percentage,
  compare to history). (src: [DD-SVC])
- The same health status appears everywhere the service does: catalog, map, and inline
  "service pills". (src: [DD-SVC]) One status, reused, is the core pattern. (inferred)
- Deployments list: versions active in the time range, first / last seen, request rate,
  error rate. (src: [DD-SVC])

### Health colours
- New Relic: green = reporting, no open alerts; yellow = warning threshold breached (or
  signals missing); red = critical; grey = unknown / no alert conditions. Hover shows a
  summary of open alerts. (src: [NR-HEALTH])
- Datadog: Critical / Warning / Ok; red or yellow borders on service map nodes. (src:
  [DD-SVC], [DD-MAP])
- Grafana guidance: keep colours consistent across dashboards, "good is blue, bad is red",
  and enforce this with thresholds. (src: [GF-BP])
- Shared convention: four states, Ok / Warning / Critical / No data, with grey for no data
  so that silence never looks healthy. (inferred from NR, DD, Grafana NoData state)

### Fleet and host map
- Datadog host map: hexagons, one per host (or pod / container); "Fill by" colours each
  hexagon by a metric (default CPU, green low to orange high); "Size by" sizes them;
  "Group by" arranges them into clusters by tag, stackable (zone, then instance type);
  a filter bar with AND / OR / NOT and wildcards; saved queries in the top left; tooltip on
  hover. (src: [DD-HOSTMAP], [DD-HOSTMAP-BLOG])
- Hierarchical mode: a child layer (containers inside hosts) with its own fill. (src:
  [DD-HOSTMAP-W])
- The table / list view and the map share the same filter and grouping (inferred: Datadog
  offers a list alongside the map; the docs page doesn't detail it).

### Dashboards and the time range
- Grafana dashboard header: folder breadcrumb, title, favourite star, variables and filters,
  dashboard links, then on the right: time picker, zoom out, refresh, auto-refresh
  interval, share, edit, export. (src: [GF-DASH])
- Time picker: a filterable list of relative ranges (last 30 minutes, last 7 days,
  yesterday, this week so far), typing "13h" works, an absolute From / To with calendars
  and accepting "now-24h", recently used ranges, time zone setting. (src: [GF-DASH])
- Zoom in by dragging across a chart; zoom out by an icon, double-click or a shortcut.
  (src: [GF-DASH])
- Auto-refresh is OFF by default; an "Auto" choice picks an interval from the range and
  screen width. (src: [GF-DASH])
- The time range lives in the URL (from / to, time zone), so any view can be shared exactly.
  (src: [GF-DASH])
- Panels are grouped in collapsible rows or tabs; each panel can go full screen, be shared
  by link, duplicated. Kiosk mode hides all navigation for wall screens. (src: [GF-DASH])
- Keyboard: Ctrl/Cmd+K command palette, "?" lists shortcuts, Esc leaves full screen or edit.
  (src: [GF-DASH])
- Methods for what to chart: RED (rate, errors, duration) for services, USE (utilisation,
  saturation, errors) for resources, the four golden signals (latency, traffic, errors,
  saturation). Requests and errors on the left, latency on the right; one row per service
  in data-flow order; hierarchical dashboards with drill-down; use template variables
  instead of copying a dashboard per node. (src: [GF-BP])

### Logs
- Log volume histogram split by level; levels have conventional colours: critical purple,
  error red, warning yellow, info blue (or green in some tools), debug grey, trace light
  blue, unknown grey. (src: [GF-LOGS])
- Details open inline under the line or in a side panel; each field can be added to or
  removed from the query in one click. (src: [GF-LOGS])
- Context: show the lines around one log, like grep -C. (src: [GF-LOGS])
- Options: wrap lines (with JSON prettify), timestamps on / ms / ns, newest or oldest first,
  deduplication levels. (src: [GF-LOGS])
- Live tail: new lines appear with a highlight; Pause (also pauses when the user scrolls),
  Resume, Stop, Clear. (src: [GF-LOGS])
- Datadog: logs reachable from saved views, monitor notifications and dashboard widgets;
  grouping into patterns and transactions. (src: [DD-LOGS])
- Facet panel on the left, query bar on top, histogram, then the list: shared layout across
  Datadog, Grafana, New Relic, Elastic (inferred from product familiarity; not stated on the
  pages read).

### Alerts
- Rule states in Grafana: Normal, Pending (waiting out the "for" period), Alerting, NoData,
  Error; no-data and error handling can be set to map to Normal or Alerting. (src: [GF-ALERT])
- Datadog metric monitor editor order: 1 choose detection method (threshold, change,
  anomaly, outlier, forecast), 2 define the metric (scope, group by, aggregation, evaluation
  window), 3 alert conditions (above / below ...), with alert, warning and recovery
  thresholds, 4 advanced (full window, no data, auto-resolve), 5 notify and message.
  (src: [DD-MON]) The editor shows the metric graph with the threshold lines drawn on it
  (inferred: widely seen, not described on the page read).

### Incidents and on-call
- PagerDuty incident states: Triggered -> Acknowledged (stops escalation; reverts to
  Triggered after a timeout) -> Resolved (can be reopened). Acknowledge is not resolve.
  Priority (P1, Sev-1) orders the work; urgency decides how loudly people are notified.
  (src: [PD-INC])
- Datadog incident page: header with Status and Severity selectors; tabs Overview,
  Timeline, Notifications, Post-incident; overview fields grouped as What happened / Why /
  Attributes (root cause, services, teams, detection method, summary); impacts with start
  and end; summary modules: condensed timeline, latest notification, pending tasks,
  responders (commander plus avatars), last five timeline entries. After resolution: create
  a postmortem from a template. (src: [DD-INC])
- Severity levels: SEV1 (critical, all hands, page immediately, status update fast) down to
  SEV3/4; tools ship with about three defaults so reporting stays comparable. (src:
  [IIO-SEV], [PD-SEV])
- Schedules: rotations in layers; higher layers override lower ones; overrides shown as
  their own layer just above the "final schedule", which is the computed truth of who is on
  call. Overrides can carry priority badges; the calendar can be filtered by layer or
  person. Schedules default to UTC but show in any time zone, with daylight saving handled.
  Gaps ("no one on call") are flagged. (src: [GF-SCHED], [GF-IRM], [GF-OVR], [PD-SCHED])
- Precedence wording differs between tools (PagerDuty: later layer wins; Datadog: lower
  layer wins). Pick one and show it visually. (src: [PD-SCHED], [DD-ONCALL])

### Service map
- Nodes are services; edges are calls. Customer-facing services on the left, likely root
  causes (databases, queues) on the right. Node borders red / yellow by health. Hover
  highlights a node and animates traffic direction; click isolates it to show upstream and
  downstream only, then step through. Filter by env, facets, name, incident status.
  Inferred dependencies (databases, queues) styled differently. (src: [DD-MAP], [DD-SVC])

### SLOs
- SLO list: status (Breached, Warning, OK, No data), error budget left, sortable; facets for
  window (7d / 30d / 90d), type, team, service; group summary by any tag; burn-rate icon
  next to the name (red above 6, yellow 1-6) over a rolling 2-hour window. (src: [DD-SLO])
- Remaining budget = 100 x (current - target) / (100 - target), shown as a percentage.
  (src: [DD-SLO])
- Correction windows (planned maintenance, deploys) excluded from the budget, one-time or
  recurring. (src: [DD-SLO])
- Burn-rate alerting convention for a 99.9% SLO: page at burn 14.4 over 1 h (short window
  5 min, 2% budget used) and at 6 over 6 h (30 min, 5%); ticket at 1 over 3 days (6 h, 10%).
  (src: [SRE-WB]) These are recommendations, not a standard; most tools pre-fill them.

## Where the products differ
- Datadog packs a lot into each page (cards, tabs, side panels); Grafana is a blank canvas
  of panels the team builds; New Relic and incident.io are calmer with fewer colours. For a
  new product, Datadog's information order with a calmer, Grafana-like density is the
  better default. (inferred)
- Datadog opens details in side panels over lists; Grafana Explore expands inline. Side
  panels keep the list and the time range in view and are the more copied choice. (inferred)
- Numbers above that are product defaults or conventions, not specs: 7/30/90-day SLO
  windows, burn-rate 14.4 / 6 / 1, four health states, log level colours.
