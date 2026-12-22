# Competitor gap analysis — MERQO Coaching Management Suite (Merqo CM)

Research date: 2026-12-21. Owner bar: best product on the market, every
possible feature, buy-on-sight value for Bangladesh coaching/institute
owners. Hard constraints honoured throughout: **offline-first, no paid
APIs/cloud, A4-only printing, no student/teacher ID cards.**

## Method and honesty notes

- MERQO CM baseline is taken from code, not marketing:
  `docs/REQUIREMENTS_CHECKLIST.md` (53 parts, almost all "In build —
  verification pending"; only A4 print is unit-verified 18/18),
  `src/shared/entities.ts` (40 entities), `src/main/print.ts` (16 A4 print
  kinds), `src/main/academic.ts` / `finance.ts` / `service.ts`,
  `src/renderer/App.tsx` + `pages/Special.tsx`. Where a field exists but no
  workflow uses it, this doc says **partial**, not present.
- Competitor facts are vendor/comparison pages found by web search on the
  date above. **Vendor claims are not independently verified** — no trials
  were run. Several BD pages are SEO-heavy, prices are "as advertised",
  and some comparison sites are themselves vendors. Treat numbers as
  positioning signals, not market truth.
- "BD coaching cloud" aggregates Edumi, Shikkha, Penless, MentoroBD,
  CoachStack, BrainSton CoMS, Softin BD. "BD school SMS" aggregates
  SchoolDesk, SmartSchool.bd, Edumi (school), CG-EIMS, PixelIQ. A ● means
  leading products in that group advertise it, not all of them.
- EduAdmin was searched for but no reliable primary feature/pricing page
  surfaced in this pass; it is grouped with MyClassCampus/Proctur/Entab
  (Indian school/institute ERP) and marked unverified rather than invented.

## 1. Competitors

### Bangladesh — coaching-specific (the real fight)

| Product | Model (as advertised) | Advertised price | Strengths vs CM | Weakness / CM opening |
|---|---|---|---|---|
| Edumi (edumi.bd) | Cloud, coaching + school | ৳1,990/mo ≤450 students; ৳3,990 ≤1,000; ৳5,500 ≤1,500; every feature every plan, SMS per-message extra | Batch-wise monthly fee, one-tap SMS to all defaulters, absence SMS, at-risk list (absent several days), bKash/Nagad/Rocket/card payment, own website, model test + merit | Cloud subscription forever; SMS + gateway are paid add-ons; data on their server; needs internet daily |
| Shikkha (shikkha.io, Geeks Cloud IT) | Cloud browser + Android app, BN/EN | Basic ৳2,000/mo ≤300 → ৳16,000/mo ≤8,000; Standard/Premium higher; setup ৳2,000–5,000 | Coaching-native words (batch/model test), question bank + **OMR marking**, QR attendance, bKash/Nagad TrxID claims, SMS gateway (Standard+), purchase/inventory (Standard+), payment gateway + website (Premium) | Tier-gated features; cloud; SMS credit extra; per-student price grows with success |
| Penless Education | Cloud, 4 portals + 4 apps | ৳500/mo ≤30; ৳999/mo 20–120; ৳1,499/mo 120–220; ৳2,074/mo 220–520; SMS ৳0.50 each separate | Guardian/teacher/student logins + apps, app push free, SMS+WhatsApp, fingerprint attendance, auto monthly dues + one-click reminders, report cards, own website | Cloud + apps to maintain; SMS bill on top (their own example: ~5,200 SMS/mo = ৳2,600/mo — more than the software) |
| MentoroBD | Cloud, mobile dashboard | Free ≤10; ৳999/mo ≤100; ৳2,499/mo ≤300; ৳4,999/mo unlimited-ish | Online admissions, exam suite, digital store, gallery, custom domain | Feature-gated by plan (expenses only on Enterprise); cloud |
| CoachStack | Cloud | Free ≤20; Pro ৳99/mo (was ৳499) ≤100; Premium ৳199/mo (was ৳999) ≤1,000 | WhatsApp due reminders, printable receipts, discounts/partial payments, very cheap headline | Thin feature set vs CM (no payroll/ledger/question bank depth advertised); promo pricing; cloud |
| BrainSton CoMS | Cloud, multi-branch | Not published in results | **OMR without machine (browser scan)**, question papers in up to 100 sets each with own OMR key, QR attendance at door, admit card QR verify page, open model tests for outside students with instant roll, due-gate blocks attendance, AI doubt solving | Cloud; AI/QR-verify need internet + student app; due-gate is reputationally risky |
| Softin BD | Cloud or self-hosted licence | ৳2,000/mo; ৳15,000/yr; **৳35,000 one-time lifetime self-hosted** (own domain/hosting) | One-time option exists locally — proves BD owners will pay once | Buyer must host/secure a web app; generic feature list |
| EduGrix / Course37 (BD) | Cloud LMS+admin | EduGrix from ৳2,500/mo +VAT; Course37 $3.99/mo ≤50 | Parent portal (attendance/GPA/dues/report cards), QR attendance, OMR from office scanner, per-question analysis, installment fee plans, Bangla/English assistant drafting guardian reminders | Cloud, USD/VAT pricing, portal/app dependency |

### Bangladesh — school/college SMS products (adjacent, sets guardian expectations)

| Product | Advertised price | Relevant strengths | Why not a direct threat |
|---|---|---|---|
| SchoolDesk (JonakiSoft) | ৳8/student/mo (৳5 above 800), min ৳1,000/mo; setup ৳5,000; **one-time licence ৳50,000**; 6 SMS/student/yr incl., extra ৳0.50–0.80 | Absence SMS, SMS+WhatsApp event triggers, guardian portal + Android app, BN/EN | School/madrasa-shaped (classes/sections), browser-online only — their own page says office needs internet |
| SmartSchool.bd | ৳6,000/yr starter → ৳24,000/yr premium; SMS bundles ৳0.28–0.35/SMS | 27+ modules, website themes + free .institution.bd, QR attendance via phone, homework/class diary on guardian app, progress cards, ID/admit generators | School/KG/madrasa focus; cloud; ID-card-led (CM deliberately has none) |
| CG-EIMS (CodeGaon) | Setup ৳11,499–25,499 + ৳4,999–11,999/yr or ৳12/student/mo | Online admission, SMS API, own website/Android app | School/college web system; setup-heavy |
| PixelIQ Institute | **One-time ৳30,000 / 60,000 / 100,000** incl. training/support | One-time pricing precedent at CM's likely tier; online classes/materials + multi-campus at top tier | Generic institute system; SMS in mid tier implies gateway dependency |
| Market benchmark (SoftTechBro roundup, Dec 2026) | BD school software typically **৳2–20/student/mo + ৳2,000–15,000 setup**; SMS/gateway/devices extra | Confirms per-student subscription is the norm CM can undercut | Roundup of vendor pages, not audited |

### Global

| Product | Model / price (as reported) | Relevant strengths | Why not a direct threat in BD |
|---|---|---|---|
| Teachmint (India) | Quote-based; third-party reports ~₹18,000–36,000+/yr | Live classes + whiteboard, homework/material sharing, tests + auto-evaluation, ERP add-ons (admission/attendance/exam/hostel), multi-branch | Cloud/app, India curriculum/pricing, no BN/BDT/MFS workflow, sales-led pricing |
| Classplus (India) | ₹29,999/yr, ₹39,999/2yr published | Branded app + website to **sell** live/recorded courses, test series, fee collection, batch/attendance | It's a course-selling storefront, not an offline office system; cloud, commission/add-on reports vary |
| MyClassCampus (India, Teachmint-owned) | Quote-based | Mobile-first: homework alerts, smart attendance, hostel, canteen, complaints, GPS bus, live classes | Cloud/app; school-shaped; no BD localisation |
| Proctur / Entab CampusCare (India) | Quote-based, premium schools | Full ERP: transport+GPS, hostel, inventory, payroll, board report-card templates, parent app, SMS/voice alerts, lesson-plan workflow | Enterprise school price/complexity; cloud; CBSE/ICSE-shaped |
| Fedena (India/global) | $999 / $1,399 / $1,699 per institute/yr published (unlimited users); ~60–100 modules by tier | Transport, hostel, inventory, alumni, report cards, defaulter reminders, auto timetable (top tier), biometric/GPS/gateway integrations, online exams (top tier) | USD subscription, cloud, module-tier gating, no BN/BDT/coaching-batch depth |
| OpenEduCat (Odoo-based, open source) | Free community; enterprise support paid | Admissions waitlist/merit allocation, scholarships + installments, hostel mess/gate pass, transport routes, asset register, alumni lifecycle, barcode/RFID library, parent portal | Server/Odoo admin burden; generic university/school shape; implementation is the real price |
| Moodle / Canvas (LMS) | Moodle free self-host (MoodleCloud ~$110–530/yr small); Canvas quote ~$3–6/user/mo reported | Gradebook, quizzes/question bank, assignments/rubrics, competencies, mobile offline content | LMS only — no fees/payroll/ledger/admission office; hosting/admin burden (Moodle) or USD cloud (Canvas) |

**Pattern:** every BD rival leads with **guardian communication (SMS/app
push/WhatsApp), online payment, a website/portal, and increasingly OMR +
QR attendance** — all cloud/API-dependent. None leads with offline depth.
CM's differentiators — fully offline desktop, LAN multi-PC with no cloud,
one-time licence, double-entry ledger + payroll models, question
bank/paper builder/MCQ engine, BN/EN everywhere, A4 print suite — are
real and in several areas deeper than BD rivals, but invisible if the
daily guardian-communication and exam-day workflows look missing. The gap
plan below therefore prioritises *honest offline substitutes* (copy-only
message templates, printable progress cards, barcode admit entry, OMR-style
bubble-sheet entry) over chasing cloud features CM must not fake.

## 2. Feature matrix

● = present/advertised · ◐ = partial · ○ = absent/not advertised · — = n/a
CM column is code-checked (see §3 for evidence); competitor columns are
as-advertised.

| Feature | MERQO CM | BD coaching cloud | BD school SMS | Teachmint / Classplus | MyClassCampus / Proctur / Entab | Fedena / OpenEduCat | Moodle / Canvas |
|---|---|---|---|---|---|---|---|
| Offline core, no internet | ● | ○ | ○ | ○ | ○ | ◐ (self-host) | ◐ (Moodle self-host) |
| LAN multi-PC, no cloud | ● | ○ | ○ | ○ | ○ | ◐ | ◐ |
| One-time licence, no per-student fee | ● | ◐ (Softin/PixelIQ) | ◐ (SchoolDesk ৳50k) | ○ | ○ | ○ | ●/○ |
| BN/EN UI + print, BN digits | ● | ● | ● | ○ | ○ | ◐ | ◐ |
| Institutes/branches/sessions/courses/batches | ● | ● | ◐ | ● | ● | ● | ◐ |
| Enquiries/leads + follow-up | ● | ◐ | ◐ | ◐ | ● | ● | ○ |
| Online admission form + institute website | ○ | ● | ● | ● | ● | ● | ◐ |
| Batch capacity enforcement | ● | ◐ | ◐ | ◐ | ◐ | ● | — |
| Batch waitlist + promotion | ○ | ○ | ○ | ◐ | ◐ | ● (OpenEduCat) | — |
| Routine + conflict detection | ● | ● | ● | ● | ● | ● | ◐ |
| Teacher substitution planner | ○ | ○ | ○ | ◐ | ◐ | ◐ | ○ |
| Attendance (manual/grid) + analytics | ● | ● | ● | ● | ● | ● | ◐ |
| QR / fingerprint / face attendance | ○ | ● | ● | ◐ | ● | ● | ○ |
| Absence streak / at-risk list | ◐ | ● | ◐ | ◐ | ◐ | ◐ | ◐ |
| Homework / daily class diary | ◐ | ◐ | ● | ● | ● | ◐ | ● |
| Assignments + submissions + marks | ● | ◐ | ◐ | ● | ● | ◐ | ● |
| Study materials (local files) | ● | ● | ◐ | ● | ● | ◐ | ● |
| Online-class link records (Zoom/Meet/YouTube) | ○ | ● | ◐ | ● | ● | ● | ● |
| Live/recorded class hosting + course selling | ○ | ◐ | ○ | ● | ● | ◐ | ● |
| Question bank + paper builder (shuffle/sets) | ● | ● | ◐ | ● | ● | ◐ | ● |
| MCQ test engine (timer/negative/rank) | ● | ● | ◐ | ● | ● | ● | ● |
| OMR bubble-sheet reading | ○ | ● | ○ | ◐ | ◐ | ◐ | ○ |
| Per-question / chapter weak-topic analysis | ○ | ◐ | ○ | ◐ | ◐ | ◐ | ● |
| Exams, marks, GPA, merit list | ● | ● | ● | ● | ● | ● | ● |
| Progress report card (longitudinal, guardian-facing) | ◐ | ● | ● | ● | ● | ● | ◐ |
| Exam seat plan + invigilation duty chart | ○ | ○ | ◐ | ◐ | ● | ● | ○ |
| Admit card print (A4) | ● | ● | ● | ◐ | ● | ● | — |
| Barcode/QR on admit card + scan entry | ○ | ● | ● | ◐ | ◐ | ◐ | — |
| Student/teacher ID cards | — (excluded by owner) | ● | ● | ◐ | ● | ● | — |
| Fee structures, monthly billing, receipts | ● | ● | ● | ● | ● | ● | ○ |
| Installment plans (course fee split) | ◐ | ● | ◐ | ● | ● | ● | ○ |
| Due list / receivables | ● | ● | ● | ● | ● | ● | ○ |
| Fee defaulter workflow (ageing, promise, escalation, log) | ◐ | ◐ | ◐ | ◐ | ◐ | ● | ○ |
| Scholarship schemes (eligibility/renewal) | ◐ | ◐ | ◐ | ◐ | ◐ | ● | ○ |
| Discount/waiver/fine with ledger posting | ● | ◐ | ◐ | ◐ | ◐ | ● | ○ |
| Online payment (bKash/Nagad gateway, TrxID claim) | ○ | ● | ● | ● | ● | ● | ◐ |
| Cash/bank/MFS accounts, expenses, P&L/BS/trial/cashflow | ● | ◐ | ◐ | ○ | ◐ | ● | ○ |
| Double-entry ledger | ● | ○ | ○ | ○ | ◐ | ● | ○ |
| Payroll (fixed/per-class/hour/student/commission) | ● | ◐ | ◐ | ○ | ● | ● | ○ |
| SMS sending to guardians (paid gateway) | ○ | ● | ● | ● | ● | ● | ◐ |
| WhatsApp/SMS copy-only templates (no API) | ○ | ◐ | ◐ | ◐ | ◐ | ◐ | ○ |
| Guardian/student portal or app | ○ | ● | ● | ● | ● | ● | ● |
| Notices | ● | ● | ● | ● | ● | ● | ● |
| Guardian meeting scheduler (slots/invite/minutes) | ◐ | ◐ | ◐ | ◐ | ● | ● | ◐ |
| Library (books/issues/fines) | ● | ◐ | ◐ | ○ | ● | ● | ○ |
| Transport records (routes/vehicles/fees) | ○ | ○ | ◐ | ◐ | ● | ● | ○ |
| Hostel records (rooms/mess/fees) | ○ | ○ | ○ | ◐ | ● | ● | ○ |
| Assets / inventory / stock | ◐ | ◐ | ◐ | ○ | ● | ● | ○ |
| Alumni management (beyond a status) | ◐ | ○ | ◐ | ◐ | ◐ | ● | ◐ |
| Certificates (issue/revoke, A4) | ● | ◐ | ● | ◐ | ● | ● | ● |
| Calendar/events/holidays | ● | ● | ● | ● | ● | ● | ● |
| Lesson plan / syllabus coverage tracking | ◐ | ○ | ◐ | ◐ | ● | ◐ | ● |
| Discipline / behaviour / health records | ○ | ○ | ◐ | ◐ | ● | ● | ◐ |
| Complaint / helpdesk log | ○ | ○ | ○ | ◐ | ● | ◐ | ○ |
| Global search + Ctrl+K command palette | ● | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| CSV import/export | ● | ◐ | ◐ | ◐ | ● | ● | ● |
| Data health check (duplicates/orphans/missing phones) | ○ | ○ | ○ | ○ | ◐ | ◐ | ○ |
| RBAC, audit log, backup/restore | ● | ◐ | ◐ | ◐ | ● | ● | ● |
| A4 print suite (16 documents) | ● | ◐ | ◐ | ○ | ◐ | ◐ | ○ |

## 3. MERQO CM honest status on the requested features

Evidence key: `entities.ts` = entity/field exists (generic CRUD, search,
CSV come free from the registry); named `.ts` = workflow logic exists.

| Requested feature | CM today | Evidence |
|---|---|---|
| Progress report cards | **Partial** | `marksheet` + `merit-list` print kinds and marks/GPA/merit in `academic.ts`; no longitudinal per-student card combining attendance %, exam trend, subject strengths, fee status, teacher remarks across a period |
| SMS/WhatsApp copy-only templates | **Absent** | `notices` entity only; no template entity, placeholder rendering, or copy-to-clipboard flow anywhere in `src/` |
| Fee defaulter workflow | **Partial** | `finance.ts dueList/receivableReport`, waiver/discount/fine with ledger postings, due list UI in `Special.tsx FeeCollection`; no ageing buckets, reminder log, promise-to-pay date, escalation stages, or defaulter print/call list |
| Batch capacity / waitlist | **Partial** | Capacity enforced server-side (`academic.ts` `BATCH_FULL`, capacity 0 = unlimited); no waitlist entity, queue order, or promotion-on-vacancy |
| Teacher substitution planner | **Absent** | `leave` entity + routine conflict detection exist; nothing finds a free qualified substitute or records a substitution |
| Exam seat plan | **Absent** | `exams.room_id` + free-text `invigilator` only; no seat allocation, room layout, or duty chart |
| Guardian meeting scheduler | **Partial** | `events.kind` includes `Parent Meeting`; no per-guardian slots, invites, attendance, or minutes/action items |
| Homework diary | **Partial** | `assignments` + `submissions` (deadline, score, remarks); no daily class-diary entry per batch/date (what was taught, homework set, next class topic) |
| Transport / hostel records | **Absent** | No entities; only an expense category `Transportation` |
| Assets / inventory | **Partial** | `classrooms` doubles as resources (projector/computer/equipment + status) and library tracks book copies; no asset register (purchase, warranty, assignment, maintenance) or consumable stock (lecture sheets, stationery) |
| Alumni | **Partial** | `students.status` includes `Alumni` + lifecycle transitions in `academic.ts`; no alumni profile (result achieved, university/job, contact consent, success-story flag) |
| Scholarship management | **Partial** | `enrollments.discount_pct` auto-applies to invoices (`finance.ts`), waiver postings exist; no named schemes, eligibility criteria, approval, cap/budget, or renewal/expiry |
| Online-class link records | **Absent** | `materials.file_path` is a local path; no meeting-link entity tied to batch/routine with join history |
| Barcode admit entry | **Absent** | `admit-card` A4 print exists; no barcode/QR printed on it and no scan-to-mark-entry/attendance flow. (Barcode on an admit card is not an ID card — owner exclusion is respected.) |
| Data health check | **Absent** | Audit log, backup/restore, CSV import exist; no integrity/quality report (duplicate phones, orphan refs, missing guardian phone, negative stock of book copies, invoices without enrollment…) |
| Command palette / shortcuts | **Present, narrow** | Ctrl/Cmd+K palette + Ctrl/Cmd+B nav collapse in `App.tsx`, BN/EN hints in i18n; palette is page-jump per its hint text — no entity/action commands, no other shortcuts (new student, collect fee, print receipt…) |

Already stronger than BD rivals (keep, and say so in sales material):
double-entry ledger with P&L/balance sheet/trial balance/cashflow,
five payroll models, question bank + shuffled paper builder + MCQ engine
with negative marking, multi-institute/branch with tenant scoping,
fail-closed RBAC with 11 seed roles, LAN host/client, Ed25519 licensing,
16-document A4 print suite, full BN digits/dates/money.

## 4. Pricing / positioning notes

- BD coaching cloud norm: **৳500–2,500/mo** for small/mid centres
  (Penless ৳999 @ ≤120 students; Edumi ৳1,990 @ ≤450; Shikkha ৳2,000–4,000
  @ ≤300), scaling per student, **plus** SMS at ৳0.28–0.50/message,
  gateway charges, setup ৳2,000–15,000, and feature tiers. A 300-student
  centre on Edumi pays ~৳23,880/yr for software alone; Penless's own
  example adds ~৳2,600/mo SMS — the message bill can exceed the software.
- One-time precedents already exist in BD, so CM's model is not exotic:
  Softin lifetime self-hosted ৳35,000, SchoolDesk licence ৳50,000,
  PixelIQ ৳30,000/60,000/100,000 one-time. CM's edge over those: no
  hosting/server to secure, true offline + LAN, coaching-native depth.
- Positioning line the evidence supports: *"Pay once. No per-student fee,
  no SMS bill, no internet, your data on your PC — batches, model tests,
  fees, payroll and full accounts in Bangla and English."* Every clause is
  verifiable in the product; do not claim guardian app, online payment,
  website, or SMS sending — rivals have them, CM deliberately does not,
  and the copy-template + print substitutes (§5.2, §5.1) must be sold as
  the honest replacement, not implied to be sending.
- Buy-on-sight risk is not price, it is the demo moment: a rival demo
  shows a guardian phone buzzing. CM's demo must show its own moments —
  one-click defaulter call/message list, printed progress card + merit
  list, seat plan, barcode admit entry, Ctrl+K speed — hence the ranking
  below favours visible daily-workflow features over back-office depth CM
  already has.

## 5. Gaps ranked by owner value (BD coaching market)

Impact/effort 1–5 for a typical BD coaching owner (5 = highest).
Priority ≈ impact ÷ effort, adjusted for demo visibility and accounting
risk. All items are feasible offline with no paid API/cloud.

| # | Gap | Impact | Effort | Note |
|---|---|---|---|---|
| 1 | SMS/WhatsApp copy-only templates + bulk copy lists | 5 | 2 | Direct honest substitute for rivals' #1 feature; absence/due/result messages typed by hand daily |
| 2 | Fee defaulter workflow (ageing, promise-to-pay, reminder log, call list print) | 5 | 2 | Money leakage is the owner's #1 pain; due list already exists to build on |
| 3 | Progress report card (A4, longitudinal) + batch progress summary | 5 | 2 | Guardian-facing proof of value; rivals advertise report cards, CM has only marksheet |
| 4 | Exam seat plan + invigilation duty chart (A4) | 4 | 2 | Model-test day chaos; pure allocation logic + print, no new data risk |
| 5 | Barcode on admit card + scan entry/attendance (keyboard wedge) | 4 | 2 | Matches QR-attendance demos without ID cards or apps; scanner is just a keyboard |
| 6 | Batch waitlist + capacity dashboard + promotion | 4 | 2 | Admission season: full batch = lost sale today; capacity enforcement already exists |
| 7 | Homework / daily class diary | 4 | 2 | Guardian-app diary is a rival headline; printable diary sheet is the offline answer |
| 8 | Teacher substitution planner | 4 | 3 | Sick teacher = cancelled class = refund demands; leave + routine data already present |
| 9 | Absence-streak / at-risk + guardian contact list | 4 | 1 | Edumi advertises it; attendance analytics exist, streak query + copy-list is small |
| 10 | Installment plan builder for course fees | 4 | 2 | Admission/admission-coaching fees are paid in installments; recurring monthly billing exists, fixed-split plans don't |
| 11 | Scholarship schemes (named, capped, renewable) | 3 | 2 | Merit scholarships are BD coaching marketing; discount/waiver plumbing exists |
| 12 | Guardian meeting scheduler (slots, attendance, minutes) | 3 | 2 | Parent meetings sell renewals; events entity is only a shell today |
| 13 | Online-class link records + printable link sheet | 3 | 1 | Hybrid batches live on Zoom/Meet links scattered in Messenger; records only, no hosting claim |
| 14 | Data health check + duplicate merge helper | 3 | 2 | Trust feature; prevents the duplicate-student/orphan mess every rival demo hides |
| 15 | Command palette actions + shortcut set | 3 | 1 | Palette exists; adding actions (collect fee, new enquiry, print…) makes it a speed demo |
| 16 | Per-question / chapter weak-topic analysis | 4 | 3 | "Which chapter is the batch weak in" is coaching gold; MCQ attempts + marks already store the raw data |
| 17 | OMR-style bubble sheet print + manual/scan-assisted entry grid | 4 | 4 | Shikkha/BrainSton headline. Full camera OMR is risky; printed bubble sheet + fast keyboard entry grid + optional image import is the honest scope (see §7) |
| 18 | Alumni records + success-story list | 3 | 1 | Admission coaching sells results ("our students at BUET/DMC"); status exists, profile doesn't |
| 19 | Assets register + consumable stock (lecture sheets/stationery) | 3 | 2 | Shikkha gates inventory to Standard; CM can include it free — visible value, low risk |
| 20 | Transport records (routes, vehicles, student assignment, fee link) | 2 | 2 | Some institutes run buses/microbuses; records-only, no GPS |
| 21 | Hostel records (rooms, beds, mess, fee link) | 2 | 2 | Residential coaching exists outside Dhaka; records-only |
| 22 | Lesson plan / syllabus coverage tracker | 3 | 2 | Chapters/topics exist; coverage % per batch before exam is the missing view |
| 23 | Discipline / behaviour + health notes log | 2 | 1 | School-ERP staple; coaching value is guardian-dispute evidence |
| 24 | Complaint / helpdesk log with follow-up | 2 | 1 | Enquiry follow-up pattern reused for guardian complaints |
| 25 | Enquiry funnel analytics (source → admission conversion) | 3 | 1 | Lead source + status exist; conversion report is a query, not a module |
| 26 | Document vault per student (local file refs + checklist) | 2 | 1 | Admission documents (photo, certificate copies) tracked as checklist, files stay local |
| 27 | Open model-test registration (outside students, instant roll) | 3 | 3 | BrainSton advertises it; offline version = quick-register + admit + merit inclusion flag |

## 6. Implementation plan (concrete, per feature)

Architecture facts the plan relies on: `src/shared/entities.ts` registry
drives DB schema, generic CRUD UI, validation, search and CSV — a new
entity is cheap; workflow logic belongs in `src/main/academic.ts` /
`finance.ts`, exposed via `src/main/service.ts` with an RBAC entry in its
method-permission map; print kinds live in `src/main/print.ts`
(`PrintKind` union + `PRINT_KINDS` + BN/EN label tables); special screens
live in `src/renderer/pages/Special.tsx` (or a new page file registered in
`App.tsx`); every user string needs EN+BN in `src/renderer/i18n/index.tsx`
(BN: no Latin digits); money stays integer paisa; demo seed data in
`src/main/seed.ts`; tests in `tests/{academic,finance,core,print}.test.ts`.
Verify entity-table migration behaviour in `src/main/db.ts` before adding
entities to a shipped DB. Nothing below touches licensing, LAN transport,
or the payment-method order.

### Wave 1 — demo-visible daily workflow (items 1–7, 9, 15)

**1. Message templates (copy-only).** New entity `messageTemplates` in
`entities.ts` (name, kind: absence/due/result/admission/routine-change/
meeting/custom, lang en/bn, body with `{student} {guardian} {batch}
{amount} {due_date} {exam} {marks} {rank} {institute} {phone}`
placeholders). Seed BN+EN defaults in `seed.ts`/service init. Renderer:
"Copy message" action on student, due-list, attendance-absent and merit
rows (in `Special.tsx` + `CrudPage.tsx` row actions) rendering the
template in current UI language to clipboard with a toast that says
*copied*, never *sent*; bulk mode copies one message per line / downloads
a `.txt` call-and-message list. Template editor via generic CRUD.
Tests: placeholder substitution incl. missing value → blank, BN rendering,
bulk list order.

**2. Fee defaulter workflow.** Extend `finance.ts`: `defaulterList()`
ageing buckets (current, 1–30, 31–60, 61–90, 90+ days) over existing
invoices; new entity `feeFollowups` (student, invoice, date, channel:
call/visit/message-copied, promise_date, promised_amount, outcome, note,
staff). `service.ts` methods `finance.defaulters`, `finance.logFollowup`
(RBAC finance view/edit). UI: defaulter board in `Special.tsx
FeeCollection` (bucket tabs, promise-due-today highlight, copy-message
from item 1, log outcome inline). New print kind `defaulter-list` (A4
call list: student, guardian phone, batch, due, ageing, promise).
Invariant: workflow never changes billed/collected/receivable — it only
annotates. Tests: bucket boundaries, promise overdue query, totals
reconcile with `dueList`.

**3. Progress report card.** No new entity required: `academic.ts
progressReport(studentId, from, to)` aggregating attendance %, exams
taken, per-subject average + trend, best/weakest subject, merit positions,
assignment completion, fee status summary; optional `reportRemarks` entity
(student, period, teacher remark, guardian signature line flag) for the
human sentence. New print kinds `progress-card` (one student, A4 portrait,
institute header/logo, BN/EN) and `batch-progress` (whole batch summary,
landscape). UI entry from student row + Print Studio (`Special.tsx
PRINT_DOCS`). Tests: aggregation math vs marks/attendance fixtures, absent
exam handling, BN digits in print.

**4. Exam seat plan + duty chart.** New entities `seatPlans` (exam,
room, rows, cols, strategy: roll-order/shuffled/mixed-batch, seed) and
generated `seatAllocations` (plan, student, seat label) — or compute
deterministically in `academic.ts seatPlan(examId, rooms[], strategy,
seed)` and store only the plan + seed for reproducibility. Mixed-batch
strategy interleaves batches to deter copying — a real BD exam-hall need.
Invigilation: `examDuties` entity (exam, room, teacher, role) with
conflict check against routine/leave. Print kinds `seat-plan` (room grid
+ student list) and `duty-chart`. Tests: every enrolled student seated
exactly once, room capacity respected, same seed = same plan, duty
conflict detected.

**5. Barcode admit entry.** Print a Code-128-style barcode (pure
JS-generated SVG bars in `print.ts`, no dependency, no paid service) on
the existing `admit-card`, encoding admission ID/roll; plain-text ID stays
prominent (barcode secondary, per ES print rule). Renderer: scan box
(autofocus input; USB scanner = keyboard wedge) on attendance grid and a
new exam-entry mode in `Special.tsx` — scan → student found → mark
present/entered, beep/flash on unknown code, duplicate scan flagged.
Reuse the same scan box for library issue. Explicitly **not** an ID card:
barcode exists only on the exam admit card. Tests: barcode encoding
round-trip, unknown/duplicate scan handling, entry marks attendance once.

**6. Batch waitlist.** New entity `waitlist` (student/enquiry ref, batch,
position, joined date, status waiting/offered/admitted/expired/declined,
note). `academic.ts`: when `BATCH_FULL` would fire, offer waitlist join;
on enrollment withdrawal/completion, surface next-in-line promotion
prompt; capacity dashboard query (filled/capacity/waiting per batch) for
Dashboard + Batches page. Print kind `waitlist` optional. Tests: position
ordering, promotion respects capacity, expired offers skip correctly.

**7. Homework / class diary.** New entity `classDiary` (batch, date,
subject, teacher, topic taught [chapter ref], homework set, homework due,
next class topic, remarks). One entry per batch-session; quick-entry grid
in `Special.tsx` prefilled from today's routine. Print kind
`class-diary` (weekly A4 sheet per batch — the guardian-facing artefact).
Diary completion % feeds item 22. Tests: one entry per batch/date/subject
uniqueness (warn, not hard-block), weekly sheet range.

**9. Absence streak / at-risk.** `academic.ts absenceStreaks(batchId?,
minStreak)` over existing attendance + existing at-risk-by-marks cohort
view; Dashboard card + list with guardian phone and copy-message (item 1).
No new entity. Tests: streak across weekends/holidays (count class days
present in attendance, not calendar days), threshold boundary.

**15. Command palette actions + shortcuts.** Extend `App.tsx` palette
from page-jump to commands: new enquiry/student, collect fee, take
attendance, print receipt/admit/progress card, open defaulter board,
global search results inline; add shortcuts (e.g. Ctrl+N new record on
list pages, Ctrl+P print studio, Ctrl+F focus search, `?` shortcut help
overlay) — all listed in the help overlay, BN/EN. Respect RBAC visibility
(server still authoritative). Tests: palette filtering, shortcut help
renders both languages; manual keyboard pass at both nav states.

### Wave 2 — money and guardian trust (items 8, 10–14, 16, 18, 25)

**8. Teacher substitution planner.** `academic.ts
substitutionCandidates(date, routineSlot)`: teachers free at that time
(routine + leave + existing substitutions), ranked by subject match →
same batch assistant → lightest weekly load. New entity `substitutions`
(date, routine, absent teacher, substitute, status, note); routine print
and dashboard "today's substitutions" reflect it; payroll per-class model
counts substituted classes for the substitute (finance rule stated in UI).
Tests: conflict exclusion, ranking order, payroll class count.

**10. Installment plans.** New entity `installmentPlans` (enrollment,
total, count, first due date, interval) generating dated invoices through
existing `finance.ts` invoice machinery (each installment is a normal
invoice — billed/collected/receivable invariants untouched); plan progress
view + overdue installment joins defaulter board. Tests: split rounding
(last installment absorbs remainder paisa), cancellation of unpaid
installments only.

**11. Scholarship schemes.** New entities `scholarships` (name, kind:
merit/need/sibling/staff-child/custom, value % or fixed, max recipients,
budget cap, criteria, valid period) and `scholarshipAwards` (student,
scheme, approved by, start/end, status). Award applies via existing
`discount_pct`/waiver path — no second money path; cap enforcement counts
active awards; renewal list before expiry. Print kind
`scholarship-letter` (A4 award letter — guardian-visible marketing).
Tests: cap reached blocks new award, expiry stops discount on new
invoices only, totals reconcile.

**12. Guardian meeting scheduler.** New entities `meetings` (title, batch/
course, date, venue, agenda) and `meetingSlots` (meeting, student,
guardian, slot time, status invited/confirmed/attended/absent, minutes/
action items). Slot generator (start time + minutes per guardian),
copy-invite via item 1 templates, print kinds `meeting-schedule` and
per-guardian `meeting-slip`. Tests: slot generation no overlap, attendance
summary.

**13. Online-class link records.** New entity `onlineClasses` (batch,
subject, teacher, platform: Zoom/Google Meet/YouTube/Facebook/Other, link,
meeting ID/passcode note, scheduled date/time, recording link, status).
Records only — UI must not imply hosting. Print kind `online-class-sheet`
(link list per batch for guardians without Messenger access). Tests: CRUD
+ routine-day listing; link format warning only, never blocked offline.

**14. Data health check.** `service.ts dataHealth()` (admin manage RBAC):
duplicate student phones/rolls, students without guardian phone, orphan
references, enrollments in completed batches, invoices without enrollment,
book `available` ≠ copies − issued, negative/zero-capacity anomalies,
teachers double-booked (routine conflicts), stale enquiries past
follow-up date, backup age. Report page in `Admin.tsx` with severity,
count, drill-down list, and safe fixes only (open record / merge duplicate
students with explicit confirmation + audit). No silent auto-repair.
Tests: each check against seeded dirty fixture, merge preserves
enrollments/invoices/attendance.

**16. Per-question / chapter analysis.** `academic.ts itemAnalysis(examId
| testId)`: per-question correct %, most-chosen wrong option (from
`mcqAttempts.answers`), chapter rollup from `questions.chapter_id`;
batch weak-chapter list. UI table + print kind `item-analysis`. Tests:
percentages vs fixture attempts, unanswered handling.

**18. Alumni.** New entity `alumni` (student ref, completion year, result
achieved, institution/company now, designation, phone, consent to
publish, success-story flag, note) + one-click convert from Graduated
students; print kind `alumni-list` / success sheet for admission-season
display. Tests: conversion preserves student record, consent flag gates
print inclusion.

**25. Enquiry funnel analytics.** Report query over `enquiries`
(source × status × course conversion %, follow-ups overdue) in Reports
(`Special.tsx REPORT_TYPES` + `service.ts reports.run`); no new entity.
Tests: conversion math, date-range filter.

### Wave 3 — completeness (items 17, 19–24, 26, 27)

**17. OMR-style bubble sheet (honest scope).** Print kind
`omr-sheet`: A4 bubble sheet (roll bubbles + answer bubbles) generated
from an MCQ test/paper, matching the existing `answer-sheet` style.
Entry: fast keyboard grid in `Special.tsx` (type option letters per
student, live score/rank) writing normal `marks`/`mcqAttempts`. Camera/
scanner image OMR is **deferred** (§7) — do not market this as machine
OMR. Tests: sheet renders for 20/50/100 questions, entry scoring equals
MCQ engine scoring incl. negative marks.

**19. Assets + consumable stock.** New entities `assets` (name, category,
serial, purchase date/cost, warranty end, location/room, assigned to,
status, maintenance note) and `stockItems`/`stockMoves` (lecture sheets,
stationery: item, unit, qty in/out, reason, date) with low-stock flag.
Generic CRUD + dashboard low-stock card; expenses link optional.
Tests: stock balance = sum of moves, low-stock threshold.

**20. Transport records.** Entities `vehicles` (name/plate, driver, phone,
capacity, status), `transportRoutes` (name, stops note, monthly fee),
`transportAssignments` (student, route, pickup point, start/end).
Assignment can generate a fee-structure invoice line via existing finance
path. No GPS claim. Tests: capacity warning, fee generation.

**21. Hostel records.** Entities `hostelRooms` (building, room, beds,
monthly rent), `hostelAllocations` (student, room, bed, from/to, status);
rent via existing invoice path; occupancy list print. Tests: bed
double-allocation blocked.

**22. Syllabus coverage.** Query over `classDiary` + `chapters`:
covered/total chapters per batch-subject, % and remaining list before an
exam date; dashboard/report view. Depends on item 7. Tests: coverage math
with diary entries mapped to chapters.

**23. Discipline/health log.** Entity `studentNotes` (student, kind:
discipline/health/achievement/guardian-communication, date, note,
visibility) — RBAC-gated (people view/edit), never printed by default.
Tests: permission gating.

**24. Complaint log.** Entity `complaints` (from guardian/student, batch,
category, description, status, assigned staff, resolution, dates) reusing
enquiry follow-up pattern; overdue highlight on dashboard. Tests: status
flow, overdue query.

**26. Document vault checklist.** Entity `studentDocuments` (student,
document kind, status received/missing/returned, local file path, note).
Files stay on the institute PC; no upload claim. Admission-form print
shows checklist state. Tests: checklist completeness query.

**27. Open model-test registration.** Quick-register flow: minimal
student record flagged `external` (new status or enrollment flag —
decide in `academic.ts` lifecycle), instant roll allocation, admit print
with barcode (item 5), included in merit list with external marker,
convertible to full admission. Tests: roll uniqueness within exam,
conversion preserves marks.

### Cross-cutting rules for every item above

- EN+BN strings for every label/option/print line; BN mode shows Bengali
  digits/dates/money, identifiers (roll, admission ID, barcode payload)
  stay Latin. Golden rule: no clipping/overflow at any size/scaling, both
  nav states, internal scroll for long lists.
- RBAC entry in `service.ts` method map for every new method; fail-closed
  server-side; audit-log every money-adjacent or destructive action.
- Demo seed rows for each new entity in `seed.ts` so the demo EXE sells
  the feature; module toggle respected where a module is optional
  (transport/hostel/assets).
- Tests in the matching `tests/*.test.ts` file; print kinds added to
  `tests/print.test.ts` count; checklist doc updated per part.
- A4 only. No ID cards. No "sent", "hosted", "GPS", "online payment", or
  "machine OMR" wording anywhere in UI/print/marketing for these items.

## 7. Deferred, with reasons

| Feature | Reason |
|---|---|
| SMS/WhatsApp sending, guardian/student app or portal, institute website, online admission form | Paid gateway/hosting + internet + app-store maintenance — excluded by product rules. Copy-only templates (item 1), printable diary/progress/meeting slips are the honest offline substitutes. |
| Online payment gateway (bKash/Nagad/Rocket checkout, TrxID auto-verify) | Merchant credentials + APIs + internet. Manual MFS recording with reference already exists; a TrxID field + duplicate-TrxID warning is the offline ceiling (small add to payments if wanted). |
| Live/recorded class hosting, course selling, DRM video | Cloud infrastructure; different product (Classplus territory). Link records only (item 13). |
| Camera/scanner OMR reading | Accuracy risk on ordinary office scanners/printers; a misread merit list destroys trust faster than no OMR. Revisit only with a tested sheet design + confidence flagging + manual review queue; bubble-sheet print + fast entry (item 17) ships first. |
| Fingerprint/face attendance device integration | Hardware-vendor SDKs/protocols, per-device support burden. Barcode admit/attendance scan (item 5) covers the demo need with a ৳-cheap keyboard-wedge scanner. |
| QR attendance via student phone app / admit QR verify page | Needs student app + public verify server. Barcode on admit card is the offline equivalent. |
| AI question generation / doubt solving / auto-grading of written scripts | Paid AI APIs + internet; accuracy unverifiable. Question bank + shuffle builder already covers paper setting. |
| GPS bus tracking, hostel gate-pass app, canteen POS | Hardware/cloud; records-only transport/hostel (items 20–21) is the coaching-scale need. |
| Due-gate blocking attendance/exam entry for defaulters | Technically easy, reputationally dangerous, and punishes the student for guardian payment. Defaulter workflow (item 2) + owner-visible warnings instead; if ever added, owner-opt-in with override + audit. |
| Multi-campus cloud sync / head-office consolidation | Cloud dependency. Branch export/import + LAN already cover the offline model; consolidation reports can ride on export files later. |
| Board/university result import, government reporting formats | Needs verified current format research per board; do not guess compliance formats. |
| Student/teacher ID cards | Owner exclusion — permanent, not deferred. |

## 8. Implementation status (2026-12-21, competitor-gap workstream)

Implemented genuinely (logic + screen + demo seed + tests), offline only,
A4-only, no student/teacher ID cards, BN+EN, integer paisa, payment-method
order unchanged. Print kinds below are the parallel print workstream's;
screens work without them and only link to the existing Print Studio.

### Wave 1 — done
- **Copy-only message templates** (`messageTemplates`, BN+EN defaults for
  absence/fee-due/result/admission/routine-change/meeting/homework, seeded on
  institute setup and in demo): placeholder rendering, per-row copy and bulk
  copy/download call lists. Nothing is sent from MERQO CM — the UI says so.
- **Defaulter workflow** (`finance.defaulterList`/`logFeeFollowup`,
  `feeFollowups`): ageing buckets, escalation stage, guardian phone/batch,
  promise due-today/overdue, follow-up log, copy due message. Annotates only;
  totals reconcile exactly with the due list.
- **Progress report** (`academic.progressReport`/`batchProgress`/
  `saveReportRemark`, `reportRemarks`): attendance %, exam trend, subject
  best/weakest, fee due, teacher remark; student + batch screens.
- **Seat plan + duty** (`allocateSeats` roll/shuffled/mixed-batch,
  `generateSeatPlan`, `assignExamDuty`, `seatPlans`/`seatAllocations`/
  `examDuties`): capacity-checked, deterministic seed, duty conflicts
  (duplicate/leave/class clash) blocked.
- **Barcode admit entry** (Code 39 encode/decode with checksum,
  `scanAdmitEntry`, `examEntries`): keyboard-wedge scanner or typing,
  admission ID / instant roll / unique roll, duplicate + unknown + ambiguous
  results, attendance marked once. Plain-text code stays primary.
- **Waitlist + capacity** (`joinWaitlist`/`promoteWaitlist`/
  `expireWaitlistOffers`/`capacityDashboard`, `waitlist`): queue positions,
  offers with expiry, capacity-checked promotion; generic enrollment create
  now also enforces batch capacity server-side.
- **Homework/class diary** (`upsertClassDiary`/`classDiaryWeek`, `classDiary`):
  duplicate entry updates with a warning, copy-homework message.
- **At-risk absence streaks** (`absenceStreaks`): consecutive class-day
  streaks (weekends/holidays do not distort), guardian phone, copy message,
  plus marks-based at-risk list.
- **Palette actions + shortcuts**: quick actions (collect fee, attendance,
  defaulter board, seat plan/barcode, print studio, data health, shortcut
  help) in Ctrl/Cmd+K, Ctrl/Cmd+P print studio, Ctrl/Cmd+F global search,
  `?` shortcut help. Nav additions are grouped hub pages with the existing
  icon-tile pattern; no shell redesign.

### Wave 2 — done
- **Substitution planner** (`substitutionCandidates`/`assignSubstitution`):
  conflict-free ranking (subject match → batch assistant → lightest load);
  confirmed substituted classes count in Per Class payroll without
  double-counting a same-day Present mark.
- **Installment plans** (`createInstallmentPlan`/`installmentPlanProgress`/
  `cancelInstallmentPlan`): integer-paisa split (last absorbs remainder),
  normal invoices + ledger, cancel keeps paid installments.
- **Scholarships** (`awardScholarship`/`scholarshipRenewals`/
  `expireScholarshipAwards`): recipient + budget caps, percent/fixed,
  date-gated discount on new monthly invoices only, never stacks with the
  enrollment discount (larger wins).
- **Guardian meetings** (`generateMeetingSlots`/`meetingSummary`, `meetings`/
  `meetingSlots`): sequential non-overlapping slots, status tracking,
  copy invite.
- **Online-class links** (`onlineClasses`, `onlineClassSheet`): link records
  only, malformed-link warning never blocks saving, copy-link message.
- **Data health + duplicate merge** (`dataHealth`/`mergeDuplicateStudents`,
  admin:manage only): duplicate phones/rolls, missing guardian phones,
  orphans, over-capacity, routine conflicts, stale enquiries, negative
  stock, expired offers, backup age. Report only; merge is explicit,
  history-preserving, duplicate archived.
- **Chapter/item analysis** (`itemAnalysis`): per-question correct %,
  most-chosen wrong option, chapter accuracy, weak chapters.
- **Alumni** (`convertToAlumni`/`alumniList`): history preserved, publish
  consent gates the publishable/success-story list.
- **Enquiry funnel** (`enquiryFunnel` + report type): conversion by
  source/status/course, date range, overdue follow-ups.

### Wave 3 — done (records + honest scope)
- **Assets + stock** (`assets`/`stockItems`/`stockMoves`, `assetSummary`/
  `stockBalances`/`recordStockMove`): warranty-expiring list, balance from
  moves, low-stock flags, negative issue blocked.
- **Transport records** (`vehicles`/`transportRoutes`/
  `transportAssignments`): vehicle capacity enforced, fee via normal invoice.
  No GPS claim.
- **Hostel records** (`hostelRooms`/`hostelAllocations`): bed
  double-allocation and over-capacity blocked, occupancy/free beds, fee via
  normal invoice.
- **Syllabus coverage** (`syllabusCoverage`): covered/remaining chapters per
  subject from diary entries.
- **Discipline/health notes** (`studentNotes`), **complaints**
  (`complaints`, overdue follow-ups), **document checklist**
  (`studentDocuments`, completeness; files stay on the institute computer).
- **Open model-test registration** (`registerModelTestStudent`/
  `convertModelTestRegistration`): external student, instant unique roll
  (MT-001…), fee invoice, barcode entry by roll, conversion to admission
  preserving marks on the same student row.
- **OMR bubble-sheet data + entry grid** (`omrSheetData`/`parseOmrAnswers`/
  `submitOmrEntries`): letters/digits/blanks parsing, scoring identical to
  the MCQ engine including negative marks, ranked results, attempt upsert.
  Sheets are **not** machine-read — stated in the UI.

### Schema / safety
- 29 new entities (40 → 69) in `src/shared/entities.ts`; additive tables and
  columns only, `SCHEMA_VERSION` 2, existing databases upgrade in place.
- Every new delegate method has an explicit RBAC entry (fail-closed);
  data health/merge require `admin:manage`; mutations are not demo-safe
  reads. Generic CRUD guards enforce waitlist position, hostel bed,
  stock-negative, transport-full, scholarship-cap and duty-duplicate rules.
- Demo seed carries rich sample data for every new feature without changing
  the asserted student/enrollment counts.
- Tests: `tests/competitor-gap.test.ts` (34 tests) covers the logic above,
  including money reconciliation and RBAC coverage.

### Still needed from the parallel print workstream (new A4 kinds)
`defaulter-list`, `progress-card`, `batch-progress`, `seat-plan`,
`duty-chart`, `waitlist`, `class-diary`, `scholarship-letter`,
`meeting-schedule`, `meeting-slip`, `online-class-sheet`, `item-analysis`,
`alumni-list`, `omr-sheet`, plus a Code 39 barcode (admission ID / instant
roll, plain text prominent) on the existing `admit-card`. Hostel occupancy
and transport route lists are optional extras. No screen depends on these
kinds existing yet.

### Deferred (unchanged, honest)
Everything in §7 stays deferred for the stated reasons: SMS/WhatsApp
sending, guardian/student app or portal, institute website, online
admission form, online payment gateway/TrxID auto-verify, live/recorded
class hosting or course selling, camera/scanner OMR reading,
fingerprint/face attendance, QR phone attendance/verify page, AI
generation/doubt-solving/auto-grading, GPS bus tracking, hostel gate-pass
app, canteen POS, due-gate blocking attendance/exam entry, multi-campus
cloud sync, and board/university result import or government formats
without verified research. Student/teacher ID cards remain a permanent
owner exclusion, not a deferral. Physical barcode-scanner and A4 print
output still need verification on the owner's hardware/printers.


## 9. Deep-research wave 2 (2026-12-22)

Fresh web research on 2026-12-22, deliberately looking **past** the 27
gaps in §5 (all implemented, §8) for workflows those did not cover.
Same honesty rules: vendor/comparison pages as advertised, no trials
run, several sources are themselves vendors. New names found this wave:
**Biddaan** (BD coaching EMS+LMS), **Klaybyte School**, **Iskuly**,
**Z8School**, **TrustEdu ERP** (BD school), **EzSchools**, **iVake**,
**DigiPix**, **Scratchboard Training**, **ClassCampus**, **FeeAlert**
(India coaching), plus re-checks of Edumi, Shikkha, Penless, BrainSton,
CoachStack, SchoolDesk, Teachmint, Classplus, Fedena, OpenEduCat, Moodle.

### 9.1 What the fresh research changed

- **Biddaan is the most direct new BD rival.** Cloud EMS+LMS: QR/OTP/face
  attendance with auto-SMS, online exams with anti-cheat (tab-switch),
  bKash/Nagad/Rocket collection via SSLCommerz/bKash Merchant/ShurjoPay,
  **coupon campaigns** (% or fixed, expiry, per-coupon use limit),
  EduShop course/notes/model-test selling with coupons, website + lead
  management + **SMS marketing**, student/guardian portal in every pack,
  Zoom live classes with auto-recordings, data on AWS, export anytime,
  backup kept 30 days after cancellation, SMS recharged separately,
  student caps per pack (Essential 150 / Complete 350, extra per
  student), no self-serve trial (demo only). Their own FAQ confirms the
  model: internet required, monthly/yearly subscription, SMS extra.
  A rival comparison (Course37, checked 15 Sep 2026) lists a
  "Bidyaan" at ৳10/15/20 per student/month — treat as unverified
  positioning, possibly a different product spelling.
- **Shikkha's Nov 2026 price list is now fully published** (Basic
  ৳2,000/mo ≤300 → ৳16,000 ≤8,000; Standard adds SMS gateway + purchase/
  inventory; Premium adds payment gateway + website; setup ৳2,000–5,000;
  SMS credit bought inside; QR attendance + question bank/OMR in every
  plan; ZKTeco/RFID devices extra). Their own framing of owner pain —
  batches keep changing, fees hard to chase, marking eats an evening,
  enquiries get lost, per-class teacher pay causes arguments — matches
  CM's existing strengths and points at batch-transfer workflow (§9.2).
