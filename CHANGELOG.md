# Changelog

All notable changes to MERQO Coaching Management Suite are recorded here.
The release workflow extracts the section matching the pushed tag
(`## [x.y.z]`) as the GitHub Release notes.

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
