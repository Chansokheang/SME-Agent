# Research notes: SALON / BEAUTY sites (hair, nails, brows, lashes, barbers, spas)

Scope: how the leading salon booking products and the best-regarded independent salon
websites present services, prices, staff and online booking, and how the owner manages
bookings. Products studied: Fresha, Booksy, Square Appointments, Vagaro, Boulevard,
GlossGenius, Treatwell (light), plus curated roundups of independent salon websites.
Researched December 2026. Public pages only; no sign-ins.

## Sources
- [FRESHA-BOOK] Fresha help: Learn how clients book appointments online
  https://www.fresha.com/help-center/knowledge-base/online-presence/101646-learn-how-clients-book-appointments-online
- [FRESHA-SETTINGS] Fresha help: Manage online bookings settings
  https://www.fresha.com/help-center/knowledge-base/calendar/101218-manage-online-bookings-settings
- [FRESHA-SLOTS] Fresha help: Optimize online bookings
  https://www.fresha.com/help-center/knowledge-base/calendar/258-optimize-online-bookings
- [FRESHA-CANCEL] Fresha help: Cancel appointments / Cancellation reasons / No-shows
  https://www.fresha.com/help-center/knowledge-base/calendar/286-cancel-appointments
  https://www.fresha.com/help-center/knowledge-base/calendar/545-manage-cancellation-reasons
  https://www.fresha.com/help-center/knowledge-base/calendar/30-mark-appointments-as-no-shows
- [FRESHA-WRITING] Fresha help: Writing standards for your marketplace profile
  https://www.fresha.com/help-center/knowledge-base/online-profile/594-writing-standards-for-your-marketplace-profile
- [BOOKSY-BLOG] Booksy: How to book an appointment
  https://biz.booksy.com/blog/how-to-book-an-appointment
- [BOOKSY-MULTI] Booksy: Multibooking
  https://biz.booksy.com/blog/new-feature-in-booksy-multibooking
- [SQUARE-HELP] Square help: View client-facing online booking tools (5353), Set up online booking (5355)
  https://squareup.com/help/us/en/article/5353-view-client-facing-online-booking-tools
- [VAGARO] Vagaro: Online booking system and Quickstart guide
  https://vagaro.com/pro/online-booking
  https://www.vagaro.com/en-gb/learn/the-quickstart-guide-to-vagaro
- [BLVD] Boulevard marketing and review summaries (G2, GetApp)
  https://www.joinblvd.com/blog/client-experience-blueprint
  https://www.getapp.com/retail-consumer-services-software/a/boulevard/
- [GLOSS] GlossGenius booking website builder
  https://glossgenius.com/booking-website-builder
- [WHITO] Whito: Salon website guide (UK)
  https://whito.co.uk/hairdressers/salon-website-guide-uk/
- [HUBSPOT] HubSpot: hair salon website examples
  https://blog.hubspot.com/website/hair-salons-websites
- [MANGO] Mangomint: 8 beautiful hair salon web designs
  https://www.mangomint.com/blog/8-beautiful-hair-salon-web-designs/
- [ROUNDUPS] Colorlib, Webcitz, Wix, My Codeless Website salon website roundups (2026)
  https://colorlib.com/wp/hair-salon-websites-design/
  https://www.wix.com/blog/salon-website-examples
  https://mycodelesswebsite.com/salon-websites/

Could not read: Booksy customer help article (403), Vagaro "6 tips" article (403),
Webflow salon article (fetch error). Treatwell's venue-page behaviour was not documented
publicly; what is said about it below is marked (inferred).

## Findings

### The booking flow everyone shares
- Order is service first, then professional, then date and time, then review, then
  confirm (src: [FRESHA-BOOK], [BOOKSY-BLOG], [SQUARE-HELP], [VAGARO]). Square puts a
  location step first when there are several locations (src: [SQUARE-HELP]).
- Several services can be added to one appointment; Fresha allows a different
  professional per service, Booksy uses an "add more services" step after the first
  service, time and staff are chosen (src: [FRESHA-BOOK], [BOOKSY-MULTI]).
- Choosing a professional is optional. If the client does not choose, an available
  professional who offers the service is assigned; a time is only offered if someone can
  take it (src: [FRESHA-BOOK]). "Any professional" / "No preference" as the first option
  is the common convention (inferred).
