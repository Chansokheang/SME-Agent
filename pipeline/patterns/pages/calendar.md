# Page guide: CALENDAR (bookings across a day, week or month, for staff)

Studied: Google Calendar, Microsoft Outlook, Resy OS, Oddle Host, Square Appointments, Fresha, Cal.com

How the leading calendars and booking back-offices lay out a schedule (Google Calendar,
Outlook, the restaurant hosts Resy OS and Oddle, the appointment tools Square Appointments
and Fresha, Cal.com's bookings area, and the open FullCalendar library that many web
calendars copy). Staff already know this layout from their own phone calendar: follow it,
then make it the owner's own through STYLE, never by inventing a new layout. Sources:
`out/research/calendar-research.md` (researched Dec 2026). Never copy a product's name,
logo, wording or exact look.

The job of this page: answer "how busy are we, and what needs me?" in one glance, then let
staff open any booking and act on it. It is a view onto the same bookings as the bookings
list; it never holds data of its own.

## Layout (desktop)
- **Admin shell as usual**: the admin sidebar or top nav stays; the calendar fills the rest
  of the width. No max-width reading column here: a calendar wants every pixel.
- **Toolbar, one row, about 56px tall**, sticky at the top of the content:
  - Left: a "Today" button, then previous / next arrow buttons (36-40px, labelled
    "Previous week" / "Next week"), then the period as a heading: "Mon 8 - Sun 14 Dec 2026",
    "December 2026", or "Friday 12 December". Clicking the heading opens a small month
    picker to jump to any date.
  - Right: a segmented control **Day | Week | Month** (add **List** when useful), a status
    filter (All, Pending, Confirmed, Arrived, Cancelled), and the primary button
    "New booking" (for phone or walk-in bookings).
- **Summary strip (optional, 40-48px)** under the toolbar for the visible period: "32
  bookings · 118 guests · 3 waiting for confirmation". The pending count is a button that
  filters to pending. This is what owners look at first.
- **Grid area** fills the rest and scrolls inside itself; the toolbar and the day headers
  stay pinned.
- **Booking panel, right, about 360-400px**, slides over the grid when a booking is opened
  (the grid stays visible behind it). It shows name, party size, date and time, table or
  resource, status, phone and email (tap to call / mail), the guest's note, and when it was
  made. Actions at the bottom by status: Confirm / Decline for pending; Mark arrived,
  No-show, Cancel, Edit for confirmed. Closes with Escape or an X.

## The three views

