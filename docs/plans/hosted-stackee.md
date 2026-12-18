# Hosted Stackee: use the AI assistant without connecting a PC

Step 4 of [public-hub.md](public-hub.md), planned in detail. Nothing here is built yet.

## Today

- A new account on the hub sees "Almost ready" with one button, **Connect your PC** (`hub/app/pages.py`
  `waiting()`). There is no other way in: the hub only sends a user somewhere when their PC is connected
  through the relay, or their account has an `instance_url` (`hub/app/db.py` `instance_of()`).
- Only the owner's account has a Stackee on the server (`HUB_OWNER_INSTANCE`, profile `backend` in
  `compose.hub.yml`), and only the owner's requests are signed (`hub/app/main.py` `secret_for()` returns
  `HUB_SECRET` for the owner, "" for everyone else).

## What the user gets

On "Almost ready", two choices:

- **Use it online** (new, the main button): "Your AI assistant and bots, on our server. No install."
  Pressing it shows "Setting up your Stackee..." for about 10-20 seconds, then the normal app with its
  first-run setup (AI sign-in, then the Chief).
- **Connect your PC** (as today): for working on folders on their own computer.

One Stackee per account: online **or** a PC. Switching later is a button on the hub's Devices page;
moving teams from one to the other is a later step (an export/import), not part of this.

Online, everything that runs inside Stackee works: the Chief, teams and their bots writing code in their
own workspace, the bots' browser, routines, automations, Gmail/Drive/Kakao connectors, email, documents.
What doesn't, at first (each shows a plain "Needs your PC" note instead of failing):

- Picking a folder on their computer (there is none): new teams live in their online workspace. The
  folder choice still shows when starting a team ("Folder on your PC"), with a **Connect your PC** button
  to the hub's Devices page, so friends know it's there (owner's call, 2026-12-17). Built: `HOSTED=1` sets
  `settings.hosted` in Stackee, `/api/local` says `hosted`, and `FolderField` shows that choice.
- Anything that needs Docker on "this computer": the Docker/containerize bot, "put the API on this
  computer" (`api_server.py`), "Use a computer" sandboxes (`sandbox.py`). A container must never get the
  server's Docker socket: that is root on the whole server. These come back later through a separate
  sandbox service the hub owns (the existing plan's `sandbox_service.py`).
- The owner's-Chrome extension: it pairs with a Stackee on the same PC; online it would pair over the
  hub instead. Later.

## How it works

```
browser ─► hub ─┬─► owner's Stackee (HUB_OWNER_INSTANCE)              as today
                ├─► relay ─► a user's PC                              as today
                └─► stackee-u-<id> : 127.0.0.1:<port>  (new)          one container per online user
```

- **One container per online user**, from the same backend image as the owner's (`backend/Dockerfile`:
  Python, Claude Code, Codex, Playwright and Chromium already inside). The web app stays one shared
  build, as today.
- **New `hub/app/instances.py`**: start, stop, wake and watch the containers, using the Docker Engine API
  on the server. Only the hub has the Docker socket. Each container gets:
  - its own data folder `HUB_INSTANCES_DIR/<user id>/data` (database, encryption key, workspaces) and
    `.../claude` (Claude Code's own files), nothing else from the host;
  - its own port on 127.0.0.1 from a range (e.g. 18100-18999), kept in the hub database;
  - its own secret (`HUB_SECRET` for that container), random, kept in the hub's database (its `Instance`
    row) and given to the container in an env file next to its data, never on a command line; the hub signs
    that user's requests with it, exactly as the owner's are signed with theirs;
  - limits: memory (2 GB), CPU (1), process count, disk (a size limit on its data folder, checked
    nightly and shown in the app when near), and `--security-opt no-new-privileges`, no extra
    capabilities, no Docker socket, outgoing internet allowed (the AI, the web, connectors);
  - `HOSTED=1`, which turns off the PC-only features above in Stackee and hides their buttons.
- **Sleeping**: a container with no request and no running work for 30 minutes stops, to free memory.
  Its routines and automations still need to run, so the hub keeps a small "next wake-up" time per
  user: Stackee reports its next scheduled job to the hub when it goes to sleep, and the hub starts it
  shortly before. Telegram and Gmail triggers arriving for a sleeping user wake it the same way (the hub
  already holds Telegram messages while a PC is offline). A request from the browser wakes it too, with
  the "Waking your Stackee..." page for the few seconds it takes.
- **Data stays apart**: each user's database, key and files are in their own container and folder; the hub
  never reads them. The test for this step (already in public-hub.md): two test users cannot see each
  other's teams, keys or files, including by typing addresses directly.

## AI sign-in and who pays

Decided (2026-12-17): **two phases**, switched by one hub setting, `HUB_HOSTED_AI`, which the hub passes
to every online user's container.

- **Test (`HUB_HOSTED_AI=subscription`, now)**: each tester signs in with **their own subscription**, the
  ways Stackee already supports:
  - Claude Pro or Max: a token from `claude setup-token` on their computer, pasted into setup
    (`claude_accounts.py`, kind "token");
  - ChatGPT Plus or Pro: the device-code sign-in (`openai_accounts.py`, kind "chatgpt").
  Their usage counts against their own subscription; nothing is billed to you. Testers only: online use
  stays limited to the friends you add (question 3 below) while this phase lasts, because
  Anthropic and OpenAI don't allow subscription logins in other people's products for the public.
- **Product (`HUB_HOSTED_AI=api_key`, at public release)**: sign-in is by API credit only (an Anthropic
  Console key `sk-ant-api...`, or an OpenAI key). Setup offers only that; Stackee stops using any
  subscription token a hosted user saved during the test and asks them for a key, and the saved tokens
  are deleted. Whether users bring their own key or you pay with a cap per user is decided then.

The owner's own account is not affected by either: it keeps your own Claude login.

What this adds to the build: in step C, setup's AI step reads `HUB_HOSTED_AI` (subscription first while
testing, key only in product), and a hosted Stackee refuses to save or use a sign-in of the other kind.
In step E, your online-users page shows which kind each user signed in with, so you can see who still
needs to move when the switch comes.

