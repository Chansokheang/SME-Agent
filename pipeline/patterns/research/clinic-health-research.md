# Research notes: CLINIC-HEALTH sites

Scope: websites and systems for small and mid-size clinics (physiotherapy, chiropractic,
dental, GP, therapy, allied health) that combine a public site, online booking with
optional deposit, a patient account, and a staff side (schedule, front desk, records).
Products studied: Jane, Cliniko, Zocdoc, Doctolib, Epic MyChart, NHS App (GP booking),
Physitrack / PhysiApp, One Medical. Researched December 2026 from public pages only.

## Sources
- [JANE-BOOK] Jane guide, booking online for patients: https://jane.app/guide/booking-an-appointment-online-for-patients
- [JANE-FEAT] Jane online booking feature page: https://jane.app/features/online-booking
- [JANE-PREPAY] Jane guide, online booking pre-payments: https://jane.app/guide/online-booking-pre-payments
- [JANE-PAY] Jane payments page: https://www.jane.app/payments
- [JANE-CANCEL] Jane guide, cancellation policy: https://jane.app/guide/cancellation-policy
- [JANE-WAIT] Jane guides, wait list notifications: https://jane.app/guide/wait-list-notifications-client-experience , https://jane.app/guide/using-wait-list-notifications
- [JANE-ARRIVE] Jane guide, patient arrivals and no-shows: https://jane.app/guide/patient-arrivals-no-shows
- [JANE-SCHED] Jane guide, working with the schedule: https://jane.app/guide/working-with-the-schedule
- [JANE-SITE] A public Jane clinic booking site (multi-location rehab clinic): https://evernewrehab.janeapp.com/
- [JANE-APP] Jane patient mobile app page: https://jane.app/features/patient-mobile-app
- [CLINIKO-OB] Cliniko help, quick overview of online bookings: https://help.cliniko.com/articles/1023955-a-quick-overview-of-online-bookings
- [CLINIKO-BLOCK] Cliniko help, blocking a patient from booking: https://help.cliniko.com/en/articles/4600740-can-i-block-a-patient-from-booking-online
- [CLINIKO-ROLES] Cliniko help, user security roles and restricted notes: https://help.cliniko.com/en/articles/1087327-user-security-roles , https://help.cliniko.com/en/articles/1666457-restrict-treatment-notes-and-letters
- [ZOCDOC-CONV] Zocdoc, what a high-converting booking experience looks like: https://www.zocdoc.com/resources/blog/article/high-converting-healthcare-booking-experience-looks-like/
- [ZOCDOC-CRIT] Pratt IxD design critique of the Zocdoc iOS app: https://ixd.prattsi.org/2024/01/design-critique-zocdoc-ios-app/
- [DOCTOLIB-GUIDE] Independent patient guide to booking on Doctolib: https://facil-guide.pages.dev/en/guide/use-doctolib/
- [DOCTOLIB-NAV] Maze case study, Doctolib app navigation revamp: https://maze.co/customers/doctolib-mobile-navigation/
- [MYCHART] Epic post and health-system notes on the MyChart redesign: https://www.epic.com/epic/post/idea-reality-new-patient-designed-mychart-experience , https://www.uvahealth.com/healthy-practice/what-your-patients-can-expect-from-the-epic-upgrade
- [NHS-BOOK] NHS App design history, GP appointment booking updates (Oct 2025): https://design-history.nhsapp.service.nhs.uk/gp-services/2025/10/appointment-booking-updates
- [NHS-START] NHS service manual, start page pattern: https://service-manual.nhs.uk/design-system/patterns/start-page
- [PHYSITRACK] Physitrack and PhysiApp patient experience: https://www.physitrack.com/en-nz/physiapp-patient-experience , NHS MSK digital playbook: https://transform.england.nhs.uk/key-tools-and-info/digital-playbooks/musculoskeletal-digital-playbook/web-based-exercise-prescription-to-provide-home-exercise-programmes
- [ONEMED] One Medical provider and visit pages: https://onemedical.com/providers/paul-scheel , https://onemedical.com/remote-visits

## Findings

### What patients come to do, and what goes first
- Booking is the main job; the booking button should be visible across the whole site,
  not buried in a menu (src: [ZOCDOC-CONV]).
- More than 70% of Zocdoc bookings are made on phones; the target is a full booking in
  under about two minutes on a phone (src: [ZOCDOC-CONV]). Vendor figure, not a standard.
- About 43% of bookings happen outside opening hours (src: [ZOCDOC-CONV]); online booking
  replaces phone calls, which clinics value (src: [JANE-FEAT], reviews).
- Show provider name, location and availability BEFORE asking for any personal details:
  "information first, form second". Do not front-load intake forms (src: [ZOCDOC-CONV]).
- Many patients check reviews before booking (vendor-cited 84%) (src: [ZOCDOC-CONV]).
  For a small clinic chain, trust comes from therapist credentials, photos and clear
  prices rather than a review score (inferred).

### Booking flow
- Jane: sign in (or later), choose location first if there are several, then choose by
  discipline, by treatment, or by practitioner (with staff photos); a treatment list on
  the left stays editable while a calendar of free times shows on the right; "next 7 days"
  paging plus a date picker; selecting a slot holds it, with an obvious undo to release
  it (src: [JANE-BOOK]).
- Cliniko: public booking page, no login needed; patient picks service, location and
  practitioner; times are grouped into morning / afternoon / evening, showing the first
  free time of each day part; then basic details, which are matched to an existing
  record by email and mobile; optional prepayment and automatic forms; confirmation
  email with a calendar file (src: [CLINIKO-OB]).
