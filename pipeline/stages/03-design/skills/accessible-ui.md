# Skill: accessible UI (everyone can use it)

Design and build so people with poor eyesight, a keyboard instead of a mouse, a screen reader, a
small phone or shaky hands can all use the site. These are minimums, not extras.

- **Contrast:** body text at least 4.5:1 against its background, large text (24px, or 19px bold) and
  icons that carry meaning at least 3:1. Light grey on white and text over busy photos fail: add an
  overlay or move the text.
- **Not colour alone:** errors, required fields, statuses and links have words or an icon as well as
  a colour.
- **Focus you can see:** every link, button and field shows a clear focus ring with the keyboard;
  never remove the outline without a visible replacement. The tab order follows the page.
- **Real controls:** buttons are `<button>`, links are `<a href>`, fields have a visible `<label>`
  (a placeholder is not a label). Icon-only buttons get an `aria-label`.
- **Images:** meaningful images get alt text saying what they show; decorative ones `alt=""`.
- **Touch:** tap targets at least 44 by 44 pixels, with space between them; nothing needs hover to
  work on a phone.
- **Forms:** errors next to the field in words ("Enter a phone number with 10 digits"), the typed
  values kept after an error, and the right input types (`email`, `tel`, `date`) and `autocomplete`.
- **Readable:** text at least 16px on phones, lines no wider than about 75 characters, zooming to
  200% doesn't break the page.
- **Motion:** respect "reduce motion": no essential information only in animation.
- **Structure:** one `h1` per page, headings in order, landmarks (`header`, `nav`, `main`, `footer`),
  and the page's language set.
