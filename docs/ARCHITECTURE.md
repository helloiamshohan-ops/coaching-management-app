# Architecture — MERQO Coaching Management Suite

**MERQO Coaching Management Suite** (Merqo CM) — a product of **MERQO Online**.
Developer: **Shohan Khan** · helloiamshohan@gmail.com · merqoonline@gmail.com

## Stack

Electron + React + TypeScript + Vite. The renderer never touches the
database or filesystem directly: every operation goes through a typed IPC
bridge to the main process, where a single service dispatcher enforces
authentication, role-based permissions (fail-closed method→permission map)
and tenant (institute/branch) scoping before any query runs.

- **Database:** `node:sqlite`, WAL journal, foreign keys on,
  `user_version` migrations. No native modules, no paid services, fully
  offline core.
- **Money:** integer paisa everywhere (`src/shared/money.ts`); taka is a
  display format only. Billed ≠ collected ≠ receivable ≠ advance.
- **Licensing:** Ed25519. Keys are `MERQCM1.`-prefixed, device tokens
  `MCMDEV1.`. The main app embeds only the public verification key
  (production key injected at release build time); the License Generator
  holds the private key encrypted at rest (scrypt + AES-256-GCM) and is a
  separate executable.
- **LAN:** optional host mode, RPC on port 47822, same dispatcher and RBAC
  as local IPC. Plaintext HTTP — trusted private network only (see LAN.md).
- **Print:** `src/main/print.ts` renders standalone A4 HTML documents
  (inline CSS, offline) for the print preview / PDF pipeline. See PRINT.md.

## Layout

| Path | Responsibility |
|---|---|
| `src/shared/entities.ts` | Entity registry — fields drive DB columns, CRUD UI, validation, search, CSV |
| `src/shared/permissions.ts` | Modules × actions, seed roles, permission checks |
| `src/shared/types.ts` | App identity, LAN port, license prefixes, shared types |
| `src/main/db.ts` | Schema from entities + special tables, migrations, password hashing (scrypt) |
| `src/main/service.ts` | Dispatcher: auth, RBAC, generic CRUD, dashboard, settings, backup/restore, branch export/import, global search |
| `src/main/academic.ts` | Duplicate detection, lifecycle, attendance analytics, routine conflicts, marks/grading/merit/GPA, question papers, MCQ engine, certificates |
| `src/main/finance.ts` | Fees, invoices, payment allocation, due/advance/waiver/refund, ledger, payroll, reports, reconciliation |
| `src/main/print.ts` | 32 A4 print documents, BN/EN, protected answer key |
| `src/main/licensing.ts` / `fingerprint.ts` | Ed25519 verify/issue, device fingerprint |
| `src/main/lan.ts` | LAN host RPC (port 47822) |
| `src/main/branding.ts` | Institute logo validation, brand assets |
| `src/renderer/` | App shell (collapsible nav, institute identity, Merqo CM footer), dashboard, generic CRUD pages, specialized pages, i18n |
| `src/license/` | License Generator UI |
| `scripts/make-icon.mjs` | Regenerates icon.ico/png + NSIS BMPs from the Ascending Ribbon geometry (Node built-ins only) |

## Invariants

- RBAC is enforced in the main process; hiding a button is never the
  security boundary. Unknown methods are denied.
- Financial history is immutable: corrections are reversals, never edits
  that rewrite the past. Ledger postings are double-entry.
- The answer key fails closed: print rendering requires explicit
  authorization, and the service checks the caller's permission first.
- No student/teacher ID cards anywhere, by product rule.
- বাংলা mode is fully Bengali (digits, dates, money); identifiers such as
  receipt numbers, rolls and admission IDs stay Latin. English mode is
  fully English. Input is accepted in both languages in either mode.
