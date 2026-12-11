# Customer-support chat services: research notes (as of Dec 2026)

Scope: services that give a business a chat bubble for its own website plus a dashboard
where the business sets up answers and reads conversations. Products studied: Intercom
(Messenger and its AI agent), Zendesk (Messaging Web Widget), Crisp, Tidio (with its AI
agent), Help Scout (Beacon), Chatbase, SiteGPT, and the open-source Chatwoot. Only public
help centres, product pages and accessibility guides were read. Nothing was signed in to.

Legend: "(src: X)" = read in that source. "(inferred)" = my synthesis from several sources
or from common observation of live widgets. "Majority" = at least 4 of the 8 products.

Number caveat: none of the vendors publish pixel specs for the bubble or window. The sizes
below (launcher 56-64px, window about 380 x 640-700px) are conventions seen in open-source
widgets and vendor CSS examples, not official specs.

## Sources
- [IC-MSG] Intercom, Set up and customize the Messenger: intercom.com/help/en/articles/6612589-set-up-and-customize-the-messenger
- [IC-BASICS] Intercom, Customize the Messenger basics (launcher position, mobile): intercom.com/help/en/articles/178-customize-the-intercom-messenger
- [IC-HOME] Intercom blog, Product thinking behind the Messenger home screen: intercom.com/blog/product-thinking-behind-messenger-home
- [IC-FIN] Intercom help and community on handing over from the AI agent to people: intercom.com/help/en/articles/8286630-deploy-fin-ai-agent-over-chat, community.intercom.com threads on office hours and "talk to human"
- [ZD] Zendesk, Configuring the name and appearance of the Web Widget: support.zendesk.com/hc/en-us/articles/4500747797914; Zendesk community posts on full-screen widget on iOS
- [CRISP] Crisp help: help.crisp.chat (chatbox colour, welcome message, customise chatbox); docs.crisp.chat Web SDK (`setPosition`)
- [TIDIO-INST] Tidio help, manual install and verification: help.tidio.com/hc/en-us/articles/5378348485660; Webflow integration page
- [TIDIO-AI] Tidio help, AI agent section, Suggestions (unanswered questions) and Playground: help.tidio.com/hc/en-us/sections/12154776323612, /articles/24182486548892
- [HS] Help Scout, Work with Beacon modes: docs.helpscout.com/article/1296-work-with-beacon-modes
- [CB] Chatbase docs, Activity page: chatbase.co/docs/user-guides/chatbot/activity
- [SG] SiteGPT docs, First week / fix a wrong answer: sitegpt.ai/docs/get-started/first-week, sitegpt.ai/docs/guides/answers/fix-a-wrong-answer
- [CW] Chatwoot, Widget customization: chatwoot.com/features/widget-customization
- [GOVUK] GOV.UK accessibility blog, Patterns for accessible webchats: accessibility.blog.gov.uk/2016/12/09/patterns-for-accessible-webchats/
- [A11Y-W] Widget accessibility guides found via search (Orange a11y guidelines on chatbots, BOIA, Genesys widget accessibility docs)
- [CSS] Open widget stylesheets and config docs (Joinchat 60px button, Chat Thing, Salesforce legacy 320 x 498 window)

## 1. What the product is, in two halves
- Every product has two surfaces: the **widget** (bubble + chat window on the business's
  site, used by visitors) and the **dashboard** (used by the business). (src: all)
- Set-up flow is the same everywhere: add knowledge -> test it in a private chat -> install
  on the site -> watch conversations and fix gaps. Tidio states it as four steps: add
  knowledge, test in the Playground, activate on channels, then extend. (src: TIDIO-AI;
  same order in SG "first week", CB)
- Marketing pages for these products lead with "answers visitors 24/7", a live widget
  demo on the page itself, and a 3-step "how it works". (inferred from product pages)

## 2. The widget: launcher
- A round launcher fixed to the bottom-right corner is the default in every product;
  left is an option. (src: IC-BASICS, CRISP `setPosition("left")`, CW "Right selected")
