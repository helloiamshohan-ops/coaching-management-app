# Database — MERQO Coaching Management Suite

SQLite via Node's built-in `node:sqlite`. One database file per
installation (host PC in LAN mode). WAL journal mode, `foreign_keys = ON`,
`busy_timeout = 5000`, `synchronous = NORMAL`.

## Schema generation

Entity tables are generated from the registry in `src/shared/entities.ts`
(40 entities: institutes, branches, sessions, departments, levels, courses,
subjects, chapters, classrooms, teachers, staff, guardians, students,
enquiries, batches, enrollments, routines, attendance, leave, exams, marks,
grade scales, questions, papers, MCQ tests/attempts, fee structures,
invoices, payments, accounts, expenses, payroll, assignments, submissions,
materials, certificates, notices, books, book issues, events). Adding a
field to the registry adds the column, the CRUD form field, validation,
search and CSV support together — they cannot drift apart.

Every tenant-owned row carries `institute_id`; branch-owned rows also carry
`branch_id`. Queries are scoped by the signed-in user's institute/branch.

Special tables (not entity-driven): `users`, `roles`, `sessions`, `audit`,
`settings`, `license_binding`, `idempotency`, `ledger_entries`,
`mcq_answers`.

## Conventions

- **Money columns are integer paisa** (৳1 = 100). Never store taka floats.
- Dates are ISO `YYYY-MM-DD`; periods are `YYYY-MM`; times `HH:MM`.
- Payment methods, in exact product order: Cash, Bank, Card, bKash, Nagad,
  Rocket, Upay, Other MFS.
- Passwords are scrypt hashes with parameters stored in the hash string;
  verification is constant-time.
- Financial corrections are reversal rows; posted history is immutable.

## Migrations

Schema version lives in `PRAGMA user_version`. Migrations run in order on
startup inside transactions; a failed migration leaves the previous version
untouched. Back up before upgrading (see BACKUP.md) — restore is the
rollback path.

## Integrity

Foreign keys are enforced at the database level in addition to service
validation. The audit table records who did what, when, for sensitive
operations. Idempotency keys prevent duplicate submission of payments and
MCQ attempts.
