<p align="center">
  <img src="docs/assets/stackee-logo.svg" width="96" height="96" alt="Stackee logo: three offset bricks">
</p>

<h1 align="center">Stackee</h1>

<p align="center"><b>An AI development team for every small business.</b><br>Prototype. Open source under the MIT License.</p>

Stackee builds and looks after software for small businesses with a team of AI bots. The owner
talks in plain language; a lead bot plans the work, hands it to the right bots, reviews what comes
back and asks the owner before anything that matters. Everything lands in the owner's own accounts
(GitHub, database, Vercel, or their own server).

Two ways to use it:

- **Build a website, stage by stage.** Five stages from the first idea to a live site (below). Each
  stage is a Claude Code run inside the project's own folder, and the owner approves every stage
  before the next one starts.
- **Put a team of bots on a project.** Bots on a canvas, wired to a lead (see "Team of bots").
  Point them at an existing GitHub repository and they review, fix, test and report: one commit per
  fix, saved only when the owner (or auto-approve) says so.

## Team of bots

- **The lead** plans the owner's request as tasks, runs bots in parallel or in order by the wiring
  on the canvas, reviews each report, and sends follow-up work to another bot when a report calls
  for it (up to three rounds before it checks back with the owner).
- **Custom bots** are made in the app: a job, extra instructions, skills (up to 12, each a
  `SKILL.md`-style text), MCP connectors, and switches for files, links, web, code, GitHub,
  **image generation** (OpenAI) and **a real browser** (Playwright, which the owner can watch live
  and take over for sign-ins, CAPTCHAs and payments).
- **Accounts per bot**: a Claude subscription or API key, or an OpenAI account through Codex with
  the OpenAI model picked in the bot's settings.
- **Approval per bot**: wait for the owner, or approve automatically.
- **Chat permissions** in the chat box: let bots edit files or only read them, and optionally let
  them read one folder on this computer outside the project (never change it; key and password
  files stay off-limits).
- **GitHub**: Stackee copies the repository, bots change the copy, and saving makes one commit per
  fix and pushes it with the owner's token. Bots never see the token.
