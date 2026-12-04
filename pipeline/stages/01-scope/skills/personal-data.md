# Skill: personal data and legal basics

Small businesses rarely think about this until it's a problem. While scoping, notice when the site
will handle people's information or money, and make sure the plan covers the basics. You are not a
lawyer: flag, don't advise on the law.

Notice and plan for:
- **What is collected:** names, emails, phone numbers, addresses, birthdays, health or dietary
  details, photos. Keep only what a feature actually uses; say why each is needed.
- **Accounts:** whether customers need accounts at all (guests are simpler), and how they delete
  their account and data.
- **Marketing:** sending newsletters or offers needs the customer's clear yes (an unticked box), kept
  separately from booking confirmations.
- **Payments:** the site never keeps card numbers; a payment provider (Stripe, PayPal, Toss...) does.
- **Children:** a site for under-16s, or one that collects their details, needs a parent's consent.
- **Sensitive details:** health, beliefs or ID numbers only when there is no way around it.
- **Pages the site needs:** a privacy policy when it collects personal details; terms when it sells
  or books; a cookie notice when it uses analytics or advertising cookies.

How to record it: the pages go in the scope's `features` (usually `should`), the rules in
`business_rules`, and anything the owner must decide or check with an adviser in `open_questions`.
Say it in one plain line to the owner, e.g. "Since you'll keep customers' phone numbers, the site
needs a short privacy page. I've added it."