- Side and bottom spacing are adjustable (Intercom), because the bubble collides with
  cookie banners and mobile action buttons. (src: IC-BASICS; Intercom community thread on
  the launcher overlapping iOS Safari buttons)
- On mobile Intercom keeps the launcher bottom-right regardless of setting. (src: IC-BASICS)
- Size: around 56-64px. Joinchat's default is 60px; a widget stylesheet uses 60 x 60.
  Zendesk's launcher size is fixed. (src: CSS, ZD) Convention: 56-60px.
- Expanded launcher: a pill with a short label ("Chat with us") is an option in Chatwoot
  (`launcherTitle`), Zendesk (optional text next to the button) and Intercom (text
  launcher, long text truncated). (src: CW, ZD, IC-BASICS)
- Shape: circle by default; Zendesk offers square with adjustable corner or circle. (src: ZD)
- The launcher shows an unread count badge when a reply arrives (inferred from common
  observation; [A11Y-W] says the count must be in the accessible name too).
- Businesses can hide the default launcher and open the chat from their own button.
  (src: TIDIO-INST Webflow guide, IC-BASICS custom launcher)

## 3. The widget: window
- Opens as a panel anchored above the launcher, about 360-400px wide and 600-700px tall,
  with a large radius and a shadow; the launcher turns into a close (down-chevron or X)
  button. (inferred; Salesforce legacy default 320 x 498 is the small end, src: CSS)
- Phones: the window goes full screen. Zendesk users report iOS full-screen problems and
  Zendesk shipped a fix for widget height on small screens. (src: ZD) -> use `100dvh` and
  keep the input above the keyboard (inferred).
- Header: business logo or name, a short greeting heading and a tagline with reply time,
  e.g. "We typically reply in a few minutes". (src: CW; IC-MSG "Reply expectations")
- Intercom splits the widget into "spaces" (Home, Messages, Help, News...) with a tab bar
  at the bottom; Home is built from small cards ("apps"): recent conversation, article
  search, status notice. (src: IC-MSG, IC-HOME)
- Intercom found people use help content before typing, so search sits above the
  conversation area, and recent conversations show only the last 3 days because over 95%
  of interaction happens within 24 hours of the last message. (src: IC-HOME)
- Help Scout Beacon modes: "Self service" (articles first, contact second), "Neutral"
  (side by side), "Ask first" (contact first). With AI answers on, only Self service and
  Neutral remain. (src: HS) -> the industry leans to "answer first, person second".
- Option to "launch directly into a conversation" instead of a Home screen. (src: IC-MSG)
  For a small FAQ bot with no articles, launching straight into the chat is simpler
  (inferred).
- Theme: light, dark or match system; brand colour applied to launcher, header, buttons,
  visitor message highlight. (src: IC-MSG, CW dark mode "Auto" recommended)
- Customisable welcome message, languages (Intercom up to 45), fonts, logo, team avatars
  show/hide. (src: IC-MSG, CRISP)
- "Special notice" banner for slower replies (holidays). (src: IC-MSG)
- Privacy notice in the widget is an option. (src: IC-MSG "privacy policy notice")
- Widget features commonly on: email collection, emoji, file attachments, pop-out
  window. (src: CW)

## 4. The widget: conversation
- Visitor messages right-aligned in the brand colour; bot/agent messages left-aligned in
  a neutral bubble with a small avatar or name label. This is a messenger look, unlike AI
  assistants, and it is what visitors expect in a support widget. (inferred; consistent
  with every widget studied)
- The bot is labelled as a bot (Intercom has a separate AI agent name/label; Tidio,
  Chatbase name the bot). (src: IC-MSG "Fin AI Agent label")
- Quick-reply buttons / suggested questions under the welcome message (inferred from
  common observation; Tidio Playground "pick example questions" src: TIDIO-AI).
