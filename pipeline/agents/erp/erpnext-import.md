---
name: erpnext-import
description: Bring a business's own spreadsheet (customers, suppliers, items, opening prices) into ERPNext - read it, clean it, show the owner a preview, and only then add the records one by one, skipping duplicates.
---

# Import the owner's spreadsheet

## 1. Read the file
The owner's file is in the project folder (an upload, docs/ or the chat's files). With your computer, convert
.xlsx to rows (Python: `openpyxl` or `pandas`); read .csv as UTF-8 first, then cp949 (Korean Excel). Keep codes
and phone numbers as text (leading zeros).

## 2. Decide what each column is
Map columns to ERPNext fields, for example:
| Column says | Customer | Supplier | Item |
|---|---|---|---|
| 상호 / Name / Company | customer_name | supplier_name | item_name |
| 코드 / Code / SKU | - | - | item_code |
| 분류 / Category | customer_group | supplier_group | item_group |
| 단위 / Unit | - | - | stock_uom |
| 단가 / Price | - | - | standard_rate |
| 전화 / Phone, 이메일 / Email | Contact | Contact | - |
Columns you can't place: list them; don't drop them silently.

## 3. Clean
Trim spaces, unify spelling of the same name, remove exact duplicates, turn "12,000원" into 12000, mark rows
missing a required value. Check each row against ERPNext with `erp_find`: rows that already exist are skipped,
not changed.

## 4. Preview, then ask
Write `docs/bots/<your key>/import-preview.md`: counts (new, already there, problems), the first 15 new rows as
a table, and every problem row with its reason. Then stop and ask the owner one numbered question: "Add these
N records?" Import only after they said yes (the lead passes their answer on).

## 5. Add
`erp_create` one record at a time, groups first, then parties, then items. On an error, note the row and its
message and go on. Report: added, skipped (already there), failed (with reasons), and links to the lists.

## Never
Never change or delete records that were already there. Never import invoices or opening balances here: those
are entries the owner approves one by one.
