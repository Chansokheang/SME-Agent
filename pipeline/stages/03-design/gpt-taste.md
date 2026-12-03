
# Skill: gpt-taste (motion)
## MOTION: gpt-taste (as written), placed by the kind of page
The motion of every website follows gpt-taste:

### ADVANCED GSAP MOTION & HOVER PHYSICS
Static interfaces are strictly forbidden. You must write real GSAP (`@gsap/react`, `ScrollTrigger`).
- **Hover Physics:** Every clickable card and image must react, subtly: `group-hover:scale-[1.02]` on images inside `overflow-hidden` containers, a border or shadow change on cards, `transition duration-200`.
- **Scroll Pinning (GSAP Split):** Pin a section title on the left (`ScrollTrigger pin: true`) while a gallery of elements scrolls upwards on the right side.
- **Image Scale & Fade Scroll:** Images must start small (`scale: 0.8`). As they scroll into view, they grow to `scale: 1.0`. As they scroll out of view, they smoothly darken and fade out (`opacity: 0.2`).
- **Scrubbing Text Reveals:** Opacity of central paragraph words starts at 0.1 and scrubs to 1.0 sequentially as the user scrolls.
- **Card Stacking:** Cards overlap and stack on top of each other dynamically from the bottom as the user scrolls down.

Where each part goes, by the kind of page (the guide for that kind may add its own motion):
| Page kind | Motion |
|---|---|
| `landing` | Hover physics and gentle entrances, plus ONE signature scroll moment (a pinned section, stacking cards or an image scale) where the content suits it. |
| `content` | Hover physics and gentle entrances; at most one scroll moment on a long story page. |
| `listing`, `detail` | Hover physics on every card and image, image scale on entry; one pinned or stacking moment on a detail page's story at most. |
| `chat` | Hover physics on buttons and source cards; new messages rise in, the answer streams in with a caret, the composer grows. Nothing pins, scrubs or fades the thread while someone reads. |
| `dashboard` | Hover physics on cards and rows; numbers count up, charts draw in once. No scroll effects on tables. |
| `form`, `auth`, `account`, `admin`, `docs` | Hover physics on buttons and choices, animated focus and results. No scroll effects around inputs or tables. |
Every motion is switched off under `prefers-reduced-motion`, and every page reads
completely with all motion off (screenshots and tests see it that way).
