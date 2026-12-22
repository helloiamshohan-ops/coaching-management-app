# MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

Offline Windows management software for coaching centres and institutes in
Bangladesh: admission, batches, routine, attendance, exams, question papers,
MCQ tests, fees, due tracking, payroll, accounts, certificates and A4
printing — in Bengali and English, with no internet required for daily work.

> **Status: v0.2.0 owner-test build.** Not yet production-verified for sale.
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
- **Print (A4):** admission form/receipt, payment receipt, fee invoice, due
  statement, attendance sheet, class/exam routine, question paper, answer
  sheet, protected answer key, admit card, marksheet, merit list, salary
  slip and certificates — institute header/logo, exact margins, signature
  space, Bengali digits in বাংলা mode. (No student/teacher ID cards, by
  design.)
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

## Downloads (Windows x64)

Each release ships four executables plus `SHA256SUMS.txt`:

| File | Purpose |
|---|---|
| `MERQO Coaching Management Suite Setup <version>.exe` | Installer (recommended) |
| `MERQO-Portable-<version>.exe` | Portable, no installation |
| `MERQO-License-Generator-<version>.exe` | Owner-only license key generator |
| `MERQO-Demo-<version>.exe` | Demo with sample institute data |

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
