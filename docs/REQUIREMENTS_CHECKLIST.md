# Requirements Checklist — MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

All 53 product parts mapped to status and evidence. **Status key:**
*Verified* = exercised by tests/hardware with evidence recorded;
*In build — verification pending* = code present in the v0.2.0 owner-test
build, awaiting integrated test/hardware verification by the coordinator;
*Pending* = not yet present. Nothing is marked Verified on the basis of
code existing alone. Print (part 42) is unit-verified (21/21 tests) and
marked as such in its row; physical printing remains a hardware check,
so the part as a whole is not yet Verified.

| # | Part | Status | Evidence |
|---|---|---|---|
| 1 | Institutes / multi-institute | In build — verification pending | entities.ts institutes; service tenant scoping |
| 2 | Branches | In build — verification pending | entities.ts branches; branch_id filtering |
| 3 | Sessions, departments, levels | In build — verification pending | entities.ts sessions/departments/levels |
| 4 | Courses (SSC/HSC/admission/jobs/IELTS/IT…) | In build — verification pending | entities.ts courses |
| 5 | Subjects, chapters & topics | In build — verification pending | entities.ts subjects/chapters |
| 6 | Classrooms & resources | In build — verification pending | entities.ts classrooms |
| 7 | Students (lifecycle statuses) | In build — verification pending | entities.ts students; academic.ts lifecycle |
| 8 | Guardians | In build — verification pending | entities.ts guardians |
| 9 | Teachers | In build — verification pending | entities.ts teachers |
| 10 | Staff & HR | In build — verification pending | entities.ts staff; leave records |
| 11 | Enquiries & leads | In build — verification pending | entities.ts enquiries |
| 12 | Admission & enrollments | In build — verification pending | entities.ts enrollments; print admission form/receipt |
| 13 | Batches | In build — verification pending | entities.ts batches |
| 14 | Class routine + conflict detection | In build — verification pending | entities.ts routines; academic.ts conflicts; print class-routine |
| 15 | Attendance + analytics | In build — verification pending | entities.ts attendance; academic.ts bulk/analytics; print attendance-sheet |
| 16 | Leave management | In build — verification pending | entities.ts leave |
| 17 | Examinations & exam routine | In build — verification pending | entities.ts exams; print exam-routine/admit-card |
| 18 | Marks, grading & GPA | In build — verification pending | entities.ts marks/gradeScales; academic.ts grading; print marksheet |
| 19 | Merit list & ranking | In build — verification pending | academic.ts merit; print merit-list |
| 20 | Question bank | In build — verification pending | entities.ts questions |
| 21 | Question paper builder (random/shuffle) | In build — verification pending | entities.ts papers; academic.ts builder; print question-paper |
| 22 | MCQ tests (timer, negative marking, ranking) | In build — verification pending | entities.ts mcqTests/mcqAttempts; academic.ts engine; print answer-sheet |
| 23 | Assignments & submissions | In build — verification pending | entities.ts assignments/submissions |
| 24 | Study materials | In build — verification pending | entities.ts materials |
| 25 | Certificates (issue/revoke) | In build — verification pending | entities.ts certificates; academic.ts; print certificate |
| 26 | Notices | In build — verification pending | entities.ts notices |
| 27 | Library (books/issues/fines) | In build — verification pending | entities.ts books/bookIssues |
| 28 | Calendar & events | In build — verification pending | entities.ts events |
| 29 | Fee structures | In build — verification pending | entities.ts feeStructures; finance.ts |
| 30 | Invoices / monthly recurring billing | In build — verification pending | entities.ts invoices; finance.ts generation; print fee-invoice |
| 31 | Payments & allocation | In build — verification pending | entities.ts payments; finance.ts allocation; print payment-receipt |
| 32 | Due / advance / waiver / refund | In build — verification pending | finance.ts invariants; print due-statement |
| 33 | Cash / bank / MFS accounts | In build — verification pending | entities.ts accounts; payment order Cash…Other MFS |
| 34 | Expenses & other income | In build — verification pending | entities.ts expenses |
| 35 | Payroll (fixed/per-class/hour/student/commission) | In build — verification pending | entities.ts payroll; finance.ts models; print salary-slip |
| 36 | Double-entry ledger | In build — verification pending | db.ts ledger_entries; finance.ts postings |
| 37 | Financial reports (P&L/balance/trial/cashflow) | In build — verification pending | finance.ts reports |
| 38 | Reconciliation & daily closing | In build — verification pending | finance.ts |
| 39 | Dashboard & analytics widgets | In build — verification pending | renderer Dashboard (Today/7d/30d/Month/Custom range actually filters collection/billing/expenses/attendance/enquiries/exams/events client-side from entity rows; counts/due labelled current totals); service dashboard summary |
| 40 | Global search | In build — verification pending | service.ts global search over entity search fields |
| 41 | CSV import/export | In build — verification pending | service.ts per-entity exportCsv/importCsv |
| 42 | A4 print suite (32 documents, no ID cards) | Unit-verified (21/21) + print proofs — physical printing pending | src/main/print.ts; tests/print.test.ts (21 tests); scripts/print-proofs.mjs (66 documents EN/BN); Code 39 barcode + plain-text ID on admit card/OMR |
| 43 | Bengali/English UI + print, BN digits | In build — verification pending | renderer i18n (BN dictionary has no Latin digits; every select option has a Bengali label; bundled Hind Siliguri + Source Serif 4 + Playfair Display); print.ts labels/digits |
| 44 | Light-only theme, collapsible nav (Ctrl+B), Ctrl+K command palette, institute identity | In build — verification pending | renderer shell; brand.tsx Merqo CM lockup |
| 45 | Users & RBAC (fail-closed, server-side) | In build — verification pending | shared/permissions.ts seed roles; service dispatcher |
| 46 | Audit log | In build — verification pending | db.ts audit table |
| 47 | Backup & restore | In build — verification pending | service.ts; docs/BACKUP.md |
| 48 | Branch export/import | In build — verification pending | service.ts |
| 49 | LAN host/client (port 47822) | In build — verification pending | src/main/lan.ts; docs/LAN.md |
| 50 | Licensing + License Generator (Ed25519) | In build — verification pending | licensing.ts/fingerprint.ts MERQCM1/MCMDEV1; docs/LICENSE.md |
| 51 | Demo mode with sample institute | In build — verification pending | electron-builder.demo.json; seed data |
| 52 | Module toggles & settings | In build — verification pending | db.ts settings; MODULES registry |
| 53 | CI + release (4 EXEs, SHA256SUMS, key guard) | In build — verification pending | .github/workflows/ci.yml, release.yml |