- Doctolib: results list shows each practitioner's next free slot; the practitioner page
  has a calendar of free slots and a "next availability" jump when nothing is soon;
  filters by availability, visit type and language spoken; a review step shows
  practitioner, date, time and visit type before "Confirm"; booking then appears under
  "My appointments" (src: [DOCTOLIB-GUIDE]).
- NHS App: replaced one page with many drop-downs by one question per page (type, place,
  professional), then a filtered list of appointments; added a "check your answers"
  page because analytics showed people leaving before confirming; confirmation uses a
  clear success banner with add-to-calendar and a link to upcoming appointments;
  drop-downs replaced by radio buttons (better for screen readers). 15 research rounds,
  438 users (src: [NHS-BOOK]).
- One Medical: choose visit type (in-person or video), then a provider; provider pages
  show free times for today and tomorrow and the visit length (src: [ONEMED]).
- Shared pattern: choose clinic -> choose treatment (or therapist) -> see free times by
  day -> hold a slot -> details / sign in -> review -> pay if required -> confirmed with
  calendar file (inferred from all of the above).

### Deposits, cancellation, no-shows
- Clinics can require a card on file, a deposit, or full payment at booking to cut
  no-shows (src: [JANE-PAY], [JANE-PREPAY]).
- The cancellation policy is shown and agreed to during booking, repeated in reminder
  messages, and the late-cancellation window defaults to 24 hours, configurable up to
  7 days (src: [JANE-CANCEL]). 24 hours is a common convention, not a rule.
- Inside the late window online cancel is replaced by "contact the clinic"; a short grace
  period right after booking still allows cancelling (Jane: 3 minutes) (src: [JANE-CANCEL]).
- Public Jane clinic sites put a policy notice (deposit for first visits, 24-hour change
  rule) near the top, before the location list (src: [JANE-SITE]).

### Wait list
- When a booking is cancelled, moved or no-showed, the system checks the wait list and
  holds the slot for eligible patients for a set time (an example clinic: 3-5 hours),
  emailing a link to book it; if someone else gets it first, the patient sees a plain
  "no longer available" message and is told they will be notified again (src: [JANE-WAIT]).
- Patients join the list from the online booking site when no time suits (src: [JANE-WAIT]).

### Public site structure
- A multi-location booking site lists each location as a block: name, short description,
  address, a "Book" button, and a grid of staff cards with photo and name linking to that
  person's booking view (src: [JANE-SITE]).
- Sign in / sign up for current patients sits in the header (src: [JANE-SITE]).
- The NHS start-page pattern names the task with a verb ("Book an appointment") and sets
  expectations before the first step (src: [NHS-START]).

### Patient account
- MyChart's redesign puts four shortcuts at the top (Visits, Messages, Test results,
  Billing; others in a menu), then a feed of what needs doing: upcoming visit reminders,
  check-in tasks (src: [MYCHART]). Patient information is kept "front and centre".
- Family members' appointments can appear in one account (src: [MYCHART]).
- Research found patients want to move appointments, not only cancel (src: [NHS-BOOK]).
- One login across several clinics is valued; separate passwords per clinic are a common
  complaint (src: [JANE-APP], reviews).
- Home exercises: each exercise has a demonstration video, sets and reps; the patient
  logs completion and rates pain and difficulty; clinicians see adherence trends
  (src: [PHYSITRACK]). Adherence to home exercise is generally low (src: [PHYSITRACK]
  NHS playbook and cited reviews), so reminders and a simple "done" tick matter (inferred).

### Staff side
- Day view: one column per practitioner (or per room), the current day by default
  (src: [JANE-SCHED]).
- Arrived and No-show buttons sit at the top of the appointment panel; arrived turns the
  block green, no-show reddish; self check-in shows a person icon; changes update in
  real time across screens (src: [JANE-ARRIVE]). Colours are Jane's choice: use status
  labels plus colour, never colour alone (inferred, accessibility).
- Roles: a scheduler never sees money or clinical notes; reception sees forms as
  configured; only practitioners write treatment notes; notes can be limited to their
  author (src: [CLINIKO-ROLES]). No public detail on record-view audit logs was found;
  recording every opening of a record is a legal expectation in many countries
  (inferred; check local law, e.g. Korea's medical and personal-data rules).
- Public booking pages are open to anyone; mitigations are daily booking limits, terms
  of use and staff notifications (src: [CLINIKO-BLOCK]).

### Where the leaders differ
- Login before or after picking a time: Jane asks existing patients to sign in first;
  Cliniko needs no login. For a small clinic, let people pick a time first and sign in or
  create an account at the details step (inferred, supported by [ZOCDOC-CONV]).
- Times shown as a full week grid (Jane, Doctolib) vs. first slot per day part (Cliniko)
  vs. a filtered list (NHS). On phones, a day strip plus a list of time buttons grouped
  morning / afternoon / evening works best (inferred).
- Marketplaces (Zocdoc, Doctolib) lead with search across many providers; a single clinic
  or small chain should lead with "Book" and its own clinics and therapists (inferred).

### Numbers that are conventions, not specs
24-hour late-cancellation window; 2-minute mobile booking target; slot-hold times
(around 5-10 minutes during checkout, hours for wait-list offers); 44px minimum touch
targets; 4.5:1 text contrast (WCAG 2.2 AA, an actual standard).
