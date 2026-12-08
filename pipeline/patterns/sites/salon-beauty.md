# Site guide: SALON / BEAUTY (hair, nails, brows and lashes, barbers, skin and spa)

Studied: Fresha, Booksy, Square Appointments, Vagaro, Boulevard, GlossGenius, Treatwell

People come to a salon website to answer three questions fast: what do you do, what does
it cost, and when can I come in. Then they want to book without phoning. The leading
booking products (Fresha, Booksy, Square Appointments, Vagaro, Boulevard, GlossGenius)
all put the service list with prices and a Book button first, and run the same short
flow: service, professional (optional), date and time, review, confirm. The best
independent salon websites add what a marketplace profile can't: real photos of their own
work and space, the people who do it, and plain practical facts (hours, parking,
deposits, patch tests). Follow the known flow exactly; make the site the salon's own
through photography, type and colour. Evidence: `out/research/salon-beauty-research.md`
(December 2026). Never copy a product's wording, logo or exact look.

## What the first screen shows
- **Header**: the salon name (or logo) left; a few links (Services, Team, About or Visit);
  a **Book** button right, the only filled button in the header, on every page. On phones
  the Book button stays visible next to the menu button; it never hides inside the menu.
- **Hero**: one strong photo (or a short, silent, slow video loop) of the salon's OWN work
  or space, with the name, the town or neighbourhood, and one line on what they are known
  for ("Colour and cuts for curly hair", not "Welcome to our salon").
