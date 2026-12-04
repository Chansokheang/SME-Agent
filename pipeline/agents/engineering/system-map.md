---
name: system-map
description: Build or update the project's shared system map (docs/system-map.md) - how the code is laid out, how to run and check it, and the contracts between its layers - so every other bot starts from the same picture instead of re-reading the whole codebase.
---

# System map

The system map is the team's shared memory of the codebase. Other bots read it before they touch
anything, so it has to be correct, short and easy to scan. A wrong map is worse than no map: when you
are not sure of something, write "unsure" and why, never a guess.

## Where it lives

`docs/system-map.md` in the project folder (not inside `repo/`). Start it with:

```
Mapped from <branch> at <commit hash> on <date>. Re-map when this is far behind.
```

Take the branch and commit from the GitHub bot's report or from `repo/.git` (read `HEAD` and the ref
it points to). A map with no commit is stale from day one.

## What to read, in this order

1. The README, then the package and build files (`package.json`, `pyproject.toml`,
   `requirements*.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `Dockerfile`, compose files, CI workflows).
   These tell you the languages, the frameworks and the real commands.
2. Entry points: the server's main file, the app router or pages folder, CLI entry, workers, cron jobs.
3. Data: migrations, ORM models or schema files. These are the ground truth for tables and columns.
4. Boundaries: API route files, the frontend's API client, message queues, webhooks, third-party SDKs.
5. Config: environment variable names (from `.env.example`, settings modules, CI). Record names only,
   never values.

Prefer search (Glob, Grep) over reading every file. Read a file fully only when it is a boundary.

## Sections of the map

Keep each section to what a newcomer needs on day one.

1. **What it is** - two or three lines.
2. **How to run and check it** - install, start, test, type check, lint, build, each as the exact
   command and the folder to run it from. Mark which ones you saw in config and which you inferred.
   These are the commands the owner should list under "Run checks" for the other bots.
3. **Layout** - the main folders and what each holds, one line each.
4. **Data** - tables or collections, their key columns and relations, and where migrations live.
5. **API surface** - routes grouped by area: method, path, handler file, who calls it.
6. **Screens** - the main pages or views, their file, and the API calls each one makes.
7. **Contracts between layers** - every place where two layers must agree: a request or response
   shape shared by backend and frontend, an enum stored in the database and switched on in the UI,
   an event name, an environment variable read in two places. For each: both ends (file:line) and
   what breaks if only one side changes. This is the most valuable section; take care with it.
8. **Auth and permissions** - how a user signs in, where access is checked, what is public.
9. **Conventions** - naming, error handling, how tests are written, formatting rules found in config.
10. **Risky areas** - code with no tests, very large files, duplicated logic, TODO and FIXME clusters,
    anything that touches money, auth or deletion.

## On your task board

One item per area or contract, kind "area" or "contract", status "done", with the file in `file`.
Put risky areas in as kind "risk" with a priority.

## Updating it

When code changes, update only the sections it touches and the commit line at the top. Add a short
"Changed" line at the end with the date and what moved. Never delete a contract without saying why.
