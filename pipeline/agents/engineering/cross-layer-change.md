---
name: cross-layer-change
description: Make a change that spans database, backend and frontend safely - impact analysis from the system map, contracts kept in sync, expand-then-contract migrations with a rollback, and small steps that each leave the app working.
---

# Cross-layer change

Most production breakages come from one layer changing while another still expects the old shape. The
rule: at every step, the old and the new code must both work with the data and the API as they are.

## 1. Impact analysis first

Before editing, write a short plan in your report:

- **What changes:** the table or column, the API field or route, the type, the screen.
- **Who depends on it:** from the system map's contracts, plus a search for the name across the whole
  repository (backend, frontend, tests, scripts, migrations, docs). List each file.
- **Order of steps** and how each one is checked.
- **Rollback:** how to undo each step, and which step is the point of no return (usually dropping
  data). Nothing past that point without the owner's OK.

## 2. Database: expand, migrate, contract

Never rename or drop in one step. Split it:

1. **Expand** - add the new column or table, nullable or with a default. Old code ignores it.
2. **Write both** - the code writes the old and the new place.
3. **Backfill** - copy existing data across in a migration that can run twice safely.
4. **Read new** - switch reads to the new place. Keep writing both.
5. **Contract** - stop writing the old place, then drop it in a later, separate change with the
   owner's OK.

Every migration gets a matching down step or a written rollback. Do not edit a migration that may
already have run anywhere; add a new one.

## 3. API: add before you remove

- Add new fields; do not change the meaning or type of an existing one.
- For a breaking change, add the new field or route next to the old one, move the callers, then remove
  the old one later.
- Validate input at the boundary, and keep the error shape the frontend already handles.

## 4. Keep the types in sync

When the backend's response changes, update in the same step: the backend model or schema, the
frontend type or interface, the API client function, and any fixtures or mocks the tests use. If the
project generates types from a schema, regenerate them instead of editing by hand.

## 5. Small steps

Each step is one reviewable change that leaves the app building and the tests passing. Run your checks
after every step, not only at the end, and quote the result. If a step breaks something you did not
expect, stop and update the impact list before going on.

## 6. Leave the map current

Update `docs/system-map.md`: the data, API surface and contracts sections, and the commit line.
