# Research notes: RESTAURANT / CAFE websites (with table booking)

Scope: how the leading restaurant booking products and restaurant website platforms
present a venue and take a table booking, and how staff manage bookings behind it.
Researched December 2026 from public pages only (help centres, vendor product pages and
blogs, one public booking page). No sign-ins, no forms submitted.

Products studied:
- Booking for diners: OpenTable, Resy, Tock, SevenRooms, TableCheck, CatchTable (Korea),
  Naver Booking (Korea).
- Restaurant website platforms: BentoBox, Square Online, ChowNow (guidance).
- Staff side: Toast Tables, OpenTable (host stand, from integration guides).

Caveat: most diner-facing booking screens are not documented in prose; several sources
are vendor marketing. Points marked (inferred) are my synthesis from the shared pattern
and from common knowledge of these products' public pages, not an official spec. All
sizes in the site guide are conventions, not vendor specs.

## Sources
- [BENTO-10] BentoBox, "Essential elements of a restaurant website":
  https://getbento.com/blog/the-9-essential-elements-of-a-restaurant-website
- [BENTO-SEARCH] BentoBox template notes (reservations on every page, text menus):
  https://getbento.com/blog/restaurant-website-template-how-to-choose
- [SQ-TIPS] Square, "7 features of successful restaurant websites":
  https://squareup.com/us/en/townsquare/restaurant-website-tips
- [CHOWNOW] ChowNow, restaurant website best practices:
  https://get.chownow.com/blog/restaurant-website-best-practices-and-examples/
- [NCASS] NCASS, "What every restaurant website must include":
  https://www.ncass.org.uk/resources/marketing/what-every-restaurant-website-must-include/
- [OT-RES] OpenTable restaurant-solutions resource on websites (search summary only; page
  timed out): https://www.opentable.com/restaurant-solutions/resources/?p=8890
- [OT-NOTIFY] OpenTable, Notify Me / availability alerts:
  https://www.opentable.com/blog/?p=52458
- [OT-WIDGET] Leadpages help, OpenTable embed widget:
  https://support.leadpages.com/hc/en-us/articles/360018792212--Classic-Builder-The-OpenTable-embed-widget
- [OT-MODIFY] OpenTable "change a reservation" tutorial:
  https://www.docsie.io/assets/tutorials/opentable/change-a-reservation/guide.pdf
- [RESY-ABOUT] Resy about / policies: https://resy.com/about
- [RESY-OS] Resy OS booking module help:
  https://helpdesk.resy.com/en_us/how-to-book-a-reservation-in-resyos-app-rJxfGvXIu.md
- [TC-PAGE] TableCheck public booking page (example venue):
  https://tablecheck.com/en/shops/bar-bellustartokyo/reserve
- [TOCK-NOTIFY] Tock Notify list help:
  https://tock.zendesk.com/hc/en-us/articles/29890386127252
- [7R] SevenRooms reservations product page: https://sevenrooms.com/platform/reservations/
- [CT-APP] CatchTable App Store listing: https://apps.apple.com/KR/app/id1485193566
- [CT-GUIDE] CatchTable partner guide (booking window defaults):
  https://docs.channel.io/catchtable_guide/ko/articles/%ED%94%BD%EC%97%85-%EC%98%88%EC%95%BD-%EA%B4%80%EB%A6%AC-c9cb5b73
- [NAVER] Naver booking how-to (third-party guide):
  https://www.nomadesim.com/ko/destination-guides/how-to-make-reservations-on-naver
- [TOAST] Toast Tables staff help:
  https://support.toasttab.com/en/article/Using-Toast-Tables-Waitlist?lang=en_US
- [OT-STATUS] Heartland POS, OpenTable user guide (statuses):
  https://heartlandpos.zendesk.com/hc/en-us/articles/38329822937115-OpenTable-User-Guide
- [FSA] UK Food Standards Agency, allergen icons vs bold text study:
  https://science.food.gov.uk/article/123212.pdf
- [DD-TRANS] DoorDash, food transparency on menus (59% look for allergen info):
  https://merchants.doordash.com/en-us/blog/food-transparency-menu

## Findings

### What visitors come for, and what goes first
- The things a visitor must find within seconds: menu, hours, location, a way to book
  (and order, if offered) (src: [OT-RES], [CHOWNOW], [NCASS]).
- Name, concept, address with a map link, hours, phone and the booking button belong on
  the home page, visible on a phone without much scrolling (src: [NCASS]).
- Hours, address and contact must be prominent, not buried on a subpage (src: [BENTO-10]);
  name and address in the footer of every page (src: [SQ-TIPS]).
- Lead with a few real, appetising photos of the food and the room; avoid stock photos
  and low-quality images (src: [SQ-TIPS], [CHOWNOW], [NCASS]). You don't need many
  (src: [CHOWNOW]).
