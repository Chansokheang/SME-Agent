# Research notes: CUSTOMER SUPPORT sites

Scope: websites that answer a business's customers (by help articles, AI chat, AI voice and
staff) and give staff a place to run it. Products studied, as of December 2026: Intercom
(with its Fin AI agent), Zendesk, Channel Talk (with its ALF agent), Help Scout, Decagon,
Chatwoot, ElevenLabs Agents (voice widget only).

How it was read: public help centres, product pages, one open-source theme template, and UX
research articles. No sign-in, so staff screens are known from their documentation, not from
using them. Several pages were read through a search summary rather than in full; those are
marked "(summary)" in the source list.

## Sources
- [FIN-INBOX] Intercom, AI conversations in the inbox: https://www.intercom.com/help/en/articles/7860256-fin-conversations-in-the-inbox
- [FIN-REPORT] Intercom, AI agent report: https://www.intercom.com/help/en/articles/7837533-fin-ai-agent-report
- [FIN-SYNC] Intercom, sync and manage websites: https://www.intercom.com/help/en/articles/9357945-sync-and-manage-websites
- [FIN-ESC] Intercom developer docs, escalation (summary): https://developers.intercom.com/docs/references/preview/rest-api/api.intercom.io/fin-agent/escalatefinconversation
- [FIN-HOME] Fin product site: https://fin.ai
- [IC-ASSIGN] Intercom, assigning conversations: https://www.intercom.com/help/en/articles/6561699-hand-over-conversations-from-fin-ai-agent-to-your-support-team
- [IC-MSGR] Intercom, set up the messenger: https://www.intercom.com/help/en/articles/6612589-set-up-and-customize-the-messenger
- [IC-SEARCH] Intercom, articles in the messenger (summary): https://www.intercom.com/blog/announcing-new-articles-messenger-self-serve-support
- [ZD-WORK] Zendesk, agent workspace: https://support.zendesk.com/hc/en-us/articles/4408821259930
- [ZD-LAYOUT] Zendesk, before and after the agent workspace (summary): https://support.zendesk.com/hc/en-us/articles/4882193306394
- [ZD-NOTE] Zendesk community, note colour (summary): https://support.zendesk.com/hc/it/community/posts/4409217497626-How-to-change-the-Internal-Note-background-color-
- [ZD-THEME] Zendesk open-source help centre theme, home template: https://github.com/zendesk/copenhagen_theme
- [CT-DEPLOY] Channel Talk, deploy settings: https://docs.channel.io/help/en/articles/Deploy-Setting-ALF-v2-e9dbb764
- [CT-SUGG] Channel Talk, suggestions: https://docs.channel.io/help/en/articles/Suggestions-9655a2c6
- [CT-PAGE] Channel Talk, product page: https://channel.io/en/alf-customer
- [HS-BEST] Help Scout, AI answers best practices: https://docs.helpscout.com/article/1771-ai-answers-best-practices
- [HS-HAND] Third-party article on Help Scout escalation (summary, not official): https://www.eesel.ai/blog/help-scout-ai-escalation-to-human
- [DEC-VOICE] Decagon, voice product page: https://decagon.ai/product/voice
- [CW-NOTE] Chatwoot, private notes: https://www.chatwoot.com/features/private-notes
- [EL-WIDGET] ElevenLabs, widget customisation: https://elevenlabs.io/docs/eleven-agents/customization/widget
- [NNG-CHAT] Nielsen Norman Group, customer-service chat: https://www.nngroup.com/articles/chat-ux
- [NNG-BOT] Nielsen Norman Group, dimensions of AI chatbots: https://www.nngroup.com/articles/dimensions-of-ai-chatbots
- [MDN-LOG] MDN, ARIA log role (summary): https://developer.mozilla.org/docs/Web/Accessibility/ARIA/Reference/Roles/log_role

## Product home pages
- Short headline, one line under it, one or two buttons: "View demo" + "Start free trial"
  (src: [FIN-HOME]), "Get a demo" (src: [DEC-VOICE]), "Get Started" (src: [CT-PAGE]).
- All three let a visitor try or hear the product: a voice demo with sample customer questions
  (src: [FIN-HOME]); a "try chatting" demo with five sample prompts such as order
  cancellation and shipping status (src: [CT-PAGE]); pick an industry and receive a test call
  (src: [DEC-VOICE]).
- Proof follows: customer logos, resolution rate, customer quotes (src: [FIN-HOME],
  [DEC-VOICE], [CT-PAGE]). Channel Talk prints the definition of its rate beside the claim
  (src: [CT-PAGE]). A small business without such numbers must leave them out (inferred).
- The main button repeats at the end of the page (src: all three).

## Help centre home
- Open-source default theme order: search, categories (title + description), promoted
  articles, community, recent activity. Promoted, community and activity are shown only when
  they exist. With one category, its sections are shown instead (src: [ZD-THEME]).
- Search comes before messaging: results appear live while typing (src: [IC-SEARCH]).

## The customer's chat
- The messenger has a Home space plus Messages, Help, Tickets and others; Messages cannot be
  turned off (src: [IC-MSGR]). Home can show a logo, teammates' pictures and a coloured header.
