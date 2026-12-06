---
name: containerize
description: Read the project as it is and prepare it to run in Docker - a Dockerfile per service, docker-compose.yml, .dockerignore, .env.example and a tidy .gitignore - without touching the application code.
---

# Containerize

Everything you write must match the project you read, not a template. Each choice in a Dockerfile or
the compose file should trace back to a file in `repo/`: say which one in your report.

## 1. Read the project

Read `docs/system-map.md` first when it exists. Then find, for each part of the project:

- **The stack and its version**: `package.json` (and `engines`), `.nvmrc`, `.python-version`,
  `pyproject.toml`, `requirements*.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `Gemfile`, `composer.json`.
- **The package manager and its lockfile**: `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`,
  `bun.lockb`, `poetry.lock`, `uv.lock`, `Pipfile.lock`. Install with the same tool, from the lockfile.
- **The services**: a monorepo's folders (`frontend/`, `backend/`, `apps/*`), each with its own build
  and start commands (scripts in `package.json`, a `Procfile`, `README`, existing CI files).
- **What each service listens on**: the port in the code or config, and how it reads it (`PORT`).
- **What it depends on**: a database, Redis, a queue, object storage. Look at the dependencies
  (`pg`, `prisma`, `psycopg`, `redis`, `ioredis`...), connection strings in config, and `.env.example`.
- **The settings it reads**: every environment variable name, from `.env.example`, config files and
  the code (`process.env.X`, `os.environ["X"]`, `os.getenv`). Names only: never open `.env` files or
  copy a value.
- **What already exists**: a `Dockerfile`, `docker-compose.yml` / `compose.yaml`, `.dockerignore`,
  `.gitignore`. Improve these in place; never throw away what the owner wrote.

## 2. Dockerfiles

One per service that runs, in that service's folder (or the root for a single service):

- Multi-stage: a build stage with the full toolchain, a small runtime stage with only what runs.
- The base image matches the version the project declares (`node:20-alpine` for `engines.node: 20`),
  pinned to a major version or better, never `latest`.
- Layer order for the cache: copy the manifest and lockfile, install, then copy the rest.
- Production installs only in the runtime stage (`npm ci --omit=dev`, `pip install --no-cache-dir`).
- Run as a non-root user. `EXPOSE` the port the service really listens on.
- The start command is the project's own production command, not a dev server.
- No secrets in the image: no `ARG`/`ENV` with values, no copied `.env`.
- A `HEALTHCHECK` only when the service has a cheap endpoint you found in the code.

## 3. docker-compose.yml

- One service per Dockerfile, with `build.context` pointing at its folder, and the ports it listens on.
- Each dependency the code needs (database, cache) as its own service on an official image, with a
  named volume for its data and a `healthcheck`; the app `depends_on` it with `condition: service_healthy`.
- Settings come from `env_file: .env` (which stays out of git) or `environment:` entries that only refer
  to variables (`${DATABASE_URL}`), never literal secrets. Point connection strings at the compose
  service names (`postgres://...@db:5432/...`) in `.env.example`, not at localhost.
- `restart: unless-stopped` for long-running services.

## 4. .dockerignore and .env.example

- `.dockerignore` keeps out `.git`, dependencies (`node_modules`, `.venv`), build output, local env files
  (`.env`, `.env.*` but not `.env.example`), logs, editor and OS files, and test artefacts.
- `.env.example` lists every variable the services read, each with an empty or obviously fake value and a
  one-line comment on what it's for. Add to an existing one; never remove a name.

## 5. .gitignore

Merge into the existing file; never delete a line the owner has. Add what's missing for this stack:
dependencies, build output, caches, coverage, logs, `.env` and `.env.*` (with `!.env.example`), editor
and OS files. Never ignore lockfiles, `.env.example`, the Dockerfiles or the compose file, and never
ignore a file git already tracks without saying so in your report.

## 6. Check and report

- Run what your checks allow (`docker compose config` proves the compose file parses; `docker build`
  proves an image builds). When no checks are listed, say which ones the owner should add, and why.
- Your report: the services you found and the evidence for each, every file you wrote or changed, what
  you assumed and couldn't confirm, and how to run it (`cp .env.example .env`, fill it in,
  `docker compose up --build`).

## On your task board

One item per file you wrote or changed: kind "change", status "done", the path in `file` and what it
does in `details`. Anything you couldn't settle (an unknown port, a missing start command) is an item
with status "open" and the question in `details`.
