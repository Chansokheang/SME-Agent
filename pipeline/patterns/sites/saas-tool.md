# Site guide: SAAS-TOOL (a signed-in product companies use every day and pay for per seat)

Studied: Linear, Notion, Vercel, Slack, Stripe Dashboard, Figma

People come to a SaaS tool to get work done inside it, many times a day. Everything
outside the work (sign-in, setting up the workspace, inviting the team, plans and
billing) should be short, predictable and out of the way. The leading products share one
shape: a quick sign-in with work email or Google/Microsoft, a three-step setup, an app
shell with the workspace switcher top-left and a left sidebar, a command menu on
Ctrl/Cmd+K, and settings split into "My account" and "Workspace" (admins only). Sources:
`out/research/saas-tool-research.md` (researched Dec 2026).

## What the first screen shows
- **Signed out (the product's own address)**: the sign-in card, not a marketing page;
  marketing lives on a separate site. A centred card (360-400px) with the logo, a
  heading ("Sign in" / "Log in to <product>"), "Continue with Google", "Continue with
  Microsoft", a divider, a work-email field and "Continue with email" (sends a one-time
  link or code), a quiet "Sign in with SSO" link, and "No account? Sign up".
- **Signed in**: the app shell opened on the last place the person was, or Home on first
  run. Never a splash, tour video or modal on top of the work.
- **First run after creating a workspace**: the workspace is not empty: 2-4 example
  items or starter pages, a small "Get started" list of 3 items (Invite your team,
  Create your first X, Connect Y) that can be dismissed, and the primary "New" button
  obvious.

## The main flow, step by step
1. **Sign up**: one field (work email) or Google/Microsoft. Email -> "Check your inbox"
   screen with the address shown, a 6-digit code field as well as the link, "Resend" after
   30 seconds, "Use a different email".
2. **Join or create**: if the email domain matches an existing workspace, offer "Join
   Acme (12 members)" first and "Create a new workspace" second. Invites go straight in.
3. **Create workspace, three short steps** with a step indicator ("Step 1 of 3"):
   (1) workspace name and URL (filled from the name, editable, checked live);
   (2) about you: your name, photo optional, your role or team (one choice, skippable);
   (3) invite teammates: 3 email rows, "Copy invite link", and "Skip for now" equally
   visible. Then land in the workspace.
4. **Daily work**: sidebar -> pick an area -> list -> open an item; Ctrl/Cmd+K for
   everything else.
5. **Invite later**: "Invite members" in the sidebar footer and in Settings > Members;
   a dialog with emails, a role choice (Member by default), and the seat cost line
   ("Adds 2 seats: $16/month").
6. **Upgrade**: when a limit is near, an inline note leads to Plans; plan change
   shows exactly what changes and when it is charged, then a confirmation.

## Navigation and structure
- **Sidebar (240-280px, resizable, collapsible to a 56px icon rail or hidden)**: top:
  workspace switcher (icon, name, chevron), then Search and Inbox/notifications; middle:
  the product's main areas, then the user's favourites and teams or spaces; bottom:
  Invite members, Help, and (where the product puts it) the account menu.
- **Workspace switcher menu**: current workspace with its plan and member count,
  "Settings", "Invite members", list of other workspaces, "Create or join workspace",
  "Log out".
- **Top bar (44-52px)**: breadcrumb or page title on the left; page actions on the right
  (Share, filters, the primary action). Account avatar top-right when not in the sidebar.
- **Command menu (Ctrl/Cmd+K)**: a centred dialog 560-680px: search box, then recent
  items, then actions ("Create...", "Go to settings", "Invite members", "Switch theme"),
  keyboard shortcuts shown on the right of each row.
- **Settings**: its own area with a left list in two groups: **Account** (My account,
  Preferences, Notifications, Connections) and **Workspace** (General, Members, Groups,
  Teams, Security, Billing, Plans, Integrations, Audit log). Workspace items are shown to
  admins only; members see "Ask an admin" where relevant. A full page with its own URL is
  better than a dialog for admin work. "Back to app" at the top of the list.
- **Pages that exist**: Sign in, Sign up, SSO sign in, Check your email, Accept invite,
  Create workspace, Home, the product's work screens, Inbox, Settings pages, Plans,
  No access, 404, and error.
- **Phones**: the sidebar becomes a drawer; a bottom bar with 4-5 items (Home, Search,
  Inbox, New, Menu); settings as a list that drills down one level at a time.

