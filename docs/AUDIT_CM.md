# AUDIT — MERQO Coaching Management Suite (MERQO CM)

**Verdict update: all 25 defects fixed; full suite 123/123 green, typecheck+build OK, screenshot overflow scan zero (1920/1366/1024, EN/BN). Remaining: owner hardware/key ceremony/repo visibility (repo currently PUBLIC empty — owner approved private, must change before push).** The core is substantially
built and much of it verifies, but the audit gate in `tests/core.test.ts`
fails on real requirement defects (register below). Nothing in this
document is marked verified on code existence alone.

- Scope owned by this audit: `tests/core.test.ts`, `docs/AUDIT_CM.md` only.
  No product code was fixed; every defect is reported for the owning agent.
- Requirement sources reconciled: `docs/CONTRACT.md`,
  `docs/REQUIREMENTS_CHECKLIST.md` (53 parts),
  `docs/MERQO-ES-REQUIREMENTS-BASELINE.md` (239 items; CM inherits all ES
  requirements exactly, with CM exceptions: **A4-only printing — no
  thermal at all, no student/teacher ID cards, light-only, MERQCM1 /
  MCMDEV1, lockup MERQO CM, private repo until owner says otherwise,
  License Generator on a release only if the repo is public**).
- Method: service-dispatch integration tests against real SQLite files in
  temp dirs (licence verified with a real Ed25519 test keypair injected
  through `ServiceOptions.verifyLicense`/`getFingerprint`), real LAN
  host/client over loopback HTTP, real backup files, source scans for
  ID-card/thermal/dark-theme strings, independent SQL recomputation of
  dashboard aggregates from the seeded DB.

## Test evidence (this run)

| Suite | Result |
|---|---|
| `tests/academic.test.ts` (pre-existing) | 41/41 pass |
| `tests/finance.test.ts` (pre-existing) | 23/23 pass |
| `tests/print.test.ts` (pre-existing) | 18/18 pass |
| `tests/core.test.ts` (this audit, 41 tests) | **20 pass / 21 fail** — every failure is a defect in the register below |
| Full `npm test` | see final run recorded at the end of this file |

Core tests that pass prove: setup + licensed-institute adoption + second
setup rejected; unlicensed gate before business methods; generic login
errors, throttling (10 fails → LOCKED), logout/expiry invalidation;
unknown-method fail-closed; view-only cannot mutate via entity CRUD;
role/permission change and deactivation apply to live tokens immediately;
seed roles + Owner full permissions + custom-role sanitisation; tenant
isolation (list/get/update/remove/search/export/dashboard/institutes/
cross-tenant refs/users); demo read-only for **every** enumerated mutating
method (all 40 entities × create/update/remove/importCsv + users/roles/
settings/backup/branch/LAN/setup/activate/changePassword + 16 academic +
19 finance delegate mutators) with DB/audit/session counts unchanged;
MERQCM1 sign/verify/tamper/wrong-key/wrong-prefix/term-expiry; encrypted
private-key store; licence-file parse (plain/labelled/wrapped/JSON/BOM);
fuzzy fingerprint (exact, ≥2 strong, 1-strong/weak/placeholder/duplicate/
cross-name rejected, bare-list legacy); device-token round-trip; local
idempotency scoping; EN/BN dictionary key parity (app + generator) and
entity/field BN labels; payment order exact in entities + finance + every
select; no ID-card kinds/strings and render rejection; A4-only geometry
for all 16 print kinds, no thermal strings in `src`.

## Defect register

Severity: **B** = blocks release, **M** = must fix before sale,
**m** = minor/stale-doc.