- **Edumi** now also advertises AI-assisted report cards, an installable
  app, attendance-drop flagging, and states plainly: cloud, internet
  required, ৳1,990/3,990/5,500 monthly tiers, every feature every plan,
  no setup fee, 30 days free. Live with paying institutions since
  Oct 2026 (their claim).
- **Penless** re-confirmed: ৳500–2,074/mo by student band, 2 months free
  yearly, SMS recharged separately, branded subdomain website.
- **BrainSton CoMS** re-confirmed plus: discounts with optional admin
  approval, admission approval queue, part-payment admission, combined
  leaderboards, pass/fail rules at six levels, branch wallets/payouts,
  rotating-QR door attendance, AI doubt solving. BrainSton LMS adds
  drip-release courses, device limits, community, website builder.
- **BD school ERP depth is rising**: Klaybyte (late marking, staff
  attendance, leave applications/approvals/**balances**, purchase orders,
  SMS/WhatsApp opt-out lists + delivery reports, sibling recognition),
  Iskuly (staff attendance + leave balances, reception/campus ops,
  vendors + purchase orders, ZKTeco punch review), Z8School (inventory
  purchases/suppliers, **fixed assets with depreciation**, leave
  balances, provident fund, bank advice; ৳2–10/student/mo + installation
  ৳5,000–15,000), TrustEdu (TC + dropout tracking, staff appraisals,
  visitor logs, vendor management), SchoolDesk (guardian PIN portal,
  duty roster, ৳8/student/mo, one-time ৳50,000 + ৳9,000/yr support/
  updates on-premises, office needs internet — their words).
- **Global coaching workflows CM lacked**: EzSchools (₹2–5/student/mo —
  demo classes, one-click batch transfer, extra-class/cancellation/
  substitute handling, **doubt threads**, **anonymous faculty ratings**
  with PTM notes, percentile + chapter accuracy); DigiPix/iVake/
  Scratchboard (counsellor round-robin assignment, demo/trial-class
  attendance against the enquiry, **discount authority limits with
  manager approval above them**, **post-dated cheque register** with
  presentation/bounce handling, refund prorated by sessions, source/
  campaign/referrer carried onto the student record, cost per retained
  student); FeeAlert (WhatsApp-first, no parent app — a direct answer
  to app friction); Fedena (automatic timetable generator as paid
  Ultimate module, feedback/survey forms plugin, visitor gate
  management, transfer certificates); OpenEduCat (AI auto-timetable is a
  paid add-on, predictive analytics/BI enterprise-only, faculty workload
  + leave balances); Moodle (competency frameworks/learning plans,
  badges, rubric grading, peer assessment); ClassCampus (student
  promotion + academic-year closing/locking, TC/migration, counselling
  cases, facility booking).
- **Complaints / friction evidence**: Classplus — quote-only pricing,
  reported ₹15,000–50,000+/yr, commission on course sales, SMS/WhatsApp
  credits extra, GST/gateway/renewal/storage add-ons, no-refund
  fixed-term terms, app-ownership transfer disputes, parents refusing
  another app (FeeAlert/Grovia/Edural/iTechGuides roundups, vendor-
  authored in part — directionally consistent, not audited).
  Teachmint — quote-only, reported ₹18,000–36,000+/yr, heavy for small
  centres, app-login friction for receipts. BD e-learning satisfaction
  research: poor internet and weak technical support are top student
  complaints — the offline argument in one line. Persistent
  telemarketing after giving a number to big BD coaching brands is a
  visible guardian complaint — CM's copy-only, owner-controlled
  messaging is the respectful opposite; never auto-blast.

### 9.2 New findings → implemented (offline, no paid API)

Implemented genuinely in this wave: pure logic in
`src/shared/growth.ts` (24 tests, `tests/growth.test.ts`), 17 new
entities in `src/shared/entities.ts` (additive tables; RBAC automatic
from each entity's module — admission/people/academic/exam/finance/
admin; BN field labels for every field), and a **Growth & Controls**
hub screen (`src/renderer/pages/GrowthPages.tsx`, BN/EN, Bengali
digits/money/dates in বাংলা mode). Money stays integer paisa; records
never silently post to the ledger or change an invoice — the screen
says so where it matters, and the normal finance/admission flow stays
the single money path.

| # | New finding (source) | CM implementation |
|---|---|---|
| 28 | Coupon campaigns with expiry + use limit (Biddaan) | `coupons` + `couponRedemptions`; checker validates status/window/course/use-limit, % or fixed with cap; redemption recorded, invoice discount still applied via normal finance flow |
| 29 | Referral incentives + referrer carried to admission (DigiPix, BD word-of-mouth) | `referrals` with reward kind/amount/status, conversion + due/paid reward summary, self-referral phone flag |
| 30 | Trial/demo class booking + outcome vs enquiry (EzSchools, DigiPix, Scratchboard) | `trialClasses` (Booked/Attended/No-show/Converted/Cancelled) + funnel % |
| 31 | Anonymous faculty ratings / feedback surveys (EzSchools, Fedena Forms) | `feedbackResponses` (1–5, anonymous flag, category/teacher/batch) + average/low-rating summary; invalid ratings never skew averages |
| 32 | Doubt-clearing queue (EzSchools; BrainSton AI version deferred) | `doubtTickets` human queue: open/overdue (>2 days)/avg wait; teacher answers recorded |
| 33 | Early-warning / dropout risk (Edumi attendance-drop flag, OpenEduCat predictive, ClassCampus) | Transparent rule-based score (attendance, streak, marks level+trend, overdue fees) with named reasons — labelled not-AI, a call list not a label |
| 34 | Automatic timetable generator (Fedena Ultimate, OpenEduCat paid add-on) | Local constraint solver: places weekly sessions avoiding teacher/batch/room clashes vs existing routine, spreads across days, preview-then-save, unplaced reported |
| 35 | Batch transfer + promotion (Shikkha pain point, EzSchools, ClassCampus) | `batchTransfers` with target-batch capacity check + fee-adjustment record; enrollment move stays in admission flow |
| 36 | Post-dated cheque register (DigiPix) | `cheques`: presentation dates, due-soon/overdue lists, bounced/cleared totals |
| 37 | Vendors + purchase orders (Shikkha Standard, Klaybyte, Iskuly) | `vendors` + `purchaseOrders`: payable balance, awaiting-delivery count |
| 38 | Visitor / gate log (Fedena, TrustEdu) | `visitors`: inside-now count, stale check-in warning |
| 39 | Leave balances + staff attendance (Klaybyte, Iskuly, OpenEduCat) | `leaveAllocations` + balance vs approved leave; monthly teacher/staff attendance summary over existing attendance records |
| 40 | Discount authority limits + approval queue (BrainSton, DigiPix, iVake) | `discountApprovals` + limit checker + pending amount summary |
| 41 | Result recheck/scrutiny workflow (board-exam culture; result-correction approvals in Indian ERPs) | `recheckRequests`: original vs revised marks, delta list, fee total |
| 42 | Fixed-asset depreciation (Z8School) | Straight-line current value per asset (5-yr default shown on screen) |
| 43 | Birthday / greeting list (guardian-relationship staple) | Upcoming birthdays (30 days) from student DOB, year-wrap safe |
| 44 | Recurring expense scheduler + budget vs actual (rent/utilities reality; ERP budget modules) | `recurringExpenses` due list with one-click explicit expense creation + next-date advance; `budgets` vs actual by category/month with over-budget flag |
| 45 | WhatsApp-first contact without an app (FeeAlert, CoachStack) | Click-to-chat `wa.me` links with prefilled message and BD number normalisation — user clicks and sends in WhatsApp; CM sends nothing, no API |
| 46 | Achievement badges (Moodle) | `achievementBadges` award/revoke records + per-student counts (certificates already existed) |

### 9.3 New findings → deferred, with reasons

| Finding | Reason |
|---|---|
| Online course selling / EduShop / drip content / device limits (Biddaan, Classplus, BrainSton LMS) | Hosting, payment gateway, DRM and app maintenance — different product; link records + materials already cover the offline need |
| Anti-cheat online exams (tab-switch detection), AI doubt solving, AI report cards/question generation (Biddaan, BrainSton, Edumi, Teachmint EduAI) | Needs student devices online and/or paid AI APIs; accuracy unverifiable. Human doubt queue + MCQ engine are the honest equivalents |
| SMS marketing blasts, opt-out/delivery-report infrastructure (Biddaan, Klaybyte) | Paid gateway; copy-only templates + click-to-chat keep the owner in control and guardians un-spammed |
| Face/OTP attendance, ZKTeco punch integration (Biddaan, Iskuly, Shikkha) | Hardware/vendor protocols per device; barcode admit entry already covers the demo need |
| Competency frameworks / learning plans / rubric & peer grading (Moodle) | University-LMS depth; chapter analysis + syllabus coverage + progress cards cover coaching need. Revisit only if a coaching owner asks |
| Academic-year closing/locking, TC/migration formats (ClassCampus, TrustEdu, Fedena) | Locking rules and TC wording must match BD board/institute practice — needs verified format research, not guessing; certificates + lifecycle already exist |
| Counsellor round-robin auto-assignment, cost-per-retained-student (DigiPix) | Enquiry funnel + source/referral tracking now cover the data; auto-assignment is a small follow-up if owners ask |
| Provident fund / bank-advice payroll files (Z8School) | School-MPO payroll shape, not coaching; payroll models + salary slips already deeper for coaching |
| Facility/room booking calendar, counselling case files (ClassCampus) | Classrooms + routine conflicts + student notes cover current need; booking calendar is a possible follow-up |
| MCP/AI-client data endpoint (SchoolDesk) | Exposes student data to external AI services — privacy/security risk, opposite of the offline promise |

### 9.4 Value-for-money, stated plainly (2026-12-22 prices as advertised)

A 300-student centre, software only, before SMS/gateway/devices:

| Option | Year 1 | 3 years | Notes |
|---|---|---|---|
| Shikkha Standard (≤300) | ৳30,000 + setup ৳2,000–5,000 | ~৳90,000+ | SMS credit extra; Premium (gateway+website) ৳48,000/yr |
| Edumi (≤450) | ৳23,880 | ৳71,640 | Every feature; SMS/payment add-ons extra; internet required |
| Penless Growth (120–220) | ~৳17,988 | ~৳53,964 | SMS separate — their example SMS bill can exceed the software |
| SchoolDesk (300 students) | ৳28,800 + setup | ~৳86,400 | 6 SMS/student/yr incl., extra ৳0.50–0.80; one-time ৳50,000 + ৳9,000/yr support |
| Biddaan | Not published (demo quote) | — | Student caps per pack, SMS extra, AWS-hosted |
| Classplus / Teachmint (India) | ₹15,000–50,000+ / ₹18,000–36,000+ | 3× that | Quote-only, commission/add-ons reported, no BN/BDT/MFS workflow |
| **MERQO CM** | **One-time licence** | **Same one-time licence** | No per-student fee, no SMS bill, no internet, data on the owner's PC, LAN multi-PC, every module included — including the wave-2 growth/controls above that rivals gate behind Standard/Premium/Ultimate tiers |

The honest trade-off, unchanged: rivals include guardian app/portal,
online payment and a website because they are cloud subscriptions;
CM deliberately does not, and replaces them with copy-ready messages,
click-to-chat links, printed progress/diary/meeting documents and
manual MFS recording. An owner who must have a guardian app should buy
the subscription; an owner who wants to pay once and own their data
offline gets more back-office depth (ledger, payroll models, question
bank, seat plans, defaulter workflow, coupons/referrals/trials,
feedback, early warning, routine generator) for a single payment.

### 9.5 Wave-2 sources (accessed 2026-12-22)

Biddaan https://biddaan.com/en · https://biddaan.com/en/features/payment-collection ·
https://biddaan.com/en/features · https://biddaan.com/en/faq ·
https://biddaan.com/en/about · Course37 vs Bidyaan https://course37.com/compare/bidyaan ·
Shikkha https://shikkha.io/blog/coaching-center-management-software-in-bangladesh/ ·
https://shikkha.io/blog/school-management-software-price-in-bangladesh/ ·
Edumi https://www.edumi.bd/en/ · https://www.edumi.bd/en/coaching-center-website/ ·
Penless https://penlesseducation.com/en · CoachStack https://www.getcoachstack.com/ ·
BrainSton https://brainstoncoms.com/en · https://www.brainstonlms.com/en ·
SchoolDesk https://school.jonakisoft.com/ · https://www.jonakisoft.com/software/schooldesk ·
https://school.jonakisoft.com/how-it-works · Klaybyte https://klaybyte.com/products/klaybyte-school ·
Iskuly https://www.iskuly.com/product · TrustEdu https://www.trusteduerp.com/ ·
Z8School https://z8school.online/school-management-software-trial-version-bangladesh-with-free-training ·
BD price roundup https://softtechbro.com/2026/12/15/school-management-software-price-in-bangladesh/ ·
Encoderbase guide https://encoderbase.com/blog/coaching-center-management-software-bangladesh
EzSchools https://www.ezschools.in/coaching · DigiPix https://www.digipixmedia.in/edtech/erp/coaching ·
iVake https://www.ivake.com/coaching-institute-management ·
Scratchboard https://scratchboard.cloud/marketplace/training-institute ·
SiteBuildIndia https://sitebuildindia.com/products/coaching-institute-software ·
FeeAlert https://www.feealert.in/compare/best-coaching-software ·
Grovia https://groviaos.com/blog/best-coaching-institute-management-software-india-2026 ·
https://groviaos.com/industries/education/compare ·
Classplus pricing/complaints https://edural.com/blog/classplus-pricing-india ·
https://www.itechguides.com/classplus-reviews-2025-pros-cons-ratings-pricing-and-alternatives/ ·
Fedena https://fedena.com/feature-tour/ultimate-modules ·
OpenEduCat https://openeducat.org/open-source-school-management-system/ ·
https://openeducat.org/solutions/free-school-management-system/ ·
Moodle https://moodle.com/news/new-moodle-3-1-support-competency-based-education/ ·
https://www.betterbuys.com/lms/reviews/moodle/ · ClassCampus https://www.classcampus.in/features ·
early-warning pattern https://www.nxiora.com/blog/attendance-analytics-identifying-at-risk-students-early

## Sources

Bangladesh coaching: Edumi https://www.edumi.bd/en/coaching-center-management-software/ ·
Shikkha https://shikkha.io/blog/coaching-center-management-software-in-bangladesh/ ·
MentoroBD https://www.mentorobd.com/ ·
Penless https://penlesseducation.com/en ·
Softin BD https://softinbd.com/coaching-center-software-in-bangladesh/ ·
CoachStack https://www.getcoachstack.com/ ·
BrainSton CoMS https://brainstoncoms.com/en ·
EduGrix https://edugrix.app ·
Course37 http://bestonlinecourseplatform.com/training-management-systems/course37

Bangladesh school/institute: SmartSchool.bd https://smartschool.bd/compare/best-school-management-software-bangladesh?lang=en
and https://smartschool.bd/kindergarten-management-software?lang=en ·
CG-EIMS https://www.codegaon.com/eims ·
Edumi school https://www.edumi.bd/en/school-management-software/ ·
price roundup https://softtechbro.com/2026/12/15/school-management-software-price-in-bangladesh/ ·
SchoolDesk https://school.jonakisoft.com/ ·
PixelIQ https://www.pixeliqit.com/products/institute-management-system/

Global: Teachmint/Classplus/MyClassCampus/Fedena comparison https://groviaos.com/blog/best-coaching-institute-management-software-india-2026 ·
Classplus/Teachmint pricing https://payperlms.com/guides/best-lms-for-coaching-institutes-india
and https://www.hertiv.com/blog/best-coaching-class-management-software ·
Fedena modules/pricing https://prohq.ai/vs/fedena/ and https://www.proems.in/compare/proems-vs-fedena/ ·
OpenEduCat https://openeducat.org/solutions/education-erp/ and https://openeducat.org/solutions/school-erp-software/ ·
Entab/MyClassCampus https://senseselec.com/blogs/best-school-management-software-in-india/ ·
Proctur https://proctur.com/blog/education-erp-software/ ·
Moodle vs Canvas https://www.teachfloor.com/blog/moodle-vs-canvas and https://www.selecthub.com/lms-software/moodle-vs-canvas-lms/

All competitor claims above are as advertised on those pages at research
time and were not independently verified by trial. MERQO CM status claims
are from the code and checklist cited in §3.