## The key components
- **Auth card**: provider buttons full width (44px high), email field with a label above
  it, one primary button, small legal line ("By continuing you agree to the Terms and
  Privacy Policy"), links underneath. No password field by default (email link or code);
  password as an option only if the product needs it.
- **Invite acceptance**: inviter avatar and name, "Kim invited you to join Acme",
  workspace icon, member count, "Accept and join" (signs in or signs up on the way),
  and for guests "You'll only see pages shared with you".
- **Settings page**: a 640-800px column, page title, then sections: a section title,
  one line of help text, the fields. Small changes save on change with a "Saved" tick;
  forms with several fields get a Save button that only enables when something changed
  (or a sticky "Unsaved changes - Discard / Save" bar). Dangerous actions in a separate
  "Danger zone" box at the end.
- **Members table**: search, filter (Role, Status: Active, Invited, Suspended, Guests),
  "Invite members" primary button; rows: avatar, name, email, role dropdown, teams,
  last active, "..." (Change role, Resend invite, Suspend, Remove). A count in the title
  ("Members 24").
- **Plan and billing**: current plan card (name, price per seat, seats used of seats paid,
  renewal date, "Change plan"), payment method row, billing email, invoices table (date,
  amount, status, PDF), tax ID. Plans page: 3-4 columns, monthly/yearly toggle with the
  saving shown, the current plan marked "Current plan", one recommended plan highlighted,
  a feature comparison table below.
- **Toasts** for completed actions only ("Invite sent", "Role changed - Undo"), bottom
  left or bottom centre, 4-6 seconds; errors stay where they happened.

## States and messages
- **Email link sent**: "Check your email. We sent a sign-in link to kim@acme.com." Link
  expired: "This link has expired. Send a new one." with a button.
- **Wrong place**: signed in to the wrong account: "You're signed in as kim@gmail.com.
  This invite was sent to kim@acme.com." + "Switch account".
- **SSO required**: "Acme uses single sign-on. Continue with Okta." Error from the
  provider: show it plainly and how to contact the admin.
- **No access**: "You don't have access to this" + "Request access" + "Switch account".
- **Seat or plan limit**: inline, where it matters, saying what happens and who can fix
  it: "You've used 10 of 10 seats. Ask an admin to add seats." Admins see "Add seats".
- **Payment failed**: a slim banner for admins only, "Your last payment failed. Update
  your card to keep Business features." Members never see billing warnings.
- **Trial**: a small "12 days left in trial" pill near the workspace name, not a banner.
- **Empty lists**: a title, one line, one action (e.g. "No invites pending").
- **Loading**: skeletons in the shape of the content; never a full-screen spinner after
  the first load. Offline: a small banner, work continues where possible.
- **Destructive actions**: a confirm dialog naming the thing and the effect: "Remove Kim
  from Acme? They lose access now and stop counting as a seat." Deleting a workspace
  asks to type its name.

## What the leaders get right
- Sign-in is one screen; no passwords to remember; SSO is a link, not a wall.
- Setup takes under a minute and inviting can be skipped.
- The workspace is never empty on first run.
- One shell everywhere; the switcher, search, inbox and "New" are always in the same place.
- Keyboard first: Ctrl/Cmd+K finds everything, including settings.
- Admin-only things are hidden from members, and billing never leaks into daily work.
- Every seat and money change says the cost before it happens.

## Common mistakes to avoid
- A product tour of 8 tooltips on first load; a modal over the first screen.
- Long sign-up forms (company size, phone, job title) before showing the product.
- Settings as one endless page, or split across many unrelated menus.
- Plan limits that appear as a blocking pop-up in the middle of work.
- Members' role changes without confirmation of cost or effect.
- Marketing navigation (Pricing, Blog) inside the signed-in app.
- Upgrade prompts everywhere for people who cannot pay.

## Style: what this kind usually looks like, and where there is room to be different
- Calm and dense: neutral greys, a white or very dark content area, a tinted sidebar,
  hairline borders, very few shadows. Dark mode designed, not inverted.
- One brand accent for primary buttons, focus, selection and active nav; status colours
  (green, amber, red) kept for status only.
- UI text 13-14px, a modern sans with tabular figures; 32-36px buttons and inputs on
  desktop, 44px touch targets on phones; radii 6-8px.
- Icons: one consistent line set at 16px; the product logo only in the switcher and on
  auth screens.
- Room to be different: the accent, the sign-in screen (a calm illustration or pattern
  on one side is fine), empty-state voice, the sidebar tint, the icon style. Keep the
  shell positions, Ctrl/Cmd+K, the settings split and the plain money wording.