- Only genuinely free times are offered, computed from shifts, time off and blocked time
  (src: [FRESHA-BOOK], [FRESHA-SLOTS], [BOOKSY-BLOG]).
- Slot spacing: Fresha offers regular slots at a chosen interval (its example: 30 min) or
  "gap-reducing" slots next to existing bookings (src: [FRESHA-SLOTS]). 15 or 30 minutes is
  a convention, not a spec (inferred).
- Review step shows services, date and time, professional, total price, the business's
  important information (parking, arrival) and a note field (src: [FRESHA-BOOK],
  [FRESHA-SETTINGS]).
- Deposits or card capture ("appointment protection") come before confirming when the
  salon turns them on (src: [FRESHA-BOOK], [SQUARE-HELP], [BLVD]).
- Accounts differ: Fresha requires a client account to confirm; Square asks for sign-in or
  a mobile number; GlossGenius and Boulevard let clients book without an account
  (src: [FRESHA-BOOK], [SQUARE-HELP], [GLOSS], [BLVD]). For a small salon site, booking
  with name + phone (+ email) and no account is the better choice (inferred).
- After booking, clients get a confirmation and can reschedule or cancel until a
  deadline the salon sets; after it, they must contact the salon (src: [FRESHA-SETTINGS],
  [BOOKSY-BLOG]).
- Settings the leaders all expose: minimum notice (from none to 2 weeks), how far ahead
  people can book (e.g. up to 12 months), cancellation deadline (src: [FRESHA-SETTINGS],
  [VAGARO]).

### The salon's own page (marketplace profile and own website)
- Services grouped in categories with the price shown on each before booking
  (src: [BOOKSY-BLOG], [VAGARO]). Featured / popular services shown first; Fresha
  auto-picks the six most popular (src: [FRESHA-SETTINGS]).
- Don't repeat the service list in the description: services are already listed and
  searchable (src: [FRESHA-WRITING]).
- Team shown with photos, optionally star ratings and portfolio images (src:
  [FRESHA-SETTINGS]); each stylist card should have its own book button (src: [WHITO]).
- Best independent sites: one strong photo or short quiet video of their own work or
  space, a Book button in the header (top right) on every page, services shown early,
  stylists front and centre, reviews, hours placed where people see them
  (src: [HUBSPOT], [MANGO], [WHITO], [ROUNDUPS]).
- Homepage order suggested: name and town, own photo, a price signal ("cuts from ..."),
  late opening if any, Book button, team (src: [WHITO]).
- Price list: group as cuts, colour, treatments, occasion; show prices by stylist level;
  colour as "from" prices with a short note on why it varies; colour correction "by
  consultation"; plain names next to technical terms (src: [WHITO]).
- Practical info: exact hours, parking, walk-in policy, deposits, no-show policy and
  patch-test rule stated plainly with the reason, never revealed only at checkout
  (src: [WHITO]).
- Booking should take under a minute on a phone (src: [WHITO]); flows that never leave
  the salon's own site and carry its brand are a selling point (src: [BLVD], [MANGO]).
- Real photos of the salon's own work; stock photos hurt trust (src: [HUBSPOT], [WHITO],
  [ROUNDUPS]).
- Palettes vary widely: black and white to let hair colour stand out, soft pastels,
  deep green and cream, bold blocks; generous white space; consistent photography
  (src: [HUBSPOT], [MANGO]).

### The owner's side
- Cancel from the appointment: status menu or "..." Actions, then a confirmation with a
  reason, any fee policy, and an option to notify the client (src: [FRESHA-CANCEL]).
- Cancellation reasons are a short owner-managed list; clients cancelling online do not
  pick one (src: [FRESHA-CANCEL]).
- No-show is a separate status, available only after start time, reversible (src:
  [FRESHA-CANCEL]).
- Cancelled bookings are found by filtering a list by status (src: [FRESHA-CANCEL]).
- Service setup: categories, add-ons, durations, online booking rules (src: [VAGARO]);
  duration and price can vary by staff (src: [BLVD]).

### Common mistakes (src: [WHITO] unless marked)
"Call to book" as the only route; no published prices; team with no individual booking;
borrowed photos; patch-test or deposit rules sprung at checkout; missing hours and
parking; dead Instagram embeds; cluttered layouts (src: [MANGO]).
