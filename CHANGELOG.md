# Changelog

All notable changes to MERQO Coaching Management Suite are recorded here.
The release workflow extracts the section matching the pushed tag
(`## [x.y.z]`) as the GitHub Release notes.

## [0.2.1] - 2026-12-22

Owner screenshot defect fixes (v0.2.0 demo on owner laptop).

### Changed
- Distinct MERQO CM theme: deep academic indigo/navy sidebar, amber/gold
  accents, cool blue-grey content — different appearance from MERQO ES
  emerald, same rules/layout/logo.

### Added
- Full in-depth audit from scratch (backend calculations/RBAC/isolation,
  ~1,100 UI controls click-through, print/license/demo/generator):
  ~150 defects found and fixed with regression tests (240 tests).
- Market research wave 2 (BD + global rivals): 19 more features —
  coupons, referrals, trial classes, feedback, doubt queue, early
  warning, routine generator, cheque register, vendors/PO, visitor
  log, leave balances, discount approvals, result recheck, asset
  depreciation, birthdays, budgets, WhatsApp click-to-chat, badges.
- All 32 A4 documents redesigned as a classic premium brand system
  (navy/amber, serif masthead, certificate frame/seal, footer refs).
- README value-for-money positioning vs monthly cloud rivals.

### Fixed
- Demo dashboard Today is rich on any date: payments, attendance,
  classes (including Friday), exam, event and enquiries dated today,
  refreshed idempotently on demo launch so an old demo database rolls
  forward instead of showing ৳0/empty widgets.
- Dashboard KPI duplication removed; widget headers no longer clip
  icon or View all; Students-by-Course axis labels no longer overlap
  or overflow; compact empty states instead of void widgets.
- Topbar search placeholder/Ctrl K badge overlap, Sign Out shown in
  no-login demo, duplicated footer identity, sidebar greeting wrap.
- Table headers wrap instead of clipping, sticky Actions shadow only
  when scrolled, density toggle named Comfortable.
- Enquiry Funnel nav/title match, duplicated Batch Waitlist removed,
  Promote Next states explained instead of dead-looking.
- Print Studio: document search at top, grouped equal-height cards,
  preview empty state instead of giant white void, controls pinned.

## [0.2.0] - 2026-12-21

Owner-test build after the v0.1.0 UI review (scored 10/100). Not yet
production-verified for sale; physical printing, multi-PC LAN, scanner
hardware and activation on the final build still need owner checks.

### Changed
- UI rebuilt on the MERQO e-Commerce Suite (ES) design system: ES shell
  (institute-first sidebar with greeting, collapsible icon rail with
  tooltips, breadcrumb topbar, command palette), dashboard hero /
  at-a-glance strip / KPI grid / quick actions / equal-height widgets
  with internal scroll, and ES table/form/modal styling on every page.
  Light-only premium palette (no dark theme), Bengali/English with
  Bengali digits in বাংলা mode, identical layout at 1920/1366/1024/853
  in expanded and collapsed navigation.
- Chrome text-clipping defects from the v0.2.0 UI audit baseline
  (topbar institute crumb, sidebar greeting, MERQO CM lockup sub,
  collapse label, dashboard widget titles) fixed by wrapping/widening,
  not by hiding text.

### Added
- Competitor-gap features (27): guardian message templates with
  copy-only compose, fee defaulter board with ageing/follow-up stages
  and promise tracking, absence-streak at-risk list, guardian meeting
  slots, student progress card + batch progress with teacher remarks,
  exam seat plan (roll/shuffle/mixed-batch), invigilation duty chart
  with conflict checks, Code 39 barcode admit entry (keyboard-wedge
  scanner, plain-text ID always printed), batch waitlist with capacity
  dashboard, class diary + syllabus coverage, substitution planner,
  online-class link records, installment plans, scholarships with
  renewals, item/chapter analysis, alumni + document checklist,
  enquiry funnel, assets/stock, transport routes, hostel occupancy,
  complaints, open model-test registration, OMR bubble-sheet entry
  (keyboard entry, not machine-read), and a data-health check.
- A4 print suite extended from 16 to 32 documents: fee defaulter list,
  progress card, batch progress, seat plan, duty chart, waitlist,
  class diary, scholarship letter, guardian meeting schedule + slip,
  online class sheet, item analysis, alumni list, OMR bubble sheet,
  hostel occupancy and transport route list — all Bengali/English,
  wired to live data in Print Studio and from the gap screens.
  Admit card now carries a Code 39 barcode with the plain-text
  admission ID under the bars. Still A4 only; still no ID cards.

### Fixed
- Print geometry at the ES standard: fixed table layout with explicit
  column widths (no one-character columns), embedded Hind Siliguri /
  Source Serif fonts, exact `@page` A4 sizes and margins, screen
  preview at true paper width, 20mm clear signature space, totals
  printed once, exam routine landscape, Bengali payment-method labels.
- Print Studio documents now populate student/payment/exam fields from
  the selected records instead of rendering blank fields.

## [0.1.0] - 2026-12-21

First owner-test build. Not yet production-verified for sale.

### Added
- Core platform: Electron + React + TypeScript, SQLite (WAL, foreign keys,
  `user_version` migrations), integer-paisa money, multi-institute and
  branch scoping, module toggles.
- Academic modules: institutes, branches, sessions, departments, levels,
  courses, subjects/chapters, classrooms, students, guardians, teachers,
  staff, enquiries/leads, admission/enrollments, batches, class routine with
  conflict detection, attendance, leave, assignments, study materials,
  notices, library, calendar/events.
- Exam modules: examinations, marks, grade scales/GPA, merit lists,
  question bank, question paper builder, MCQ tests with attempts, negative
  marking and ranking, certificates.
- Finance modules: fee structures, invoices (monthly recurring), payments
  with allocation, due/advance/waiver/refund, cash/bank/MFS accounts,
  expenses/income, payroll models, double-entry ledger, financial reports,
  reconciliation/daily closing.
- A4 print suite (16 documents): admission form/receipt, payment receipt,
  fee invoice, due statement, attendance sheet, class routine, exam routine,
  question paper, answer sheet, protected answer key, admit card, marksheet,
  merit list, salary slip, certificates. Bengali/English with Bengali digits
  in বাংলা mode; no ID cards.
- Bengali/English UI (Hind Siliguri), light-only premium theme, collapsible
  navigation, institute identity in the sidebar, Merqo CM lockup in footer.
- Users and role-based permissions (fail-closed, server-side), audit log.
- LAN host mode on port 47822 for multi-PC office use.
- Ed25519 licensing (`MERQCM1.` keys, `MCMDEV1.` device tokens) with a
  separate License Generator; production public key embedded at release
  build time only.
- Demo build with a realistic sample Bangladesh coaching institute.
- CI and tag-driven release workflows producing Setup, Portable, License
  Generator and Demo EXEs with SHA256SUMS.
- MERQO Ascending Ribbon branding (emerald/teal/gold), identical mark to
  MERQO e-Commerce Suite, Merqo CM lockup.

### Known limitations
- LAN transport is plaintext HTTP — trusted private network only.
- Executables are unsigned; SmartScreen may warn.
- Physical printing, multi-PC LAN, scanner hardware and activation on the
  final build still require owner hardware verification.
