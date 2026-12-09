# API service (Hono + Prisma)

One folder per resource (`src/modules/<resource>/`), each split into the same layers.
`auth` and `users` are the worked example: copy their shape for every new resource.

```
service/
  src/
    app.ts                   builds the app: CORS, /health, the modules under /api/v1, /docs, errors
    server.ts                local server (the preview)
    config/env.ts            settings from the environment, API_PREFIX = "/api/v1"
    db/prisma.ts             the Prisma client (only repositories import it)
    lib/
      errors.ts              AppError, BadInput, Unauthorized, Forbidden, NotFound, Conflict, Locked, TooManyRequests
      security.ts            password hashing (bcrypt 12), access tokens (JWT), refresh tokens
      crypto.ts              encrypt/decrypt sensitive fields (AES-256-GCM), blindIndex, mask
      permissions.ts         PERMISSIONS per role, can(), assertCan(), assertOwnerOr()
      password-policy.ts     passwordProblem(): what a new password must be
      throttle.ts            hit(): attempt counters (429 past the limit)
      router.ts              createRouter() and json() for every module
    middlewares/
      auth.ts                requireUser(...roles), requirePermission(...perms): c.var.user
      rate-limit.ts          rateLimit(name, max, seconds), clientIp(c)
    modules/
      auth/                  sign-in, refresh, sign-out, change password (the worked example)
      audit/                 the audit log: auditService.record(...), GET /audit-logs
      users/                 the user table's queries
      <resource>/            e.g. rooms/
        rooms.schemas.ts     request and response shapes (zod, from @hono/zod-openapi)
        rooms.repository.ts  Prisma queries only
        rooms.service.ts     business rules (limits, overlaps, who may change what)
        rooms.routes.ts      HTTP only: createRoute({ tags: ["Rooms"], ... }) per address
  prisma/
    schema.prisma            the data design
    seed.ts                  sample data and the test accounts
  api/index.ts               the Vercel entry point
  Dockerfile                 runs it on your own server (Docker)
```

## Who may import what
- `routes` -> `service` -> `repository` -> `db/prisma`. Never upwards.
- Only routes and middlewares import Hono. Services and repositories never see a Context;
  services throw `lib/errors` (NotFound, Conflict...), which `app.ts` turns into
  `{ error: { code, message } }`.
- Repositories only query and save. No rules, no permissions, no HTTP.
- A module uses another module through its service or repository, never by querying its
  tables directly.
- Nothing new at the top of `src/` or `service/`: new code goes in its module, shared
  helpers in `lib/`.

## Addresses
- Everything under `/api/v1` (`API_PREFIX`), mounted in `app.ts`:
  ``app.route(`${API_PREFIX}/rooms`, roomsRoutes)``. Plural nouns; path parameters as
  `{id}` in `createRoute` (zod-openapi turns them into Hono's `:id`).
- `/health`, `/docs` and `/openapi.json` stay outside the prefix.
- Every address is declared with `createRoute` and ONE tag (the resource's name), so
  `/docs` groups the addresses by resource.
- Answers `{ data: ... }`; errors `{ error: { code, message, fields? } }`.

## Security (keep all of it; the end-of-step check looks for it)
- **Deny by default.** Every route uses `requireUser(...)` or `requirePermission(...)`, set
  with `routes.use("/path", ...)` or `routes.use("*", ...)` for the whole module. A route
  that must be open to anyone (sign-in, a public list) has a `// public: <why>` line above
  it. Fill `PERMISSIONS` in `lib/permissions.ts` from the plan's `permissions`.
- **Ownership in services.** A role check is not enough for one person's data: the service
  loads the row and calls `assertOwnerOr(user, row.ownerId, "bookings:manage")` (or filters
  the query by the user's id), so nobody reads or changes another person's rows by
  changing an id (IDOR).
- **Tokens.** Access tokens are JWTs valid 15 minutes (issuer, audience, expiry and
  algorithm checked); refresh tokens are random, stored hashed, valid 7 days, work once
  and are revoked as a family when reused. Changing the password or "sign out
  everywhere" ends every session at once. The website keeps both tokens in httpOnly
  cookies, never in localStorage.
- **Passwords.** `hashPassword` (bcrypt cost 12) and `passwordProblem` wherever a password
  is set. Never log, return or store one in any other form. 5 wrong passwords lock the
  account for 15 minutes; sign-in is rate-limited per address and per account.
- **Sensitive data at rest.** National ID, passport, tax, bank and card numbers, health
  notes, private documents and third-party tokens are stored with `encrypt(...)` in a
  `<field>Enc` column, read with `decrypt(...)` in the service, shown masked (`mask`), and
  looked up through a `<field>Index` column holding `blindIndex(...)`.
- **Audit log.** `auditService.record(ctx, "bookings.cancelled", { type: "booking", id })`
  for every admin action, role or permission change, export, deletion and change to
  sensitive data. No passwords, tokens or decrypted values in `detail`.
- **Input and output.** Every input through a zod schema with lengths and formats; answers
  through an output schema that lists the fields to return (never a whole row: no
  `passwordHash`, no `...Enc` values). Prisma's query API only: no `$queryRawUnsafe` or
  `$executeRawUnsafe`, no string-built queries.
- **Settings.** Secrets only from the environment (`config/env.ts`); in production the
  service refuses to start without a strong `SERVICE_JWT_SECRET` and `DATA_ENCRYPTION_KEY`.