- A short owner story, told plainly (src: [SQ-TIPS], [NCASS]).
- Social proof (reviews, press) and an Instagram link or feed are common, secondary
  (src: [NCASS], [SQ-TIPS], [BENTO-SEARCH]).
- About 70% of visitors are on phones (vendor figure) (src: [BENTO-10]); mobile-first,
  not a shrunk desktop page (src: [CHOWNOW]).

### Booking button placement
- Reservations reachable from every page; booking or ordering button in the top
  navigation, nav kept fixed; on phones quick-action buttons stay visible (src:
  [BENTO-10], [BENTO-SEARCH], [NCASS]).
- One primary action in the header; several competing order buttons cause hesitation
  (src: [CHOWNOW]).
- Book directly on your own site rather than sending people to third-party pages
  (src: [SQ-TIPS], [CHOWNOW]).
- Phone call as an equally visible action on mobile (src: [BENTO-10]: "call the
  restaurant" among the quick actions).

### Menu
- Text menus, not PDFs or images: faster, readable on phones, indexable, readable by
  screen readers (src: [BENTO-10], [SQ-TIPS], [CHOWNOW], [NCASS]).
- Clear sections, clear prices, short descriptions, signature dishes highlighted (src:
  [NCASS]). Dietary labels (vegetarian, vegan, gluten-free, nut-free) (src: [SQ-TIPS]).
- Allergen info is actively sought by a majority of diners (59%, vendor survey) (src:
  [DD-TRANS]); bold text and icons both work in practice (src: [FSA]). Icons must be
  explained by a legend because they vary by venue (inferred from BentoBox icon-library
  article title; article itself was blocked).
- Mark items unavailable rather than leaving stale items (src: [SQ-TIPS]); mismatched
  prices erode trust (src: [CHOWNOW]).

### The booking flow (diner side)
- Shared first step across products: party size, date, time, then "find a table" (src:
  [OT-WIDGET], [TC-PAGE], [CT-APP], [NAVER]). Resy's staff module uses the same three
  columns plus table type (src: [RESY-OS]).
- Then a list of available time buttons around the requested time; seating types
  (dining room, bar, patio, counter) may be offered (src: [RESY-ABOUT] search summary,
  [7R]).
- When the first choice is taken, show nearby open times or a waitlist / "notify me"
  (src: [OT-NOTIFY], [TOCK-NOTIFY]). Tock puts Notify right next to the sold-out time
  (src: [TOCK-NOTIFY]).
- A booking policy is shown before confirming: late-arrival hold (e.g. released 15
  minutes after the time), how to cancel on the same day, allergies to be declared at
  booking, service charge (src: [TC-PAGE]). Cancellation rules vary per venue and are
  repeated in the confirmation email (src: [RESY-ABOUT]).
- Deposits and card holds are optional, used for high-demand slots (src: [7R],
  [RESY-ABOUT]); CatchTable describes a card-on-file with zero upfront payment, charged
  only on no-show (src: Korean press article, date unclear).
- Booking window: CatchTable's default is today plus 15 days, configurable to 60 (pickup
  setting; may differ for tables) (src: [CT-GUIDE]).
- Changing a booking: open it, Modify, change date/time/party, find a new table, confirm
  (src: [OT-MODIFY]). Bookings can be viewed, changed and cancelled from a link or the
  account (src: [NAVER]).
- Upsells inside the flow (welcome drink, cake, tasting menu) are a big-venue feature
  (src: [7R]); for a small café this is optional (inferred).

### Staff side
- Reservation list for a chosen date ("Today" control), sorted next-up first, searchable
  by name, each card with party size, time, status, notes, source (online, Google, phone)
  (src: [TOAST]).
- Statuses: waiting, notified, arrived / checked in, late, seated, done, no-show,
  cancelled (src: [TOAST]); mark no-show or cancellation within 48 hours (src:
  [OT-STATUS]).
- Floor view and timeline view are standard for restaurants with table plans; overlaps
  shown in red (src: [TOAST]). For a small café a list is enough (inferred).
- Staff add bookings by hand (phone, walk-in) with the same fields: party, time, name,
  phone, notes (src: [TOAST]).

## Where they differ, and the choice for a small business
- Marketplace apps (OpenTable, CatchTable, Naver) lead with discovery; venue sites lead
  with the venue. A small café site should lead with the café and keep booking one tap
  away (inferred).
- Some flows ask party/date/time on the venue page first (OpenTable, TableCheck); others
  open a full booking page. A dedicated /book page with the three pickers at the top is
  simplest to build and to link to (inferred).
- Instant confirmation (OpenTable, Resy) vs request-then-approve (some Naver and
  TableCheck venues). Instant is what diners expect; request mode only when the owner
  truly must check (inferred).
- Deposits: skip for a café unless no-shows are a real problem (inferred).
