# AI-assistant websites: research notes (as of Dec 2026)

Scope: whole WEBSITES built around a conversational assistant (not only the chat page):
public front door, sign-in, the chat app, history, projects/workspaces with instructions
and files, settings, sharing, and the "make your own assistant" builders. Products studied:
ChatGPT, Claude, Gemini, Perplexity, Microsoft Copilot, Le Chat (Mistral), plus the
assistant builders inside them (ChatGPT GPTs, Claude Projects, Perplexity Projects
(formerly Spaces)). Page-level chat layout research is reused from Stackee's earlier notes
(`pipeline/patterns/research/chat-research.md`, Nov 2026) and only summarised here.
Only public help centres, product announcements and press coverage were read.

Legend: "(src: X)" = read in that source. "(inferred)" = my synthesis or common
observation. Numbers (widths, radii) are conventions from open-source clones, not
official specs.

## Sources
- [CHAT-R] Stackee chat page research, Nov 2026 (sources inside: Vercel chatbot template,
  assistant-ui, AI Elements, aiuxplayground and ai-design-patterns teardowns, Gemini help)
- [OAI-LOGOUT] OpenAI help, The ChatGPT home page / using ChatGPT without an account:
  help.openai.com/en/articles/9125172; 2024 launch coverage (Engadget, TechCrunch)
- [OAI-SHARE] OpenAI help, Sharing conversations / shared links FAQ:
  help.openai.com/en/articles/7943621, help.openai.com/en/articles/7925741
- [OAI-GPT] OpenAI help, Creating and editing GPTs / Knowledge in GPTs:
  help.openai.com/en/articles/8554397, help.openai.com/en/articles/8843948
- [OAI-PROJ] OpenAI help, ChatGPT Projects: help.openai.com/en/articles/7925741-chatgpt-projects
- [CL-PROJ] Claude help, What are projects? / Add content to projects:
  support.claude.com/en/articles/9517075, /9519177; anthropic.com/news/projects
- [PPLX-SP] Perplexity help, What are Spaces (now Projects):
  intercom.help/perplexity-ai/en/articles/10352961-what-are-spaces
- [MS365] Microsoft 365 blog, new design for Microsoft 365 Copilot (May 2026)
- [GEM-UI] 9to5google / Android Central coverage of Gemini web and app redesigns
- [MISTRAL] help.mistral.ai Le Chat capabilities overview

## 1. Site structure
- The public front door and the app are the same page for the leaders: the root URL
  opens a working composer. ChatGPT lets people chat logged out in supported countries,
  with optional "Log in" / "Sign up" buttons rather than a gate; logged-out users get one
  conversation at a time, kept only for the session, and some features (sharing, voice)
  need an account. (src: OAI-LOGOUT)
- Claude, Gemini, Copilot require or strongly push sign-in; their marketing lives on a
  separate product site with a "Try it" button. (inferred from common observation)
- Pages that exist across the leaders (majority, inferred): chat (new + each
  conversation by URL), history/search, projects or spaces, settings (general,
  personalisation, data controls, account), shared-conversation public view, sign-in,
  pricing/upgrade, help, legal.

## 2. App shell
- Left sidebar about 256-280px: New chat, Search, primary sections (Projects, GPTs/Gems,
  library), history list, account at bottom; collapses to rail or off-canvas.
  (src: CHAT-R)
- Slim top bar: sidebar toggle, title or model picker, Share and "..." on the right; the
  model/tools picker is moving into the composer (Gemini, Copilot, Vercel template).
  (src: CHAT-R, GEM-UI, MS365)
- Reading column 720-800px; user turns as grey right-aligned bubbles; assistant turns as
  plain prose with no bubble and no avatar. (src: CHAT-R)
- Composer: large rounded box, grows to about 200px, send becomes Stop. Centred with a
  greeting on a new chat, docked at the bottom after the first message. (src: CHAT-R)
- Microsoft's 2026 Copilot redesign: a quieter, "more buttoned-up" look, a sidebar that
  expands and contracts, and tools shown according to the task. (src: MS365)

## 3. Workspaces: projects, spaces, custom assistants
- Claude Projects: a project has its own instructions and a knowledge panel on the right
  of the project page; files uploaded there are used across all chats in that project;
  each project has its own memory; free accounts can create up to five. Sharing projects
  is a team-plan feature with viewer/editor roles. (src: CL-PROJ)
- Perplexity Spaces, renamed Projects in July 2026: group threads and files by topic,
  instructions up to 8,000 characters, files added through a context icon, threads can be
  added from history via "...". (src: PPLX-SP)
- ChatGPT Projects group chats with shared files and instructions. (src: OAI-PROJ)
- ChatGPT GPT builder: two modes, a conversational "Create" mode and a "Configure" form
  (name, description, instructions, conversation starters, knowledge files, capabilities)
  with a live Preview chat beside it; drafts save automatically, "Update" publishes.
  OpenAI advises: knowledge for reference material, instructions for rules and tone.
  Up to 20 files. OpenAI says it plans to retire custom GPTs in favour of plugins for
  some workspaces (Dec 2026). (src: OAI-GPT)
- Shared pattern: **instructions + knowledge files + example questions + a live test
  chat beside the form**. (inferred from OAI-GPT, CL-PROJ, PPLX-SP)

## 4. Sharing
- Share from the sidebar "..." or a Share button top-right; creates a public read-only
  link; personal links are snapshots; deleting the chat deletes the link; a settings page
  ("Data controls > Shared links > Manage") lists and deletes links. Continuing from a
  shared link creates a separate private conversation for the viewer (newer docs; older
  FAQ said deprecated). (src: OAI-SHARE)
- The public shared page shows the conversation read-only with the product's header and
  a "Sign up / Try it" call to action. (inferred)

## 5. Settings
- Common sections: General (theme light/dark/system, language), Personalisation (custom
  instructions, memory on/off), Data controls (history, shared links, export, delete),
  Account, Plan/billing. Memory is on by default for Claude Free/Pro/Max. (src: CL-PROJ,
  OAI-SHARE "Data controls"; rest inferred)
- Settings open as a large modal with a left tab list in ChatGPT and Claude (inferred
  from common observation).

## 6. Trust and safety messaging
- One-line disclaimer under the composer ("can make mistakes, check important info").
  (src: CHAT-R)
- Logged-out queries may be used to improve models by default; extra safeguards apply.
  (src: OAI-LOGOUT) -> data use must be explained near sign-in and in settings (inferred).
- Citations: inline chips, hover card with excerpt, "N sources" row, sources side panel.
  Gemini "double-check" colours claims as supported or not. (src: CHAT-R)

## 7. What the leaders share
1. The tool is the front page: a composer and a short greeting, no hero. (src: CHAT-R,
   OAI-LOGOUT)
2. Sidebar with new chat, search, workspaces, dated history, account. (src: CHAT-R)
3. Workspaces bundle instructions + files + chats. (src: CL-PROJ, PPLX-SP, OAI-PROJ)
4. Build-your-assistant = a form beside a live preview chat. (src: OAI-GPT)
5. Public read-only share links, managed in settings. (src: OAI-SHARE)
6. Near-monochrome UI, brand colour in small places, dark mode. (src: CHAT-R, MS365)

Where they differ: logged-out use (ChatGPT yes, others mostly no); where the model
picker lives (top bar vs composer); history grouped by date vs one recency list. For a
small business assistant: allow a few questions before sign-in if the content is public,
put any picker in the composer, and use date-grouped history (inferred).
