# Skill: what can go wrong (edge cases in every flow)

A plan that only describes the happy path gets built that way, and the owner finds the gaps after
launch. For each flow in the scope, walk it once more asking what goes wrong, and settle the cases
that matter for this business.

For every flow, check these, and keep only the ones that apply:
- **Changing their mind:** can the customer cancel, change or undo it (a booking, an order, a
  sign-up)? Until when, and does anyone need to be told?
- **No-shows and silence:** what happens when nobody turns up, pays or answers?
- **Full and closed:** sold out, fully booked, outside opening hours, a holiday, a closed day.
- **Twice:** the same booking or order made twice, the same email used twice, a form sent twice.
- **Mistakes:** a wrong email or phone number, a typo in an address, a forgotten password.
- **Money:** refunds, deposits, failed payments, discounts or vouchers (only when the site takes money).
- **People and roles:** who may see or change someone else's booking or order; what staff can do
  that customers can't.
- **Messages:** what the customer and the owner are told, and when (confirmation, reminder, cancellation).

How to record it, in the scope's own fields only:
- A rule the site must follow goes in `business_rules` ("Cancel free up to 24 hours before").
- A step the flow needs goes in that flow's steps, and a check in the feature's `done_when`.
- A case you can't settle from what the owner said goes in `open_questions`, as a plain question
  with the usual answer for this kind of business offered ("Can customers cancel online? Most
  restaurants allow it up to 2 hours before.").

Ask about at most two of these in one reply, the ones that change the most. Fill the rest with the
usual choice for the business and list it in `assumptions`.
