# Site guide: CLINIC-HEALTH (clinics, therapists, online booking, patient accounts, staff tools)

Studied: Jane, Cliniko, Zocdoc, Doctolib, MyChart, NHS App, Physitrack, One Medical

People come to a clinic site to do one thing: get an appointment with the right person at
a time that suits them, and know what it will cost. Everything else (who the therapists
are, where the clinic is, what a treatment involves, the cancellation rules) exists to
make that booking feel safe. The leading products put a visible "Book" action on every
page, show the clinic, the practitioner and real free times BEFORE asking for any personal
details, keep payment and policy rules in plain words next to the button, and give the
patient one calm account where upcoming visits come first. Behind it, staff get a day
view per practitioner or room, one-tap check-in and no-show, and records that each role
sees only in part. Follow these patterns; make the site the clinic's own through photos,
colour and tone. Evidence: `out/research/clinic-health-research.md` (December 2026).

## What the first screen shows
- **Header**: logo (left), 4-5 links (Clinics, Therapists, Treatments and prices, About),
  "Log in" as a text link, and a solid **"Book an appointment"** button on the right that
  stays in the header on every public page. On phones the button stays visible next to
  the menu icon, never only inside the menu.
- **Hero** (its layout is the designer's, per style): one sentence saying what the clinic treats and for whom
  ("Physiotherapy for back, neck, sports and post-surgery recovery"), one line of proof
  (years open, number of clinics, therapist qualifications), and two actions: "Book an
  appointment" (primary) and "Find a clinic" (secondary). A real photo of a treatment
  room or a therapist at work, not stock models in white coats.
- **A quick-start strip just under the hero** (desktop: one row; phone: stacked): choose
  clinic, choose treatment, "See free times". It jumps straight into step 2 or 3 of the
  booking flow with those choices filled in.
- Within the first scroll on desktop: the clinics as cards (name, area, address, today's
  hours, "Book here"), and a short line on the deposit and cancellation rule with a link.
- Emergencies line in the footer and on the booking page: "This is not for emergencies.
  Call [local emergency number]." Health sites are expected to say this.

## The main flow, step by step
Choose -> see free times -> hold a time -> who you are -> check -> pay deposit -> done.
1. **Choose clinic** (skip when there is one). Cards with area, address and a small
   "next free: Tue 10:30" hint.
2. **Choose treatment**: a radio list, each with name, length ("45 min"), price and
   deposit, and a one-line description. First-visit / assessment marked clearly, because
   new patients usually must start there.
3. **Choose therapist or "Anyone available"** (default first option). Each with photo,
   name, specialities, languages and next free time. Filters on the listing page by
   clinic, speciality and language.
4. **Pick a time**: a strip of days (7 at a time, "Next 7 days" arrow, a calendar icon for
   far dates), then time buttons grouped Morning / Afternoon / Evening. A "Next free
   time" jump when the chosen week is empty. If nothing suits: "Join the waiting list".
5. **Hold**: selecting a time holds it for a short time (about 10 minutes) with a quiet
   countdown in the summary and a plain "Choose another time" link.
6. **Who you are**: sign in, or create an account inline (name, mobile, email, birth date,
   password), or book for a family member. Ask only what the first visit needs; longer
   health questionnaires come after booking by email link.
7. **Check your booking**: clinic, address, treatment, therapist, date, time, length,
   price, deposit due now, balance due at the clinic; "Change" link beside each line.
   The cancellation rule in one sentence with a required checkbox "I agree to the
   cancellation and refund policy" (linked).
8. **Pay deposit** through the payment provider, with the amount on the button
   ("Pay 20,000 won deposit"). Total, deposit and balance shown again.
9. **Done**: a clear success heading, the booking summary, "Add to calendar", directions
   link, what to bring and wear, how to move or cancel, and "Go to my appointments".
   A confirmation email or text with the same facts follows.
- A side summary panel (desktop, right, about 320px) or a sticky bottom bar (phone)
  shows the choices so far through steps 2-8. A step indicator ("Step 3 of 6") on top.
- Moving an appointment reuses steps 4-9 with the other choices filled in; the old time
  is released only when the new one is confirmed.

## Navigation and structure
- **Public**: Home, Clinics (list + one page each), Therapists (list with filters + one
  page each), Treatments and prices, Book, policies (privacy, terms, cancellation),
  Log in / Sign up / Reset password. Footer: each clinic's address, phone and hours,
  policy links, business registration details where required.
- **Patient account** (after login, a simple tab bar or left list): My appointments
  (default), Visit history, Exercises, Profile and privacy. The top of My appointments is
  the next visit as a card with Move, Cancel, Directions.
- **Staff side** is a separate app look under its own login: a left sidebar (Today,
  Calendar, Patients, Waiting list, Payments, My schedule), a clinic switcher at the top
  for people who work across clinics, and the user menu. Dense, quiet, work-first; no
  marketing header. Head office sees an "All clinics" choice in the switcher.
- **Phones**: public header collapses to logo + Book + menu; the patient account uses a
  bottom tab bar of 4 items; staff pages are usable on a tablet at the desk and on a phone
  for a therapist's own schedule.

## The key components
- **Clinic card**: photo, name, area, address, today's hours ("Open today 9:00-20:00"),
  phone, "Book here". Clinic page adds a map link, transport and parking, full hours with
  holidays, the team, and treatments offered there.
- **Therapist card**: square or 4:5 photo, name, title and licence, specialities as 2-3
  small tags, languages, clinic(s), next free time and "Book with [first name]". Profile
  page: short bio in first person, education, approach, treatments offered, and the
  free-time picker embedded so the patient never leaves the page to book.
- **Treatment row**: name, what it helps with, length, price, deposit, "Book this".
  Prices in a table on desktop, stacked cards on phones. No "from" prices without saying
  what changes them.
- **Time picker**: day strip with weekday + date, days with no free times greyed and
  labelled "Full"; time buttons at least 44px tall in a 3-4 column grid on phones, 4-6
  on desktop; taken times are simply not shown (not shown crossed out).
- **Appointment card** (patient): date and time large, treatment, therapist with small
  photo, clinic and address, status chip (Confirmed, Deposit paid, Moved, Cancelled,
  Refunded), actions Move / Cancel, and the deadline ("Free changes until Mon 10:00").
- **Exercise plan**: one card per exercise with video or image, sets x reps, how often,
  the therapist's note, and a "Done today" tick; a simple week view of ticks; an optional
  pain or difficulty rating 0-10.
- **Staff day view**: one column per therapist (or room), 15-minute rows with 30-minute
  labels, the current time as a line; each booking block shows time, patient name,
  treatment and a status label (Booked, Arrived, In treatment, Done, No-show, Cancelled)
  with colour AND text. Clicking opens a side panel: patient, contact, deposit, Check in,
  No-show, Move, Cancel, Take payment.
- **Front desk "Today"**: counts on top (booked, arrived, still to come, no-shows, deposits
  taken), the next arrivals list with one-tap Check in, gaps that could be offered to the
  waiting list, and unpaid balances.
- **Patient record**: header with name, birth date, contact, alerts (allergies, risks);
  tabs (Overview, Appointments, Notes, Exercises, Payments, Documents) shown only to
  roles allowed; a quiet line "Opening this record is logged."
- **Waiting list**: an inbox-style list (patient, wanted clinic / treatment / therapist /
  times, waiting since); a freed time shows matching people with "Send offer", and offers
  show their status (Sent, Expires in 2 h, Booked, Expired).

## States and messages
- **Empty**: no upcoming appointments -> "No upcoming appointments" with "Book an
  appointment". No free times this week -> "No free times this week" + "Next free time:
  Thu 14:00" + "Join the waiting list".
- **Loading**: skeleton day strip and time buttons, never a full-page spinner.
- **Time just taken**: "Sorry, someone booked 10:30 a moment ago. Here are the nearest
  times." with the list refreshed in place; the patient's other choices kept.
- **Hold expired**: "We held this time for 10 minutes. It may still be free." + "Try
  again".
- **Payment failed or cancelled**: back on the check page with the booking still held,
  the reason in plain words, and "Try again"; never a lost booking without telling them.
- **Late change**: inside the cancellation window Move and Cancel are replaced by the
  rule in one sentence and the clinic's phone number ("Within 24 hours of your visit,
  please call the clinic").
- **Refunds**: the appointment shows "Deposit refunded on 3 Mar" or "Deposit kept
  (late cancellation)" so there is never doubt about the money.
- **Waiting-list offer**: "A time opened: Tue 15:00 with Kim. We'll hold it until 18:00."
  If taken: "This time has been booked. We'll tell you when another opens."
- **Success**: a large clear confirmation, never only a toast.
- **Errors in forms**: a summary at the top linking to each field, and the message next to
  the field ("Enter your mobile number, like 010-1234-5678").
- **Limits**: one booking per person per day online, or the first visit must be an
  assessment: say the rule before the patient tries, not after.

## What the leaders get right / the common mistakes to avoid
Right:
- Free times before personal details; sign-in comes at the details step.
- One question per step with radio buttons, and a "check your booking" page before
  paying; the NHS found people dropped off without it.
- The price, length and deposit visible at every choice, the policy agreed to once.
- Moving is a first-class action, not only cancel.
- Staff see status changes from every desk at once; colour always paired with a label.
- Roles: schedulers never see notes or money; only therapists write clinical notes.
Mistakes:
- A "Request an appointment" form that ends in "we'll call you": that is not booking.
- Asking for a full health history before showing any free time.
- Showing taken times crossed out in a grid, or a long single drop-down of times.
- Booking embedded from another service that looks nothing like the site.
- Hiding prices or the deposit until payment.
- Stock photos of smiling doctors, a medical-cross icon, and hospital blue everywhere.
- Patient health details in emails or texts; send "You have a new message, log in"
  style notices for anything clinical.
- Staff pages built like the public site, with big heroes and little density.

## Style: what this kind usually looks like, and where there is room to be different
- Usual: calm, light backgrounds, lots of white space, one trustworthy accent (blue, teal
  or green), rounded friendly shapes (8-16px radius), real photography, a humanist sans
  at 16-18px body for readability by all ages. Health sites need large type, strong
  contrast (4.5:1 text) and generous touch targets more than most.
- Physiotherapy and movement clinics can be warmer and more active than medical clinics:
  photos of movement and hands-on treatment, a warm neutral or earthy palette, a confident
  display heading face. Avoid clinical cold blue.
- Room to differ: an editorial treatments page that explains conditions well, therapist
  profiles with personality, or a clear "first visit: what to expect" story. Keep the
  booking flow, account and staff tools conventional: familiarity is what makes people
  trust a health booking.
- Staff side: neutral, dense, the brand only as an accent; status colours reserved for
  booking states.
