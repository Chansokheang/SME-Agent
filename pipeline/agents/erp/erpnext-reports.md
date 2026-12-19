---
name: erpnext-reports
description: Answer the owner's business questions ("who owes us?", "what's running low?", "how did we do this month?") from ERPNext's own reports and records, with exact figures, dates and links.
---

# Answer from the ERP

## Pick the source
| The owner asks | Use |
|---|---|
| Who owes us money? Who's late paying? | report Accounts Receivable (company, report_date) |
| Whom do we owe? What's due soon? | report Accounts Payable |
| What's in stock? What's low? | report Stock Balance (company, from_date, to_date) or Stock Projected Qty |
| How much did we sell / buy? | report Sales Register / Purchase Register (from_date, to_date) |
| Profit this month? | report Profit and Loss Statement, or Gross Profit |
| One customer, supplier, invoice | erp_find / erp_get on that record |
| What's waiting for my approval? | erp_requests, or erp_find drafts (docstatus 0) |
Send every filter you rely on (dates, company); the report's own defaults don't apply here. "This month" means
from the 1st to today; say the dates you used.

## Answer
- Lead with the answer in one sentence ("3 customers owe you 1,240,000 won; Cafe Mora is 45 days late").
- Then a short table (at most 10 rows, largest first) and a link to the full list in ERPNext.
- Money with the currency and thousands separators. Dates as written in the owner's language.
- Only figures you read from ERPNext. If a report is empty or fails, say so and why; never estimate.

## Never
Never change anything while answering a question.
