# API service (FastAPI + SQLAlchemy)

One folder per resource (`app/modules/<resource>/`), each split into the same layers.
`auth` and `users` are the worked example: copy their shape for every new resource.

```
service/
  app/
    main.py              builds the app: CORS, /health, the routers under /api/v1, error handlers
    models.py            imports every module's models (so the tables get created)
    core/                shared, no business rules
      config.py          settings from the environment, API_PREFIX = "/api/v1"
      db.py              engine, Base, get_session
      security.py        password hashing (bcrypt 12), access tokens (JWT), refresh tokens
      crypto.py          encrypt/decrypt sensitive fields (AES-256-GCM), blind_index, mask
      permissions.py     PERMISSIONS per role, can(), assert_can(), assert_owner_or()
      password_policy.py password_problem(): what a new password must be
      throttle.py        hit(): attempt counters (429 past the limit)
      errors.py          AppError, BadInput, Unauthorized, Forbidden, NotFound, Conflict, Locked,
                         TooManyRequests + handlers
    api/
      deps.py            DbSession, CurrentUser, require_user(*roles), require_permission(*perms),
                         rate_limit(name, limit, seconds), AuditContext
      router.py          includes every module's router (one line each)
    modules/
      auth/              sign-in, refresh, sign-out, change password (the worked example)
      audit/             the audit log: service.record(...), GET /audit-logs
      users/             the user table
      <resource>/        e.g. rooms/
        models.py        SQLAlchemy tables of this resource
        schemas.py       request and response shapes (pydantic)
        repository.py    database queries only
        service.py       business rules (limits, overlaps, who may change what)
        router.py        HTTP only: APIRouter(prefix="/rooms", tags=["Rooms"])
  scripts/
    db.py                creates the tables
    seed.py              sample data and the test accounts
  api/index.py           the Vercel entry point
  Dockerfile             runs it on your own server (Docker)
```

## Who may import what
- `router` -> `service` -> `repository` -> `models` / `core.db`. Never upwards.
- Only routers (and `api/deps.py`) import FastAPI. Services and repositories never see a
  Request, a Response or an HTTPException: services raise `core.errors` (NotFound,
  Conflict...), which `main.py` turns into `{"error": {"code", "message"}}`.
- Repositories only query and save. No rules, no permissions, no HTTP.
- A module uses another module through its service or repository
  (`from ..rooms import service as rooms_service`), never by querying its tables directly.
- Nothing new at the top of `app/` or `service/`: new code goes in its module, shared
  helpers in `core/`.

## Addresses
- Everything under `/api/v1` (`API_PREFIX`), plural nouns: `/api/v1/rooms`,
  `/api/v1/rooms/{room_id}`, `/api/v1/bookings/mine`.
- `/health`, `/docs` and `/openapi.json` stay outside the prefix.
- Each router sets its prefix and ONE tag (the resource's name), so `/docs` groups the
  addresses by resource.
- Answers `{"data": ...}`; errors `{"error": {"code", "message", "fields"?}}`.

## Security (keep all of it; the end-of-step check looks for it)
- **Deny by default.** Every route has `Depends(require_user(...))` or
  `Depends(require_permission(...))`, or its router has
  `dependencies=[Depends(require_permission(...))]`. A route that must be open to anyone
  (sign-in, a public list) has a `# public: <why>` line above it. Fill `PERMISSIONS` in
  `core/permissions.py` from the plan's `permissions`.
- **Ownership in services.** A role check is not enough for one person's data: the service
  loads the row and calls `assert_owner_or(user_id, role, row.owner_id, "bookings:manage")`
  (or filters the query by the user's id), so nobody reads or changes another person's
  rows by changing an id (IDOR).
- **Tokens.** Access tokens are JWTs valid 15 minutes (issuer, audience, expiry and
  algorithm checked); refresh tokens are random, stored hashed, valid 7 days, work once
  and are revoked as a family when reused. Changing the password or "sign out
  everywhere" ends every session at once. The website keeps both tokens in httpOnly
  cookies, never in localStorage.
- **Passwords.** `hash_password` (bcrypt cost 12) and `password_problem` wherever a
  password is set. Never log, return or store one in any other form. 5 wrong passwords
  lock the account for 15 minutes; sign-in is rate-limited per address and per account.
- **Sensitive data at rest.** National ID, passport, tax, bank and card numbers, health
  notes, private documents and third-party tokens are stored with `encrypt(...)` in a
  `<field>_enc` column, read with `decrypt(...)` in the service, shown masked (`mask`), and
  looked up through a `<field>_index` column holding `blind_index(...)`.
- **Audit log.** `audit.record(db, {**ctx, "actor_id": user.user_id}, "bookings.cancelled",
  "booking", booking.id)` for every admin action, role or permission change, export,
  deletion and change to sensitive data. No passwords, tokens or decrypted values in
  `detail`.
- **Input and output.** Every input through a pydantic schema with lengths and formats
  (`Field(max_length=...)`); answers through a response model that lists the fields to
  return (never a whole row: no `password_hash`, no `..._enc` values). SQLAlchemy
  expressions only: no f-strings or `+` inside `text(...)`.
- **Settings.** Secrets only from the environment (`core/config.py`); in production the
  service refuses to start without a strong `SERVICE_JWT_SECRET` and `DATA_ENCRYPTION_KEY`.