- Answers show sources/links where they came from (Tidio Playground "check the sources
  behind each answer"). (src: TIDIO-AI)
- Feedback on each answer (thumbs up/down) feeds the dashboard filter "User Reactions:
  Negative". (src: SG; CB filter "Feedback")
- When the bot can't answer: offer a person / leave contact details. Intercom can "Collect
  more information when a customer asks to speak to the team"; out of hours, businesses
  want the bot to collect details instead of escalating to nobody. (src: IC-FIN) SiteGPT
  recommends giving a contact route when the bot can't help. (src: SG)
- Reply-time expectations shown both in office hours and when offline. (src: IC-MSG)

## 5. Install
- One script snippet, placed before `</body>`, loads asynchronously. (src: TIDIO-INST)
- The install screen checks the site and shows "checking" until the widget is detected,
  then "activated". (src: TIDIO-INST)
- Separate step-by-step tabs per site builder (WordPress, Wix, Shopify, Webflow...).
  (src: TIDIO-INST)
- "Limit trusted domains" setting for security. (src: IC-MSG)

## 6. Dashboard
- Navigation (majority): Home/overview, Inbox or Conversations, Bot knowledge (Q&A,
  sources), Test/Playground, Widget settings (appearance), Install, Analytics, Settings/
  account. (inferred from CB, SG, TIDIO-AI, IC-MSG)
- Conversations list: filters by date, channel, state, feedback, sentiment, confidence
  score; full-text search; export JSON/CSV/PDF. (src: CB)
- Conversation detail: the transcript plus a "Details" panel (contact, source, status,
  message count, country, page the chat started on "Embedded on", ID). (src: CB)
- "Revise answer" on any bot reply: shows question, bot reply, a field for the expected
  answer; saving creates a Q&A entry; "Matched Q&A" link opens the entry that was used.
  (src: CB) SiteGPT equivalent: "Incorrect? Modify bot's answer!" (src: SG)
- Unanswered questions: Tidio "Suggestions" lists live-chat questions the AI couldn't
  answer, to add answers or dismiss. (src: TIDIO-AI) SiteGPT has an "Unanswered questions"
  analytics panel. (src: SG) Adobe and BotPenguin have the same list (search results).
- Test chat inside the dashboard: Tidio Playground, SiteGPT "Chat with your chatbot".
  When the bot doesn't know, an "Add answer" button appears right in the test chat.
  (src: TIDIO-AI, SG)
- Recommended routine: read conversations a few days after launch, filter negative
  feedback, fix wrong answers, check unanswered questions, add content, retest. (src: SG)
- A per-conversation "Pause" (stop the bot replying) exists in Chatbase. (src: CB)

## 7. Accessibility of the widget
- Launcher is a real button with a name that reflects state ("Open chat, 1 unread").
  (src: A11Y-W)
- On open, focus moves into the panel; Escape closes it; focus returns to the launcher.
  (src: A11Y-W)
- One polite live region announces new messages; not aria-live on every message;
  assertive only for errors. (src: A11Y-W, GOVUK)
- Wrap the widget in a labelled region; descriptive labels ("Minimise the chat" rather
  than "Hide"); input has a label; never convey anything by sound alone. (src: GOVUK)

## 8. What the leaders share (the pattern to follow)
1. Bottom-right round launcher, unread badge, opens a tall panel above it; full screen
   on phones. (src: IC, ZD, CRISP, CW)
2. Panel header: brand, a one-line greeting, a reply-time line. (src: CW, IC-MSG)
3. Self-help first, a person second, never a dead end. (src: HS, IC-HOME, IC-FIN)
4. Dashboard loop: knowledge -> test -> install -> read conversations -> fix gaps.
   (src: TIDIO-AI, SG, CB)
5. Every bot reply in the dashboard can be corrected in place, and the correction becomes
   knowledge. (src: CB, SG, TIDIO-AI)

Where they differ: Intercom's multi-space Home (tabs, cards) suits big companies with
help centres; Crisp, Tidio, Chatbase open straight into a chat. For small-business sites,
opening into the chat with 3-4 suggested questions is better (inferred).
