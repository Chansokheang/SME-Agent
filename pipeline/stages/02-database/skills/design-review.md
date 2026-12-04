# Skill: design review before "ready"

Before you set `"status": "ready"`, go through the design once with this checklist and fix what fails.
Talk to the owner about the result in plain words only ("each customer's email can only be used once").

1. **Every step has a home.** Walk each flow in the scope: everything a step collects, shows or
   changes is a field or a table.
2. **No double bookkeeping.** A fact is kept in one place: a customer's name sits on the customer,
   not copied onto every booking (unless it must stay as it was at that moment, like a price paid).
3. **One of a kind stays one.** Mark what must be unique: emails of accounts, page addresses (slugs),
   order numbers, one booking per table per time slot when the business needs that.
4. **Money and time.** Amounts as whole numbers in the smallest unit (cents, won) or Prisma `Decimal`,
   never floating point; the currency is clear. Moments in time stored in UTC; dates without a time
   (a birthday, a closed day) as dates.
5. **Status, not booleans.** Something with stages (a booking: requested, confirmed, cancelled) gets
   one status field with its allowed values listed, and the times or people of each change when the
   scope's lifecycles ask for them.
6. **When something is removed.** For each link, decide what happens when the parent goes: delete
   with it (a booking's lines), keep with the link cleared, or forbid deleting. Records with money or
   history (orders, invoices) are never deleted with a customer: keep them, or mark them archived.
7. **Found fast.** Add an index for what pages look up or filter by (a slug, a date, a status, an
   owner link).
8. **Who changed it.** `createdAt` and `updatedAt` on every table; `createdBy` where several staff edit.

Anything you chose on the owner's behalf goes in `assumptions`.
