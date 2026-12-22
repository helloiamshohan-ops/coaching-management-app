# MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

Offline Windows management software for coaching centres and institutes in
Bangladesh: admission, batches, routine, attendance, exams, question papers,
MCQ tests, fees, due tracking, payroll, accounts, certificates and A4
printing — in Bengali and English, with no internet required for daily work.

> **Status: v0.2.1 owner-test build.** Not yet production-verified for sale.
> Physical A4 printing, a real multi-PC LAN test, license activation on the
> final signed-off build and trademark/domain clearance still have to be
> verified on real hardware before commercial release. See
> [docs/REQUIREMENTS_CHECKLIST.md](docs/REQUIREMENTS_CHECKLIST.md).

## Highlights

- **Academic:** institutes, branches, sessions, courses (SSC/HSC/admission/
  BCS/bank/IELTS/IT and more), subjects/chapters, batches, class routine with
  conflict detection, attendance with analytics, leave.
- **Exams:** exam scheduling, marks entry, grading/GPA, merit lists, question
  bank, printable question papers, protected answer keys, MCQ tests with
  timer, negative marking and ranking, admit cards, marksheets.
- **Finance:** fee structures, monthly recurring invoices, payment allocation,
  due/advance/waiver/refund kept strictly separate, cash/bank/MFS accounts
  (Cash, Bank, Card, bKash, Nagad, Rocket, Upay, Other MFS), expenses,
  payroll (fixed/per-class/per-hour/per-student/commission), ledger and
  financial reports. All money is integer paisa — no floating-point drift.
- **Print (A4 only — no thermal):** 32 documents — admission form/receipt,
  payment receipt, fee invoice, due statement, fee defaulter list,
  attendance sheet, class/exam routine, question paper, answer sheet,
  protected answer key, admit card (Code 39 barcode + plain-text ID),
  marksheet, merit list, progress card, batch progress, exam seat plan,
  invigilation duty chart, batch waitlist, class diary, scholarship letter,
  guardian meeting schedule/slip, online class sheet, question item
  analysis, alumni list, OMR bubble sheet, hostel occupancy, transport
  route list, salary slip and certificates — institute header/logo, exact
  margins, 20mm signature space, Bengali digits, dates, enum labels and
  amount-in-words in বাংলা mode. (No student/teacher ID cards, by design.)
- **Bengali/English:** full UI and print in both languages; বাংলা mode uses
  Bengali digits, dates, money and select-option labels (identifiers stay
  Latin). Bundled offline fonts: Hind Siliguri, Source Serif 4 and Playfair
  Display. Light-only premium design, collapsible navigation (Ctrl+B) and a
  Ctrl+K command palette. The dashboard range (Today/7d/30d/Month/Custom)
  actually filters collection, billing, expenses, attendance, enquiries,
  exams and events.
- **Multi-PC:** optional LAN host mode (port 47822) so reception, accounts
  and teachers can work on the same data over the office network.
- **Security:** role-based permissions enforced server-side, audit log,
  Ed25519 license keys (`MERQCM1.…`) bound to the device, backup/restore.

## Why pay for MERQO CM?

Bangladesh coaching software is mostly cloud rent: advertised plans run
roughly **৳500–৳4,000 per month** (often per-student, so the bill grows as
you grow), plus setup fees, plus per-message SMS charges, and your data
lives on someone else's server — no internet, no office work. Over three
years that is roughly ৳18,000–৳1,44,000 in rent alone, and you own
nothing at the end. (Advertised competitor pricing surveyed 2026-12-21;
see [docs/COMPETITOR_GAP_CM.md](docs/COMPETITOR_GAP_CM.md).)

MERQO CM is the opposite model:

- **Pay once, own it.** A lifetime licence bound to your PC (term licences
  also exist), no monthly per-student rent, no feature tiers — every
  module in this README is in the one product.
- **Fully offline.** Admission, fees, exams and printing work with no
  internet, no cloud account and no paid APIs. Your institute's data stays
  in a database on your own computer, with backup/restore you control.
- **Multi-PC without the cloud.** Reception, accounts and teachers share
  one database over your office LAN.
- **Bangladesh-native.** Bengali/English everywhere (digits, dates, money
  and print), BDT with integer-paisa accuracy, bKash/Nagad/Rocket/Upay
  records, lakh/crore amount-in-words, SSC/HSC/admission/BCS/bank/IELTS/IT
  course shapes.
- **Exam-day depth rivals charge extra for:** question bank and paper
  builder, protected answer keys, MCQ tests with negative marking and
  item analysis, seat plans, duty charts, barcode admit entry, merit
  lists, progress cards — and 32 A4 print documents with your institute
  header and logo.
