# Research notes: CALENDAR pages (bookings shown across a day, week or month)

Scope: the staff-facing calendar a small business uses to see its bookings at a glance:
table reservations, appointments, rooms, classes. Studied as of December 2026:
Google Calendar, Microsoft Outlook calendar, Resy OS, Oddle Host, Square Appointments,
Fresha, Cal.com, plus the open-source FullCalendar library (widely copied conventions) and
the WAI-ARIA Authoring Practices date grid.

## Sources
- [GCAL-KEYS] Google Calendar help, keyboard shortcuts: https://support.google.com/calendar/answer/37034?hl=en
- [GCAL-SR] Google Calendar help, screen reader use: https://support.google.com/calendar/answer/6101541?hl=en
- [GCAL-SETTINGS] Google Calendar help, settings / view options: https://support.google.com/calendar/answer/83117?hl=en
- [GCAL-NOW] Google Workspace blog, current time line (2007): https://workspaceupdates.googleblog.com/2007/06/google-calendar-adds-current-time-line.html
- [GCAL-HOURS] Google Workspace blog, working hours: https://workspaceupdates.googleblog.com/2019/09/updated-working-hours-google-calendar.html
- [OUTLOOK-MORE] Microsoft Q&A, month view overflow: https://learn.microsoft.com/en-us/answers/questions/5817237/how-to-show-detailed-events-on-a-monthly-calendar
- [RESY-HELP] Resy helpdesk, single day table availability in Resy OS: https://helpdesk.resy.com/how-to-make-single-day-edits-to-table-availability-in-resyos-app-r1nkGP7Ud
- [RESY-BOOK] Resy helpdesk, book a reservation in Resy OS: https://helpdesk.resy.com/en_us/how-to-book-a-reservation-in-resyos-app-rJxfGvXIu.md
- [ODDLE-TL] Oddle help centre, Timeline View: https://www.oddle.me/docs/help-center/reservations/how-do-i-use-timeline-view
- [EATAPP-TL] Eat App knowledge base, timeline view: https://restaurant.eatapp.co/knowledge/timeline-view
- [SQ-VIEW] Square help, calendar view filters for appointments: https://squareup.com/help/us/en/article/8442-set-up-calendar-view-filters-for-appointments
- [FRESHA-SET] Fresha help centre, time and calendar settings: https://www.fresha.com/help-center/knowledge-base/calendar/14-manage-time-and-calendar-settings
- [FRESHA-DISP] Fresha help centre, calendar display settings: https://www.fresha.com/help-center/knowledge-base/calendar/16-manage-your-calendar-display-settings-
- [CAL-MANAGE] Cal.com help, manage a booking: https://cal.com/help/bookings/manage-a-booking
- [FC-MORE] FullCalendar docs, dayMaxEventRows: https://fullcalendar.io/docs/dayMaxEventRows
- [APG-DATE] W3C WAI-ARIA APG, date picker dialog (month grid): https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/

Not readable: Tock help centre (403), SevenRooms and OpenTable have no public help page on
their grid views that I could find; they are therefore not cited.

## Findings

### Views and switching
- Google Calendar offers Day, Week, Month, Custom (2-7 days or 2-4 weeks), Schedule (agenda)
  and Year, each with a one-key shortcut (1/d, 2/w, 3/m, 4/x, 5/a, 6/y). n / p move one
  period, t jumps to today, g goes to a date. (src: [GCAL-KEYS])
- Square Appointments: ranges Day, Week, 5-day and Month; view modes "me", combined, and
  side-by-side (one column per staff member). Staff filter only in side-by-side. Display
  settings: colour by staff or by service, show cancelled appointments. Settings are per
  device. (src: [SQ-VIEW])
- Restaurant tools default to a single-service DAY view, not a week. Resy OS: toggle between
  Floor Plan and Timeline, choose Service Date and Service Period along the top.
  (src: [RESY-BOOK], [RESY-HELP])
- Shared pattern: a toolbar with Today, previous / next arrows, the current period as a
  title, and a segmented view switcher (Day / Week / Month, sometimes List). (inferred, from
  all the above)

