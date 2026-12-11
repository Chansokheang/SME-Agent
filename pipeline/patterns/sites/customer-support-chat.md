# Site guide: CUSTOMER SUPPORT CHAT (a chat bubble for a business's website, plus the dashboard that runs it)

Studied: Intercom, Zendesk, Crisp, Tidio, Help Scout, Chatbase, SiteGPT, Chatwoot

These services have two audiences. The **business** comes to set up answers, put a chat
bubble on its own website and read what visitors asked. The **visitor** on that website
comes to get a quick answer without emailing or calling. The leading products put the
set-up loop first for the business (add answers, try them, install, read chats, fix
gaps) and "answer first, a person second, never a dead end" first for the visitor.
Notes and sources: `out/research/customer-support-chat-research.md` (Dec 2026).

## What the first screen shows
- **Home page (public):** one sentence on what it does ("Answer your visitors'
  questions, day and night"), a primary "Create your bot" / "Sign up free" button, and,
  beside or below it, a LIVE chat bubble on the page itself that visitors can try. The
  leaders all let the product demo itself; a screenshot is second best.
- Under it: the three steps (add your answers -> paste one line of code -> visitors
  chat), each with a small real UI crop, not an illustration.
- **Dashboard first screen after sign-up:** a set-up checklist (4-5 steps with ticks and
  "2 of 5 done") above everything else, until the bot is installed. After that, the top
  of the dashboard becomes numbers (conversations this week, answered by the bot, not
  answered) and the latest conversations.
- **Widget first screen (visitor):** the panel opens straight into a chat: a header with
  the business name and logo, a one-line greeting, a reply-time line, the bot's welcome
  message, and 3-4 suggested questions as tappable chips. The input is focused and ready.

## The main flow, step by step
**Business:**
1. Sign up (email + password, business name). Land on the dashboard with the checklist.
2. Add answers: a question, a few other ways people ask it, the answer. Start with 3-5
   suggested common questions for the business type so the list is never empty.
3. Try the bot: a private test chat inside the dashboard. When the bot has no answer, an
   "Add an answer" button appears right in the test chat, pre-filled with the question.
4. Set the look: colour, logo, bot name, welcome message, suggested questions, position;
   a live preview of the bubble on the right updates as they type.
5. Install: one snippet with a big Copy button, short per-platform instructions
   (WordPress, Wix, Shopify, plain HTML), and a "Check my site" status that moves from
   "Waiting for your site..." to "Your bubble is live". A demo page lets them see it on a
   pretend website first.
6. Daily: read new conversations, open "Unanswered questions", turn each into an answer.
   Every bot reply in a transcript has "Fix this answer".

**Visitor:**
1. Sees the bubble bottom-right, taps it.
2. Taps a suggested question or types one.
3. Gets an answer at once (with a "Was this helpful?" yes/no), or, if the bot doesn't
   know, an honest "I don't have an answer for that" plus a way to reach the business:
   leave an email and message, or the business's phone/email shown directly.
4. Closes the panel; the conversation is still there when they reopen it on that site.

## Navigation and structure
- **Public pages:** Home, Pricing (later), Sign up, Log in, Privacy, Terms. Header:
  logo, 2-3 links, "Log in" text link, one "Sign up" button. Footer with legal links.
- **Dashboard:** a left sidebar (about 240px) on desktop:
  - Overview (home)
  - Conversations (with an unread count)
  - Unanswered (with a count; this is the most useful page after week one)
  - Answers (the Q&A list)
  - Try your bot
  - Appearance / Bot settings
  - Install
  - Account at the bottom (business name, sign out)
  The order follows the loop: read -> fix -> test -> configure. Install can move lower
  once done; until then it shows a dot.
- **Phones (dashboard):** the sidebar becomes a drawer from a menu button, or a bottom
  bar with 4 items (Overview, Conversations, Answers, More). Business owners check
  conversations on their phones; that page must work well at 375px.
- **Widget:** no navigation needed for a small FAQ bot. One screen: the chat. A "..."
  menu in the header holds "Start a new conversation" and the privacy link. Larger
  products add tabs (Home, Messages, Help); avoid them until there are articles to show.

## The key components
- **Launcher:** a 56-60px circle, bottom-right, 20-24px from the edges (adjustable), in
  the brand colour with a chat icon; becomes a down-chevron / close icon while open.
  Optional pill version with a short label ("Ask us"). A small red count badge for
  unread replies. Must never cover the site's own buttons or cookie banner: offer
  left/right and spacing settings.
- **Chat panel:** about 380px wide, up to about 680px tall (never taller than the window
  minus 100px), radius 16px, a soft shadow, opens with a short scale+fade from the
  launcher corner. Full screen on phones with a clear close button top-right.
- **Panel header:** logo or avatar (32-40px), business or bot name, a status line ("Our
  bot answers instantly · Team replies within a day"). Brand-coloured or neutral with a
  brand accent.
- **Messages:** visitor on the right in the brand colour with white text (check
  contrast); bot on the left in a light neutral bubble with a small avatar on the first
  message of a group. A "Bot" label or name so nobody thinks it is a person. Time shown
  on hover or under groups, not under every bubble. Links in answers are real links.
- **Suggested questions:** 3-4 chips under the welcome message, from the business's most
  asked questions; after an answer, 2-3 related questions may follow.
- **"Didn't find it?" / contact card:** inside the conversation, a small card with
  "Leave your email and we'll reply" (name optional, email, message, Send) or the
  business's direct contact. Shown after an unanswered question or on request.
- **Input:** a single-line field that grows to 4 lines, placeholder "Type your question",
  a send icon button. Enter sends. A tiny "Powered by" line under it is the industry habit
  on free plans; keep it small or omit it.
- **Dashboard set-up checklist:** a card with numbered steps, each a row with a tick
  circle, a title, one line of help and a button ("Add answers", "Try it", "Copy code").
  Collapses to a thin "Set-up complete" strip, then disappears.
- **Answers list (admin):** a searchable table: question, number of alternative
  phrasings, times used, last edited, on/off toggle. "Add answer" top-right. Rows open the
  edit form.
- **Answer form:** "Question" (main), "Other ways people ask this" (add/remove lines),
  "Answer" (multi-line with simple links), an on/off switch, Save. A side panel or a
  bottom strip shows how the answer will look in the bubble.
- **Conversations inbox:** a list (newest first) with the visitor's first question as the
  title, time, number of messages, and tags: "Answered", "Not answered", "Left contact
  details", "Unhelpful". Filters for those tags and date. Opening one shows the full
  transcript with "Fix this answer" on each bot reply and a details side panel (started
  on which page, when, device, country if known, contact details left).
- **Unanswered questions:** grouped by similar wording ("How much is delivery?" asked 7
  times), with the count, last asked, and two actions: "Add answer" (opens the form
  pre-filled) and "Dismiss". This turns the bot from static into improving.
- **Install page:** the snippet in a monospace code box with a Copy button that says
  "Copied" for 2 seconds; a platform tab row; the live status check; a "Preview on a demo
  page" link.
- **Settings preview:** desktop layout of form on the left (max about 560px) and a live
  widget preview on the right, sticky, showing launcher and open panel.

## States and messages
- **No answers yet (dashboard):** "Your bot doesn't know anything yet. Add your first
  answer or start from common questions." with both buttons.
- **No conversations yet:** "No chats yet. Once your bubble is on your website, every
  conversation shows up here." with a button to Install or Try it.
- **No unanswered questions:** a calm "Nothing waiting. Your bot answered everything
  this week." Not a celebration.
- **Bot doesn't know (widget):** honest wording, never a made-up answer: "Sorry, I don't
  have an answer for that yet. Would you like to leave your email so the team can reply?"
- **Business away / offline:** the reply-time line changes ("The team replies within a
  day") and the contact card asks for an email instead of promising a live person.
- **Typing / thinking:** a short "typing" indicator for at most a second or two; a
  matching bot answers instantly, so don't fake a long delay.
- **Sent contact details:** inline confirmation "Thanks, the team will email you at
  name@example.com" with the address shown so the visitor can spot a typo.
- **Errors (widget):** "Message not sent. Tap to retry." under the message; the text is
  never lost. If the widget can't load (wrong key, business turned it off), it simply
  doesn't show the launcher; never show a broken panel on someone else's website.
- **Install not detected:** "We haven't seen the bubble on your site yet. Check the code
  is before </body> and the page is published." with a re-check button.
- **Limits:** if a plan or rate limit stops the bot, the widget falls back to the contact
  card, and the dashboard shows a clear banner to the business.
- **Saving in forms:** "Saved" toast or inline label; unsaved-changes warning on leave.
- **Delete answer / account:** a confirm dialog naming what will be deleted; account
  deletion asks them to type the business name.

## What the leaders get right / the common mistakes to avoid
**Right:**
- The whole set-up fits in one sitting, guided by a checklist with visible progress.
- Testing the bot privately before visitors see it, with "add answer" right in the test.
- Turning real visitor questions (unanswered, unhelpful) into new answers in one click.
- Showing reply expectations honestly, and always giving the visitor a next step.
- A live preview next to every appearance setting.
- Labelling the bot as a bot.

**Mistakes:**
- A bubble that pops open by itself or plays sounds on every page load. Open only on tap;
  an optional one-line greeting tooltip at most, once per visit.
- Dead ends: "I don't understand" with no way to reach a person.
- Long pre-chat forms (name, email, phone) before the visitor can ask anything.
- A launcher that covers the site's own buttons or the cookie banner on phones.
- A panel that is not full screen on phones, or an input hidden by the keyboard.
- A dashboard opening on empty charts with no guidance.
- Fake typing delays that make a simple answer slow.
- Hiding which answer the bot used: the business can't fix what it can't see.

## Style: what this kind usually looks like, and where there is room to be different
- **Dashboard:** calm SaaS look: white or near-white surfaces, a light grey sidebar, one
  brand accent, 14px UI text, 8-12px radii, tables with generous row height (48-56px),
  very few shadows. Charts small and simple (a line of conversations per day, a ratio of
  answered vs not).
- **Widget:** friendly and rounder: 16px panel radius, 18-20px bubble radius, the
  business's own colour on the launcher, header and visitor bubbles. It must sit politely
  on ANY website, so it stays mostly neutral with one brand colour, and supports light,
  dark or "match the visitor's device".
- **Marketing site:** typically bright, with the live bubble as the hero element and
  real UI crops for the steps.
- **Room to be different:** a warmer, more human tone (written for shop owners, not
  support teams), the "unanswered questions" page presented as the heart of the product,
  plain words instead of support jargon ("chats" not "tickets", "answers" not "intents"
  or "knowledge base"), and a distinctive but still small launcher shape. Avoid robot
  mascots, gradients on every surface and sparkle icons.
