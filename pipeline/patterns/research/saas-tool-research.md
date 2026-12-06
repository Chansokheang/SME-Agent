# Research notes: SAAS-TOOL (a signed-in product a company pays for per seat)

Scope: Linear, Notion, Vercel, Slack, Stripe Dashboard, Figma (plus WorkOS guidance on
B2B onboarding). Researched December 2026 from public help centres, changelogs and
reputable onboarding teardowns. No product was signed into. Numbers marked "convention"
are common practice, not an official spec.

## Sources
- [LINEAR-MODEL] Linear Docs, "Conceptual model": https://linear.app/docs/conceptual-model
- [LINEAR-ROLES] Linear Docs, "Members and roles": https://linear.app/docs/members-roles
- [LINEAR-BILLING] Linear Docs, "Billing and plans": https://linear.app/docs/billing-and-plans
- [NOTION-SIDEBAR] Notion Help, "Navigate with the sidebar": https://www.notion.com/help/navigate-with-the-sidebar
- [NOTION-SHARE] Notion Help, "Sharing & permissions": https://www.notion.com/help/sharing-and-permissions
- [VERCEL-NAV] Vercel changelog, "New dashboard navigation available" and the rollout note: https://vercel.com/changelog/new-dashboard-navigation-available , https://vercel.com/changelog/dashboard-navigation-redesign-rollout
- [VERCEL-TEAM] Vercel guide, "How do I select a team on Vercel": https://vercel.com/guides/how-do-i-select-a-team-on-vercel
- [VERCEL-COMMUNITY] Vercel Community post on settings moving to a modal (Mar 2026): https://community.vercel.com/t/vercel-dashboard-vertical-navigation-sidebar-missing-in-project-view/35340
- [WORKOS-ONB] WorkOS blog, "B2B SaaS onboarding: organizations and users": https://workos.com/blog/b2b-saas-onboarding-organizations-users
- [USERPILOT-SLACK] Userpilot, Slack onboarding teardown: https://userpilot.com/blog/slack-onboarding/
- [APPCUES-PM] Appcues, "How 5 top project management tools onboard users": https://appcues.com/blog/project-management-tools-user-onboarding
- [APPCUES-INVITED] Appcues, "Onboarding strategies for invited users": https://appcues.com/blog/user-onboarding-strategies-invited-users
- Stripe Dashboard and Figma: no public page was read in this pass; points about them
  are (inferred) from general product knowledge.

## Findings

### Account, organisation and switching
- The workspace is the top container with its own URL (product.app/name); people can
  belong to several and switch with a dropdown at the top left (src: [LINEAR-MODEL]).
- Vercel's team switcher sits top-left; the upgraded switcher lets you jump to projects
  across teams and favourite them (src: [VERCEL-TEAM]).
- Notion puts the workspace switcher with switch, create, add account, log out and
  settings in one menu (src: [NOTION-SIDEBAR]).
- Convention: top-left = "where am I" (organisation, then project); top-right or
  bottom-left = "who am I" (account menu) (inferred).

### Navigation
- Vercel replaced horizontal tabs with a resizable, hideable left sidebar; the same links
  at team and project level; common workflows ordered first; a floating bottom bar on
  phones (src: [VERCEL-NAV]).
- Vercel then moved project settings into a modal (reported Mar 2026), showing
  settings placement is still being tried (src: [VERCEL-COMMUNITY]).
- Linear and Notion: left sidebar, Ctrl/Cmd+K command menu, inbox near the top (src:
  [NOTION-SIDEBAR]; Linear: inferred).
- Linear exposes admin facts in the command menu ("View workspace admins") (src: [LINEAR-ROLES]).

### Sign up and onboarding
- Ask for one thing at sign-up (email), collect the rest progressively (src: [USERPILOT-SLACK]).
- Slack's create flow is three steps: workspace name, your name and photo, invite
  teammates; the workspace is pre-filled, not empty (src: [USERPILOT-SLACK]).
- Inviting is a big drop-off point because people worry how invitees will be treated;
  give the first user something useful to do alone before teammates arrive
  (src: [APPCUES-PM], [APPCUES-INVITED]).
- Admins and invited members need different first runs; invite emails should name the
  team and inviter (src: [APPCUES-INVITED]).
- Company email domains route people into their existing organisation (domain capture)
  instead of creating duplicates; SSO users are created on first sign-in (JIT); directory
  sync keeps membership current (src: [WORKOS-ONB]).

### Roles and members
- Roles: Owner (billing, security, audit log, exports), Admin, Team owner, Member,
  Guest (only invited teams) (src: [LINEAR-ROLES]).
- Members page lists active and suspended members, filters for pending invites,
  suspended, left; actions in a row "..." menu: Change role, Suspend (src: [LINEAR-ROLES]).
- Suspended users lose access at once, leave the next bill, but their name stays on
  their past work (src: [LINEAR-ROLES]).
- Email from outside the company domain becomes a guest; inside becomes a member
  (src: [NOTION-SHARE]).

### Billing
- Billing lives in Settings > Administration > Billing: plan, payment method, billing
  email, invoice history; failed charges flagged there (src: [LINEAR-BILLING]).
- Seats = active (unsuspended) users; monthly adds bill next month; yearly adds are
  prorated and trued-up monthly; downgrades take effect at period end; cancelling deletes
  nothing (src: [LINEAR-BILLING]).
- The plan comparison lives on the pricing page; in-app plan pages are a compact version
  (src: [LINEAR-BILLING]; in-app compare: inferred).

### Where products differ, and the better choice for a small business product
- Settings as a separate full page (Linear, Stripe) vs a large dialog (Notion, newer
  Vercel). A full page with its own URL is better for admins who share links and come back
  (inferred).
- Onboarding checklist vs pre-filled sample content. Pre-filled content plus at most a
  3-item checklist works best (inferred from [USERPILOT-SLACK], [APPCUES-PM]).