## What it costs to run

Measured on this PC: the backend idle uses about **184 MB**. Rough estimates, still to measure on the
server in step A:

| One user's Stackee | Memory |
|---|---|
| Asleep | 0 |
| Awake, idle | ~200 MB |
| The Chief or a bot answering | +300-500 MB (Claude Code) |
| With its browser open | +500 MB-1 GB (Chromium) |

So a server with 32 GB free could hold roughly 100 awake-but-idle users, or 15-25 working at the same time;
asleep users cost only disk (the image is shared; each user's data starts at a few MB and grows with their
teams, typically 100 MB-2 GB with code and `node_modules`). Server CPU and memory are the real limit, not
disk. The AI itself costs you nothing in the test (testers' own subscriptions); in product it's whatever
the API key is billed.

## Step A results (2026-12-17, on this PC)

Set up: the test hub from `Stackee hosted test/hub-test.py` (outside the repo; no Telegram, no Google, its
own accounts) on http://hub.localhost:8090, and the test friend's Stackee in Docker
(`stackee-friend-test`, the backend image, 2 GB / 1 CPU / 512 processes, no-new-privileges, no Docker
socket) on 127.0.0.1:18101, its account linked by `instance_url`.

- Signing in as the friend opens a fresh Stackee (its own first-run setup); every API call goes through
  the hub to the friend's container, none to the owner's Stackee.
- Memory: the friend's Stackee at rest **210 MB**; with its browser open on a real site (kobus.co.kr)
  **about 595 MB**; the hub itself about 100 MB. Claude Code's share while answering: still to measure, once
  the friend is signed in to the AI.
- Found and fixed: on a brand-new database, Stackee's background watchers each tried to create the
  Chief's settings at once and all but one failed (`backend/app/db.py` `init_db` now creates it first).
- Found: opened as `localhost`, the web app calls `http://localhost:8001` directly (`web/src/lib/api.ts`
  `PUBLIC`), skipping the hub. Harmless on the server (it has its own address); on this PC the test hub
  must be opened as `hub.localhost`.

## Step B results (2026-12-17, on this PC)

Built: `hub/app/instances.py` (make, start, stop and check each friend's container), `hub/app/online.py`
("Use it online", the "Setting up your Stackee" page and its status), an `Instance` table, the routing in
`hub/app/main.py`, and settings `HUB_ONLINE_EMAILS`, `HUB_INSTANCES_DIR`, `HUB_INSTANCE_*`. Tests:
`hub/tests/test_instances.py` (10), all 65 hub tests and all 416 Stackee tests pass.

Tried on the test hub with two test friends:
- Only listed emails see "Use it online"; pressing it shows "Setting up your Stackee" and opens the app on
  the friend's own fresh setup, about 8 seconds later.
- Each friend got their own container, port and folder. A team friend 1 made doesn't show for friend 2.
- Getting into friend 1's Stackee around the hub fails: from the PC without a signature, from inside
  friend 2's container, and signed as friend 1 with friend 2's own secret (all refused).
- A crashed Stackee restarts by itself; a stopped one is started again when the friend opens the app, and
  their teams are still there. The bots' browser works with the container's limits (`--cap-drop ALL`).
- **Found: the friends' containers can reach other services on the machine they run on.** On this PC,
  friend 2's container could open the owner's own Stackee on port 8001 (Docker Desktop lets containers
  reach the PC's local addresses, and this PC's Stackee has no hub secret). On the server, the owner's
  Stackee listens only on 127.0.0.1 and checks the hub's signature, but a friend's bots run code and
  could reach anything else on the server's network (other lab members' services). Step F must close this
  (below).

## Build order (each step ends with something you can try)

A. **Run one hosted Stackee by hand.** On this PC: start a second backend container with its own data
   folder, port and secret, point a test account's `instance_url` at it, sign in through the local hub,
   and use the Chief. Measure its memory idle, answering and browsing. Nothing new in the hub yet.
B. **`instances.py` + per-user secrets.** "Use it online" creates and starts the container, saves port
   and secret, and the hub routes and signs for it. Restart on crash. Test: two test users, isolation tries.
C. **`HOSTED=1` in Stackee.** No folder picker, no Docker features, plain "Needs your PC" notes; new teams
   in the online workspace; AI sign-in shows the API-key way first.
   Done so far (2026-12-17): the folder choice with "Connect your PC"; **Sign in with Claude** in setup and
   Settings (`app/claude_signin.py` runs Claude Code's own `claude setup-token` in a pseudo-terminal,
   shows its claude.ai link and types back the code the friend pastes; the token is saved as an encrypted
   account and made the default when none is). Not on Windows (no pseudo-terminal there): the owner's PC
   keeps the terminal steps. The Chief says "I'm not signed in to an AI yet" instead of "/login".
   Still to do: hide the Docker features online.
D. **Sleeping and waking.** Stop after 30 idle minutes, wake on a request, on the next routine, on Telegram.
E. **Limits and care.** Disk check, sign-up limit (a cap on online accounts, or invite codes), a page for
   you listing online users with their memory, disk and last use, nightly backup of the instances folder.
F. **On the server.** `compose.hub.yml` gains the instances folder and the Docker socket for the hub only;
   DEPLOY-HUB.md gets the steps. Friends' containers go on their own Docker network, with a firewall rule
   (Docker's `DOCKER-USER` chain) that lets them reach the internet but not the server itself or private
   addresses (10/8, 172.16/12, 192.168/16, 169.254/16). The hub, running in a container, needs the
   instances folder at the same path Docker's host sees, and each friend's folders owned by the backend
   image's user. Only when you say so: it changes the server's firewall.

Steps A-E run entirely on this PC (the hub and containers locally). Nothing touches the server until F.

## Questions for you before building

1. ~~Who pays for the AI~~: decided, testers' own subscriptions now, API credit in product (above).
2. **The server**: which one, and how much memory and disk can online users have? This sets the limits and
   how many online accounts to allow.
3. ~~Who may use it online during the test~~: decided, only friends you add. Anyone can still make an
   account (as today), but "Use it online" appears only for an email on your list. You add or remove
   emails on your online-users page (step E; until then, `HUB_ONLINE_EMAILS` in hub/.env). Removing one
   stops their Stackee and keeps their data until you delete it.
