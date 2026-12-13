# Research notes: PERSONAL TOOL sites (one owner, often self-hosted or run locally)

Scope: how well-loved single-user / self-hosted personal tools are set up and laid out:
first start, sign-in, home, adding data, AI settings, backups.
Products studied: Actual Budget, Firefly III, Paperless-ngx, Immich, Mealie, Open WebUI,
plus the Ink & Switch local-first principles. Researched December 2026.
Public pages only. Some official doc pages blocked fetching (Paperless-ngx usage page
returned 403); search summaries of those pages were used instead and marked.

## Sources
- [ACTUAL-GH] Actual Budget repository: https://github.com/actualbudget/actual
- [ACTUAL-ELF] ElfHosted Actual guide: https://docs.elfhosted.com/guides/apps/self-host-actual-budget/
- [ACTUAL-XC] xCloud self-host guide: https://xcloud.host/self-host-actual-budget/index.md
- [FF-FIRST] Firefly III first steps: https://docs.firefly-iii.org/tutorials/finances/first-steps/
- [FF-ACC] Firefly III first accounts: https://docs.firefly-iii.org/tutorials/finances/first-accounts/
- [FF-FAQ] Firefly III general FAQ: https://docs.firefly-iii.org/references/faq/firefly-iii/general/
- [PL-DOCS] Paperless-ngx docs home: https://docs.paperless-ngx.com
- [PL-USAGE] Paperless-ngx usage overview (seen via search summary): https://docs.paperless-ngx.com/usage
- [PL-CHANGE] Paperless-ngx 1.5 changelog: https://paperless-ngx.readthedocs.io/en/ng-1.5.0/changelog.html
- [IM-POST] Immich post-install steps: https://docs.immich.app/install/post-install
- [IM-QS] Immich quick start: https://immich.app/docs/overview/quick-start/
- [MEALIE-AI] Mealie AI providers / OpenAI: https://docs.mealie.io/documentation/getting-started/installation/open-ai
- [MEALIE-OLLAMA] Mealie discussion on Ollama: https://github.com/mealie-recipes/mealie/discussions/4541
- [OWUI-CONN] Open WebUI connect a provider: https://docs.openwebui.com/getting-started/quick-start/connect-a-provider.md
- [OWUI-OLLAMA] Open WebUI starting with Ollama: https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/starting-with-ollama
- [OWUI-SET] Open WebUI settings: https://docs.openwebui.com/getting-started/settings
- [LOCALFIRST] Ink & Switch, Local-first software: https://www.inkandswitch.com/essay/local-first/

## Findings

### First start and sign-in
- Actual Budget: first visit asks to set a server password; there are no user accounts
  (src: [ACTUAL-ELF], [ACTUAL-XC]). Guides warn that whoever opens it first can set the
  password (src: [ACTUAL-ELF]).
- Firefly III opens registration only for the first user, then a short opening wizard
  before the home page (src: [FF-FIRST], [FF-FAQ]).
- Immich: the first person to register becomes the admin via a "Getting started" button;
  after sign-in a short onboarding covers theme, language, privacy and mobile app
  (src: [IM-POST], [IM-QS]).
- Shared pattern: **one-time owner setup on first launch, then a plain password sign-in;
  no sign-up page afterwards** (inferred from the three).

### Home
- Paperless-ngx dashboard shows saved views chosen by the user, plus an upload button,
  and a file can be dropped anywhere in the app (src: [PL-USAGE] via search summary).
  Lists refresh live as new documents finish processing (src: [PL-CHANGE]).
- Firefly III home greets with overview after the wizard; accounts and budgets have their
  own pages (src: [FF-FIRST], [FF-ACC]).
- Shared pattern: the home is the owner's own numbers and the one most frequent action;
  no marketing (inferred).

### Adding data, background processing, AI
- Paperless-ngx runs OCR only when needed, and the extracted text feeds search and
  automatic matching (src: [PL-USAGE]). Uploads become queued tasks the user can watch
  (inferred from task notifications in the app; not verified on the blocked page).
- Mealie imports a recipe from a photo with a vision model; works with OpenAI or a local
  Ollama through an OpenAI-compatible URL, an API key field is required even if the
  local server ignores it, and image features can be turned off (src: [MEALIE-AI]).
  Users report local models are slower and less reliable on modest hardware; a parse
  failure is a real case to design for (src: [MEALIE-OLLAMA]).
- Open WebUI connections: provider type, base URL (local Ollama on port 11434), API key;
  models are discovered after saving and appear in a model selector (src: [OWUI-CONN],
  [OWUI-OLLAMA]). A trailing slash in the URL breaks model discovery (src: [OWUI-CONN]).
  Settings split into admin-wide and personal (src: [OWUI-SET]).
- Shared pattern: **AI is a setting with a provider, a model, a key and a test; the AI's
  output always lands in a review step the owner confirms** (inferred).

### Data ownership
- Actual keeps the full data on the device, each budget a single file; backups are the
  owner's job and guides say so (src: [ACTUAL-XC]). Firefly III has no built-in backup
  (src: [FF-FAQ]).
- Local-first ideals: instant response, works offline, data lasts beyond the vendor,
  private by default, the owner can copy and export everything (src: [LOCALFIRST]).
- Lesson: export and backup belong in Settings, visibly (inferred).

### Where they differ (inferred)
- Firefly III is dense and accounting-like; Actual and Immich are calmer and closer to
  consumer apps. For a non-technical owner, the calmer side is better.
- Some expose server details (ports, env flags) in the UI; a personal tool for a
  non-technical owner should hide those behind plain words and a "Test" button.
