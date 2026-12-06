# Site guide: RESTAURANT-CAFE (cafés, restaurants, bars, bakeries with table booking)

Studied: OpenTable, Resy, Tock, SevenRooms, TableCheck, CatchTable, BentoBox, Toast Tables

People open a café or restaurant website with one of four questions: is it open now,
where is it, what is on the menu and what does it cost, and can I get a table. Most of
them are on a phone, often standing in the street. The leading restaurant website
platforms (BentoBox, Square Online) and booking products (OpenTable, Resy, Tock,
TableCheck, CatchTable) agree on the answer: real photos of the food and the room, hours
and address in plain sight, a text menu, and a "Book a table" button on every page that
leads to a short party-size, date, time flow with instant confirmation. Staff get a
simple day list of bookings with arrived / no-show / cancel. Evidence:
`out/research/restaurant-cafe-research.md` (December 2026).

## What the first screen shows
- **Header (slim, fixed on scroll)**: the name or logo on the left; Menu, About, Location
  links; on the right ONE filled button "Book a table". On phones: logo, a "Book" button
  and a menu icon.
- **Hero**: one large real photo (or a short muted loop) of the room or a signature
  dish, with the name, a one-line description ("Specialty coffee and brunch in Hongdae"
  style), and two buttons: "Book a table" (primary) and "See the menu" (secondary).
- **Open status line, right under or inside the hero**: "Open now · until 22:00" or
  "Closed · opens tomorrow at 9:00", computed from the hours, plus today's hours and
  the short address with a "Directions" link. This is the most-used fact on the site.
- On a phone all of this fits in the first screen: photo about 50-60% of the height,
  then name, status line and the two buttons. No slider, no autoplaying sound.

## The main flow, step by step
1. **Arrive** on home (or menu, or a map link) -> see open status and a Book button.
2. **Choose party, date, time** at the top of `/book`: party size stepper or chips
   (1-8, then "More than 8? Call us"), a date picker defaulting to today (or the next
   open day), and either a time dropdown or straight to slots.
3. **See free times**: a row or grid of time buttons in 15 or 30 minute steps around
   the requested time; taken times are hidden or shown disabled; closed days greyed in
   the calendar. Optional seating choice (inside, terrace, bar) only if the venue has it.