## Cross-cutting rules

- No student/teacher ID cards anywhere (print kinds and UI).
- Payment order exactly: Cash, Bank, Card, bKash, Nagad, Rocket, Upay,
  Other MFS.
- বাংলা fully Bengali incl. digits/dates/money; identifiers Latin;
  English fully English; input accepted in both languages.
- Golden rule: no clipping/overflow/voids at any size/scaling, both nav
  states, both languages, light-only palette; internal scroll for long
  lists.
- Institute name/logo top of sidebar; Merqo CM identity in footer/About.
- Money integer paisa; billed ≠ collected ≠ receivable ≠ advance.
- Private license key never in repo/main app/GitHub; production public key
  embedded only at release build.

## Not yet verified (blocks commercial release)

Physical A4 printing on owner printers; real multi-PC LAN test; scanner
hardware if adopted; activation on the final release build; demo isolation
on the packaged EXE; trademark/domain clearance for MERQO CM in the
coaching category.

## v0.2.0 integration status (2026-12-21)

- UI rebuilt on the MERQO ES design system; full geometry audit
  **976/976 combos clean, 0 defects** (61 pages × 1920/1366/1024/853 ×
  expanded/collapsed × EN/BN). Evidence: `design-shots-v020/ui/`,
  spot-checks in `design-shots-v020/spot/`, detail in
  `docs/UI_AUDIT_V020.md`.
- Competitor-gap features (27, `docs/COMPETITOR_GAP_CM.md`) integrated
  with A4 print wiring; print suite is now **32 documents**,
  **66/66 print proofs pass** EN/BN (`design-shots-v020/print/`).
  Admit card carries Code 39 barcode + plain-text admission ID.
- `npm test` **160/160 pass**; typecheck and build pass. Version
  bumped to 0.2.0 (package.json, APP_VERSION, CHANGELOG). Light-only.
- Not yet production-verified for sale: physical A4 printing, scanner
  hardware, real multi-PC LAN, activation on final packaged build,
  demo isolation on packaged EXE, trademark/domain clearance.
  No push/tag/release in this pass.
