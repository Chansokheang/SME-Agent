# Site guide: AI ASSISTANT (a website built around asking an assistant questions)

Studied: ChatGPT, Claude, Gemini, Perplexity, Microsoft Copilot, Le Chat

People come to ask something and get a useful answer fast, then come back to earlier
conversations. The leading products make the assistant itself the front page: a short
greeting, a big input box and a few suggestions, with history and workspaces in a side
panel. Everything else (settings, sharing, sign-in, building your own assistant) is
quiet and secondary. For a small business, the same shape fits an assistant that answers
from the business's own information, or one that a business sets up for its customers or
staff. Notes and sources: `out/research/ai-assistant-research.md` (Dec 2026). The chat
page itself is described in detail in the `chat` page guide; this guide covers the whole
site around it.

## What the first screen shows
- **The working assistant, not a marketing page.** A one-line greeting ("What would you
  like to know?" or the person's name when signed in), the composer centred slightly
  above the middle, and 3-5 quiet suggested questions written for THIS assistant's
  subject. The composer is focused on desktop.
- A slim top bar: the assistant's name or logo on the left, "Log in" and "Sign up" on the
  right when signed out, or the sidebar toggle and account when signed in.
- One small line under the composer saying what the assistant knows and that answers
  should be checked ("Answers come from [business]'s guides. Check anything important.").
- If the product needs explaining to newcomers (a paid service, a new idea), put a short
  "How it works" section BELOW the fold or on a separate About page, never above the
  composer. Big products keep marketing on a separate site; small ones can use one
  scrolling home page where the first screen is still the assistant.

## The main flow, step by step
1. **Ask:** type or tap a suggestion. Allowing 1-3 questions before sign-in, when the
   content is public, converts better than a sign-in wall (the largest product does this).
2. **Watch the answer arrive:** a status line ("Looking through the guides..."), then the
   answer grows in place; a Stop button replaces Send.
3. **Check it:** source chips at the end of sentences open the passage it came from.
4. **Follow up:** the composer docks at the bottom; suggestions for the next question may
   appear under the answer (2-3 at most).
5. **Keep it:** a soft prompt to sign up appears after the first answer or when they try
   to save, share or start a second conversation ("Sign up to keep this conversation").
   Their logged-out conversation carries over into the new account.
6. **Come back:** the sidebar lists past conversations by date; search finds old ones.
7. **Organise (optional):** group chats into projects with their own instructions and
   files; share a conversation as a read-only link.

## Navigation and structure
- **Pages:**
  - `/` new chat (the home page)
  - `/c/[id]` one conversation (stable URL, so it can be reopened and bookmarked)
  - `/projects` and `/projects/[id]` workspaces, if the product has them
  - `/share/[id]` public read-only view of a shared conversation
  - `/login`, `/signup`, `/reset-password`
  - Settings (a large dialog or `/settings`), Pricing (if paid), Help, Privacy, Terms
- **Sidebar (signed in), about 260px:** New chat (top, with a pencil/plus icon), Search,
  Projects (if any), then history grouped Today / Yesterday / Previous 7 days / Older,
  one truncated line per chat with a "..." menu on hover (Rename, Share, Move to project,
  Delete). Account at the bottom (name, plan, Settings, Help, Sign out). Collapses to a
  rail or hides (Ctrl/Cmd+B); the choice is remembered.
- **Top bar:** sidebar toggle, the conversation title, and on the right only Share and
  "...". Any picker (model, document set, mode) belongs inside the composer.
- **Phones:** the sidebar is a drawer from a menu icon top-left; a "new chat" icon
  top-right; the composer pinned to the bottom above the keyboard.
- **No marketing navigation inside the app.** Links to pricing and help live in the
  account menu.

## The key components
- **Composer:** a large rounded box (radius 24-28px) that grows up to about 200px, a
  "+" for files on the left, the send button (round, 32-36px) on the right that becomes
  Stop while answering. Placeholder names the subject ("Ask about our products").
- **Answer:** plain prose in a 720-768px column, no bubble, no avatar; markdown with
  small headings, real lists, scrollable tables, code blocks with Copy. The person's
  messages are grey right-aligned bubbles.
- **Sources:** inline chips ("Returns policy · p.2"), a hover/tap card with the quoted
  passage, an "N sources" row under the answer, and a side panel (desktop) or bottom
  sheet (phone) showing the passage highlighted.
- **Answer actions:** Copy, thumbs up/down, Try again, "..." (share, report). Hidden while
  writing; visible on the latest answer; on hover for older ones; always on touch.
- **History list:** dated groups, active item highlighted, rename in place, delete with a
  confirm that names the chat.
- **Search:** a command-palette dialog (Ctrl/Cmd+K) searching titles and message text,
  results showing the matching line.
- **Project / assistant set-up page:** the common shape is a form on the left (name,
  instructions "How should the assistant answer?", knowledge files with upload and status
  "Ready / Processing / Failed", 3-4 example questions) and a LIVE test chat on the right
  that uses the draft. Changes save as a draft; a clear "Publish" or "Save" applies them.
  Guidance under fields: files are for facts, instructions are for tone and rules.
- **Share dialog:** "Anyone with the link can view this conversation. Later messages
  won't be included." with Copy link and a note that deleting the chat removes the link.
  Settings lists all shared links with Delete.
- **Settings dialog:** a left tab list (General, Personalisation, Data, Account) and a
  right pane. General: theme (light, dark, match device), language. Personalisation:
  "What should the assistant know about you?" and memory on/off. Data: export, delete all
  chats, shared links, whether chats help improve the service. Account: email, password,
  delete account.
- **Sign-in:** a small centred card: continue with email (magic link or password), maybe
  one social provider, and a line on how chats are stored. No marketing beside it.

## States and messages
- **New user, no history:** the sidebar shows only "New chat" and a muted line "Your
  conversations will appear here".
- **Working:** shimmering status text, not bouncing dots; for longer jobs a collapsible
  "Checked 6 passages" row.
- **Can't answer from its sources:** say so plainly and suggest what to ask or who to
  contact. Never invent.
- **Error:** inline where the answer would be: "Something went wrong. Retry." The
  question and any draft are kept.
- **Limit reached (free questions, rate limit):** an inline card in the thread: what
  happened, when it resets, and one action (Sign up / Upgrade / Try later). The
  conversation stays readable.
- **Logged-out:** a small banner or inline prompt after the first answer: "Sign up to
  save this chat"; never a modal that blocks reading the answer.
- **Offline / connection lost:** a slim bar "You're offline. Your message will send when
  you're back." with the message kept.
- **Deleted or missing chat URL:** "This conversation doesn't exist or was deleted." with
  a New chat button.
- **Shared page:** a banner "This is a copy of a conversation shared by someone" plus
  "Start your own chat".
- **File uploads:** progress inside the file chip; unsupported or too large: an inline
  message on the chip with the limit stated.

## What the leaders get right / the common mistakes to avoid
**Right:**
- The tool is the home page; first answer within seconds of arriving.
- A calm, nearly colourless interface that lets the answers carry the page.
- Stop, Retry and Try again that never lose text.
- Stable URLs for every conversation; search across history.
- Workspaces where instructions and files sit beside a live test chat.
- Being honest about limits, data use and when to double-check.

**Mistakes:**
- A marketing hero with a "Get started" button in front of the assistant.
- Forcing sign-up before the first question when the content is public.
- A grid of 6-8 generic suggestion cards with emoji; or "How can I help you today?"
  untouched.
- Messenger look with avatars and bubbles on both sides; robot mascots; purple glow.
- Full-width text lines on large screens.
- Citations that open nothing; answers that guess instead of saying "I don't know".
- Modals for limits that hide the conversation; toasts for errors that lose the message.
- Settings scattered across pages; no way to delete chats or the account.

## Style: what this kind usually looks like, and where there is room to be different
- **Usual:** near-monochrome surfaces (white or warm off-white in light, near-black or
  dark grey in dark), a tinted sidebar separated by tone, the brand colour only on links,
  focus rings and the active item. A clean sans for the interface at 14px, answer text
  15-16px with line-height about 1.6. Large radii on the composer and bubbles, 8-12px on
  cards and code. Almost no shadows. A designed dark mode is expected.
- **Room to be different:** the greeting and empty state (a warm line, a subtle themed
  background, the business's own imagery behind the greeting), a serif for answers to
  give a "reading" feel, a distinctive but calm brand colour on the send button, and
  suggestion wording that sounds like the business. Keep the layout itself familiar;
  personality goes into type, colour, words and small details, not into moving the
  composer or the sidebar.
