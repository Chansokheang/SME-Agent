# Site guide: CUSTOMER SUPPORT (help centres, AI answering desks, shared inboxes)

Studied: Intercom, Zendesk, Channel Talk, Help Scout, Decagon, Chatwoot, ElevenLabs

People come with a problem and want it solved in a minute: an answer they can trust, or a
person. Staff come to see who is waiting, reply, and fix what the assistant got wrong. The
leading products therefore have two faces: a very simple customer side that leads with a
question box, and a denser staff side that leads with the conversations needing someone. Both
share one record of each conversation. Design those two faces as one family, at two densities.
Sources: `research/customer-support-research.md` (December 2026). Sizes below are conventions
to start from, not any product's official spec. Never copy a product's name, words or look.

## What the first screen shows

**Customer side: a help centre or answering desk**
1. The business name and a short line such as "How can we help?" in the business's own words.
2. One large question or search box, 560-720px wide, focused on desktop. It is the biggest
   thing on the page.
3. Three suggested questions people really ask this business, as quiet buttons.
4. Below: topics (title + one line each), then the most-read answers. Show a section only when
   it has content. With a single topic, show its articles directly.
5. Always visible: how to reach a person, with opening hours or the usual reply time.

**Product home page, when the site sells a support service**
1. A headline saying what it does for whom, one supporting line, one main button, one second
   button at most.
2. A WORKING demo on the first screen or directly under it: a real question box on a sample
   business, with 3-5 sample questions. Label the sample business as made up. Offer voice as a
   second way to try it, never as autoplay.
3. How it works in three steps: give it your information, it answers with sources, your staff
   take over when needed.
4. What the staff see: one honest picture of the real inbox or overview.
5. Proof only if it is real: named customers, quotes, measured numbers with how they are
   counted. With none, leave this out and let the demo prove it.
6. Common questions (data, languages, set-up time, price), then the same main button again.

**Staff side: after signing in**
The first screen answers "does anyone need me?". Lead with people waiting and unanswered
questions, then the trend numbers. Staff with one business land inside it; only an operator
with several sees a list of businesses.

## The main flow, step by step

**Customer**
1. **Ask.** Type, tap a suggestion, or press call. No sign-in, no form first.
2. **See it working.** A short status line: "Checking the clinic's information...".
3. **Get the answer.** The direct answer in the first sentence, then details, then the sources
   it came from. Two to five sentences is usual.
4. **Check or continue.** Open a source, ask a follow-up, or mark it helpful / not helpful.
5. **Reach a person** at any moment. Ask only for what is needed to reply (name, phone or
   email, the message pre-filled from the conversation) and say why it is needed.
6. **Confirmation.** What was sent, who will reply, by which route, and roughly when. Keep the
   conversation on screen.

**Staff**
1. Open the waiting list -> open one conversation -> read the short summary and the whole
   conversation -> reply or phone -> mark done.
2. When the assistant was wrong or silent: open the question -> see which sources it checked ->
   add or correct an answer right there -> ask the same question again to test it.

This second loop is what makes a support site improve. Put an "Add an answer" button on every
unanswered question, with the question already filled in.

**Setting up**: add a website or document -> choose which pages -> watch it being read -> try
five real questions -> publish the desk. Show these as a short checklist until done.

## Navigation and structure

**Customer pages**: Home / Ask, topics and articles, Call (if there is voice), Contact,
Privacy. Header: logo, at most 3-4 links, one button. No staff links except a small "Log in".
A public desk for one business carries THAT business's name first; the software's name is small,
in the footer.

**Staff pages**, in a left sidebar of 220-248px, ordered by how often they are used:
- **Overview**
- **Inbox** / hand-overs, with a count of those waiting
- **Questions** (everything asked)
- **Knowledge**: Sources, FAQ
- **Settings**, and People for whoever manages sign-ins

With several businesses, a switcher sits at the top of the sidebar and the current business
name stays visible on every page. Keep the same page open when switching. Show counts only for
things that need action. "Open the public desk" is a permanent link near the top.

**Floating chat button** (only when the chat sits on another website): bottom right, 56px,
opening a panel about 380-400px wide and up to 640-700px high; full screen on phones. It must
never be the only way in: link the chat from the contact page and header too.

