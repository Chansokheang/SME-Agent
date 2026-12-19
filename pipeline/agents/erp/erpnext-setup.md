---
name: erpnext-setup
description: Set up a small business's ERPNext from what the owner said - warehouses, item groups, price lists, suppliers, customers and the first items - in the right order, with the ERP tools, and report what's ready.
---

# Set up the business's ERPNext

Stackee already ran ERPNext's first-run setup (company, country, currency, financial year, chart of accounts).
You make it fit this business. Work only with your erp tools; never ask for passwords or keys.

## 1. Read before you change
- `erp_find` the Company (name, default_currency, abbr), Warehouse, Item Group and Price List records.
- The default names are English: item groups "Products", "Raw Material", "Services", "Sub Assemblies",
  "Consumable" under "All Item Groups"; warehouses "Stores - <abbr>", "Work In Progress - <abbr>",
  "Finished Goods - <abbr>", "Goods In Transit - <abbr>"; price lists "Standard Buying" and "Standard Selling";
  unit "Nos".
- Read what the owner told the lead (your task) and any files they gave (docs/, uploads). Write down what
  you still don't know as questions; don't guess a business fact.

## 2. Plan it in the owner's words
Map the business onto ERPNext before creating anything:
| The owner says | In ERPNext |
|---|---|
| "we have 2 shops" | one Warehouse per shop (parent "All Warehouses - <abbr>") |
| "we sell bread and cakes" | Item Groups under "Products" |
| "we buy flour, butter, boxes" | Item Groups under "Raw Material" / "Consumable" |
| "we sell to cafes and walk-ins" | Customer Groups |
| "Flour Co delivers every week" | a Supplier |

## 3. Create, in this order
Groups and warehouses first, then parties, then items (items need their group and unit to exist):
1. Item Group, Customer Group, Supplier Group, Warehouse.
2. Supplier, Customer (keep the `name` ERPNext returns: it's a code, not the display name).
3. Item: `item_code` (short, upper case, e.g. FLOUR-25KG), `item_name`, `item_group`, `stock_uom`,
   `is_stock_item` (1 for things you count, 0 for services), and a price with `standard_rate` when known.
Before each create, `erp_find` whether it already exists (by name, and with `like` on the display name):
never make a second "Flour Co".

## 4. Never
- Never create invoices, orders or payments during setup.
- Never change the company's accounts or the chart of accounts.
- Never invent a supplier, price or tax rate the owner didn't give.

## 5. Report
What you made (a short table per kind, with links), what you skipped because it already existed, and the
numbered questions still open. End with what the owner can do next ("send me a supplier bill").