- **A price signal** in or right under the hero: "Cuts from 30, colour from 80" (the
  salon's own figures), so visitors know they are in the right price range.
- **One primary action**: "Book an appointment". A secondary quiet link to "See prices" or
  the phone number. Today's hours as a small line ("Open today 10:00-19:00") is a strong
  extra.
- Text over photos needs a solid scrim or a split layout (photo one side, text the other)
  so it stays readable.

## The main flow, step by step
1. **Choose a service.** The list grouped by category (Cuts, Colour, Treatments, Styling;
   Nails: Manicure, Pedicure, Extensions...). Each row: name, a one-line description,
   duration ("45 min"), price ("30" or "from 80"). Tap a row to select it; a check mark
   and a running summary appear. Allow adding a second service ("Add another service")
   for combinations like cut plus colour. Deep links from the home page or a stylist card
   arrive here with that service or stylist already chosen.
2. **Choose a professional (optional).** First option "Any available" / "No preference",
   selected by default; then each person with photo, name, and title or level (Stylist,
   Senior). If prices or lengths differ by person, show that per person. Skip this step
   entirely when the salon has one person.
3. **Choose a date and time.** A horizontal strip of days (7-14 visible, scrollable, today
   first, closed days shown muted with "Closed"), or a small month calendar on desktop.
   Below it, the free start times for that day as buttons, grouped under Morning /
   Afternoon / Evening. Only truly free times appear: they account for the service length,
   the chosen person, opening hours, breaks and existing bookings. If a day has nothing,
   say so and jump to the next day that does ("Next available: Thu 12 Dec").
4. **Your details.** Name, mobile phone, email (for the confirmation), an optional note
   ("first visit", "long thick hair", allergies). No account, no password. One checkbox or
   line linking the privacy policy; a marketing opt-in, if any, unticked and separate.
5. **Review and confirm.** A summary card: services, person (or "Any available"), date,
   time and end time, total price ("from" if it varies), address, and the salon's policies
   in plain words (cancellation deadline, deposit, patch test for new colour clients,
   arrive 5 minutes early). One button: "Confirm booking". If a deposit is required, the
   payment step sits here and the button says the amount.
6. **Done.** A confirmation page with everything from the summary, a booking reference,
   "Add to calendar", directions, how to change or cancel (and until when), and the phone
   number. A confirmation message by email or SMS repeats it.

On desktop the steps can sit on one page with the chosen service, person and time
collapsing into an editable summary as each is chosen; a sticky summary card (right
column, about 320px) shows the total and the Continue button. On phones, one step per
screen with a progress line ("Step 2 of 4"), a back arrow, and the summary plus Continue
in a bar fixed to the bottom. The whole flow should take under a minute on a phone.

## Navigation and structure
- **Public pages**: Home; Services and prices (can live on the home page for small
  salons); Book; Booking confirmed; Team (optional, a section on Home is often enough);
  Gallery (optional); Visit / Contact (address, map link, hours, parking, transport);
  Privacy policy. Policies (cancellation, deposits, patch tests, late arrival) belong on
  the services or visit page, not only in the booking flow.
- **Home page order** (what the strongest sites converge on): hero with price signal and
  Book; services and prices (or the most popular 4-6 with "See all prices"); the team with
  a "Book with ..." link on each card; recent work (6-9 photos); 3 short reviews with first
  names and the service; visit details (hours table, address, map link, phone); a final
  Book prompt; footer.
- **Footer**: address, phone, hours, social links, privacy policy, "Owner login" as a
  small quiet link (or none; the owner can bookmark it).
- **Owner admin** (private, separate look, no marketing): a slim top bar or left sidebar
  with Bookings and Services; the salon name; Log out. Bookings opens on Today.
- **Mobile**: header with name, menu button and the Book button; the menu as a full-height
  sheet with large links. A bottom-fixed "Book" bar on long pages is a common, effective
  choice; hide it inside the booking flow itself.

## The key components
- **Service row**: name (medium weight), one-line description (muted), duration and price
  aligned right, price in tabular figures. "from" before variable prices, "Price on
  consultation" for colour correction. Rows separated by hairlines, 56-72px tall, the
  whole row clickable. Category headings above each group; on long menus, category chips
  that scroll horizontally and jump to the group (sticky under the header).
- **Price list on the home page**: the same rows without selection, in two columns on
  wide screens, each row a link into Book with that service chosen.
- **Stylist card**: portrait photo in the salon's own light (4:5), name, level, one line
  on their speciality in their own words, optionally 3 small work photos, and a "Book with
  ..." button.
- **Day strip**: day-of-week abbreviation over the date number, today labelled, the
  selected day filled, days with no free times muted; arrows or swipe to move by a week.
- **Time buttons**: equal-width pills or rounded rectangles in a grid (3-4 per row on
  phones, 5-6 on desktop), 44px tall at least, outlined when free, filled when selected.
  Taken times are simply absent, not shown crossed out.
- **Booking summary**: a card listing each service with its price, the person, date,
  time range, and total; an "Edit" link next to each part.
- **Policy notice**: a short, calm block with an info icon, written in plain words with the
  reason ("We ask for 24 hours' notice to cancel so we can offer the time to someone
  else").
- **Hours table**: seven rows, today bold, closed days written "Closed", late nights noted.
- **Reviews**: short quotes (2-3 lines), first name, the service, a star rating if real;
  link to the source (e.g. the salon's map listing). Never invented.
- **Admin bookings list**: grouped by day (Today, Tomorrow, then dates), each row: time
  range, client name, phone, services, person, status chip (Confirmed, Cancelled,
  No-show); filters for date range and status; a search box for client name or phone. A
  "Cancel booking" action on each row opens a confirmation dialog with an optional reason
  and a "Let the client know" option. Cancelled bookings stay in the list, muted, under the
  Cancelled filter.
- **Admin services list**: grouped by category, each row with name, duration, price, a
  visible / hidden switch, a drag handle for order (plus "Move up / down" for keyboard),
  and Edit. Adding or editing opens a side panel or page with: name, category,
  description, duration (select in 5 or 15 minute steps), price and a "price starts at"
  option, visible online.

## States and messages
- **No free times on a day**: "No free times on Tuesday. Next free time: Wednesday 10:30"
  with a button to jump there. If nothing in the booking window: "We're fully booked
  online for the next few weeks. Call us on ... and we'll try to fit you in."
- **Slot taken while booking** (someone else got it first): bring the person back to the
  time step with that time removed and a clear line: "Sorry, 14:00 was just booked. Here
  are the nearest free times." Keep their service and details.
- **Loading times**: skeleton time buttons in the grid, never a full-page spinner; keep
  the day strip usable.
- **Form errors**: next to the field, in words ("Enter a mobile number so we can text
  your confirmation"), and keep everything typed.
- **Closed / holiday**: the day shows "Closed"; a notice on the home page for longer
  closures with the reopening date.
- **Salon not taking online bookings** (switched off by the owner): the Book page says so
  plainly with the phone number, instead of an empty calendar.
- **Success**: the confirmation page described above; calm, specific, no confetti.
- **Limits**: minimum notice ("Online bookings close 2 hours before"), how far ahead
  people can book, and the cancellation deadline are stated where they matter, not hidden.
- **Admin empty**: "No bookings today" with the next upcoming booking shown; services
  empty state with one "Add your first service" button.
- **Admin cancel confirmation**: name what is being cancelled ("Cancel Anna's cut on Fri
  13 Dec at 10:00?"), a red confirm button labelled "Cancel booking" and a neutral "Keep
  booking"; after it, a short undo-free confirmation line and the row turns muted.

## What the leaders get right / the common mistakes to avoid
Get right:
- Prices and durations on every service, visible before booking.
- "Any available" as the default so most people skip a decision.
- Only real free times, computed from the service length, so nobody books an impossible
  slot.
- Booking without an account; a confirmation with change and cancel instructions.
- Policies stated early, in plain words, with the reason.
- A Book button in the same place on every page.
Avoid:
- "Call to book" as the only way, or a contact form that pretends to be booking.
- No prices, or prices only in a PDF or an image of a printed menu.
- A booking flow that leaves the site for a different-looking page without warning.
- Stock photos of models; old Instagram embeds that show posts from last year.
- Deposits, patch tests or cancellation fees revealed only at the last step.
- Long service menus with no categories or search; descriptions written in jargon only.
- Showing all slots including taken ones crossed out, or tiny time buttons on phones.
- Asking for date of birth, address or an account just to book a haircut.
- An admin that hides cancelled bookings, or cancels without asking first.

## Style: what this kind usually looks like, and where there is room to be different
- The leaders' booking screens are calm and neutral: white or warm off-white, one accent
  colour for the selected state and the main button, rounded controls (8-12px), clear
  sans-serif type. That neutrality is right for the booking flow.
- The salon's own pages carry the personality, and the range is wide: black and white to
  let hair colour in photos stand out, soft warm neutrals and blush for beauty and nails,
  deep green or ink with cream for a premium feel, bold colour blocks for a younger,
  playful salon. Generous white space and large photography are common to almost all of
  them.
- Type: an elegant serif or a characterful display face for headings is common and fits;
  keep body text and prices in a clean sans with tabular numbers. Prices should be easy to
  scan, never in a script font.
- Photography decides the impression more than anything: the salon's own work, people and
  room, consistent light, close crops of hair texture. Plan for the owner's photos and
  leave honest placeholders until they arrive.
- Room to be different: an editorial layout (large type, asymmetric photo grid), a
  one-page site for very small salons, a warm illustrated touch, or a strong signature
  colour used only for Book. Keep the booking flow itself conventional whatever the style.
- Motion: gentle fades and small lifts on hover (about 200ms); a slow hero video at most.
  No parallax-heavy scrolling, no auto-playing sound, no sliders that rotate the prices.
