# Research notes: SHOP sites (small online shops and shop-fronts)

Scope: how the leading shop products and storefront builders lay out a shop site, from a
one-page shop-front with an order/enquiry form up to a small catalogue with cart and
checkout. Products studied: Shopify (Horizon theme, its current flagship free theme),
Squarespace Commerce, Etsy (shop home), Bloom & Wild, UrbanStems, The Bouqs (gift and
delivery-date shops), with Baymard Institute benchmarks as the main usability evidence.
Researched December 2026.

## Sources
- [BAY-PDP] Baymard, Product Page UX 2026: 10 pitfalls and best practices (updated Mar 2026)
  https://baymard.com/blog/current-state-ecommerce-product-page-ux
- [BAY-LIST] Baymard, Product list and filtering UX (2025 benchmark)
  https://baymard.com/research-articles/current-state-product-list-and-filtering
- [BAY-35] Baymard, 35 data-driven ecommerce best practices
  https://baymard.com/learn/ecommerce-best-practices
- [BAY-ABANDON] Baymard, cart abandonment rate and checkout reasons
  https://baymard.com/lists/cart-abandonment-rate
- [BAY-ATC] Baymard, added-to-cart confirmation design examples
  https://www.baymard.com/ecommerce-design-examples/added-to-cart-confirmation
- [SHOP-UX] Shopify blog, ecommerce UX (2025-26, cites Baymard, Salsify, Statista, Yottaa)
  https://www.shopify.com/blog/ecommerce-ux
- [HORIZON] Shopify Theme Store, Horizon theme feature list
  https://themes.shopify.com/themes/horizon
- [HORIZON-DOCS] Horizon open-source theme docs mirror (sections overview, product pages)
  https://www.mintlify.com/Shopify/horizon/components/sections/overview
- [SHOP-LOCAL] Shopify Help Center, local delivery and pickup in store
  https://help.shopify.com/en/manual/fulfillment/setup/delivery-methods/local-delivery
  https://help.shopify.com/en/manual/fulfillment/setup/delivery-methods/pickup-in-store
- [SQS] Squarespace support, store and product details pages; how customers buy
  https://support.squarespace.com/hc/en-us/articles/231746347
- [ETSY] Etsy Help, customise your shop's appearance / featured listings
  https://help.etsy.com/hc/articles/115015663247 ; https://help.etsy.com/hc/articles/360001730447
- [FLORIST-UX] "A Blooming Let Down: the wilting UX of online florists" (Medium, UX Chap);
  page returned 403, findings taken from the search summary only
  https://medium.com/the-ux-chap/a-blooming-let-down-the-wilting-ux-of-online-florists-a01bc21e8c2e
- [FLOWER-REVIEWS] Consumer reviews of UrbanStems, The Bouqs (Taste of Home, Reviewed),
  https://www.tasteofhome.com/article/urbanstems-vs-bouqs-review/
- [CART-TESTS] Vendor case studies on cart drawer vs cart page (single stores, not neutral)
  https://convertibles.dev/blogs/case-studies/cart-page-vs-cart-drawer-case-study
  https://croweekly.substack.com/p/are-cart-drawers-bad

## Findings

### How well shops do on average
- Only about half of leading desktop sites have a "decent" product page; 52% desktop and
  62% mobile rate mediocre or worse (src: [BAY-PDP]).
- 58% desktop / 78% mobile product lists are poor to mediocre (src: [BAY-LIST]).
- Average cart abandonment about 70% (src: [SHOP-UX] citing Baymard).
  Lesson: the bar is low; doing the basics carefully already beats most shops (inferred).

### First screen and home
- Homepage should show a broad range of what is sold (Baymard suggests about 40% of
  product types), using text links on mobile where needed (src: [BAY-35]).
- Avoid auto-rotating carousels, especially on mobile; if used, no auto-rotate, visible
  controls, nothing vital only in slides (src: [BAY-35]).
- High-quality imagery; be cautious with highly stylised designs (src: [BAY-35]).
- Horizon's home is built from sections: announcement bar, hero / bento-grid banner,
  featured collection grids, carousels, featured product, storytelling / rich media
  (src: [HORIZON-DOCS]).
- Etsy's shop home puts everything in one scroll: a banner, 4 equal featured items (or 1
  large + 4 small), the item grid by section, then announcement, reviews, About and
  policies, with links at the top jumping to About, reviews, policies (src: [ETSY]).
  This one-page "browse, story, reviews, policies" order is the closest model for a
  small one-page shop (inferred).

### Navigation
- Main menu 7 items or fewer; organise by how shoppers browse (occasion, recipient,
  product type), not internal structure (src: [SHOP-UX]).
- Cart in the upper right of the header, as an icon or button with a count, not a text
  link (src: [BAY-35]). Account also upper right (src: [BAY-35]).
- Sticky header, mega menu for larger catalogues, in-menu promos, search, filtering and
  sorting are standard theme features (src: [HORIZON]).
- Gift shops add navigation by speed: Same day / Next day sections (src: [FLOWER-REVIEWS]),
  and by occasion (src: [FLOWER-REVIEWS]).
- FAQ link in the footer labelled "FAQ" (src: [BAY-35]). Avoid auto-opening chat overlays
  and sticky chat bubbles that cover content on mobile (src: [BAY-35]).

### Product list
- Show item count; "Load more" button plus lazy loading, Back button must keep position
  (src: [BAY-35]).
- One card per product with swatches for variants, not one card per colour
  (src: [BAY-LIST]); several images per item (src: [BAY-LIST]).
- Show rating average and number of ratings on cards (src: [BAY-35]).
- Filters: price, rating, colour, size, brand where relevant; multi-select; checkboxes;
  an "applied filters" row with remove buttons; horizontal toolbar fine up to about 8
  filter types (src: [BAY-LIST], [BAY-35]).