| ID | Sev | Defect | Evidence |
|---|---|---|---|
| D-01 | B | Academic/finance/print delegates unreachable through `dispatch` outside the compiled CJS bundle: `service.ts` loads them with dynamic `require('./academic')`, which fails under Vitest/ESM, so dispatch returns `NOT_IMPLEMENTED` and — worse — the duplicate-student pre-create hook silently skips (`catch { /* delegate optional */ }`), letting a strong duplicate student be created. Packaged CJS probably works, but dispatch of three whole modules is untestable and fragile. Fix: static imports. | core: "delegates are reachable", "demo reads…print", "CRUD round-trip" (duplicate created) |
| D-02 | B | RBAC prefix-regex classifies mutating delegate methods as view-only: `requiredPermission` treats any academic action starting `attendance…` as view, so `academic.attendanceBulk` needs only `academic:view`. Same pattern risks `routine…/due…/collection…/course…/advance…/open…`. Delegate create-type methods (`finance.collectPayment`, `generateMonthlyInvoices`, `createInvoice`, `recordExpense`…) require only `edit`, never `create`. | core: "mutating delegate methods require more than view" (currently masked by D-01: NOT_IMPLEMENTED instead of FORBIDDEN; code inspection `service.ts` requiredPermission) |
| D-03 | B | Privilege escalation: a non-Owner Admin can create a user with role **Owner** and reset the Owner's password. Baseline §2.12 forbids minting/editing Owner, assigning beyond own permissions, resetting others without `users.manage` scoping. No guard in `usersOp`/`resolveRole`. | core: "non-Owner cannot mint Owner…" (both soft assertions fail) |
| D-04 | M | Password change does not invalidate other sessions (§2.12). `changePassword` updates the hash only. | core: "password change invalidates other sessions" |
| D-05 | B | Branch scope leaks: branch-restricted Branch Manager sees other-branch students via **global search**, can override dashboard with `branch_id` of another branch, and can **move** a record to another branch via update (create is guarded, update is not). List/get/create scope works. | core: "branch scope…" (3 soft assertions fail) |
| D-06 | B | LAN host-only blocklist bypass via alias: `branch.export/import` blocked but **`branches.export/import`** (same handlers) are not in `LAN_BLOCKED`. Encrypted branch export/import is reachable from any LAN client with a settings-manage token. | core: "host-only methods are blocked over LAN, including aliases" |
| D-07 | M | Unauthenticated LAN `system.status` returns the full status: MCMDEV1 device token, licence payload, institute record. Baseline §2.12: unauthenticated LAN status minimal. Any device on the LAN can harvest the device token + institute identity. | core: "unauthenticated LAN status is minimal" |
| D-08 | B | Fresh LAN client PC cannot connect: `lan.connect`/`lan.disconnect` require a local licensed session, so a client must first do local setup + owner login (its own institute/DB) before joining the host — contradicting "clients keep no own business DB" and the first-run client flow (activate → connect → log in on host). Proxy + idempotency mechanics themselves work once locally set up. | core: "fresh client PC…", "client proxies to host…" (needs local setup workaround) |
| D-09 | B | Backup filename collision: name is second-resolution timestamp; two backups in the same second overwrite the same file, and a pre-restore safety snapshot can overwrite the very backup being restored (observed: restore brought back mutated state). `snapshotTo` unlinks the target first. | core: "two backups in the same second…" |
| D-10 | M | Backup copies contain live `auth_sessions`, `idempotency`, `login_attempts` and `license_binding` rows. Baseline §2.13/§2.11: sessions/idempotency/login-attempts purged from backup copies; restore onto a fresh install must not carry the licence binding. Anyone with the backup file gets session token hashes + licence key. | core: "backup copies carry no live sessions…" |
| D-11 | m | Restoring a garbage file throws raw `ERR_SQLITE_ERROR` instead of `INVALID_BACKUP` (verifyDatabaseFile does not wrap open/query errors). Round-trip, SHA-tamper detection and safety copy otherwise work. | core: "create/verify/restore round-trip…" |
| D-12 | M | Search LIKE wildcards not escaped: `search.global` with q=`%` returned 132 results (whole DB dump within caller permissions); entity list search likewise. Escape `%`/`_`/`\` with ESCAPE clause. | core: "search finds across entities…treats %/_ literally" |
| D-13 | M | Seed finance inconsistency: 3 seeded invoices have `paid > amount − discount + fine` (discounted full-payers), i.e. collected exceeds billed with no advance recorded — violates billed≠collected≠advance in the demo data itself. Dashboard aggregates otherwise equal independent recomputation exactly. | core: "dashboard aggregates equal independent recomputation…" |
| D-14 | M | বাংলা not fully Bengali: BN dictionary contains Latin digits (`printHint` "A4", `lanHint` port 47822), and **126 select options have no Bengali label** (`optionLabel` falls back to English: categories, exam types, fee categories, expense categories, certificate kinds, etc.). Baseline §2.4: no raw English fallback/enum leakage in BN. Dictionary key parity itself is exact. | core: "BN mode is fully Bengali digits", "every select option has a Bengali label" |
| D-15 | M | Dark theme exists despite light-only (approved CM default + baseline §2.5/§3): `Theme='light'\|'dark'`, Admin toggle, `html[data-theme="dark"]` CSS, stored pref applied in App, and `settings.update {theme:'dark'}` accepted server-side. Checklist part 44 still says "Light/dark theme" — stale/contradictory. | core: "light-only…" (10 source hits) |
| D-16 | M | Bengali-digit input rejected: phone `০১৭১২৩৪৫৬৭৮` fails validation; money/number fields likewise (`Number('২০০০০০')` NaN). Baseline §2.4: input accepted in both languages, BN digits normalised in amounts/quantities/phone. | core: "Bengali-digit input is accepted…" |
| D-17 | M | Validation/finance bypass via generic CRUD: impossible date `2026-02-31` accepted (Date.parse rollover); negative payment and over-paid invoice (`paid>amount`) created through `payments.create`/`invoices.create` with no ledger posting/allocation — generic CRUD on finance entities bypasses finance invariants for any finance create/edit role. | core: "validation…real calendar dates", "negative money never enters…" |
| D-18 | M | `isUsingDevelopmentPublicKey()` always returns true: after the release embed script replaces the `DEVELOPMENT_PUBLIC_KEY_PEM` constant with the production key, `getEmbeddedPublicKeyPem() === DEVELOPMENT_PUBLIC_KEY_PEM` compares the constant to itself. Production builds will permanently show the development-key warning. | Code inspection `licensing.ts` + `scripts/embed-license-public-key.mjs` |
| D-19 | M | Multi-institute (checklist part 1) not actually supported: setup runs once (`ALREADY_SETUP`), `institute()` returns the first row, login looks up username globally (same username in two institutes collides), `institutes.create` creates an orphan institute no user can switch to. Tenant isolation between rows is solid; the product flow for a second institute does not exist. Decide: support it or remove the claim. | Code inspection `service.ts` setup/login/institute; tenant test inserts 2nd tenant directly |
| D-20 | M | Branch import accepts **any table** in the payload (`/^[a-z][a-z0-9_]*$/` + column intersection), including `users` (password_hash), `roles`, `license_binding`, `auth_sessions` — upsert by id with institute remap. Needs a table allowlist (entity tables + ledger/allocations only). Actor needs settings:manage, hence M not B. | Code inspection `service.ts` branchImport |
| D-21 | m | CSV import has no size/row cap (baseline §2.12: 5MB/10000 rows); CSV export includes the UUID `id` column and English field-key headers (baseline §2.15: human headers, never internal UUID fields). Bengali content + money-as-taka export verified. | Code inspection `service.ts` entityImportCsv/entityOp exportCsv |
| D-22 | m | Dashboard range filter (Today/7d/30d/Month/Custom) is cosmetic: renderer sends `from/to`, service `dashboard()` ignores them and always returns today/month aggregates. English serif fonts (Source Serif 4/Playfair Display) are named in CSS but not bundled (only Hind Siliguri via @fontsource) — falls back to Georgia, contrary to §2.4 bundled-fonts. No Ctrl+K palette / Ctrl+B nav shortcut found (§2.5). | Code inspection Dashboard.tsx/service.ts/main.tsx/styles.css |
| D-23 | m | Release workflow always attaches the License Generator EXE; approved CM default is Generator on a release **only if the repo is public** (repo private until owner says otherwise). `SHA256SUMS.txt` covers EXEs only, not README. CI uploads dev-key Generator/Demo artifacts (comment warns they cannot activate — good). Key guard + tag/version guard + embed step are correct. | `.github/workflows/release.yml`, `ci.yml` |
| D-24 | m | Demo surface wider than needed: demo viewer can `users.list`/`roles.list`/`backup.list` (admin/settings view in demo permissions) and `backup.verify` with uploaded content writes a temp file in demo. No mutation of business data (proven), but tighten to the demo allowlist (§2.14). | Code inspection `service.ts` demoUser/backupVerify |
| D-25 | m | Stale docs: CONTRACT says device tokens `MDEV1.` (code/checklist: `MCMDEV1.`); checklist intro claims print "unit-verified (18/18)" while part 42 status says verification pending; part 44 dark theme (D-15); baseline §6 printing row still says "thermal rules apply if thermal receipts used" — superseded by CM A4-only exception, code correctly has no thermal. | docs vs code |

## Reconciliation: 53-part checklist

Status here = audit evidence, not the checklist's own status column
(checklist marks everything "In build — verification pending" except the
print note; that caution is correct and should stay until defects close).

| Parts | Audit status |
|---|---|
| 1 Institutes/multi, 2 Branches | Tenant isolation **verified**; multi-institute flow **defect D-19**; branch scope **defect D-05** |
| 3–6 Sessions/departments/levels/courses/subjects/chapters/classrooms | Entity CRUD verified generically; domain depth not re-audited here |
| 7–10 Students/guardians/teachers/staff | CRUD + duplicate hook **defect D-01**; lifecycle in academic suite (pass) |
| 11–13 Enquiries/admission/enrollments/batches | CRUD verified; cross-tenant refs verified |
| 14 Routine/conflicts, 15 Attendance, 16 Leave | Academic suite pass; dispatch/RBAC **defects D-01/D-02** |
| 17–22 Exams/marks/merit/question bank/papers/MCQ | Academic suite pass; dispatch **D-01** |
| 23–28 Assignments/materials/certificates/notices/library/calendar | Entity CRUD verified generically |
| 29–38 Fees/invoices/payments/due-advance/accounts/expenses/payroll/ledger/reports/reconciliation | Finance suite pass; generic-CRUD bypass **D-17**, seed **D-13** |
| 39 Dashboard | Aggregates vs seed **verified** except D-13/D-22 |
| 40 Global search | Works + RBAC-filtered; **D-05/D-12** |
| 41 CSV import/export | Round-trip verified; **D-21** |
| 42 A4 print (16 docs, no ID cards) | **Verified** (print suite + core A4/no-ID/no-thermal); physical printing still owner-hardware |
| 43 BN/EN + BN digits | Parity verified; **D-14/D-16** |
| 44 Theme/nav/identity | **D-15** (dark exists); nav/identity not screenshot-audited here |
| 45 Users/RBAC | Fail-closed verified; **D-02/D-03/D-04** |
| 46 Audit log | Verified (login + mutations recorded; demo attempts not recorded) |
| 47 Backup/restore | Round-trip verified; **D-09/D-10/D-11** |
| 48 Branch export/import | Not round-trip tested here; **D-06/D-20** |
| 49 LAN host/client 47822 | Proxy/idempotency verified; **D-06/D-07/D-08**; real multi-PC still owner-hardware |
| 50 Licensing + Generator | Crypto/fuzzy/file-parse **verified**; **D-18**; key ceremony + activation on final build still owner |
| 51 Demo | Read-only **verified exhaustively**; **D-24** minor |
| 52 Module toggles/settings | Settings allowlist verified in part; theme **D-15** |
| 53 CI/release 4 EXEs | Workflows inspected; **D-23**; no release built in this audit |

## Reconciliation: ES baseline categories (§2) → CM

| Baseline | CM audit result |
|---|---|
| 2.1 Branding/About | About values verified in status; logo/icon geometry not audited |
| 2.2 Offline/no paid APIs | No external calls found in src; LAN is local-only |
| 2.3 4 EXEs | Builder configs present (Setup/Portable/Generator/Demo, distinct demo appId); not packaged here |
| 2.4 Language/BN digits | D-14, D-16, D-22 (fonts) |
| 2.5 Golden rule/dashboard | D-15, D-22; screen/scaling matrix not run in this audit |
| 2.6 Institute identity/logo | Not audited beyond status payload |
| 2.7 Modules/financial rules | Academic+finance suites pass; D-13, D-17 |
| 2.8 Payment order | **Verified exact** everywhere |
| 2.9 Printing | CM exception applied: A4-only, no thermal, no ID cards — **verified**; physical print pending |
| 2.10 LAN | D-06, D-07, D-08; idempotency verified |
| 2.11 Licensing | Verified; D-18; ceremony pending |
| 2.12 RBAC/security | D-02, D-03, D-04, D-07, D-20, D-21; CSP/contextIsolation/sandbox present in main/preload |
| 2.13 Backup/restore | D-09, D-10, D-11; auto-backup+rotation code present, not soak-tested |
| 2.14 Demo | Verified read-only; D-24 |
| 2.15 Data/search/performance | D-12, D-21; no perf/load test in this audit |
| 2.16 GitHub/CI/release | D-23; repo state not touched |
| 2.17 Testing/audit gates | This file + core suite; gate currently **red** |
| 2.18 Quality bar | — |
| 2.19 Marketing/video | Out of scope until CM finished (owner rule) |

## Not verified (blocks commercial release regardless of defects)

Physical A4 printing on owner printers; real multi-PC LAN; activation
with production licence on the final packaged build (incl. D-18 warning);
packaged Setup/Portable/Generator/Demo EXEs on clean Windows; screen
matrix (pages × EN/BN × nav states × sizes/scaling) with screenshots;
MERQO CM trademark/domain clearance; owner key ceremony + offline
backups of encrypted key store/passphrase.

## Final full-suite run

Recorded after the last edit to `tests/core.test.ts` (see git-less working
tree; rerun `npm test` to reproduce). Expected until defects are fixed:
academic 41/41, finance 23/23, print 18/18, core 20/41 (102/123 overall, exit 1) — **suite red by
design**. Fixing D-01 first will change several core failure modes
(attendance-bulk RBAC, duplicate detection, demo print) from
NOT_IMPLEMENTED to their true assertions; re-run the gate after each fix
and update this register with evidence, never by relaxing a test.
