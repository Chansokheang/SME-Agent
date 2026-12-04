# Skill: protect personal data in the design

The database will hold real people's details. Design it so less can leak and less can go wrong.

- **Keep less.** Only fields a feature uses. No "date of birth" when an age check (over 18: yes/no)
  is enough; no full address when a postcode is.
- **Never keep these:** card numbers or security codes (the payment provider keeps them; store its
  reference id), plain passwords (login keeps a hash; the field is `passwordHash`), one-time codes
  after use.
- **Separate what's sensitive.** Health, dietary or ID details in their own table, linked by id, so
  pages that list customers don't load them.
- **Each record has an owner.** Anything a customer can see or change links to their account, so the
  site can check "is this yours?" on every request.
- **Consent is data.** Marketing consent as its own field with when it was given
  (`marketingConsentAt`), not mixed into the account.
- **Leaving is possible.** A customer can be deleted or anonymised (name and contact replaced) while
  their orders and invoices stay for the books.
- **Imported data:** when the owner's files include columns nobody uses (ID numbers, notes about
  people), leave them out and say so in `docs/02-database.md`.

Explain any of this to the owner in one plain sentence when it changes what they asked for.
