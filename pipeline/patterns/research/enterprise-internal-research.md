# Research notes: ENTERPRISE-INTERNAL (internal business systems and admin areas)

Scope: SAP Fiori, Salesforce Lightning, IBM Carbon, Atlassian (Confluence/Jira admin and
design system), Microsoft 365 admin centre (Fluent), Linear admin, Stripe Dashboard (no public Stripe
page was read in this pass; points about it are inferred from general product knowledge), plus Okta, Auth0 and
GitHub admin consoles as supporting examples. Researched December 2026 from public design
systems, help centres and admin documentation. No product was signed into. SAP's current
Fiori site returned "403 Forbidden" to our reader, so Fiori findings come from older
published versions of its guidelines (v1.38 to v1.154) found through search. Numbers
marked "convention" are common practice, not an official spec.

## Sources
- [FIORI-OP] SAP Fiori Design Guidelines, Object Page (versions v1.38-v1.154): https://www.sap.com/design-system/fiori-design-web/v1-154/page-types/floorplans/object-page/usage
- [FIORI-FOOTER] SAP Fiori, Object Page footer bar (Fiori elements): https://www.sap.com/design-system/fiori-design-web/v1-154/discover/frameworks/sap-fiori-elements/object-page/object-page-footer-bar-sap-fiori-elements
- [FIORI-HEADER] SAP Fiori, Object Page header (Fiori elements, v1.96): https://experience.sap.com/fiori-design-web/v1-96/object-page-header-sap-fiori-elements
- [CARBON-TABLE] IBM Carbon, Data table usage: https://carbondesignsystem.com/components/data-table/usage/
- [SLDS-LAYOUT] Salesforce Lightning Design System, Layout guidelines (archived Spring '20): https://spring-20.lightningdesignsystem.com/guidelines/layout
- [SF-TRAIL] Salesforce Trailhead, "Customize record page components and fields": https://trailhead.salesforce.com/content/learn/modules/lex_customization/lex_customization_page_layouts
- [ATL-EMPTY] Atlassian Design System, Empty state: https://atlassian.design/foundations/content/designing-messages/empty-state
- [CONF-NAV] Atlassian Support, new Confluence navigation: https://support.atlassian.com/confluence-cloud/docs/what-is-the-new-navigation-in-confluence
- [M365-USERS] Microsoft Learn, "Manage users with Microsoft 365 admin center" and "Add users": https://learn.microsoft.com/en-us/office365/admin/add-users/add-users
- [M365-SEARCH] Microsoft Learn, "Search in the Microsoft 365 admin center": https://learn.microsoft.com/microsoft-365/admin/manage/search-in-the-mac
- [LINEAR-ROLES] Linear Docs, "Members and roles": https://linear.app/docs/members-roles
- [OKTA-DASH] Okta Help, Administrator dashboard: https://help.okta.com/oie/en-us/content/topics/dashboard/dashboard.htm
- [AUTH0-NAV] Auth0 Docs, dashboard navigation: https://auth0.com/docs/get-started/auth0-overview/dashboard/use-dashboard-navigation
- [GH-AUDIT] GitHub Docs, Monitoring activity in your enterprise: https://docs.github.com/en/enterprise-server@3.19/admin/monitoring-activity-in-your-enterprise
- [TS-APERTURE] Tailscale, Aperture admin dashboard reference: https://tailscale.com/docs/aperture/reference/dashboard-admin.md

## Findings

### The two core page types: list and record
- Fiori's object page = a dynamic header (title, key facts, status, actions), an optional
  anchor bar or tabs for sections, the content sections, and a footer toolbar for
  edit/create (src: [FIORI-OP]).
- Anchor bar is the default; tabs or none are alternatives; single-section pages skip it
  (src: [FIORI-OP]).
- "One toolbar": in display mode actions live in the header; in edit or create mode they
  move to a footer toolbar (Save, Cancel / Discard draft) (src: [FIORI-OP], [FIORI-FOOTER]).
- Drafts: Edit creates a draft; the user can switch between saved version and draft;
  "Return to draft" appears when one exists (src: [FIORI-HEADER]).
- Header facets: key value with status, KPI, micro chart, progress (src: [FIORI-OP]).
- Salesforce record pages: a highlights panel with up to 7 key fields above the
  content (fewer on small screens), related lists below or in a Related tab with "View
  All" (src: [SF-TRAIL], [SLDS-LAYOUT]).
- Salesforce list layout: a simple page header and a body where users switch between
  predefined lists (list views) (src: [SLDS-LAYOUT]).
- Shared pattern: list page with saved views + filters -> record page with a summary
  header, sections, related lists, activity (inferred across sources).

### Data tables
- Carbon anatomy: title + description, toolbar (search, settings; up to 5 actions,
  rest in overflow), column headers with sort, rows, pagination (src: [CARBON-TABLE]).
- Row heights 24 / 32 / 40 (default) / 48 / 64px; header, toolbar, batch bar and
  pagination match the row height (src: [CARBON-TABLE]).
- Selecting rows replaces the toolbar with a batch action bar with a count and Cancel;
  single-row actions are disabled meanwhile (src: [CARBON-TABLE]).
- Sort has 3 states; arrow only on the sorted column, others on hover (src: [CARBON-TABLE]).
- Header checkbox is tri-state (src: [CARBON-TABLE]).
- Use skeletons, not spinners, for loads (src: [CARBON-TABLE]).
- M365 Active users: command bar (Add a user, filter/view, search, Export to CSV,
  More), infinite scroll list, selecting a user opens a details pane over the list
  (src: [M365-USERS]).

### Navigation and admin structure
- Left sidebar grouped into labelled sections with breadcrumbs (src: [AUTH0-NAV]).
- Admin home summarises usage and activity and flags problems or outstanding tasks (src:
  [OKTA-DASH]).
- Global search in the top banner on every admin page, including finding settings (src:
  [M365-SEARCH]).
- Admin-only sidebar groups are hidden for non-admins (src: [TS-APERTURE]).
- Confluence sidebar items are customisable per person (src: [CONF-NAV]).

### Roles, people and audit
- Role ladder: Owner > Admin > Team owner > Member > Guest; members page with filters for
  pending, suspended, left; row menu Change role / Suspend (src: [LINEAR-ROLES]).
- Suspended people keep their name on history (src: [LINEAR-ROLES]).
- Audit logs: a paginated table of events, who changed what (users, settings,
  policies), role-gated, under Security or Admin (src: [GH-AUDIT], [TS-APERTURE]).

### Messages
- Empty states: short title, one-two sentence reason and next step, a verb action, avoid
  "OK"; scale playfulness down for frequent messages (src: [ATL-EMPTY]).

### Where they differ and what fits a small business
- Fiori and Salesforce are very configurable and dense; their structure (list ->
  record, header facts, footer save) is the useful part, their chrome is not (inferred).
- Linear and Stripe show the same structure with modern calm styling, keyboard speed and
  fewer borders; better tone for a small business internal tool (inferred).
