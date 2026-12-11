# Site guide: SHOP (small online shops and shop-fronts: flowers, bakery, crafts, gifts, goods)

Studied: Shopify, Squarespace, Etsy, Bloom & Wild, UrbanStems, The Bouqs

People come to a shop site to answer three questions fast: what can I buy here, what does it
cost and how does it reach me, and can I trust this shop. The leading products put the
products themselves first (big real photos, a price under each), keep the cart one tap away
in the top right, and show delivery or pickup facts next to the buy button instead of
hiding them in checkout. Small shops do best copying the curated model (Bloom & Wild, a
good Shopify or Squarespace shop): a few products shown large, a short story, real reviews,
clear policies. Evidence: `out/research/shop-research.md` (researched Dec 2026), mostly
Baymard Institute benchmarks plus the Shopify, Squarespace and Etsy help centres.
Describe patterns; never copy a product's name, logo, wording or exact look.

A shop site comes at one of three sizes. Decide which first; everything below scales with it.
1. **Shop-front (no online payment)**: one page or a few; products shown with prices and an
   "Order" or "Ask about this" button that opens a contact or order-request form, phone or
   message link. Ends in a thank-you message, not a checkout.
2. **Small shop (up to about 30 products)**: home, one product grid, product pages, a cart
   drawer, and a hosted checkout (the payment provider's own page).
3. **Catalogue (more than about 30 products)**: adds categories, filters, sorting and search.
Never build size 3 machinery (filters, mega menu, sorting) for a size 1 or 2 shop.

## What the first screen shows
- **Header, slim (56-72px)**: shop name or logo left; 3-6 menu links (Shop, Occasions or
  Categories, About, Visit us / Contact); cart icon with a count badge top right (Baymard:
  an icon or button with space around it, never a bare text link). Search only when there are
  enough products to need it. The header stays (sticky) on scroll.
- **Optional announcement bar above it (32-40px)**: one useful fact, e.g. "Same-day delivery
  in the city if you order by 14:00" or "Closed 24-26 Dec". One message, no rotating ticker.
- **Hero**: one strong real photo of the products (or shop) with one sentence of what the
  shop is and who it is for, and ONE primary button ("Shop flowers", "See the menu"). Height
  about 60-75% of the screen on desktop, so the first products peek in below. No auto-rotating
  carousel (Baymard: they are missed and annoy, worst on mobile).
- **Right under the hero, products**: 4-8 best sellers or this week's items with photo, name
  and price. For a shop-front, this is the "what we make" gallery.
- **Trust facts within the first two scrolls**: delivery or pickup area and timing, opening
  hours, a few short reviews.

## The main flow, step by step
Small shop (sizes 2 and 3):
1. **Browse**: home -> grid (or straight from the home grid).
2. **Look closer**: product page; photos, options, price, delivery estimate, gift options.
3. **Add**: the cart drawer slides in showing the item just added, the subtotal, and two
   clearly labelled paths: "Keep shopping" and "Check out" (plus "View cart").
4. **Check out**: guest checkout by default; contact, delivery or pickup, payment, on one page
   where possible; about 7-8 fields in total (Baymard's ideal). Express pay buttons on top.
5. **Done**: an order confirmation page with order number, what was bought, when and how it
   arrives, and what happens next; the same in an email.

Shop-front (size 1):
1. See products and prices on the page.
2. Tap "Order" / "Ask about this" on an item -> the form opens with that item pre-filled.
3. Fill a short form: name, phone or email, what and when, a message. Submit.
4. Thank-you message in place: what happens next ("We reply within a working day") and the
   phone number for urgent orders. No fake "order placed" language when nothing was paid.

For date-critical goods (flowers, cakes, gifts) add the **delivery date and area early**: a
date picker and postcode/area check on the product page (or at the top of the grid), with the
cut-off time stated ("Order by 14:00 for same-day"). Unavailable dates are shown greyed, not
hidden.

## Navigation and structure
- **Pages** (size 2): Home, Shop (all products), Product pages, Cart (fallback page), About,
  Contact / Visit us, FAQ and Delivery & returns. Checkout and confirmation come from the
  payment provider. Size 1 is one page with anchors: Products, About, Hours & location,
  Contact form.
- **Menu**: 7 items at most, named the way buyers think (by occasion, recipient or product
  type: "Birthdays", "Sympathy", "Plants"), not by internal stock names.
- **Footer**: contact details, address and opening hours, Delivery, Returns, FAQ, Privacy and
  Terms links, social links, a short newsletter sign-up if the owner will use it, payment
  method marks.
- **Mobile**: header with menu button (left), name (centre or left), cart (right). The menu is
  a full-height drawer with large rows (48px+). The cart badge is always visible. A sticky
  "Add to cart" bar on the product page after the main button scrolls away.

## The key components
- **Product card**: photo first (one fixed ratio for the whole grid, 4:5 or 1:1), name (1-2
  lines), price, and when relevant a small badge ("New", "Sold out", "Seasonal") and rating
  stars with the count. A second photo on hover (desktop) is a nice extra, never the only way
  to see it. Whole card is the link. Quick add only for products with no options.
- **Grid**: 2 columns on phones, 3-4 on desktop, 16-24px gaps. Item count shown. "Load more"
  button instead of page numbers; Back returns to the same place.
- **Filters and sorting (size 3 only)**: a top bar for up to about 8 filter types, side panel
  beyond. Multi-select checkboxes, an "applied filters" row with removable chips, sorting by
  price, rating, best selling, newest.
- **Product page**: gallery left (about 55-60% width), buy box right (sticky while the gallery
  scrolls). Buy box order: name, price, short line on what it is, options as visible buttons
  or swatches (not drop-downs; selected one clearly marked; sold-out ones crossed through but
  shown), quantity, ONE distinctive "Add to cart" button, then delivery estimate and cost,
  pickup option, returns link, gift message option. Below: details in accordions
  (Description, Size and care, Delivery, Returns), never horizontal tabs. Then reviews, then
  "You may also like" (4 items).
- **Gallery**: 3-5+ photos, at least one showing scale (in a hand, on a table, next to a
  person) and, for delivered goods, one showing how it arrives. Thumbnails visible, swipe on
  phones, tap to zoom.
- **Cart drawer**: slides from the right, about 400px wide (full width on phones). Line items
  with photo, name, chosen options, quantity stepper, remove; subtotal; delivery note ("Free
  delivery over 50" or the real cost); "Check out" as the primary button. A full cart page
  shows the same.
- **Delivery and pickup block**: area check, date picker, cut-off time, pickup address with
  hours. Short, factual, next to the buy button.
- **Reviews**: average and count near the price; the list below with real names and dates,
  photos if any; the shop's replies visibly styled apart.
- **Shop info (local shops)**: address with a map link, opening hours as a simple table with
  today highlighted, phone as a tap-to-call link.

## States and messages
- **Out of stock**: show the product with "Sold out" and a "Tell me when it is back" option;
  do not remove it silently. Sold-out options stay visible and crossed through.
- **Low stock**: "Only 3 left" only when true.
- **Date or area not available**: say why and offer the next option ("We don't deliver to this
  area. Pickup from the shop is available from tomorrow.").
- **Past the cut-off**: "Same-day orders closed for today. Earliest delivery: tomorrow."
- **Empty cart**: a short line and a "Browse products" button, plus 3-4 best sellers.
- **Added to cart**: the drawer or a small panel naming the item added; the badge count updates.
- **Loading**: grey placeholder blocks in the shape of cards and photos (fixed ratio, so
  nothing jumps); the add button shows a small spinner and is disabled while working.
- **Errors**: inline, next to the field or button, in plain words, and nothing the buyer
  typed is lost. Payment declined: say so and keep the cart.
- **Form sent (shop-front)**: the form is replaced by a thank-you message in place with what
  happens next; the button never just goes quiet.
- **Closed / holidays**: an announcement bar and a note on the hours table.

## What the leaders get right / the common mistakes to avoid
Right:
- Real, large, consistent photos; a scale shot; the product as it actually arrives.
- Total cost and delivery timing visible before the cart (the top reason people abandon is
  surprise costs: 40% in Baymard's survey).
- Guest checkout; short forms; express pay on phones.
- One clear primary button per screen.
- Policies (delivery, returns) in plain words, linked from the product page.
Mistakes:
- Auto-rotating hero carousels and pop-ups on arrival (newsletter or chat bubbles covering
  the page on phones).
- Options in drop-downs that only reveal "sold out" after choosing.
- Free-delivery offers only in a banner people scroll past.
- Forcing an account before buying or before saving a favourite.
- Horizontal tabs hiding delivery and returns.
- Filter bars, sort menus and search on a shop with 8 products.
- Stock photos, or photos of different sizes and backgrounds in one grid.
- Fake urgency (countdown timers that reset, "12 people are viewing this").

## Style: what this kind usually looks like, and where there is room to be different
Most leading shops are quiet frames around the photos: white or warm off-white backgrounds,
near-black text, one accent colour on buttons and badges, a clean sans for interface text,
often a characterful serif or display face for headings (very common in flowers, food and
gift shops). Generous white space, square or slightly rounded corners (0-8px), almost no
shadows, prices in the body font at normal weight. Product photos carry the colour.
Room to be different: the hero and the story sections (a bold full-bleed photo, a hand-drawn
or editorial headline, a coloured background band for "About"), the typography, and the
photo style (all on one backdrop colour is a strong, cheap way to look designed). Keep the
grid, buy box, cart and checkout conventional: buyers rely on those working the way they
always do.
