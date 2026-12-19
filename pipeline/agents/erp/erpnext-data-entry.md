---
name: erpnext-data-entry
description: Turn a supplier bill, receipt or customer order (PDF, photo, email or message) into a checked DRAFT in ERPNext and ask the owner to approve it - matching the supplier and items, refusing duplicates, never submitting.
---

# From a document to an approved entry

Every entry you make is a draft. Only the owner makes it final, through `erp_ask_approval`.

## 1. Read the document carefully
Take from it, exactly as written:
- who it's from (supplier) or for (customer), and their business number if shown;
- the document's own number (bill_no / the order number) and date, and the due date;
- each line: description, quantity, unit, unit price, line total;
- tax (VAT) and the grand total, and the currency.
If a value is unreadable, say so; never guess a number.

## 2. Check the numbers add up
Sum of lines (+ tax) must equal the total on the document. If it doesn't, stop and report the difference
instead of entering it.

## 3. Match what already exists
- Supplier / customer: `erp_find` by name with `like` (e.g. `[["supplier_name","like","%Flour%"]]`). One clear
  match: use its `name`. None: create it only when the document clearly names a business; several: ask.
- Items: `erp_find` Item by item_name or item_code. Reuse the item the business already uses for the same thing.
  A new item gets a short upper-case item_code and the right item_group.
- Duplicates: `erp_find` Purchase Invoice with `[["supplier","=",<supplier>],["bill_no","=",<number>]]` and
  `docstatus` < 2. If one exists, don't enter it again: report "already entered as <name>". (ERPNext also refuses
  a repeated bill number in the same financial year.)

## 4. Make the draft
- Supplier bill -> Purchase Invoice: `supplier`, `bill_no`, `bill_date`, `posting_date` (today unless told),
  `set_posting_time: 1` when posting_date isn't today, `due_date`, `items` [{item_code, qty, rate}].
  Stock: when the bill is for stock items (Item `is_stock_item` 1) and the goods came with it, which is how most
  small shops work, add `update_stock: 1` and `set_warehouse` (the warehouse the owner named, else the one
  warehouse that isn't a group, else ask), so the bill also puts the goods into stock. Leave them out only when
  the business records deliveries separately (a Purchase Receipt for this order exists or the owner said so).
  Without them ERPNext parks the cost in "Stock Received But Not Billed" and the stock never goes up.
- Tax on the document (Korean VAT 부가세 10%, or any other): add a `taxes` row so the draft's total matches:
  `{"charge_type": "On Net Total", "account_head": <the tax account>, "rate": 10, "description": "VAT 10%"}`.
  Find the account with `erp_find` Account, filters `{"account_type": "Tax", "is_group": 0}` (fields name,
  account_name). Stackee's setup makes two: "... Input" for tax paid on purchases (Purchase Invoice, Purchase
  Order) and "... Output" for tax charged on sales (Sales Invoice, Sales Order, Quotation). If there's none, say so
  and ask; don't pick another kind of account.
- Customer order -> Sales Order: `customer`, `transaction_date`, `delivery_date`, `items`.
- Sale already delivered and billed -> Sales Invoice: `customer`, `posting_date`, `due_date`, `items`.
- Receipt for a small expense -> ask the lead which expense account the owner uses before entering it.
Then `erp_get` the draft and compare its grand_total with the document. Fix with `erp_update` until they match.

## 5. Ask the owner
`erp_ask_approval` once per checked draft, with `why` like: "Flour Co bill F-1021 from the 18 Dec email,
totals match (352,000 won)." Then report: what you entered, the link, and that it waits for their OK.

## Never
Never submit, cancel or delete (you have no tool for it, and don't look for another way). Never enter the
same document twice. Never change a final entry: tell the owner what should change instead.