**Phones**: customer pages are one column with the question box docked at the bottom in a
conversation. Staff pages turn the sidebar into a drawer or a bottom bar of 4 items; the inbox
becomes list -> conversation -> details, one screen at a time with a clear back button. Staff
must be able to answer a hand-over entirely from a phone.

## The key components

**Answer with sources.** Plain text, no decoration. Under it a row "From: Price list, updated
3 Dec" where each source is a real link to the page or passage. Show customers only public
sources; staff may see all of them. For prices, hours and medical or legal facts, show the date
the source was last read. Never show a source that was not used.

**Assistant label.** "AI assistant" stays beside the name for the whole conversation, and
changes to the staff member's name when a person joins. System notes ("Minji joined") are
small, centred and look different from both.

**Ask for a person.** A text button near the question box, always there, not hidden behind a
menu or three failed tries. The assistant also offers it when it finds no answer, when someone
asks the same thing again, and for topics the business has set aside for staff.

**Staff inbox.** Three parts on desktop:
- *List*, 320-360px: name or "Visitor", one line of the latest message, time waiting, channel
  (chat, call, AI assistant), and a status word. Views above: Waiting, Mine, Done, All. The
  longest waiting comes first in Waiting; newest first elsewhere.
- *Conversation*, the widest part: oldest at the top, newest at the bottom, reply box docked.
  A short summary sits at the top: what they want, what was already tried, how to reach them.
- *Details*, 280-320px, can be closed: contact details, page they came from, language, sources
  used, earlier conversations.
With low volumes (under about 20 a day), a list and one detail page are enough.

**Reply or note.** One box, two clearly labelled tabs: "Reply to customer" and "Note for the
team". The note is tinted AND has an icon AND says "Only your team sees this"; its button says
"Add note", not "Send". Switching tabs must never turn note text into a customer message. A
tint alone is easily missed.

**Who is answering.** A line above the reply box says "The assistant is answering" or "You are
answering". Sending a staff reply pauses the assistant; a button gives the conversation back.

**Questions list.** One row per question: the question in the person's words, outcome, channel,
time. Filters for outcome, channel and period, plus search. "Not answered" is the first filter
and groups repeats: "Parking, asked 14 times". The detail page shows the question, the answer,
the sources used, the sources checked but not used, and the whole conversation.

**Outcomes**, with one word and one colour each, the same everywhere:

| Word | Means |
|---|---|
| Answered | An answer with a source was given |
| Not answered | Nothing suitable was found |
| Waiting for staff | Handed over, no reply yet |
| Done | Staff replied, or closed it |

Do not call something "solved" because the person left. If you count that, say "ended without
asking for staff" and keep it apart from "said it helped".

**Sources table.** Name, type (website, file, written answer), status, pages read, last read,
and a "..." menu (read again, turn off, remove). Statuses: Reading, Ready, Failed, Left out.
Adding a website is a short flow: address -> choose sections -> confirm, with exclusions and
other technical options folded under "More options". Failures give a plain reason and a fix:
"This page took too long to open. Try again". One failed page never marks the whole source as
failed: "42 read, 2 failed".

**Source detail.** The text exactly as it was read, beside a link to the original, the date,
an on/off switch, and the recent questions it helped answer.

**FAQ editor.** Question, answer, on/off, last edited by whom. Editing opens in place or in a
side panel about 480px wide. Beside it, "Try it" asks the desk the question and shows the result.
When the system proposes a change, show before and after, and the conversations behind it, with
Apply and Reject. Nothing is published without a person's yes.

**Overview.** People waiting (a link, not just a number), then 3-4 numbers for the period:
questions, share answered, hand-overs, time to first staff reply. Then one chart of questions by
day split by outcome, the top unanswered questions, and the most-used sources. Every number
opens the conversations behind it, and each rate says what it is a share of. Below about 30
questions, show counts ("18 of 24") instead of percentages.

**Voice call.** One page, one large round call button (72-88px) with a label. Before the first
call: it is an AI, whether the call is recorded, and that the microphone is needed. During the
call: the state in words (Connecting, Listening, Thinking, Speaking), a simple level animation,
the time, Mute, End call, and a live transcript. The caller can interrupt. A "Type instead" link
is always there. Afterwards: the transcript, its sources and a way to reach staff.

**Try it panel.** On settings and knowledge pages, a panel to test the desk as a customer, with
a second tab showing which sources and rules were used. Test questions stay out of the numbers.

