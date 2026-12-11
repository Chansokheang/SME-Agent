
# Skill: gpt-taste, in the built site
## Build the gpt-taste design, placed by the kind of page
Build every page to the gpt-taste skill above, by the kind of each page (its table): in full
on `landing` pages (a home page, a one-page site), lighter on `content`, `listing` and
`detail`, and only hover and focus motion around forms, tables, accounts and admin.
- **The approved design comes first.** When UI Design was done, its gpt-taste picks are in
  `docs/03-design/design-plan.md` (hero architecture, type, components, GSAP paradigms):
  build exactly those, with its fonts and colours. Never trade a pick for something quieter.
  When there is no design (it was skipped), make the picks yourself as the skill says and
  write the `<design_plan>` into `docs/04-build.md`.
- **Motion:** real GSAP (`gsap`, `@gsap/react` with `useGSAP`, `ScrollTrigger`) for hover
  physics, scroll pinning, image scale and fade, scrubbing text reveals and card stacking.
  Presses, results and open/close follow the apple-design skill when you have it.
- Build each effect in a client component with `useGSAP` (cleaned up automatically),
  scoped to its section.
- Put every scroll effect inside `gsap.matchMedia()` under
  `(prefers-reduced-motion: no-preference)`, and skip it in automated browsers with the
  template's `motionAllowed()` (`effects/arrival.ts`): the self-test and screenshots see
  every word and image at full strength, and the motion check (`npm run site:motion`)
  still sees the motion. Content is visible without JavaScript: set start states (opacity
  0.1, scale 0.8) from GSAP after mount, never in CSS or markup. Never remove or shrink
  motion to get clean screenshots.
- Helpers already in `site/src/components/effects/` you may use for the common parts:
  `Reveal`, `Stagger`, `CountUp`, `Marquee`, `TiltCard`, `TextReveal`, `ParallaxImage`,
  `PinnedShowcase`, `StackedCards`, `SmoothScroll` (smooth wheel scrolling, only in the
  layout of public content pages, never around chat, admin, account or tool pages).
- If `site/package.json` lacks `gsap`, `@gsap/react` or `lenis`, add them (`gsap ^3.15.1`,
  `@gsap/react ^2.1.2`, `lenis ^1.3.27`) and run `npm run site:install`.
