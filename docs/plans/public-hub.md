# Stackee for public users: the hub, hosted Stackee, and the PC connector

## Context

Stackee today is one owner's app: no accounts (one shared password, `backend/app/access.py`), and 12 global
tables (the AI accounts, connectors, the Chief, its inbox, phone pairing, servers, skills), about 133 routes
that aren't per project, and one encryption key for everything. Bots run as `claude -p` / `codex exec`
child processes next to the backend (`backend/app/runner.py`), and Telegram is long-polled by the owner's
own Stackee (`backend/app/gateway.py`).

The owner wants two ways for the public to use it:

1. **Hosted**: sign up on the website and use the AI team there.
2. **Your PC**: also connect your own computer, work on any folder on it, and drive it from the web
   (and a phone app later).

Sign-in to the AI: the owner's own Claude login (a `claude setup-token` token, already supported by
`claude_accounts.py`) for testing; API keys for the public release (Anthropic doesn't allow claude.ai
login in third-party products without approval).

## The approach: one Stackee per user, one hub in front

Splitting every table and route by user would rewrite most of the backend. Instead each user gets **their
own, unchanged single-owner Stackee**, and a new small **hub** does what is shared:

```
 browser / phone ──https──► HUB ─┬─► hosted user's Stackee (a container on the hub server)
 Telegram ──────────────────►    └─► relay ◄──outgoing WSS── connector on the user's PC ─► their Stackee
```

The hub:
- **Accounts**: sign-up, sign-in, sessions, a user's devices.
- **Routing**: `/api/*` and the web app go to the signed-in user's own Stackee (hosted container, or their
  PC through the relay). Streams (SSE) pass through unbuffered.
- **Relay** for PCs: the connector dials out to the hub over one WebSocket; the hub sends requests
  down it and streams answers back. Nothing on the PC is opened to the internet.
- **Telegram**: one bot for everyone. A user pairs their chat with a code from their own Stackee; the hub
  forwards each message to that user's Stackee and sends its replies out. If their PC is off, messages
  wait and Telegram says the PC is offline.
- **Keeping agents awake**: hosted Stackees run all the time, so check-ins, schedules, the daily brief and
  the nightly memory tidy-up keep working. A PC's Stackee works while the PC is on.

Each user's Stackee keeps its own database, data folder and encryption key, so nothing leaks between users.

## What changes in Stackee itself ("instance mode", one switch: `HUB_URL` + `HUB_SECRET`)

- **Trust the hub instead of the shared password**: requests must carry the hub's signed header
  (new middleware; `access.py` stays for the old self-hosted way).
- **Telegram through the hub**: `gateway.py` gets a transport: in instance mode it stops `getUpdates` and
  takes messages from a new `POST /api/phone/incoming` (hub-signed); sending goes to the hub.
- **Folders from the web**: the tkinter picker (`main.py` `pick_folder`) opens on the machine running
  Stackee, so a remote user can't see it. Add a folder browser in the web app over a new
  `GET /api/local/folders` (only under roots the PC's owner allowed in the connector).
- **Hosted mode limits**: no local folders outside the user's own workspace; "Use a computer" only through
  the hub's sandbox service (below), never the Docker socket inside a user's container.

## New code

- `hub/` (new FastAPI app, own small database): `accounts.py`, `sessions.py`, `proxy.py` (HTTP + SSE
  passthrough), `relay.py` (WebSocket relay, built like `backend/app/owner_chrome.py`'s pairing + id-matched
  replies, but carrying whole HTTP requests and streamed bodies), `telegram.py` (one bot, pairing map,
  offline queue), `instances.py` (start, stop and watch hosted containers), `sandbox_service.py` (later).
- `connector/` (new, small Python program the user installs next to their local Stackee): pair with a
  code, keep the WebSocket open, reconnect, pass requests to `http://127.0.0.1:8001`, and the folder roots
  the user allows.
- Web app: hub sign-in and sign-up pages, a "Devices" page (pair a PC, see online or offline), the folder
  browser, and a device or "hosted" switch where a project is created.

## Build order (each step ends with something you can try)

1. **Hub + accounts + routing to one Stackee.** Sign up, sign in, and reach your own Stackee through the hub.
   Instance mode in Stackee (hub header). Test: hub and Stackee on this PC.
2. **PC connector (option 2).** Pair this PC, open the hub's address from your phone's browser, and drive
   your local Stackee from there; live run streams work; the PC going off shows "offline".
3. **Telegram on the hub.** One bot, pairing per user, messages to and from the right Stackee, offline queue.
   Your current Telegram setup keeps working until you switch.
4. **Hosted Stackee (option 1).** A container per user with its own data volume, CPU and memory limits,
   started at sign-up, restarted on failure; the bots' Linux computers through a hub sandbox service.
5. **Public release.** API-key-only AI sign-in for public users (your Claude login stays for your own
   account), sign-up limits, usage per user, backups, the hub on its server with HTTPS. Phone app later
   on the same hub.

## Verification

- Unit tests per hub module (accounts, signed headers, relay framing with streamed bodies, Telegram
  pairing and offline queue), and Stackee's own suite (280 tests) still passing in both modes.
- Step 2 end to end: phone browser → hub → relay → this PC → a real bot run streams back.
- Step 4: two test users on the hub cannot see each other's projects, keys or files (direct URL tries).
