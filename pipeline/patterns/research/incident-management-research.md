# Research notes: INCIDENT MANAGEMENT sites

Scope: tools that declare, run and close incidents (outages and other urgent problems):
list of incidents, the incident page with status, severity, roles, timeline and updates.
Products studied: PagerDuty, incident.io, FireHydrant, Rootly, Datadog Incident Management,
with Atlassian's incident handbook (Jira Service Management) for vocabulary. As of December 2026.
Public docs, changelogs, guides and handbooks only.

## Sources
- [PD-LIST] PagerDuty, "Navigate the Incidents page":
  https://docs.pagerduty.com/incident-management/incidents/navigate-incidents-page
- [PD-INC] PagerDuty, "Incidents": https://support.pagerduty.com/docs/incidents
- [PD-EDIT] PagerDuty, "Edit incidents": https://support.pagerduty.com/docs/edit-incidents
- [IIO-LIFE] incident.io docs, lifecycle: https://docs.incident.io/incidents/lifecycle
- [IIO-STATUS] incident.io guide, statuses: https://incident.io/guide/foundations/statuses
- [IIO-MULTI] incident.io changelog, multiple lifecycles:
  https://incident.io/changelog/multiple-lifecycles
- [IIO-SEV] incident.io docs, severities: https://docs.incident.io/incidents/severities
- [IIO-SEVBLOG] incident.io blog, designing severity levels:
  https://incident.io/blog/designing-your-incident-severity-levels
- [IIO-ROLES] incident.io guide, roles: https://incident.io/guide/foundations/roles
- [IIO-STARTUP] incident.io blog, startup guide:
  https://incident.io/blog/the-startup-guide-to-sensible-incident-management
- [FH-CC] FireHydrant, "The Command Center": https://docs.firehydrant.com/docs/the-command-center
- [FH-MILE] FireHydrant, milestones: https://docs.firehydrant.com/docs/incident-milestones
- [RT-TL] Rootly, incident timeline:
  https://docs.rootly.com/incidents/incident-timeline/incident-timeline.md
- [DD-INC] Datadog, incident details page:
  https://docs.datadoghq.com/service_management/incident_management/incident_details/
- [ATL-SEV] Atlassian, severity levels: https://www.atlassian.com/incident-management/kpis/severity-levels
- [ATL-RESP] Atlassian incident handbook, incident response:
  https://www.atlassian.com/incident-management/handbook/incident-response
- [GL-IM] GitLab handbook, incident management (a public example of a team using
  incident.io): https://handbook.gitlab.com/handbook/engineering/infrastructure/incident-management/

## Findings

### Lifecycle and status words
- incident.io's default flow: Declared -> Investigating -> Fixing -> Monitoring -> Closed,
  with a triage stage before (alert-created incidents start in triage) and an optional
  post-incident stage after (src: [IIO-LIFE]).
- Plain definitions: Investigating = something is wrong, not sure what; Fixing = we know
  what is wrong and are fixing it; Monitoring = we think it is fixed and are watching
  (src: [IIO-STATUS]).
- Teams can have different lifecycles (security uses other words) (src: [IIO-MULTI]).
- PagerDuty's alert-centred states: Triggered -> Acknowledged -> Resolved; resolved can be
  reopened; resolving stops notifications (src: [PD-INC]).
- FireHydrant uses milestones with timestamps: Started, Detected, Acknowledged, (Mitigated),
  Resolved, Retrospective started; they must be in time order, and default to the time the
  incident was opened (src: [FH-MILE], [FH-CC]).
- Each status change records a timestamp (e.g. "Fixed at" = first move to Monitoring),
  editable by responders, feeding MTTX metrics (src: [IIO-LIFE]).

### Severity and priority
- incident.io default severities: Minor, Major, Critical, with one-line descriptions; order
  applies everywhere (src: [IIO-SEV]).
- Many teams use SEV1-SEV4 or P1-P5; SEV1 is most severe (src: [ATL-SEV], [GL-IM]).
- PagerDuty separates priority (order of handling, P1...) from urgency (high / low, which
  decides how loudly people are paged); high urgency sorts first (src: [PD-LIST], [PD-EDIT]).
- Severity should be descriptive with written criteria next to it (src: [IIO-SEVBLOG]).

### Roles
- Every incident needs a lead (incident lead / commander) (src: [IIO-ROLES], [IIO-STARTUP]).
- Common extra roles: communications lead, responders, scribe (src: [GL-IM], [ATL-RESP]).
- Datadog shows the commander and responder avatars as a summary module (src: [DD-INC]).

### The incidents list
- PagerDuty columns: #, Status, Priority, Urgency, Type, Title, Created, Alerts, Service,
  Assigned to; scope buttons "Assigned to me / My teams / All"; status filter defaults to
  Triggered + Acknowledged (i.e. open); a time range; filter chips; jump to incident number;
  "New incident" button (src: [PD-LIST]).
- Bulk actions on selected rows: acknowledge, resolve, reassign, add responders, merge,
  snooze, set priority, add note (src: [PD-LIST]).
- Older PagerDuty page: count modules "Your open incidents" / "All open incidents", triggered
  counts red, acknowledged orange (src: [PD-LIST]).

### The incident page
- FireHydrant Command Center: header with name, opened by / when, who else is viewing;
  editable Priority, Severity, Milestone; Slack channel link; top-right primary button
  "Resolve" that becomes "Start retrospective"; a "Post update" action. Tabs: Summary,
  Timeline, Tasks, Status pages, Runbooks, Linked alerts, Change events. Right panel:
  description, links, related incidents, responders with roles, custom fields, impacted
  components, customer impact, tags (src: [FH-CC]).
- Datadog: global header with Status and Severity selectors and chat links; tabs Overview,
  Timeline, Notifications, Post-incident; Overview has a condensed timeline, latest
  notification, pending tasks, responders, and five recent timeline entries; customer
  impacts with start / end times (src: [DD-INC]).
- After resolution, both offer generating a postmortem / retrospective (src: [FH-CC],
  [DD-INC]).

### Timeline
- Entries come from people, systems and chat: status changes, role changes, captured
  messages, alerts, automations, notes. Each has actor, time, source (src: [RT-TL]).
- Filter system events vs human notes; star key entries (mitigation, rollback, customer
  update) (src: [RT-TL]).
- Ordered by when it happened, not when entered; timestamps editable (src: [RT-TL]).

## Shared pattern (synthesis)
1. List: open first, scope (mine / my team / all), status and severity filters, bulk
   actions. (src: [PD-LIST])
2. Incident page: header with title, status, severity, lead, duration; one primary next
   action; a timeline in the centre; a details side panel (roles, services, links,
   fields). (src: [FH-CC], [DD-INC])
3. A small fixed set of statuses in plain words, with timestamps for each change.
   (src: [IIO-LIFE], [FH-MILE])
4. Updates for stakeholders are written separately from internal notes. (src: [FH-CC]; (inferred)
   that this deserves its own composer)
5. Post-incident: review / postmortem and follow-up tasks after closing. (src: [IIO-LIFE], [FH-CC])

## Where they differ
- Chat-first (incident.io, Rootly, FireHydrant run much of the incident from Slack) vs
  web-first (PagerDuty, Datadog). A small-business site has no chat bot, so the web page
  must hold the whole flow: declare, update, assign, resolve (inferred).
- Alert-state words (Triggered / Acknowledged) vs incident-state words (Investigating /
  Fixing / Monitoring). For a page people read, the incident-state words are clearer;
  "Acknowledged" belongs to the paging part (inferred).
