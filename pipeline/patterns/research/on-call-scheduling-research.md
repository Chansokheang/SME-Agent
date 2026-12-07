# Research notes: ON-CALL SCHEDULING sites

Scope: tools that decide who is on call (the person paged when something breaks): rotations,
the schedule view, who is on call now, overrides, cover requests, swaps and handovers.
Products studied: PagerDuty, incident.io On-call, Grafana IRM (OnCall), Datadog On-Call,
with Opsgenie for context. As of December 2026.
Public docs, changelogs and blog posts only.

## Sources
- [PD-SCHED] PagerDuty, "Schedule basics":
  https://docs.pagerduty.com/incident-management/schedules/schedule-basics
- [PD-EDIT] PagerDuty, "Edit schedules": https://support.pagerduty.com/docs/edit-schedules
- [PD-MOBILE] PagerDuty, "Use mobile schedules": https://support.pagerduty.com/docs/use-mobile-schedules
- [PD-MYSHIFTS] PagerDuty, "My on-call shifts": https://support.pagerduty.com/docs/my-on-call-shifts
- [PD-LIST] PagerDuty, incidents page (On call now widgets):
  https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page
- [IIO-SCHED] incident.io docs, building schedules: https://docs.incident.io/on-call/building-schedules
- [IIO-OVR] incident.io docs, overrides: https://docs.incident.io/on-call/overrides
- [IIO-COVER] incident.io help, cover me, overrides and schedules:
  https://help.incident.io/en/articles/9564513-cover-me-overrides-and-schedules
- [IIO-COVERCL] incident.io changelog, flexible cover requests (July 2025):
  https://incident.io/changelog/flexible-cover-requests
- [IIO-BP] incident.io blog, on-call best practices 2026:
  https://incident.io/blog/on-call-best-practices-guide-2026
- [GF-SWAP] Grafana IRM, shift swaps and overrides:
  https://grafana.com/docs/grafana-cloud/alerting-and-irm/irm/manage/on-call-schedules/shift-swaps-overrides/
- [DD-OC] Datadog On-Call, schedules: https://docs.datadoghq.com/incident_response/on-call/schedules/
- [ATL-OG] Atlassian, evolution of IT operations (Opsgenie end of sale):
  https://www.atlassian.com/blog/announcements/evolution-of-it-operations
- [GL-OC] GitLab handbook, on-call coverage and scheduling:
  https://handbook.gitlab.com/handbook/engineering/devops/oncall/coverage-and-scheduling

## Findings

### Building blocks
- Schedules are made of layers / rotations; the final schedule is computed from them; in
  PagerDuty and Datadog the lower layer wins on overlap; overrides sit as the lowest layer
  before the final schedule (src: [PD-EDIT], [PD-SCHED], [DD-OC]).
- Rotation length: daily, weekly, monthly or custom; a handover (handoff) time when shifts
  change (src: [IIO-SCHED], [DD-OC]).
- Working-hours restrictions (e.g. Mon-Fri 09:00-17:00) and follow-the-sun with several
  rotas (UK day, US night) (src: [IIO-SCHED]).
- Restrictions can leave gaps with nobody on call; then pages escalate immediately or fail
  (src: [PD-SCHED]). A visible gap warning is therefore important (inferred; PagerDuty's doc
  does not describe one).
- Preview before saving; version history with restore (src: [IIO-SCHED]).
- Shadow rotations for new engineers (src: [IIO-SCHED], [IIO-BP]).

### Viewing the schedule
- PagerDuty's schedule list: time-period dropdown 1 day, 4 days, 1 week, 2 weeks, 30 days;
  back / forward arrows; a "Today" button; the person on call now marked with a "Now" pill;
  time zone defaults to the account's with a dropdown to change it (src: [PD-SCHED]).
- The layout is a horizontal timeline: one row per layer, a "Final schedule" row at the
  bottom (src: [PD-SCHED], [PD-EDIT]). Coloured bars per person is the common convention
  (inferred; not stated in docs).
- Clicking a shift shows its details and offers "Create override" pre-filled (src: [PD-SCHED],
  [PD-EDIT]).
- Mobile: a two-week calendar strip at the top and a scrolling list of shifts with their
  durations below (src: [PD-MOBILE]).
- incident.io: view up to 10 schedules at once, saved in the URL; calendar sync feed
  (src: [IIO-SCHED]). Datadog exports .webcal for the whole schedule and a personal link
  (src: [DD-OC]).
- "On call now" and "My on-call shifts" appear as widgets on the home / incidents page
  (src: [PD-LIST], [PD-MYSHIFTS]).

### Overrides, cover and swaps
- Overrides cover sickness, holidays, swaps; can be a whole or partial shift (src: [PD-EDIT],
  [IIO-OVR]).
- Cover requests: ask the schedule for cover for a time range with a reason; once someone
  accepts, the override is created and the request closes for others (src: [IIO-COVER],
  [IIO-COVERCL]).
- Swaps: a requester posts a time window; eligible teammates volunteer; on acceptance the
  requester is replaced by the taker for that window; both get confirmations; reminders for
  open requests (src: [GF-SWAP]).
- Precedence: overrides beat rotations; overlapping overrides resolved by priority
  (src: [GF-SWAP]).

### Handovers
- A Slack message at each handover naming who starts and who ends (src: [IIO-SCHED] feature
  list via search summary).
- A handover note at the end of every shift: open incidents with status and next steps,
  silenced alerts, upcoming risky deploys, links to runbooks / dashboards (src: [IIO-BP]).
- Weekly vs daily rotation: one handover but more fatigue vs seven handovers and less
  fatigue (src: [IIO-BP]).
- Fatigue measures: out-of-hours load per person, pages per shift (2-3 actionable per
  shift is a commonly cited benchmark), MTTA (src: [IIO-BP]; benchmarks are conventions).

### Market note
- Opsgenie ended new sales on 4 June 2025 and shuts down on 5 April 2027; on-call moves to
  Jira Service Management or Compass (src: [ATL-OG]). It is not a good current model.

## Shared pattern (synthesis)
1. "On call now" for each schedule, with the next person and the handover time, shown first.
2. A timeline (Gantt-like) of the week: rows = rotations / layers, a final row = who is
   actually on call, a "now" line, period switch and Today.
3. Overrides drawn on top and visibly different; click a shift to override or ask for
   cover.
4. Requests (cover, swaps) as a small inbox with Accept.
5. Handover notes and calendar sync.

## Where they differ
- PagerDuty exposes layers to everyone; incident.io and Grafana lean on simpler rotas and
  requests. For a small team, show the final schedule by default and layers only in edit
  mode (inferred).