**Doors for programs.** If AI assistants or other software may ask questions too, give them one
documentation page (a working example, the answer format, limits) and one page for keys (name,
created, last used, cancel; the full key shown once). Mark their questions with their own
channel name in lists, and return the same sources and dates a person would see.

## States and messages
- **Working**: name the step; after about 10 seconds say it is taking longer than usual.
- **No answer found**: "I couldn't find this in the clinic's information. Shall I pass it to
  the staff?" with the button right there. Never guess, never just "I don't understand".
- **Staff closed**: give the next opening time and take a message. Never promise a live person
  when nobody is there.
- **Handed over**: "Your message is with the team. They usually reply by 6 pm", and only if that
  is the business's real habit; otherwise give no time.
- **Connection lost**: keep the text, offer Retry, and restore the conversation on return.
- **Microphone blocked**: how to allow it in one line, plus "Type instead" and the phone number.
- **Urgent topics** (health, safety): the emergency number first, the answer second.
- **Empty inbox**: "Nobody is waiting". Calm, no cartoon. **No questions yet**: a link to the
  public desk and "Ask the first one yourself".
- **No sources yet**: one sentence and one "Add your website" button. The public desk stays
  closed until something has been read.
- **Reading in progress**: a live count, and "You can leave this page".
- **Out-of-date source**: warn staff when it was last read long ago; never delete everything
  because the website was down once.
- **Limit reached** (questions or minutes): tell staff before it happens; customers simply see
  the contact details.
- **Two staff, one conversation**: "Jisoo is replying" before the second person types.
- **Remove a source or sign-in**: say what will stop working, then confirm.

## What the leaders get right / the common mistakes to avoid

**Right**
- Trying it needs no account, and the sample questions are realistic.
- Help comes first, but a person is never hidden.
- The whole conversation travels with the hand-over, so nobody repeats themselves.
- Staff see why the assistant said something: sources, rules, reason for the hand-over.
- Failed answers become better knowledge in two or three clicks.
- Rates come with their definition.

**Mistakes**
- Hiding that it is an AI, or giving it a human name and photo.
- "Did that solve it?" loops that block the way to a person.
- A form before the first question, or asking for a phone number "just in case".
- A chat bubble covering the page's own buttons on phones.
- Answers with no source, or a source link that opens the home page.
- A staff home full of charts while three people wait for a reply.
- Counting everyone who gave up as a success.
- A note tinted so faintly that it gets sent to the customer by mistake.
- Technical words for staff: "ingestion", "embedding", "confidence 0.72". Say "Reading",
  "Ready", "Not sure".
- Invented customer logos, reply times or success rates.

## Accessibility and language
- The conversation is `role="log"`; announce "Answer ready" once, not every streamed word. Move
  focus into a chat panel when it opens and back to its button when it closes; Esc closes it.
- Status is always a word, never colour alone. Text contrast at least 4.5:1, touch targets at
  least 44px, everything in the inbox reachable by keyboard.
- Enter sends, Shift+Enter adds a line, and Enter is ignored while a Korean, Japanese or Chinese
  character is being composed. Show a live transcript for every call.
- Answer in the language of the question. Let Korean lines break between words
  (`word-break: keep-all`) and leave room for names and labels to grow in translation.

## Style: what this kind usually looks like, and where there is room to be different
- **Usual look**: white or soft neutral surfaces, one brand colour on the main button and links,
  a clear sans-serif, rounded message shapes (12-20px), hairline borders, almost no shadows.
  Staff screens are denser: 14px text, rows of 44-56px, colour kept for status.
- **Keep**: the question box as the hero, the three-part inbox, labelled statuses, the reply /
  note split, newest message at the bottom. People know these; changing them costs time.
- **Motion**: quiet. Messages rise in (about 200-250ms), panels slide (about 200ms), new inbox
  rows fade in without moving what someone is reading. Respect reduced motion.
- **Room to be different**: the customer side can carry real character through type, a strong
  background colour, the business's own photographs, the tone of the greeting, and how sources
  are drawn (a receipt, an index card, a margin note). The home page can be built around one live
  conversation instead of feature cards. Voice can have its own visual sign, if its states stay
  readable as words.
- **Avoid the stock look**: headset-wearing stock models, robot mascots, purple gradients with
  sparkles, floating fake chat bubbles, and a row of identical icon cards.
- A clinic, a shop and a city office should not sound the same: warm and careful for health,
  quick and light for shops, plain and formal for public services.