- The launcher sits at a bottom corner (src: [IC-MSGR]); bottom right is the expected place,
  but a floating button must not be the only route, and the contact page should link to chat
  (src: [NNG-CHAT]).
- Up to three suggested questions as buttons under a greeting (src: [CT-DEPLOY]).
- Source labels under answers are a setting; customers only see sources that are published
  articles or website pages, staff always see them (src: [CT-DEPLOY]).
- Say it is a bot from the start, with a lasting label (src: [NNG-CHAT], [NNG-BOT]). Explain
  limits when they matter, with the next step (src: [NNG-BOT]).
- Skip small talk; tell apart user, agent and system messages; timestamps; realistic waiting
  times; transcript; keep the conversation when the connection drops (src: [NNG-CHAT]).

## Reaching a person
- Never block an explicit request for a person; also offer one when the answer fails or the
  person rephrases the same question. Too-early hand-over also costs trust (src: [NNG-BOT]).
- Three documented Help Scout triggers, according to a third party: a topic the owner excluded,
  a request for a human, no answer found (src: [HS-HAND]). Help Scout itself advises excluding
  topics that always need judgement, such as billing disputes (src: [HS-BEST]).
- With a person available: a connect button. Without: a message saying staff connection is not
  available (src: [CT-DEPLOY]). Reply time in office hours, and when the team is back outside
  them (src: [IC-MSGR]).
- Do not make people repeat themselves (src: [NNG-CHAT]). One documented hand-over gives staff
  an AI summary as an internal note (src: [FIN-ESC]).

## Staff inbox
- Ready-made views for AI conversations: All, Resolved, Escalated & Handoff, Pending, Negative
  score (src: [FIN-INBOX]). Teams add their own filters.
- "Resolved" includes people who left without asking for staff (src: [FIN-INBOX]), and reports
  split confirmed from assumed (src: [FIN-REPORT]). Showing the split is the honest choice
  (inferred).
- Ticket layout: conversation in the main area, newest message at the bottom, composer below;
  customer details, knowledge and apps in a panel on the right (src: [ZD-WORK], [ZD-LAYOUT]).
- Conversation list to the left of the open conversation is the usual inbox layout (inferred:
  a convention, the pages read did not give measurements).
- Reply and internal note are two modes of one composer, shown with a yellow or amber
  background (src: [ZD-NOTE], [CW-NOTE]). Colour alone fails: Zendesk users report the tint is
  hard to see and a colour-blind agent could not tell them apart (src: [ZD-NOTE]). Chatwoot adds
  the words "Private Note" and "Only visible to your team" (src: [CW-NOTE]).
- Assigning does not stop the AI; a staff message does (src: [FIN-INBOX]).

## Knowledge sources
- Add-website steps: address, choose sections, advanced options, audience, review, sync
  (src: [FIN-SYNC]).
- Page statuses: Syncing, Live, Excluded, Failed. History columns: date, status, synced,
  excluded and failed counts, duration, started by (src: [FIN-SYNC]).
- Failures have named reasons: timeout, blocked, not found, duplicate (src: [FIN-SYNC]).
- Page detail: type, language, created, last updated, on/off for the AI, public link, the
  conversations that used it (src: [FIN-SYNC]).
- Re-sync is usually weekly and can be run by hand (src: [FIN-SYNC]). In Help Scout, outside
  sources do not refresh by themselves (src: [HS-BEST]), so always show the last-read date
  (inferred).
- A large share of pages vanishing in one run does not delete them all (src: [FIN-SYNC]).
- Focused sources beat a whole website (src: [HS-BEST]).

## Improving answers
- Route: open reports, sort by outcome, read the whole conversation, add the missing fact, test
  several phrasings (src: [HS-BEST]).
- Suggestions drawn from badly handled conversations, ranked High / Medium / Low, shown as a
  before/after comparison with the number of conversations behind each, then Apply or Reject
  (src: [CT-SUGG]).
- Preview offers chat or call, the customer's view, and a log of what was used (src: [CT-DEPLOY]).

## Reports
- Three headline numbers: deflection, resolution, experience score; then involvement by channel,
  outcomes, content performance table, score reasons (src: [FIN-REPORT]).
- Also: engagement to resolution funnel, top 20 most-used knowledge (src: [CT-PAGE]).
- Community users complain that totals cannot be opened to the conversations behind them; the
  content table's counts are indeed not clickable (src: [FIN-REPORT] for the latter; the
  complaint itself was seen only as a search title).

## Voice
- Labels for start, end, listening and speaking; a mute button; live transcript; terms shown
  before the first call; feedback during or after; voice, voice + text, or text mode
  (src: [EL-WIDGET]). Mute and transcript are optional there; a small business site should
  always have both (inferred).
- Interruptions and hand-over to staff are headline voice features (src: [DEC-VOICE]).

## Accessibility
- `role="log"` announces new messages politely (src: [MDN-LOG]). Focus handling in the chat
  window follows ordinary dialog practice (inferred).

## Conventions, not official specs
Every pixel width, size, spacing and motion timing in the guide is a convention or our own
recommendation (inferred). So are the tables of words, the phone layouts of staff screens, the
first-screen order of the overview, and rules for AI assistants as callers.
