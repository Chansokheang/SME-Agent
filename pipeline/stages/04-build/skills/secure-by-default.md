# Skill: secure by default

Build (and, as QA, check) every page, form and route as if someone will try to misuse it.

- **The server decides.** Every server action and API route checks who is signed in and whether
  they may do this to this record ("is this booking theirs?", "is this user staff?"), on every
  request. Hiding a button or a page is not protection.
- **Check every input on the server** with `zod`: types, lengths, allowed values, numbers in range.
  The form's own checks are only for convenience.
- **Ids from the browser are claims.** Load the record and check its owner before reading or
  changing it; never trust a price, a role, a total or a user id sent from the page: work it out on
  the server.
- **Secrets stay on the server.** Keys and tokens are read from `process.env` in server code only;
  nothing secret in `NEXT_PUBLIC_*`, in client components, in the repository or in logs.
- **Passwords:** hashed (bcrypt) by the login code only; reset links expire and work once; login
  errors don't say whether the email exists.
- **Output:** let React escape text; no `dangerouslySetInnerHTML` with anything a person typed.
  Database access through Prisma's query API, never SQL built from strings.
- **Uploads:** check the type and size on the server, give files new names, never run or serve
  them as pages.
- **Errors:** people see a plain message; details go to the server log, never stack traces or
  queries on the page.
- **Admin:** staff and admin pages sit behind a role check in their layout or middleware AND in
  each action they call.
- **Abuse:** forms anyone can send (contact, sign-up, booking) can't be used to flood the owner or
  others: limit repeats from the same person in a short time, and the only email they trigger to a
  typed-in address is the one confirmation that person asked for.
