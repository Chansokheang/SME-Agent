# Site guide: PERSONAL TOOL (a private app for one owner, often run on their own computer)

Studied: Actual Budget, Firefly III, Paperless-ngx, Immich, Mealie, Open WebUI

A personal tool is a website with exactly one real user: the owner. It keeps their own
records (money, documents, photos, recipes, bills) and does one job for them quickly. The
best self-hosted and local-first tools share a shape: a one-time setup on first start,
a plain password sign-in with no sign-up, a home screen that is the owner's own numbers
and the most frequent action, background processing (OCR, AI reading) that always lands
in a review step, and a Settings page where the owner chooses the AI model, keeps keys,
and exports or backs up their data. There is no marketing anywhere: the tool is the
site. Anything others may see is a separate, read-only share link. Research notes:
`out/research/personal-tool-research.md`.

## What the first screen shows
- **Very first start** (no owner yet): a single centred card: the tool's name, one line
  on what it does, "Set your password" (password + confirm, show/hide toggle, strength
  hint), and a "Start" button. Optionally a second step for 2-3 defaults (language,
  currency, the AI model) with "Skip for now". Nothing else, and this page never appears
  again once the owner exists.
- **Signed out**: the same centred card with just the password field and "Sign in".
  No "Create account", no social buttons. "Forgot password" explains the local reset
  (for example, a command or file on the computer) in one sentence.
- **Home (signed in)**: a greeting is optional; what matters is (1) the owner's key
  figure or status in one or two numbers, (2) the main action as the primary button,
  (3) anything waiting for the owner ("2 items need checking"), (4) the latest few
  records with "See all". On the first day it is an empty state that teaches the first
  action.

## The main flow, step by step
1. **Capture**: one primary action (upload, photo, quick entry), reachable from every
   page. Desktop allows drag-and-drop anywhere in the app; phones offer camera and
   gallery.
2. **Process in the background**: the item appears at once with a "Reading..." state;
   the owner can keep working. A small activity indicator (top bar or sidebar) counts
   items in progress and finished ones.
3. **Review**: the source (photo, file) beside what the machine extracted, every field
   editable, unsure fields marked, one "Confirm" button. Nothing is final until
   confirmed.
4. **Use**: the confirmed record updates the totals and lists; the owner gets the
   natural next step (share, mark done, add another).
5. **Look back**: History lists everything newest first with search and simple filters;
   each record has a detail page with edit and delete (with undo).

## Navigation and structure
- Pages: First start / Sign in, Home, the capture flow, the review page, record lists
  (History, and one list per main kind of thing), detail pages, Settings, and public
  read-only share pages if the tool shares anything.
- Desktop: a narrow left sidebar (about 220-240px, collapsible) or a slim top bar with
  4-6 items, the primary action button always visible, and the owner menu (Settings,
  Sign out) at the bottom or top right. Phones: a bottom tab bar with 3-5 items and a
  central or floating add button.
- Capture and review are focused screens: back arrow, step label, main button at the
  bottom; no main navigation to wander off into.
- Settings is one page with sections (or a short left list on desktop): **AI model**,
  **Defaults**, **Sharing**, **Data (export, backup, import)**, **Security (password,
  sign out everywhere)**, **About (version, where data is stored)**.

## The key components
- **Owner setup / sign-in card**: about 360-400px wide, centred, one field per line,
  labels above fields, the button full width.
- **Key figure tiles**: one to three large numbers with a short label and a sublabel
  ("from 4 friends"), tap to drill in. Not a wall of charts.
- **Activity / queue indicator**: a small count or spinner with a popover listing items
  being processed, failed ones with Retry.
- **Review split view**: source on the left (zoom, pan), extracted fields on the right
  (editable table or form), a sum or sanity check, Confirm at the bottom right (sticky on
  phones, where the source becomes a collapsible panel above the fields).
- **Record list**: compact rows (date, title, amount or status), search box, 1-3 filter
  chips, newest first, grouped by month when long.
- **AI model setting**: a choice between "On this computer" (local model: server address
  with a sensible default, model picked from a list the tool fetches) and "Online
  service" (provider, model, API key field masked with show/hide). A **Test** button
  that reads a sample and reports "Working: read in 6 seconds" or a plain error. Notes
  on cost and privacy in one line each ("Photos stay on this computer" / "Photos are
  sent to the provider").
- **Data card**: "Export all (CSV / JSON)", "Download a backup", "Restore from a backup",
  and where the data lives on disk, with the last backup date.

## States and messages
- **First run, no owner**: only the setup card; every other address redirects to it.
- **Wrong password**: "That password isn't right." under the field; after several tries,
  a short wait with a countdown. Never reveal more.
- **Empty lists**: one sentence and the action that fills them ("No meals yet. Add a
  receipt").
- **Processing**: per-item status (Waiting, Reading, Needs checking, Done, Failed).
- **AI not set up / not reachable**: a banner on the capture page: "The reading model
  isn't reachable. Check Settings, or enter by hand." The manual path always works.
- **AI slow (local model)**: honest timing ("can take up to a minute on this computer")
  and a Cancel.
- **AI couldn't read**: say so, keep the upload, offer retry with another model or manual
  entry. Never fill in guesses as if they were read.
- **Saved / deleted**: a quiet toast; delete offers Undo for about 5 seconds.
- **Offline or server stopped**: a clear banner, unsaved input kept.
- **Share link page**: read-only, no navigation, "This link was turned off" when revoked.

## What the leaders get right / the common mistakes to avoid
Get right:
- Owner setup once, then a simple password; no accounts to manage.
- The machine proposes, the owner confirms: review before anything counts.
- Background work never blocks the owner.
- The owner can always get all their data out.
Avoid:
- Leaving first-start setup open so anyone who opens the address first becomes the owner
  (guard it; on a local machine, first start only from that machine).
- Server jargon in the interface (ports, environment flags, "endpoint"): use plain words
  and a Test button.
- Marketing pages, pricing, testimonials or sign-up forms in a one-person tool.
- Dense admin dashboards full of charts for a tool with one main job.
- Keys shown in full, or saved without saying where they are kept.
- No backup or export; data trapped in the tool.

## Style: what this kind usually looks like, and where there is room to be different
- Usually: calm and utilitarian; neutral surfaces, one accent colour, a readable UI sans,
  tabular numbers, 8-12px radii, little or no shadow, a designed dark mode (many owners
  use these tools at night), compact but not cramped lists.
- Room to be different: because it is personal, it can carry personality that business
  tools can't: a warm palette, a characterful display font for headings and the key
  figure, small illustrations in empty states, friendly wording. Keep the layout
  familiar and the controls standard; let the personality live in colour, type and words.
