# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Set up

Follow "Run locally" in the README: the backend on port 8001 (`backend/`, Python 3.12 with uv)
and the web app on port 3000 (`web/`, Node 22). Copy `.env.example` to `.env` only if you run with
Docker; never commit `.env`, `data/` or `workspaces/`.

## Before you open a pull request

- **Web:** from `web/`, run `npx tsc --noEmit -p .` and `npx eslint <the files you changed>`.
- **Backend:** start it and check the screens your change touches. Database columns are added
  automatically on start, so a new column needs no migration script.
- **Keep diffs small.** Don't run Prettier or another formatter over whole files, and keep each
  file's existing line endings (some are CRLF, some LF).
- **Write for the owner.** Text in the app is read by small-business owners: plain words, short
  sentences, no jargon, no emojis.
- **No secrets.** Don't put tokens, keys, passwords or real customer data in code, tests, screenshots
  or commit messages.

## Pull requests

Branch from `main`, describe what changed and how you checked it, and link the issue if there is
one. By sending a pull request you agree that your contribution is released under the MIT License
in `LICENSE`.

## Security problems

Report them privately as described in `SECURITY.md`, not in an issue.
