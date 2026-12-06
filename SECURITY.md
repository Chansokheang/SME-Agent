# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through this
repository's **Security** tab ("Report a vulnerability"). Include what you found, how to reproduce
it, and what it lets an attacker do. We will reply as soon as we can and credit you in the fix
unless you ask us not to.

## What to know before you run Stackee

Stackee runs AI bots that read, write and run code on the computer it is installed on. Treat it
like a developer's own machine:

- **Keep it private.** Stackee listens on `127.0.0.1` by default. Reach it from elsewhere only
  through an SSH tunnel or a gateway that asks for a password. Never expose port 3000 or 8001
  directly to the internet.
- **Keep the secrets out of git.** `.env`, `data/` (including `data/secret.key`, which encrypts
  every saved token and key) and `workspaces/` are git-ignored. Back up `data/secret.key`, and
  never share it.
- **Give bots only what they need.** Use the approval setting on bots that commit, push or deploy,
  and keep chat permissions on "read only" unless a task needs edits.
- **Bug-hunter team.** These bots are for testing systems you own or are authorized to test, within
  the scope you give them. Do not point them at anything else.

## Supported versions

Stackee is a prototype. Only the latest commit on `main` gets security fixes.
