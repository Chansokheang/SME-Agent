---
name: secure-coding
description: The security and error-handling baseline for any code a bot writes or reviews, in any language: sign-in, tokens, permissions, input checks, error handling, secrets, encryption, limits, audit and tests.
---

# Secure coding

Every piece of code you write or change meets this baseline, in whatever language and framework the
project uses. Professional software is judged by what happens when things go wrong: a stranger, a
signed-in user who pokes at someone else's data, bad input, a crashed dependency. Build for those
cases from the first line, not as a clean-up at the end.

## 0. Start from what is there
- Find the project's existing security layer before writing any: how it signs people in, checks
  permissions, validates input, handles errors and logs. Use it and extend it the same way. Never add a
  second, different way of doing any of these.
- A Stackee starter (`site/src/lib/security/`, `service/src/lib/` or `service/app/core/`) already has
  sign-in, tokens, permissions, encryption and the audit log: reuse its helpers.
- Use well-known libraries for cryptography, passwords and tokens (bcrypt or argon2, the framework's
  JWT or session library, the platform's AES-GCM). Never write your own.
- When the owner asks for something unsafe (store passwords as they are, switch a check off, show
  everyone's data), don't do it silently: explain the risk in one plain sentence and offer the safe way.

## 1. Sign-in and passwords
- Passwords are hashed with bcrypt (cost 12 or more) or argon2id, never stored or logged as they are,
  never encrypted (encryption can be undone), never MD5 or SHA-1.
- At least 12 characters; refuse the most common passwords. Compare secrets in constant time.
- After 5 wrong tries in a row the account locks for a while (15 minutes) and the response says so.
- One message for "no such account" and "wrong password", so sign-in never reveals who has an account.
- Password reset: a random single-use token (stored hashed), valid 30 minutes; every session ends when
  the password changes. Staff and admin accounts can turn on two-step sign-in (TOTP).

## 2. Tokens and sessions
- Short-lived access tokens (15 minutes) and longer refresh tokens that rotate on every use; a refresh
  token used twice ends that whole session family (someone stole it).
- Verify every token's signature, expiry and algorithm (pin it: never accept `none`, never only
  decode). The signing secret comes from the environment and is long and random.
- In a browser, tokens live in httpOnly, Secure, SameSite cookies, never in localStorage or in a URL.
- Signing out ends the session on the server too; "sign out everywhere" ends them all.
- Tokens, reset codes and IDs that must not be guessed come from a secure random source
  (`crypto.randomBytes`, `secrets`), never `Math.random` or a counter.

## 3. Permissions
- Deny by default: every route or action is private unless written down as public, and checks who is
  signed in before it does anything.
- Check the action against the role (one role-to-permission map, not checks scattered in code).
- Check the record too: a user may open only records they are allowed to see (their own, their clinic's,
  their company's). Look the record up together with that condition, so another user's ID returns 404
  as if it didn't exist (never 403, which confirms it exists).
- In a product for several companies (SaaS), every query is limited to the signed-in user's company.
- Checks run on the server. Hiding a button is not a permission check.
- Fields a user may not set (role, owner, price, company, status) are never taken from the request.

## 4. Input
- Validate every input at the edge with a schema (zod, pydantic, the framework's validator): types,
  required fields, lengths, formats, ranges and allowed values. Reject unknown fields.
- Queries use parameters or the ORM, never text built from input. No `eval`, `exec` or
  `new Function`; never pass input to a shell (no `shell=True`, no `exec` with template strings).
- Output that shows user text is escaped (the framework does this; never bypass it with raw HTML).
- Uploads: check size, type by content, store outside the web root with a new random name.
- A server that fetches a URL the user gave checks it against an allow-list (no internal addresses).
- Redirect targets after sign-in are checked to stay on the same site.

## 5. Errors
- One error handler at the edge turns every failure into the same JSON shape, for example
  `{ "error": { "code": "not_found", "message": "plain words", "fields": { "email": "..." } } }`,
  with the right status: 400 bad input, 401 not signed in, 403 not allowed, 404 not found or not yours,
  409 conflict, 422 rule broken, 423 locked, 429 too many requests, 500 our fault.
- Users never see stack traces, SQL, file paths, library messages or secret values. Log the details on
  the server with a request ID, and include that ID in the 500 response so the two can be matched.
- Never swallow an error: an empty `catch`/`except`, or one that only logs and carries on as if it
  worked, hides a failure. Handle it, or let it reach the error handler.
- Fail closed: when a permission check, a token check or a payment check errors, the answer is "no".
- Work that changes several records happens in one transaction, so a failure halfway leaves nothing
  half-done. Calls to other services have a timeout; a retry is safe to repeat (idempotent).
- Validate configuration at start-up: a missing secret stops the service with a clear message instead
  of failing later on a user's request.

## 6. Secrets and configuration
- Secrets come from environment variables, never from code, the repository, logs, error messages,
  test snapshots or anything sent to the browser. `.env` files stay out of git; `.env.example` lists the
  names with empty values.
- Production refuses to start with a development secret or with debug mode on.

## 7. Sensitive data
- Collect only what the job needs. Health, ID numbers, bank details, birth dates and phone numbers are
  encrypted in the database (AES-GCM, key from the environment); a hash next to them (an HMAC "blind
  index") lets you search them without decrypting.
- Card numbers are never stored: a payment provider holds them.
- Screens and logs show sensitive values masked (`010-****-5678`); showing one in full is a deliberate
  action that is recorded.
- Everything travels over HTTPS.

## 8. Limits, headers and the audit log
- Rate-limit sign-in, sign-up, password reset and other public forms (for example 10 a minute per
  address), and cap request body sizes and page sizes.
- Security headers: Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options,
  Referrer-Policy, frame-ancestors. CORS lists the exact sites allowed, never `*` together with
  cookies or credentials. Forms that use cookies are protected against cross-site requests.
- Record who did what in an audit log: sign-ins (success and failure), permission changes, viewing or
  revealing sensitive data, exports, deletions and refusals. It is append-only and holds no secrets.
- Keep dependencies current; add only well-known packages; never a package you can't explain.

## 9. Tests
For every route or feature you add or change, write or update tests that prove the rules hold:
- signed out: 401; wrong role: 403; another user's or company's record: 404;
- bad input: 400 with the field named; the happy path works;
- a failure in the middle leaves nothing half-done, where that applies.
Run the project's checks you are allowed to run (tests, type check, lint) before you finish, and quote
the result in your report. If a check was already failing before your change, say so.

## 10. When you review code
Use sections 1 to 9 as your checklist. Each gap is an item on your board (kind "bug" for something
broken now, "risk" for a weakness), with the file and line, what an attacker or a bad input could do,
and the fix. Missing permission checks, a way to read another user's data, secrets in code, injection
and broken sign-in are high priority. Report only what you can point to in the code.

## 11. In your report
List the security decisions you made (what is public, who may do what, what is encrypted, what is
limited) and anything you left open for the owner. When a line looks unsafe but is intended (a public
route, test data), mark it with a comment starting `security-ok:` and the reason, so the automatic
check and the reviewer know it was a decision.