- **Money you can reconcile:** due/advance/waiver/refund kept strictly
  separate, defaulter ageing with follow-up stages, payroll models
  (fixed/per-class/per-hour/per-student/commission), ledger, trial
  balance and profit & loss.

Honest limits, so you can judge fairly: MERQO CM does **not** send SMS or
WhatsApp messages (it prepares copy-ready guardian message text you send
yourself), has no student/guardian app or portal, no online payment
gateway (MFS payments are recorded, not collected in-app), no live-class
hosting (online class links are recorded), and the OMR bubble sheet is
entered by keyboard, not machine-read. If those cloud services are what
you need, a subscription product fits better; if you want your office to
run completely, offline, for a one-time price, that is exactly what
MERQO CM is built for.

## Try the Demo (first 60 seconds)

`MERQO-CM-Demo-<version>.exe` opens straight into **Uttaran Academic
Coaching** with rich sample data dated *today* — no login, no licence,
view-only (nothing can be added or changed, and it never touches a real
database). A one-minute tour: (1) Dashboard — today's collection,
attendance, classes, exam and enquiries; (2) Fees → defaulter board with
ageing and follow-up stages; (3) Exams → question paper / merit list;
(4) Print Studio → preview a payment receipt, progress card or admit card
in বাংলা and English; (5) switch the whole UI to বাংলা from Settings.

## Value for money

Bangladesh coaching software is normally a monthly subscription that grows
with your student count — as advertised in December 2026, roughly
৳1,990–4,000/month for a centre of up to 300–450 students (Edumi, Shikkha),
plus SMS credit, payment-gateway charges, setup fees and feature tiers
(SMS/inventory on Standard, gateway/website on Premium, timetable
generation on global rivals' top tiers). Over three years that is roughly
৳54,000–90,000+ in software fees alone, and your data lives on the
vendor's server.

MERQO CM is a **one-time licence**: no per-student fee, no monthly bill,
no SMS bill, no internet needed for daily work, and your data stays on
your own PC (with optional office-LAN multi-PC). Every module is included
— admissions, batches, routine with conflict detection and an automatic
routine generator, attendance, exams/question bank/MCQ, fees with
defaulter workflow, coupons, referrals, trial classes, feedback,
early-warning list, payroll, full double-entry accounts, A4 printing —
in Bengali and English. The honest trade-off: there is no guardian app,
online payment gateway or institute website (those need cloud hosting
and paid services); instead you get copy-ready guardian messages,
WhatsApp click-to-chat links, printed progress cards/diaries and manual
bKash/Nagad/Rocket recording. Full comparison with sources:
[docs/COMPETITOR_GAP_CM.md](docs/COMPETITOR_GAP_CM.md).

## Downloads (Windows x64)

Each release ships four executables plus `SHA256SUMS.txt`:

| File | Purpose |
|---|---|
| `MERQO Coaching Management Suite Setup <version>.exe` | Installer (recommended) |
| `MERQO-CM-Portable-<version>.exe` | Portable, no installation |
| `MERQO-CM-License-Generator-<version>.exe` | Owner-only license key generator |
| `MERQO-CM-Demo-<version>.exe` | Demo with sample institute data (view-only) |

Verify downloads against `SHA256SUMS.txt` before running. The executables
are not code-signed, so Windows SmartScreen may warn on first run — see
[docs/INSTALL.md](docs/INSTALL.md).

## Documentation

- [Install guide](docs/INSTALL.md) · [User guide](docs/USER_GUIDE.md)
- [Licensing & activation](docs/LICENSE.md) · [LAN setup](docs/LAN.md)
- [Backup & restore](docs/BACKUP.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md)
- [Printing](docs/PRINT.md) · [Security review](docs/SECURITY_REVIEW.md)
- [Requirements checklist](docs/REQUIREMENTS_CHECKLIST.md) · [Changelog](CHANGELOG.md)

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
node scripts/make-icon.mjs   # regenerate icon.ico/png + installer BMPs
```

Stack: Electron + React + TypeScript + Vite, `node:sqlite` (WAL), integer
paisa, Ed25519 licensing. CI (`.github/workflows/ci.yml`) typechecks, tests
and builds on Ubuntu and Windows and packages all four EXEs on Windows.
Releases (`.github/workflows/release.yml`) are tag-driven and embed the
production license public key from the `MERQO_CM_LICENSE_PUBLIC_KEY_PEM`
repository variable — the private key never enters the repository.

## About

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

Logo: the MERQO **Ascending Ribbon** (emerald/teal/gold), identical to
MERQO e-Commerce Suite, with the centred **Merqo CM** lockup.