- Sort: price, rating, best selling, newest (src: [BAY-LIST]).
- Quick view / quick add from the grid is a common theme feature (src: [HORIZON], [SQS]);
  Squarespace shows quick view on hover only by default, which hides it on touch (src: [SQS]).
- A small shop with under about 12 products needs none of the filter machinery
  (inferred from Baymard's "subdivide at about 10 items" rule, src: [BAY-35]).

### Product page
- 3-5+ images, including one "in scale" (with a hand, person or known object); 42% of users
  judge size from images (src: [BAY-PDP], [BAY-35]).
- Options as visible buttons, not drop-downs (57% of sites still use drop-downs); selected
  state obvious (border/fill/check), out-of-stock options shown crossed, price updates at
  once (src: [BAY-PDP], [SHOP-UX]).
- One distinctive primary "Add to cart" button, no competing buttons; a sticky version
  must not be full-width and needs space around it (src: [BAY-35]); Horizon ships a
  sticky add-to-cart (src: [HORIZON-DOCS]).
- Show a total cost / delivery cost estimate near the buy button (67% don't) (src: [BAY-PDP]);
  show shipping costs or free-shipping threshold on the product page; site-wide banners
  for free shipping are overlooked (src: [SHOP-UX], [BAY-PDP]).
- Link the return policy from the product page (60% of users look for it there)
  (src: [BAY-PDP]).
- Show gifting options (gift message, wrapping, how it arrives) BEFORE add to cart; 78%
  don't (src: [BAY-PDP]).
- Let guests save favourites without an account (89% don't) (src: [BAY-PDP]).
- Details in vertically collapsed sections (accordions), not horizontal tabs
  (src: [BAY-35], [BAY-PDP]).
- Descriptions: materials, size, care; 71% of shoppers have returned an item over an
  inaccurate description (src: [SHOP-UX] citing Salsify).
- Respond to negative reviews, styled differently from customer reviews (src: [BAY-PDP]).
- Availability text: "In stock", "Only 3 left", "Out of stock" (src: [SHOP-UX]); Horizon
  can list nearby stores that have the item (src: [HORIZON]).

### Delivery date shops (flowers, cakes, gifts)
- Shoppers need to see delivery timing and their postcode coverage early, ideally on the
  product page, not at the end of checkout (src: [FLORIST-UX]).
- Photos usually show the finished arrangement but not how it arrives; showing the
  packaging/arrival sets expectations (src: [FLORIST-UX]).
- Browsing tied to a chosen delivery date (UrbanStems) and filters by same/next day and
  occasion (The Bouqs) (src: [FLOWER-REVIEWS]).
- Cut-off times ("order by 2pm for same day") matter for last-minute gifts
  (src: [FLOWER-REVIEWS]).
- Shopify local delivery appears only for addresses in the delivery area and needs a phone
  number; pickup lets the buyer choose the location; show expected pickup date on the
  product page and at checkout (src: [SHOP-LOCAL]).

### Cart and add-to-cart feedback
- The confirmation must show the item just added and key totals, with clearly labelled
  paths: keep shopping, view cart, check out (src: [BAY-ATC]).
- Slide-out cart (drawer) is a standard theme feature (src: [HORIZON]); Squarespace shows
  item count and total in its cart notification (src: [SQS]).
- Drawer vs page: vendor tests disagree and split by device (drawer +17% desktop, -8%
  mobile in one; +18% revenue in another). Not neutral evidence (src: [CART-TESTS]).
  Our choice: drawer on desktop and mobile for small shops, with a full cart page kept as
  the fallback and for "View cart" (inferred).

### Checkout
- Abandonment reasons (excluding "just browsing"): extra costs 40%, slow delivery 20%,
  distrust with card 19%, forced account 18%, too long 17%, errors 17%, returns policy 13%,
  total not visible up front 12% (src: [BAY-ABANDON]).
- Average checkout has 23.48 form elements; ideal about 12-14 elements (7-8 fields)
  (src: [BAY-ABANDON]). These are Baymard benchmark figures, not a standard.
- Guest checkout default or equally prominent; one-page checkout for simple shops;
  express wallets reduce typing on mobile (src: [SHOP-UX]).
- Small shops normally hand checkout to a hosted checkout (Shopify, Stripe Checkout,
  Squarespace) rather than build their own (inferred).

### Mobile and speed
- Mobile was 59% of global retail ecommerce sales in 2025 (src: [SHOP-UX] citing Statista).
- Product images around 2048px square, under about 200 KB delivered; aim for LCP 2.5s,
  INP 200ms, CLS 0.1 (src: [SHOP-UX] citing Shopify Help Center and Google).
  Image size figures are Shopify's advice, not a universal spec.

### Trust
- 86% read reviews before buying; real reviews are the biggest single factor for 52%
  (src: [SHOP-UX] citing PowerReviews, Bazaarvoice).
- Plain-language returns, explicit when return shipping is free (src: [BAY-35]).
- For a small local shop, trust also comes from a real address, opening hours, a phone
  number and photos of the actual shop and products (inferred).

## Where the products differ
- Big catalogue (Shopify, Etsy marketplace) vs. curated few (Bloom & Wild, small Squarespace
  shops): small shops should copy the curated model: few products, big photos, no filters.
- Cart drawer (Horizon) vs. cart notification (Squarespace) vs. cart page: see above.
- Delivery date chosen first (UrbanStems) vs. on the product page vs. at checkout: for
  date-critical goods, on the product page is the best balance (inferred).
- Some small shops take no payment online: a catalogue with "Order / Enquire" leading to a
  form, phone or message (common on Squarespace/Etsy-style shop-fronts; inferred).
