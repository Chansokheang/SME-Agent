# Site guide: ON-CALL SCHEDULING (who is on call, rotations, cover and handovers)

Studied: PagerDuty, incident.io, Grafana IRM, Datadog

People open an on-call page with three questions: "Who do I call right now?", "When am I
on next?" and "Can someone cover me on Friday?" The leading products answer the first one
at the top (the person on call now for each rotation, with when they hand over), show the
schedule as a horizontal timeline with a "now" line, and make overrides and cover requests
a click on a shift rather than an edit of the rotation. Research notes:
`out/research/on-call-scheduling-research.md` (December 2026).

## What the first screen shows
1. **On call now**, one card or row per schedule: schedule name (for example "Platform
   primary"), the person's avatar and name, contact action (call / message), "until Mon
   09:00 (in 2 d 4 h)", and who is next. If an override is active, say so ("covering for
   Sam").
2. **Your next shift**, for the signed-in person: "You are on call Thu 09:00 - Mon 09:00"
   with "Request cover" and "Add to calendar".
3. **Open requests**: cover requests and swap offers waiting for someone, with Accept.
   Hidden when empty.
4. **This week's schedule** as a timeline below.
Gaps are surfaced right away: "No one is on call for Platform secondary Sat 00:00 - 08:00"
as a warning with "Fix gap".

## The main flow, step by step
Find who is on call:
1. Open On-call; the top row shows the person now, with contact actions.
Request cover:
1. Click your shift in the timeline (or "Request cover" on Your next shift).
2. A short dialog: the time range (pre-filled with the shift; can be partial), a reason
   (optional), and either "Ask the team" or "Ask a person".
3. The request appears in Open requests for teammates; the first to accept takes it, an
   override is created, both are told, and the request closes for others.
Create an override directly (leads / admins):
1. Click a shift -> "Override"; pick the person and the time range; preview the result on
   the timeline; Save.
Hand over:
1. At the end of a shift, the outgoing person gets a prompt to write a handover note
   (open incidents, things to watch, upcoming risky changes, links); the incoming person
   sees it at the top of the page and marks it read.
Edit a rotation (admins): people in order, shift length (daily, weekly, custom), handover
day and time, working-hours limits, start date; a live preview of the coming weeks; save
takes effect from a chosen date.

## Navigation and structure
- **Pages**: On-call (overview + timeline), Schedule detail / edit, My shifts, Requests
  (or a panel on the overview), Escalation (who is paged after whom, if the product does
  paging), Settings.
- On-call sits in the same sidebar as Services and Incidents; incidents and services link
  to "who is on call for this".
- **Timeline toolbar**: back / forward arrows, "Today", period switch (Day, Week, 2 weeks,
  Month; default Week), time zone selector (defaults to the viewer's; show the team's zone
  if different), a "Only me" toggle, and "Add to calendar" (a subscribe link per person or
  per schedule).
- **Mobile**: On call now cards first, then a two-week strip of days and a list of shifts
  per day; tapping a shift opens a bottom sheet with Request cover / Override.

## The key components
- **On-call-now card**: avatar (40px), name, role in the rotation, until-time in absolute
  and relative form, contact buttons, next person in small text. Overrides marked with a
  small "Cover" tag.
- **Schedule timeline**: rows = rotations (layers), a bold bottom row "Final" (who is
  actually on call). Columns = days with hour ticks; a vertical "now" line in an accent
  colour. Shifts are rounded bars (24-32px high) labelled with the person's name, one
  consistent colour per person (from a palette of 8-10 muted colours, never the status
  colours), with initials when the bar is too narrow. Overrides drawn on top with a
  hatched or outlined style and a "Cover" label; gaps shown as an empty striped area
  in a warning colour.
- **Shift popover**: person, exact start and end with time zone, rotation, whether it is
  an override (and for whom), actions: Request cover, Override, Swap, Copy link.
- **Month calendar alternative**: a month grid where each day lists the on-call person per
  rotation; useful for planning holidays. Offer it as a view switch, not the default.
- **Requests list**: requester, time range, reason, how long it has been open, Accept /
  Decline; once accepted it shows "Covered by Alex".
- **Handover note**: a card with the outgoing person, time, sections (open incidents,
  watch out for, links) and a "Got it" acknowledgement.
- **Fairness summary** (optional, for leads): hours on call per person this month, out-of-
  hours hours, and pages received, as a small table, to spot overloaded people.

## States and messages
- **Nobody on call (gap)**: a clear warning on the card and the timeline; never a blank.
- **Override active**: "Alex is covering for Sam until Sat 18:00".
- **Pending request**: "Waiting for cover, asked 2 h ago" on the requester's shift.
- **Request taken**: "Covered by Alex" and a short note to both.
- **Handover due**: "Hand over to Priya at 09:00 (in 40 min). Write a handover note."
- **Time zones**: when the team spans zones, show both ("09:00 your time, 08:00 London");
  daylight-saving changes handled silently but shown in the shift popover.
- **Empty**: no schedules yet -> "Create your first rotation" with a short form.
- **Errors**: inline in the dialog ("Could not save override, the time range overlaps
  another override") with the conflicting shift highlighted.

## What the leaders get right / the common mistakes to avoid
Right:
- "Who is on call now" is answered at the top, with contact in one click.
- The final schedule is what everyone sees; layers are for editing.
- Overrides and cover are separate from the rotation, so one-off changes never break it.
- Previews before saving changes; calendar sync so shifts appear in personal calendars.
- Handover is a moment with a note, not just a time on a chart.
Mistakes:
- Showing raw layers to everyone, so people misread who is actually on call.
- Times without time zones; shift ends at "9" with no day.
- Using green / red for people's shift colours (reads as status).
- Requiring an admin to edit the rotation just to swap one night.
- No warning for gaps until an incident finds nobody to page.

## Style: what this kind usually looks like, and where there is room to be different
- Usual: the same neutral ops console shell; a calendar / timeline that is mostly white
  space with soft coloured bars per person; avatars carry a lot of the recognition; small
  radii, thin grid lines, tabular times.
- Person colours must be calm and distinguishable, and status colours reserved for gaps
  and warnings.
- Room to differ: a warmer, more human overview (photos, friendly "You're off this week"),
  a clear and pleasant month view for planning holidays, and a lovely printable rota. The
  timeline structure, now line and override styling should stay familiar.