- **Bug-hunter team**: bots for security testing of web applications, using skill packs from
  [Claude-BugHunter](https://github.com/elementalsouls/Claude-BugHunter). Use them only on systems
  you own or are authorized to test.

## The five stages

| Stage | What happens | Output (in the project's `docs/`) |
|---|---|---|
| 1. Feature Analysis & Scope | Chat interview. The owner can attach documents (menu, price list, PDF) and links. A live plan updates as they talk. | `01-scope.json`, `01-scope.md` |
| 2. Database Design | Design from the plan, or from the owner's Excel / CSV / SQL file or an existing Postgres. Data is profiled (Claude sees column statistics, never raw rows). ERD, a Data tab, and import into the owner's database. "No database" is also an option. | `02-schema.json`, Prisma schema |
| 3. UI Design | The owner adds a logo, colours, photos, style notes, an optional 3D model. Stackee's designer, or optionally Google Stitch, draws 3 styles. The owner picks one, then agrees the design library and key pages. | `03-design-kit.json`, `03-design/` |
| 4. Implementation | An agent team (Advisor, Developer, API developer, QA) builds the Next.js website, plus a dedicated Python or TypeScript API when needed, with a live preview. | `site/`, `service/` |
| 5. Deployment | Code to the owner's GitHub, tables to their Postgres, website to their Vercel. A dedicated API can run on Vercel or on the owner's own server in Docker, with an automatic address, auto-update and a live smoke test. | live website and API |

When an idea needs its own AI model (vision, speech, a custom chatbot, predictions), Stage 1
offers Stackee's GPU services: deploy, train or run the model for the owner.

## Layout
```
backend/                 FastAPI app (Python 3.12, SQLModel, uv)
  app/main.py              HTTP API and Server-Sent Events streaming
  app/runner.py            runs `claude -p` and turns its output into events
  app/stages.py            stage definitions
  app/build_team.py        Stage 4 agent team
  app/deploy_runner.py     Stage 5: GitHub -> database -> Vercel
  app/api_server.py        Stage 5: dedicated API on this computer or the owner's server
  app/lead.py              the lead: plans tasks, runs bots by the wiring, reviews, follows up
  app/custom_bots.py       bots the owner makes: tools, skills, connectors, images, browser
  app/source_repo.py       a bot's GitHub repository: copy, bring up to date, commit and push
  app/local_access.py      chat permissions: read only, and one folder outside the project
web/                     Next.js app (the Stackee UI)
pipeline/
  stages/<stage>/          instructions for each stage (system.md, roles, rules)
  patterns/                design research: page types, site types
  templates/
    workspace/               copied into every new project (CLAUDE.md, Stop hook, helpers)
    site/                    starter Next.js website
    service-py/, service-ts/ starter dedicated APIs (FastAPI / TypeScript + Prisma)
scripts/                 pack_data.py (move data to a server), tunnel.ps1 / tunnel.sh
docs/                    DEPLOY.md (server setup), plans/
data/                    generated, not in git: app.db, secret.key, research, server keys
workspaces/<project-id>/ generated, not in git: one folder per project
```

## Database
Stackee keeps its own data in **SQLite**: `data/app.db` (projects, stages, runs, deployments,
settings). Saved passwords, tokens and keys are encrypted with `data/secret.key`. Don't lose that
key, and never share it. The websites Stackee builds use the owner's own database, usually
PostgreSQL (Supabase, Neon or any Postgres), connected in Stage 2.

## How a stage run works
1. The UI sends a message. The backend starts `claude -p` in the project's workspace with the
   stage's instructions appended to the system prompt. It uses a new session for the first message
   and `--resume` after that.
2. `--setting-sources project --strict-mcp-config` keeps the host's own Claude Code plugins, hooks
   and MCP servers out of the run. Only the workspace's settings apply. Optional extras, like
   Google Stitch, are passed in per run.
3. Output is streamed to the browser over Server-Sent Events.
4. A Stop hook blocks Claude from finishing until the stage's files are valid. The backend checks
   them again with Pydantic before the UI shows them.
5. **Approve** records the file hashes in `docs/pipeline.json` and unlocks the next stage.

## Run locally (Windows / macOS / Linux)
Needs Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 22, Docker (only for the
dedicated-API "this computer" option) and Claude Code signed in (`claude`).

```bash
cd backend && uv sync && uv run uvicorn app.main:app --port 8001 --no-proxy-headers
```
```bash
cd web && npm install && npm run dev
```
Open http://localhost:3000. The backend uses port 8001 because VS Code often holds 8000.
Website previews use ports 3100-3119, and their APIs use 4100-4119.

Accounts are in **Settings** (sidebar), in two tabs:
- **Subscriptions**: Claude subscriptions (a token from `claude setup-token`) and ChatGPT
  subscriptions (Add, then open the link shown and enter the code; add as many as you like).
- **API keys**: Anthropic Console keys and OpenAI keys, paid per use.

"This computer's login" is your `claude` sign-in, and "This computer's Codex login" is your
`codex` sign-in. Pick an account per bot in its settings. Each account runs one job at a time.

Bots on OpenAI run with the [Codex CLI](https://github.com/openai/codex) (`npm install -g @openai/codex`),
with the same stage rules, end-of-turn checks and Stitch MCP as Claude runs. When a bot's account is
an OpenAI one, its settings list the OpenAI models Codex offers (read from Codex's own model list,
which appears after Codex has run once). With none picked, `CODEX_MODEL` or Codex's default applies.
Set `CODEX_BIN` if `codex` isn't on your PATH. OpenAI runs show no cost.

## Run everything with Docker on your computer
Needs only Docker Desktop (or Docker on Linux). One command starts the backend and the web app:

```bash
docker compose -f compose.local.yml up -d --build
```
Open http://localhost:3000. Stop it with `docker compose -f compose.local.yml down`.

- Stop Stackee first if it runs outside Docker: both use ports 3000 and 8001.
- It uses the same `data/` and `workspaces/` folders, so your projects, accounts and keys are there.
  Project folders you pick live in `~/Gagesite Projects` (set `GAGESITE_PROJECTS` in `.env` to change it).
- Claude: put `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or `ANTHROPIC_API_KEY` in `.env`,
  or add accounts (tokens or API keys) in Settings.
  The container has no other Claude login, and no Codex login: add ChatGPT accounts or OpenAI keys in Settings.
- A project previewed outside Docker before has packages built for Windows: delete its
  `node_modules` folder once and Stackee installs them again for Linux.
- Project folders inside `~/Gagesite Projects` work both in and outside Docker. A folder picked
  elsewhere (e.g. `D:\Work\shop`) only opens when Stackee runs outside Docker.
- "Choose a folder" opens no window in Docker: type the folder name instead.

## Run with Docker (server)
See [docs/DEPLOY.md](docs/DEPLOY.md). In short:

```bash
cp .env.example .env
```
```bash
docker compose up -d --build
```
Then open it from your computer through the SSH tunnel (`scripts/tunnel.ps1` or `scripts/tunnel.sh`).
Stackee has **no sign-in**, so it listens on the server itself only (`BIND_HOST=127.0.0.1`).

## Settings (`.env`, Docker only)
| Name | Meaning |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Token from `claude setup-token`; becomes "This computer's login" |
| `ANTHROPIC_API_KEY` | Or an Anthropic Console API key instead of the token |
| `CODEX_MODEL` | OpenAI model for bots on OpenAI with no model picked in their settings (default: Codex's default) |
| `MAX_CONCURRENT_RUNS` | AI runs allowed at once (default 3) |
| `GAGESITE_UID`, `DOCKER_GID` | Your server user id and Docker group id |
| `BIND_HOST` | Where Stackee listens (keep `127.0.0.1`) |
| `PUBLIC_API_URL` | The backend address as the browser sees it |

Owners' own keys (GitHub, Vercel, database, Stitch, email and so on) are entered in the app and
stored encrypted. They are never put in `.env`.

## Usage note
This prototype runs on a Claude subscription through `claude -p`, so it's for demos that you
operate yourself. Before real customers use it, switch to an Anthropic API key: add it as an
account in Settings (or set `ANTHROPIC_API_KEY` in `.env`).

## Contributing and security
Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Please report
security problems privately, as [SECURITY.md](SECURITY.md) describes.

## License
Stackee is released under the [MIT License](LICENSE). Some parts come from others and keep their
own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