### Restaurant timeline (tables x time)
- Oddle: tables are rows, time runs across the day; rows grouped by area; Compact and
  Comfortable row heights. Solid grey = no service scheduled; diagonal stripes = blocked
  table, area or service, with start and end times. A "Now" button scrolls back to the
  current time. (src: [ODDLE-TL])
- Oddle: drag a booking to another table or time; drag its edge to change length; 5-minute
  steps; undo for table changes. Status filters and search on the timeline. Floor plan list
  filters: Upcoming, Seated, Done, Absent. Overstayed shown in red after planned end.
  (src: [ODDLE-TL])
- Resy OS: the timeline shows every reservation and the length of each turn on a table;
  availability edited in 15-minute blocks; tap-and-hold a time in the header selects all
  tables at that time. (src: [RESY-HELP])
- Eat App: the timeline shows which tables are reserved, when and for how long; overlapping
  bookings are easy to see and conflict warnings flag them; a new booking created from the
  timeline has table and time pre-filled. (src: [EATAPP-TL])

### Status and colour
- Fresha: appointment colour can come from team member, service group or status; status
  scheme documented as booked / confirmed / arrived / started / no-show / complete, each a
  distinct colour. (src: [FRESHA-SET]) Exact colours vary between article versions, so
  treat them as product choices, not a convention.
- Square: colour by staff or by service; cancelled appointments hidden unless switched on.
  (src: [SQ-VIEW])
- Cal.com: requests that need approval sit in an "Unconfirmed" list with Confirm and Reject;
  a pending request HOLDS its slot. Rejection can include a reason sent to the booker.
  (src: [CAL-MANAGE])
- Synthesis: for a small business with one resource type (tables), colour by STATUS is the
  most useful; pending requests must stand out because they need action. Status should
  never be shown by colour alone (fill style + label/icon). (inferred)

### Time grid conventions
- Current time line in Day and Week views (Google added it in 2007; now a near-universal
  convention, typically a thin red/accent line with a dot at the left). (src: [GCAL-NOW];
  colour is convention, not spec)
- Working hours can be shown on the grid; times outside them are shaded. (src: [GCAL-HOURS],
  [GCAL-SETTINGS])
- Grid steps: 15-minute (Resy), 5-minute drag steps (Oddle), 30-minute slot intervals common
  in appointment tools (Fresha). Hour rows of about 48-60px in web calendars are a
  convention, not a spec. (src: [RESY-HELP], [ODDLE-TL], [FRESHA-SET]; px inferred)
- Fresha: optional "quick actions": click an empty slot to add an appointment or blocked
  time. (src: [FRESHA-DISP])

### Month view overflow
- FullCalendar: when a day has more events than fit, a "+N more" link opens a popover of
  the rest (dayMaxEventRows). (src: [FC-MORE])
- Outlook shows about three items per day in month view with an overflow indicator; in some
  versions clicking it jumps to Day view. No option to show all details in month view.
  (src: [OUTLOOK-MORE])
- Synthesis: month view is for COUNTS and spotting busy or closed days; a small business
  calendar should show per-day totals (bookings, covers, pending) rather than cramming
  chips. (inferred)

### Accessibility
- Google recommends the Schedule (agenda / list) view for screen readers; arrows move
  between days and events. Ctrl+/ lists shortcuts. (src: [GCAL-SR])
- WAI-ARIA month grid: role="grid", labelled by the month heading; arrows move by day /
  week, Home / End to week start / end, Page Up / Down by month; roving tabindex (one cell
  in the tab order); full weekday names via abbr; month heading is a polite live region.
  (src: [APG-DATE])

## Where the products differ, and the choice for a small business
- Generic calendars (Google, Outlook) default to Week; restaurant tools default to Day /
  service timeline. A small cafe or salon gets most from a Day view by default on
  phones and a Week view on desktop, with Month for planning. (inferred)
- Tables-as-rows timeline (restaurants) versus time-as-rows with resource columns (Square
  side-by-side). Rows per table fit many tables better; columns per staff member fit 2-8
  people better. Choose by resource count. (inferred)
- Drag-to-move is standard in the pro tools but risky for a small team on phones; offer it
  on desktop with a confirm/undo, and always offer the same change through the booking
  panel. (inferred)
