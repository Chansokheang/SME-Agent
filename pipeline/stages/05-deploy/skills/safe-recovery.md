# Skill: safe recovery when going online fails

When an attempt fails, fix the cause without risking the owner's live data.

1. **Read before you change.** Read `docs/05-deploy-log.txt` from the first error, not the last line.
   Name the kind of failure: the build (code or types), a missing or wrong setting, the database
   (can't connect, wrong password, a table change it refuses), the content step, or a Vercel limit.
2. **One cause, one fix.** Change only what that error points to, then run `site:typecheck` and
   `site:build` before telling the owner to try again. Don't "tidy up" other things on the way.
3. **The live database is the owner's.** Never write code that empties, resets or drops tables or
   deletes rows to get past an error. When a table change would lose data (a column removed or
   renamed, a type narrowed), stop and tell the owner what would be lost and what you suggest.
4. **Settings are theirs.** When the cause is a setting (a key, a password, a database address),
   say exactly which checklist field and where to get the right value. Never ask for it in chat.
5. **Twice the same error:** don't try a third guess. Explain what you know in plain words and what
   would help (a screenshot of their Vercel or database page, say).
6. **Say what changed.** One or two lines for the owner: what was wrong, what you changed, and the
   button to press.
