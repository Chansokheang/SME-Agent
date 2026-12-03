
# Skill: gpt-taste (motion), in the built site
## Motion: gpt-taste, placed by the kind of page
Motion follows the gpt-taste skill's "MOTION" section exactly: real GSAP (`gsap`,
`@gsap/react` with `useGSAP`, `ScrollTrigger`) for hover physics, scroll pinning, image
scale and fade, scrubbing text reveals and card stacking, placed by the kind of each page
(full on `landing` and `content` pages; message, streaming and composer motion on `chat`;
counts and hover physics on `dashboard`; hover and focus only around forms, tables,
accounts and admin). Presses, results and open/close follow the apple-design skill when you have it.
- Build each effect in a client component with `useGSAP` (cleaned up automatically),
  scoped to its section.
- Put every scroll effect inside `gsap.matchMedia()` under
  `(prefers-reduced-motion: no-preference)`, and skip it when `navigator.webdriver` is
  true: the self-test and screenshots must see every word and image at full strength.
  Content is visible without JavaScript: set start states (opacity 0.1, scale 0.8) from
  GSAP after mount, never in CSS or markup.
- Helpers already in `site/src/components/effects/` you may use for the common parts:
  `Reveal`, `Stagger`, `CountUp`, `Marquee`, `TiltCard`, `TextReveal`, `ParallaxImage`,
  `PinnedShowcase`, `StackedCards`, `SmoothScroll` (smooth wheel scrolling, only in the
  layout of public content pages, never around chat, admin, account or tool pages).
- If `site/package.json` lacks `gsap`, `@gsap/react` or `lenis`, add them (`gsap ^3.15.1`,
  `@gsap/react ^2.1.2`, `lenis ^1.3.27`) and run `npm run site:install`.