### Week (default on desktop)
- 7 day columns (or the business's open days only; Mon-Sun or Sun-Sat by locale). Column
  header: short weekday + date ("Fri 12"), today's date in a filled accent circle, plus a
  small count ("9 bookings").
- Time runs down the left in a 56-64px gutter, labelled every hour ("09:00" or "9 am" by
  locale), with faint half-hour lines. Hour rows 48-64px tall. Show only the opening hours
  plus about one hour either side; hours outside opening time are shaded grey; closed days
  are a muted column with "Closed".
- On open, scroll so the current time (or opening time) is near the top.
- **Booking blocks**: placed by start time, height = booking length. Inside, in this order:
  time, name, party size ("12:30 · Kim · 4"). When several bookings overlap, they sit side
  by side, each narrower, with a 2px gap; past about 4 across, show "+3" that opens a list.
- **Now line**: a thin accent line across today's column with a small dot at the left,
  moving every minute.

### Day (default on phones; the working view for a busy service)
- Two layouts, chosen by what is booked:
  - **Tables or rooms (many resources)**: a **timeline**: resources as ROWS (grouped by
    area: Inside, Terrace), time ACROSS in 15- or 30-minute columns, each booking a
    horizontal bar showing how long it holds the table. The resource name column (120-160px)
    is pinned on the left; the time header is pinned on top. Compact / comfortable row
    height (32px / 48px).
  - **People or a single resource (1-8)**: a time grid like Week, with one column per
    person or resource side by side.
- If the business does not assign tables, a Day view is simply the time grid with one
  column, overlapping bookings side by side.
- A "Now" button returns to the current time; the now line runs top to bottom on the
  timeline.

### Month (for planning)
- A 6-row x 7-column grid, every cell the same size; days outside the month muted; today
  outlined or with a filled date.
- Each cell shows **totals, not every booking**: "14 bookings · 52 guests", a small pending
  dot or "2 pending", and "Closed" on closed days. A thin fill bar or tint along the
  bottom of the cell shows how full the day is against capacity.
- If individual bookings are shown, cap at 2-3 one-line chips ("12:30 Kim (4)") and a
  "+5 more" link that opens a popover list for that day. Clicking the date number opens
  that Day view.

### List (optional, and the accessible fallback)
- Bookings grouped under date headings ("Today", "Tomorrow", "Sat 13 Dec"), one row each:
  time, name, party size, table, status label, actions. This is also what a screen reader
  user should be offered.

## Status: shown the same way in every view
- **Pending (needs a decision)**: dashed or outlined block with a "Pending" label; the most
  attention-grabbing state, because someone has to act. Pending requests hold their slot.
- **Confirmed**: solid block in the main accent tint.
- **Arrived / seated**: solid, a darker or second tint, with a check.
- **Completed / past**: faded to about 60%.
- **No-show**: muted with a strike or warning icon.
- **Cancelled / declined**: hidden by default; a "Show cancelled" toggle shows them struck
  through.
- **Blocked time** (closed, private event, table out of use): diagonal stripes with its
  reason and times.
- Never colour alone: every state also differs by fill style, an icon or a word. A small
  legend sits under the toolbar or in the filter menu.

## Interactions
- **Click a booking**: open the booking panel. Hover (desktop) shows a small card with the
  full name, time, party and note after about 300ms.
- **Click an empty slot**: start "New booking" with date, time (and table) filled in.
- **Drag to move, drag the bottom edge to resize** (desktop only): snaps to 15 minutes;
  while dragging, show the new time on the block; on drop, confirm if the guest will be
  told ("Move Kim's booking to 13:00? We'll email them."), and offer Undo for 8 seconds.
  The same change is always possible from Edit in the panel.
- **Conflicts**: if a move or new booking overlaps another on the same table, or goes
  over capacity or outside opening hours, warn inline before saving; staff may override
  with a clear "Book anyway".
- **Keyboard**: t = today, d / w / m = views, left and right arrows or j / k = previous and
  next period, n = new booking, Escape closes the panel, ? lists shortcuts.
- **Live updates**: new online requests appear without a reload, with a short highlight
  and the pending count going up.

## States
- **Loading**: keep the toolbar and grid lines; show soft grey placeholder blocks in a few
  slots. Never a blank page or full-screen spinner. Switching period keeps the old view
  dimmed until the new one arrives.
- **Empty period**: the grid still draws, with one quiet line in the middle: "No bookings
  this week." and a "New booking" button. For a brand new site: "Bookings will appear here
  as guests book online."
- **Closed day**: shaded column or cell labelled "Closed" (with the reason if set, e.g.
  "Holiday").
- **Error loading**: an inline bar under the toolbar, "Couldn't load bookings. Retry", with
  the last loaded view kept visible.
- **Saving a change**: the block shows a small spinner; on failure it snaps back and says
  why ("This table is taken at 13:00").
- **Past periods**: read-only for moves; status can still be set (arrived, no-show).

## Phones and tablets
- Phones open on **Day** (list-like time grid or a compact List), never a 7-column week.
  Week becomes a 3-day view or a strip of 7 day buttons (weekday, date, a dot when there
  are bookings) above a single day.
- Swipe left / right changes the day; the toolbar shrinks to: date title (tap for a month
  picker), Today, a view menu, and a round "+" for New booking.
- Month on phones: small cells with a dot or count only; tapping a day shows its bookings
  underneath the month.
- The booking panel becomes a bottom sheet (up to about 90% height) with big action
  buttons (at least 44px). No drag-to-move on touch; use Edit.
- Tablets in landscape (a host stand iPad) get the full Day timeline: this is the restaurant
  tools' main screen.

## Look (style comes from the owner; these are the conventions to keep)
- Neutral, light grid lines (hairline, low contrast); weekends or closed time a faint grey.
- The owner's brand colour for today, the now line, confirmed blocks and the primary
  button. Status colours are a small fixed set and stay the same across views.
- Block text 12-13px, time in a tabular-number font; header text 13-14px; period title
  18-20px. Block radius 4-6px; panel and popovers 8-12px.
- Shadows only on things that float: dragged blocks, hover cards, the panel.

## Motion
- View and period changes: a quick crossfade or a 12-16px slide in the direction of travel
  (about 200ms). No 3D flips or page-turn effects.
- The booking panel slides in from the right (about 220ms); the bottom sheet slides up.
- Dragged blocks lift (shadow, scale about 1.02) and snap to grid lines on drop.
- New live bookings get a 1-2 second soft highlight, not a bounce.
- Easing `cubic-bezier(0.22, 1, 0.36, 1)`. With reduced motion: no slides or scaling, only
  fades.

## Accessibility
- Each booking block is a real button with a full label: "Kim, 4 guests, Friday 12
  December, 12:30 to 14:00, table 5, pending". Status is in the label, not only the colour.
- Month view follows the grid pattern: `role="grid"` labelled by the month heading, arrows
  move by day and week, Home / End to week start and end, Page Up / Down by month, one
  cell in the tab order (roving tabindex), full weekday names for screen readers.
- The period heading is a polite live region, so "Week of 8 December" is announced when it
  changes. Live booking arrivals announce once: "New booking request".
- Offer the List view as the screen-reader-friendly route (as the leading calendars
  recommend their agenda view), with a visible link "Show as list".
- Everything done by drag can be done from the panel with the keyboard.
- Contrast: text in blocks at least 4.5:1 against the block fill; grid lines and the now
  line at least 3:1 where they carry meaning.
- Times follow the business's locale (24-hour or am/pm) and its time zone, stated once in
  the toolbar if staff could be elsewhere.

## Looks cheap: avoid
A generic 24-hour grid with the useful hours scrolled off screen; a rainbow of random
colours that mean nothing; cramming every booking into month cells until they turn into
"..."; status shown only by colour; a 7-column week squashed onto a phone; drag-to-move
with no confirmation or undo that silently emails guests; a spinner over the whole page
on every arrow click; pending requests looking the same as confirmed ones; and a calendar
that cannot open the booking it shows.