4. **Pick a time** -> the choice is summarised at the top ("Sat 14 Dec · 19:00 · 2
   people", with "Change").
5. **Your details**: name, phone (and email if confirmations go by email), an optional
   "Requests" note (allergies, high chair, birthday), the booking policy in a short
   box, and a consent tick for storing details with a link to the privacy page.
6. **Confirm**: one button "Confirm booking". Disabled while sending, never double-sends.
7. **Done page**: a clear "Your table is booked" (or "Request sent: we'll confirm by
   text" in request mode), the summary, the booking code, what happens next (reminder,
   how long the table is held if late, how to cancel), add-to-calendar, directions.
8. **Manage**: the link in the email or text opens "My booking": the details, "Change"
   and "Cancel booking" (with a confirm step and the cancellation rule shown).

## Navigation and structure
- Pages: Home, Menu, Book a table, Booking done, My booking (by link), About and
  location, Privacy. Optional: Events / private hire, Gift cards, Order online.
- Header: 3-4 links at most plus the Book button. Never hide Book inside the burger.
- Phones: a sticky bottom bar with two or three actions ("Book", "Call", "Directions")
  is the strongest pattern; or a sticky Book button in the header. Not both.
- Footer on every page: address, hours (whole week), phone, social links, a small map
  link, privacy link, staff log in link kept small.
- Staff area (`/admin`): its own plain layout, no marketing header. Left nav or top tabs:
  Bookings, Settings (hours, closed days, tables, limits), Menu. On phones, bottom tabs.

## The key components
- **Open-now badge**: a small dot plus words ("Open now", "Closes soon", "Closed").
  Handles closing past midnight, holidays and one-off closed days. Never colour alone.
- **Hours table**: seven rows, today highlighted, "Closed" written out, breaks shown
  ("Break 15:00-17:00"), a line for holiday changes.
- **Menu**: sections (Coffee, Tea, Food, Desserts) with sticky section tabs that scroll
  sideways on phones; each item a row with name, short description, price aligned
  right, small dietary labels (V, VG, GF with a legend, or written words); photos for a
  few signature items only. "Sold out today" shown in place, not deleted. Text, never a
  PDF or image of a printed menu.
- **Party size picker**: chips or a -/+ stepper; large touch targets (at least 44px);
  the upper limit leads to "Call us" for big groups.
- **Date picker**: a month calendar with past days and closed days disabled and labelled,
  booking window limited (commonly 2-8 weeks ahead); on phones a horizontal strip of the
  next 14 days works well.
- **Time slot buttons**: outlined pills in a wrapping grid (3-4 per row on phones),
  grouped by "Lunch" / "Dinner" or "Morning" / "Afternoon" if long; selected one filled.
  Taken slots either left out or shown struck through and disabled, with nearby free
  times suggested when the chosen time is full.
- **Booking summary card**: date, time, party, name, code, address; repeated on the done
  page, in the email and on My booking.
- **Map and directions**: a static map image or embedded map with "Open in maps" links
  (in Korea: Naver Map and Kakao Map as well as Google), nearest station and exit,
  parking, step-free access.
- **Staff booking list**: a day picker with Today / arrows, counts ("12 bookings · 31
  people"), rows sorted by time: time, name, party, phone (tap to call), notes icon,
  status pill, and row actions Arrived, No-show, Cancel, Edit. An "Add booking" button
  for phone and walk-in bookings using the same fields.

## States and messages
- **Closed today / holiday**: the status line says so and gives the next opening; the
  booking calendar disables the day with a reason on hover/tap ("Closed on Mondays").
- **No times left**: "No tables left at 19:00 for 4. Free nearby: 18:30, 20:30" or
  "Fully booked on Sat 14 Dec. Try Sunday or call us". Offer a waitlist only if staff
  will really use it.
- **Large party**: "For more than 8 people, please call us" with the phone as a link.
- **Booking limits**: too far ahead, too soon ("Book at least 1 hour ahead"), slot just
  taken by someone else while filling the form ("Sorry, 19:00 was just booked. Pick
  another time" with the form kept).
- **Loading**: slot skeletons in the same grid shape; never a blank area.
- **Errors**: inline under the field ("Enter a phone number we can text"); network error
  with Retry, keeping everything typed.
- **Success**: a calm confirmation page, not a pop-up; same summary in the email.
- **Cancelled**: My booking shows "Cancelled on ..." and a "Book again" button; a link
  to a past or unknown code shows "We can't find this booking" plus the phone number.
- **Staff**: empty day ("No bookings for Tue 17 Dec"), an undo toast after marking
  No-show or Cancel, and a clear "Saved" after settings changes.

## What the leaders get right / the common mistakes to avoid
Right:
- Hours, address and booking are never more than one tap away, on every page.
- The booking flow asks the three things that matter first and shows real free times,
  not a request form with free-text "preferred time".
- Instant confirmation with a code, and the policy (hold time, how to cancel) stated
  before confirming and repeated after.
- Changing or cancelling from a link, without an account.
- Text menus with prices and dietary labels.
Mistakes:
- Menus as PDFs or photos of the printed card; out-of-date prices or hours.
- Stock photos; a slider of eight images; video with sound.
- The Book button only on one page, or hidden in the phone menu.
- Several competing call-to-action buttons (Book, Order, Delivery app, Gift card) all
  equally loud.
- Booking forms that ask for an account, email AND phone AND address, or a long
  questionnaire.
- Sending the visitor away to a third-party app to book when the site can book directly.
- Times shown that are actually taken, or no message when a day is closed.
- A map embed as the only directions, with no written address to copy.

## Style: what this kind usually looks like, and where there is room to be different
- The look is led by photography: warm natural light, close crops of food and drink,
  the room with people in it. Large images, generous white space, few colours taken
  from the place itself (wood, tile, paint, packaging).
- Type: a characterful display face for the name and headings (a serif or a hand-made
  feeling face for cafés and bistros, a clean grotesque for modern places) and a plain
  readable sans for menus and forms. Menu prices in tabular figures.
- The booking pages and staff area should be quieter than the marketing pages: the
  same colours and type, but plain backgrounds and clear controls.
- Room to be different: the menu presentation (a printed-menu feel with dotted leaders,
  or a photo-led card list), the way the open-status is shown, illustration instead of
  photos for a small café without good pictures, a bold colour block hero instead of a
  photo. Keep the booking flow itself conventional: people know it from the big apps.
- Motion: gentle image fade-ins and hover lifts at most; no parallax on menus, nothing
  that delays the open status or the Book button.
