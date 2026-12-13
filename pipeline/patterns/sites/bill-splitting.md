# Site guide: BILL-SPLITTING (shared meals, trips, house costs: who paid, who owes)

Studied: Splitwise, Tricount, Spliit, SplitPro, Tab, KakaoPay, Toss

People come to a bill-splitting site to answer one question fast: "who owes whom, and how
much?", and to add the newest bill with as little typing as possible. The leading products
all put the running **balance** first (owed to you / you owe, then one line per person),
and one big "add a bill" action right next to it. Receipt reading (photo in, lines out,
each person claims what they had, tax and service shared proportionally) is now the
expected way to add a restaurant bill. Everything else (history, people, settings) is one
tap away but never on the way. Research notes: `out/research/bill-splitting-research.md`.

## What the first screen shows
1. **The total balance**, large: "Friends owe you 84,000 won" (or "You owe 12,000 won"),
   with a smaller line underneath that splits it ("from 4 friends, 3 meals open").
   Positive and negative are told apart by sign and words, not colour alone.
2. **The main action**: one primary button, "Add a bill" / "New meal", with a camera
   option ("Take a photo of the receipt"). On phones it can be a bottom-centre or
   bottom-right floating button; on desktop it sits beside the total.
3. **People with open balances**, sorted by amount, one row each: initial or avatar, name,
   amount with direction ("owes you 21,000"), last activity date. Settled people are
   folded into a "Settled up (5)" line at the end.
4. **Recent bills**, 3-5 rows: date, place, total, how many people, status (open / partly
   paid / settled). "See all" link.
5. If something is waiting on the owner, a slim notice at the top: "1 receipt still needs
   checking". Never a hero, slogan or feature tour.

## The main flow, step by step
1. **Add**: take a photo or choose one from the gallery (both, always), or "enter by hand".
   Drag-and-drop on desktop. One receipt per bill; a second photo for long receipts.
2. **Reading**: a clear progress state on the photo ("Reading the receipt...", typically
   a few seconds, longer on a local model) with a Cancel. The owner can leave the page;
   the bill waits as "Needs checking".
3. **Check**: the photo on one side, the read lines on the other (item, quantity, price),
   plus the place, date, subtotal, tax/service, discount and total. Every field is
   editable in place. A line that the model was unsure about is marked. A **sum check**
   ("Lines add up to 92,000, the receipt says 94,000: 2,000 won difference") is shown
   until it matches or the owner accepts it.
4. **Who was there**: pick friends from chips (recent friends first), add a new one by
   name inline. The payer (usually the owner) is preselected.
5. **How to split**: a segmented control: Evenly / By items / By amounts (and optionally
   shares or percentages). By items: each line gets the people who had it, tapping several
   people shares that line. Tax, service and discount are spread in proportion to each
   person's items, and the screen says so.
6. **Review**: one row per person with their share, the rounding rule shown ("rounded to
   10 won; the 7 won remainder goes to you"), and totals that add up to the receipt.
7. **Done**: the bill is saved, balances update, and the owner gets the next actions:
   "Copy share link", "Send to friends", "Mark who paid". Each friend's line on the bill
   gets a paid / not paid toggle that later moves into their balance.
8. **Settle**: a payment is its own entry ("Minji paid you 21,000 won", date, optional
   note), recorded from the friend's page or the bill. Paying clears the oldest open bills
   first, or the owner chooses which.

## Navigation and structure
- Pages: Home (balances), Add bill, Check receipt, Split, Bill details, People (list),
  Person details, History, Settings, and a public read-only share page.
- Desktop: a slim top bar or a narrow left sidebar with Home, History, People, Settings,
  and the "Add bill" button always visible. Phones: a bottom tab bar with 3-4 items (Home,
  History, People, Settings) and the add button in the middle or floating.
- The add -> check -> split flow is a focused flow: no main navigation, a back arrow, a
  step indicator ("1 Photo, 2 Check, 3 Split"), and the main button at the bottom.
- The share page has no navigation at all: the bill, the shares, who has paid, and the
  owner's display name. Nothing editable, no sign-in.

## The key components
- **Balance figure**: large tabular numerals, currency in the local form (84,000 won /
  84,000원), direction in words. Never a lone minus sign.
- **Person row**: avatar/initial, name, direction + amount aligned right, chevron. Tap to
  open the person.
- **Bill row**: date (short), place, total, a people count or stacked avatars, a status
  pill (Open, 2 of 4 paid, Settled).
- **Receipt checker**: photo viewer with zoom and pan (pinch on phones), the line list as
  an editable table (item, qty, price, delete), "Add a line", totals block at the bottom
  with the sum check. Highlight the photo area of the selected line when the reader
  gives positions.
- **Person picker**: chips or a checklist with search; "Select all"; new name inline.
- **Item assignment**: each line shows small avatar toggles for the people present; a
  shared line shows "split 3 ways". A per-person running total stays visible (sticky
  footer on phones).
- **Split summary**: per-person rows that sum exactly to the bill, with a "how this was
  worked out" expander listing items, share of tax/service and rounding.
- **Payment entry**: amount, who, date, note; quick "Paid in full" button.
- **Share link card**: the link, Copy, and a note on what friends will see.

## States and messages
- **Empty home**: "No bills yet. Add your first receipt" with the add button; no fake data.
- **Reading**: progress on the photo; a long read shows "Still reading (a local model can
  take up to a minute)".
- **Could not read**: "We couldn't read this receipt. Try a clearer photo, or enter it by
  hand." Both choices as buttons; the photo is kept. Never guess numbers silently.
- **Partly read**: open the checker with what was read, unsure fields marked.
- **Totals don't match**: shown as a calm warning with the difference, not a blocking
  error; the owner can accept it ("Keep receipt total").
- **Nobody selected / one person**: the Split button stays disabled with a short reason.
- **Saved**: a quiet confirmation and the balance change ("Minji now owes you 21,000").
- **Settled**: person or bill shows "Settled up" with the date; balances at zero are
  folded away, not deleted.
- **Delete a bill**: confirm, then undo for a few seconds; balances recalculate.
- **Share link off or expired**: the public page says so plainly, with no data.

## What the leaders get right / the common mistakes to avoid
Get right:
- Balance first, one obvious add action, receipt photo as the fast path.
- Proportional tax and service on item splits, and the sum always matching the receipt.
- A payment is a record of its own, so history stays honest.
- A link friends can open without an app or account.
Avoid:
- Numbers people can't trace (a tip or charge that appears from nowhere is the top
  complaint). Always show the working.
- Moving debts between friends with "simplify debts" without explaining it; in a one-payer
  tool, don't simplify at all.
- Accepting only in-app camera photos; always allow gallery and file upload.
- Colour alone for owe / owed (fails colour-blind users and screenshots in grey).
- Rounding that leaves the total a few won off; say who absorbs the remainder.
- Long forms before the photo; the photo comes first, details are read from it.

## Style: what this kind usually looks like, and where there is room to be different
- Usually: clean, light, friendly; white or soft neutral surfaces, one brand colour on
  the add button, green for "owed to you" and a warm red or orange for "you owe", rounded
  cards (12-16px), tabular numerals, generous tap targets. Mobile-first layouts even on
  desktop (a centred column of about 560-720px for flows; a wider two-column check page).
- Room to be different: a warmer, more personal tone (a food or table theme, a receipt-
  paper texture on the checker, a characterful display font for the big balance), a
  designed dark mode, and calm language instead of debt-collector wording ("Minji's share"
  rather than "Minji owes"). Keep the numbers plain and the layout familiar.
