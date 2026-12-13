# Research notes: BILL-SPLITTING sites

Scope: how the leading bill-splitting and group-expense products work and are laid out.
Products studied: Splitwise, Tricount, Spliit (open source), SplitPro (open source), Tab,
KakaoPay settlement (Kakao "정산하기"), Toss group settlement. Researched December 2026.
Public pages only (help centres, app-store listings, READMEs, press). No sign-in.

## Sources
- [SW-ITEMIZE] Digital Trends on Splitwise Itemize: https://digitaltrends.com/phones/splitwise-now-lets-you-calculate-everyones-share-of-a-restaurant-bill-including-tax-and-tip/
- [SW-PAYPERS] The Paypers, Splitwise Itemize launch: https://thepaypers.com/payments/news/splitwise-launches-itemize-receipt-splitting-feature-in-the-us-and-uk
- [SW-APP] Splitwise App Store listing: https://apps.apple.com/app/splitwise-bill-splitter/id458023433
- [SW-HELP-DASH] Splitwise help, dashboard vs group balances: https://splitwise.uservoice.com/knowledgebase/articles/746853-my-dashboard-balances-are-different-than-my-group
- [SW-HELP-WRONG] Splitwise help, "my balances are wrong": https://splitwise.uservoice.com/knowledgebase/articles/425486-help-my-balances-are-wrong
- [GERALD] Third-party explainer of Splitwise: https://joingerald.com/learn/life--lifestyle/how-does-splitwise-work
- [TRI-GLOSS] Tricount glossary: https://tricount.com/glossary
- [TRI-REQ] Tricount payment requests: https://tricount.com/expense-tracker-features/payment-requests
- [TRI-APP] Tricount App Store listing: https://apps.apple.com/us/app/tricount/id349866256
- [SPLIIT] Spliit README: https://github.com/spliit-app/spliit
- [SPLITPRO] SplitPro README: https://raw.githubusercontent.com/oss-apps/split-pro/HEAD/README.md
- [TAB] Tab App Store listing: https://apps.apple.com/app/id595068606
- [SPLITIP] Splitip listing (link-based claiming): https://apps.apple.com/gb/app/splitip/id6757296925
- [KAKAO-NEWS] The Fact, KakaoBank link split vs KakaoPay settlement: https://news.tf.co.kr/read/economy/2284807.htm
- [KAKAO-TIP] Kakao settlement how-to (status of paid / unpaid friends): https://www.ajd.co.kr/contents/basic-tip/detail/%EC%B9%B4%ED%86%A1_%EC%A0%95%EC%82%B0%ED%95%98%EA%B8%B0_%EB%8D%94%EC%B9%98%ED%8E%98%EC%9D%B4_%EB%B0%A9%EB%B2%95_3%EC%B4%88%EB%A7%8C%EC%97%90_%EC%95%8C%EB%A0%A4%EB%93%9C%EB%A6%BD%EB%8B%88%EB%8B%A4.-35601
- [TOSS] Toss Bank article on group settlement: https://www.tossbank.com/articles/34967

## Findings

### What the product is built around
- The core object is a **balance**: per person, "what they paid minus what they owe".
  Tricount computes each person's balance as total paid for the group minus their share
  of the group's spending (src: [TRI-GLOSS]). SplitPro computes balances on the fly from
  expenses (src: [SPLITPRO]).
- Home screens lead with the **total balance**: owed to you vs you owe, then a list of
  people with their individual balances (src: [GERALD], [SW-HELP-DASH]). Green for
  "owed to you", red/orange for "you owe" is the widely copied convention (src: [GERALD];
  exact colours are a convention, not an official spec).
- Splitwise distinguishes the overall dashboard total from per-group totals and users
  get confused when they differ (src: [SW-HELP-DASH], [SW-HELP-WRONG]). Lesson: show
  where every number comes from (inferred).

### Receipt reading and itemizing
- Splitwise Itemize: one person photographs the receipt, the app breaks it into lines,
  each person claims their items, shared items are split between those who claim them,
  and tax and tip are added proportionally (src: [SW-ITEMIZE], [SW-PAYPERS]).
- Friends can join by QR code without an account (src: [SW-PAYPERS]). Several newer
  apps use a share link opened in any browser, read-only or for claiming (src: [SPLITIP]).
- A user review says itemizing only worked on photos taken inside the app, not saved
  photos (src: [SW-APP]); leaders that accept both camera and gallery avoid this
  complaint (inferred).
- Tab: photo, tap items to claim, an item can be shared by several, tax and tip split
  proportionally; a reviewer complained about a tip amount they could not trace back to
  the receipt (src: [TAB]). Lesson: every computed number must be traceable to a line.
- Spliit's receipt scan uses a vision model; when the model's answer doesn't match the
  expected structure, it says nothing could be read rather than guessing (src: [SPLIIT]).
  Bigger models read poor photos better but cost more (src: [SPLIIT]).

### Split modes
- Common set: equally, by exact amounts, by percentages, by shares, plus "adjustments"
  (src: [SPLITPRO], [SPLIIT]). Itemized (by what each person had) is the receipt mode
  (src: [SW-ITEMIZE]).
- Leftover small units from uneven division are assigned deterministically (src:
  [SPLITPRO]). KakaoPay absorbs the remainder that can't be split to the won (src:
  [KAKAO-NEWS]). For won amounts, rounding to 1 or 10 won and showing who gets the
  remainder is required (inferred).

### Settling and payment status
- "Record a payment" / reimbursement as its own kind of entry (src: [SW-APP],
  [SPLIIT]); SplitPro treats a settlement as a split type (src: [SPLITPRO]).
- Tricount: "mark as paid" returns balances to zero; payment requests can be marked paid
  by the requester when money arrives (src: [TRI-REQ], [TRI-GLOSS]).
- Debt simplification (fewest transfers) is standard but optional, and confuses users
  when it moves debts between people (src: [TRI-GLOSS], [SW-HELP-WRONG]).
- Kakao's settlement status splits friends into "settled" and "not yet", with a reminder
  for those who haven't paid (src: [KAKAO-TIP]). Toss settlement opens from a link that
  anyone can read without the app (src: [TOSS]). KakaoBank's link-based split lets
  non-customers pay from a link (src: [KAKAO-NEWS]).

### Structure and extras
- Spliit group tabs: expenses, balances, information, activity, stats (src: [SPLIIT]).
  Features: search, categories, receipt photo attached to the expense, CSV export,
  installable web app (src: [SPLIIT]).
- SplitPro: installable web app is the main way to use it; export from balances view
  (src: [SPLITPRO]).

### What differs, and the better choice for a small personal site (inferred)
- Splitwise / Tricount are multi-user (everyone has an account). A single-owner tool is
  closer to "Kakao settlement + a ledger": the owner records, friends see a link. Keep the
  link read-only and simple.
- Groups vs people: leaders centre groups; a one-payer meal tool should centre **meals**
  and **friends**, with groups optional.
