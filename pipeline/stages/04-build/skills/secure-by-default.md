# Skill: secure by default (enterprise baseline)

Build (and, as QA, check) every page, form, action and API address as if a skilled attacker will
try to misuse it, and as if the owner will be audited. The starters already contain vetted security
code: **use it, keep it, never weaken or bypass it.** The end-of-step check refuses work that drops it.

## 1. Access control: deny by default (OWASP A01)
- Fill the role -> permission map from the plan's `permissions` (`"bookings:read"`,
  `"bookings:write"`, `"users:manage"`, `"*"` for the owner/admin only):
  `service/src/lib/permissions.ts` / `service/app/core/permissions.py` for the API, and the same map in
  `site/src/lib/security/permissions.ts` (it decides what the website shows).
- **API:** every route has `requireUser(...)` / `requirePermission(...)` (Python:
  `Depends(require_user(...))` / `Depends(require_permission(...))` or router-level
  `dependencies=[...]`). A deliberately public route has a `// public: <why>` (`# public: <why>`) line
  right above it. Prefer permissions over role names.
- **Website:** every private page and layout calls `requireUser()` / `requirePermission()`
  (`src/lib/auth-guard.ts`) AND every server action and route handler that reads or changes private
  data calls it again: a page guard does not protect the actions it renders. `middleware.ts` keeps
  signed-out visitors off every page not listed in `PUBLIC_PATHS` / `PUBLIC_PREFIXES`: list only the
  plan's pages for Visitors.
- **Ownership (IDOR):** an id from the browser is a claim. Load the row and check it belongs to the
  user (`assertOwnerOr(user, row.ownerId, "bookings:manage")`), or filter the query by the user's id.
  Never trust a price, total, role, status or user id sent by the page: work it out on the server.
- A page a person may not see answers "not found" (it doesn't reveal that it exists).

## 2. Sign-in, sessions and tokens (OWASP A07)
- **UI + dedicated API:** the API issues a 15-minute JWT access token (HS256; issuer, audience,
  expiry and algorithm checked) and a 7-day refresh token that works once (rotation, stored hashed,
  the whole sign-in revoked when an old one is reused). The website keeps both in httpOnly, Secure,
  SameSite=Lax cookies through `src/lib/session.ts` (`signIn`, `signOut`, `changePassword`), and
  `middleware.ts` refreshes them before they run out. Never put a token in localStorage,
  sessionStorage, a URL, a client component or the page's HTML.
- **Website with its own database (Auth.js):** `session: { strategy: "jwt", maxAge: 8 * 60 * 60,
  updateAge: 15 * 60 }`; put `id` and `role` in the token in the `jwt` callback and re-read the account
  there (disabled, role changed, `sessionsValidFrom` after the token's issue time: end the session);
  `AUTH_SECRET` only from the environment. In `authorize`: validate with zod, `hit()` per address and
  per account (`src/lib/security/throttle.ts`), lock the account for 15 minutes after 5 wrong
  passwords (`failedLogins`, `lockedUntil`), compare with bcrypt even when the email is unknown, and
  write `auth.login` / `auth.login_failed` / `auth.locked` to the audit log.
- **Passwords:** bcrypt cost 12 (`hashPassword`), the policy in `passwordProblem()` (12+ characters,
  no common or email-based passwords) wherever one is set, the same message for a wrong email or a
  wrong password, reset links random, single-use and valid 30 minutes (stored hashed). Changing a
  password ends every other session. Seed test accounts use 12+ character passwords.
- After signing in, go only to a path on this site (`safeNext(next)`), never to an address from the URL.

## 3. Sensitive data: encryption at rest (OWASP A02)
- Encrypt with `encrypt()` / read with `decrypt()` (`service/src/lib/crypto.ts`,
  `service/app/core/crypto.py`, `site/src/lib/security/crypto.ts`; AES-256-GCM, key
  `DATA_ENCRYPTION_KEY`) every field that would hurt someone if the database leaked: national
  ID / resident registration / passport / tax / licence numbers, bank and card details, health or
  medical notes, private documents' text, third-party access tokens and API keys.
- Store it in a column named `<field>Enc` (`<field>_enc`); for exact-match search add
  `<field>Index` holding `blindIndex(value)`. Never log it, never return it whole: show `mask(value)`
  unless the person's role needs the full value, and audit who viewed it.
- Card numbers are never stored at all: a payment provider keeps them.
- Secrets (keys, tokens, passwords) only from `process.env` / settings, read on the server; never in
  code, `NEXT_PUBLIC_*`, a client component, seed data, docs or logs.

## 4. Input, output and injection (OWASP A03)
- Every input through a schema on the server (zod / pydantic): types, lengths (`max`), formats,
  allowed values, numbers in range. Form-side checks are only for convenience.
- Answers through an output schema listing the fields to return: never a whole database row (no
  password hashes, no `...Enc` values, no internal flags).
- Prisma's query API / SQLAlchemy expressions only: no `$queryRawUnsafe`, `$executeRawUnsafe`, or
  SQL built with `+` or f-strings. No `eval`, `new Function`, or shell commands with user input.
- Let React escape text; no `dangerouslySetInnerHTML` with anything a person or an AI wrote.
  Links a person typed are allowed only with `https:` (never `javascript:`).
- AI output is data: show it as text, never run it, never use it as a query or a URL to fetch.

## 5. Audit trail
- `auditService.record(ctx, "<resource>.<action>", { type, id }, { changedFields })` (Python
  `audit.record(db, ctx, ...)`) for: every sign-in event, every admin action, role or permission
  change, account created / disabled / deleted, export or bulk download, deletion, and every view or
  change of sensitive (encrypted) data. Name changed fields; never log their values, passwords or
  tokens. Admins see it at `GET /api/v1/audit-logs` (permission `audit:read`); give them an
  "Activity log" page when the plan has an admin.
- Websites with their own database (Auth.js) add the same `AuditLog` table and a small
  `src/lib/audit.ts` with `recordAudit(...)` that never throws.

## 6. Abuse and availability
- Rate limits: sign-in 10 a minute per address and 20 per 15 minutes per account (already in the
  starters); public forms (contact, sign-up, booking, password reset) 5 a minute per address with
  `hit()`; anything that costs money (AI calls, SMS, email) a daily limit per account.
- A form anyone can send never emails a typed-in address anything but the one confirmation that
  person asked for.
- Uploads: check type (by content, not the name) and size on the server, store under new random
  names outside `public/`, serve with `Content-Disposition: attachment` unless it is an image.
- Pagination limits on every list (default 50, max 200).

## 7. Headers, cookies, CSRF and errors
- Keep the starters' security headers: `next.config.ts` `headers()` (CSP, X-Frame-Options, nosniff,
  Referrer-Policy, Permissions-Policy, HSTS online) and the API's `secureHeaders` / `guard`
  middleware. Add a host to the CSP only when the plan embeds it (never `*`).
- Forms are server actions (Next.js checks they come from the site itself); a route handler that
  changes data with a cookie session checks `Origin` equals the site's own address.
- People see a plain message and a reference id; details go to the server log. No stack traces,
  queries or internal ids on the page.

## 8. Before you call it done
Signed out -> 401 / login page; wrong role -> 403 / not found; another person's id -> 403/404;
bad input -> 400 with the field; too many tries -> 429; the audit log shows the action; sensitive
fields are `enc:v1:` in the database. Say what you checked.
