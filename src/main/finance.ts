// MERQO Coaching Management Suite — finance domain.
//
// Money is ALWAYS integer paisa (1 taka = 100 paisa). Every amount crossing
// this module's boundary is validated as a safe integer; floats are rejected.
//
// Core invariants (never double-counted):
//   billedNet(invoice) = amount - discount + fine          (accrual revenue)
//   paid(invoice)      = net payment_allocations to it     (collected, applied)
//   due(invoice)       = max(billedNet - paid, 0)          (receivable)
//   advance(student)   = net cash received - net allocated (liability we owe)
//   collected(cash)    = Completed payments - Refunded/Reversed payments
// Billed, collected, receivable and advance are four different numbers and
// are reported separately everywhere.
//
// History is immutable: refunds/reversals/voids are NEW rows that offset the
// original (positive amount, status Refunded/Reversed, reference
// "REF:<paymentId>" / "REV:<paymentId>"), never edits or deletes of the
// original. Invoice `paid`/`status` and account `balance` are maintained
// caches; the ledger + allocations are authoritative (see reconcile()).
//
// Double-entry ledger (ledger_entries): every financial event posts balanced
// debit=credit lines. Account heads for money accounts are "<Kind>" when no
// specific account is chosen, or "<Kind>:<account_id>" for a chosen account,
// Kind in Cash/Bank/Card/bKash/Nagad/Rocket/Upay/Other MFS (contract order).
// Other heads: Student Receivable, Student Advance, Fee Income, Fine Income,
// Discount Allowed, Waiver, Other Income, Expense:<category>, Salary Expense,
// Salary Payable, Salary Advance, Deductions Payable,
// Reconciliation Adjustment. Opening balances live on accounts.opening_balance
// (not ledger-posted); trial balance / balance sheet include them as
// Dr money-accounts / Cr Opening Equity so everything still balances.
//
// This module only assumes the entity tables from src/shared/entities.ts plus
// ledger_entries(id,institute_id,date,account_head,debit,credit,ref_type,
// ref_id). It creates two auxiliary tables if absent: payment_allocations
// (a payment may split across invoices / advance) and daily_closings.
// Column detection is dynamic, so extra columns (created_at etc.) are used
// when present and ignored when absent.

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;
export const PAYMENT_METHODS = ['Cash', 'Bank', 'Card', 'bKash', 'Nagad', 'Rocket', 'Upay', 'Other MFS'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const HEADS = {
  receivable: 'Student Receivable',
  advance: 'Student Advance',
  feeIncome: 'Fee Income',
  fineIncome: 'Fine Income',
  discount: 'Discount Allowed',
  waiver: 'Waiver',
  otherIncome: 'Other Income',
  salaryExpense: 'Salary Expense',
  salaryPayable: 'Salary Payable',
  salaryAdvance: 'Salary Advance',
  deductionsPayable: 'Deductions Payable',
  openingEquity: 'Opening Equity',
  reconAdjustment: 'Reconciliation Adjustment',
} as const;

// ---------------------------------------------------------------- utilities
type Row = Record<string, any>;

const ensured = new WeakSet<object>();
const columnCache = new WeakMap<object, Map<string, Set<string>>>();

export function ensureFinanceTables(db: Db): void {
  if (ensured.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS ledger_entries(
      id TEXT PRIMARY KEY, institute_id TEXT, date TEXT, account_head TEXT,
      debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
      ref_type TEXT, ref_id TEXT);
    CREATE TABLE IF NOT EXISTS payment_allocations(
      id TEXT PRIMARY KEY, institute_id TEXT, payment_id TEXT, invoice_id TEXT,
      student_id TEXT, amount INTEGER NOT NULL, date TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS daily_closings(
      id TEXT PRIMARY KEY, institute_id TEXT, date TEXT, collections INTEGER,
      refunds INTEGER, expenses INTEGER, payroll_paid INTEGER,
      net_movement INTEGER, cash_balance INTEGER, counted_cash INTEGER,
      variance INTEGER, notes TEXT, created_at TEXT,
      UNIQUE(institute_id, date));
    CREATE INDEX IF NOT EXISTS idx_ledger_inst_date ON ledger_entries(institute_id, date);
    CREATE INDEX IF NOT EXISTS idx_alloc_payment ON payment_allocations(payment_id);
    CREATE INDEX IF NOT EXISTS idx_alloc_invoice ON payment_allocations(invoice_id);
  `);
  ensured.add(db);
}

function columns(db: Db, table: string): Set<string> {
  let per = columnCache.get(db);
  if (!per) { per = new Map(); columnCache.set(db, per); }
  let cols = per.get(table);
  if (!cols) {
    cols = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((r) => String(r.name)));
    per.set(table, cols);
  }
  return cols;
}
function hasTable(db: Db, table: string): boolean { return columns(db, table).size > 0; }
/** Soft-delete exclusion clause (entity tables carry deleted_at), '' when absent. */
function notDeleted(db: Db, table: string, alias = ''): string {
  return columns(db, table).has('deleted_at') ? ` AND ${alias ? alias + '.' : ''}deleted_at IS NULL` : '';
}

function insert(db: Db, table: string, data: Row): Row {
  const cols = columns(db, table);
  const row: Row = { id: data.id ?? randomUUID(), ...data };
  const now = new Date().toISOString();
  if (cols.has('created_at') && row.created_at == null) row.created_at = now;
  if (cols.has('updated_at') && row.updated_at == null) row.updated_at = now;
  const keys = Object.keys(row).filter((k) => cols.has(k) && row[k] !== undefined);
  db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]));
  return getRow(db, table, row.id) ?? row;
}
function update(db: Db, table: string, id: string, data: Row): void {
  const cols = columns(db, table);
  const row: Row = { ...data };
  if (cols.has('updated_at')) row.updated_at = new Date().toISOString();
  const keys = Object.keys(row).filter((k) => cols.has(k) && k !== 'id' && row[k] !== undefined);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`)
    .run(...keys.map((k) => row[k]), id);
}
function getRow(db: Db, table: string, id: string): Row | undefined {
  if (!id || !hasTable(db, table)) return undefined;
  return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) as Row | undefined;
}
function all(db: Db, sql: string, ...args: any[]): Row[] { return db.prepare(sql).all(...args) as Row[]; }
function one(db: Db, sql: string, ...args: any[]): Row | undefined { return db.prepare(sql).get(...args) as Row | undefined; }
function scalar(db: Db, sql: string, ...args: any[]): number {
  const r = one(db, sql, ...args); if (!r) return 0;
  const v = Object.values(r)[0]; return v == null ? 0 : Number(v);
}

/** Run fn atomically; nests via SAVEPOINT when already inside a transaction. */
export function financeTx<T>(db: Db, fn: () => T): T {
  ensureFinanceTables(db);
  const nested = Boolean((db as any).isTransaction);
  db.exec(nested ? 'SAVEPOINT merqo_cm_finance' : 'BEGIN');
  try {
    const out = fn();
    db.exec(nested ? 'RELEASE merqo_cm_finance' : 'COMMIT');
    return out;
  } catch (e) {
    try { db.exec(nested ? 'ROLLBACK TO merqo_cm_finance' : 'ROLLBACK'); if (nested) db.exec('RELEASE merqo_cm_finance'); } catch { /* keep original */ }
    throw e;
  }
}

export function assertPaisa(value: unknown, field: string, opts: { min?: number; allowZero?: boolean } = {}): number {
  if (typeof value === 'boolean' || value === '' || value == null
      || (typeof value === 'string' && !/^-?\d+$/.test(value.trim()))) {
    throw new Error(`${field} must be integer paisa, got ${value}`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`${field} must be integer paisa, got ${value}`);
  const min = opts.min ?? (opts.allowZero ? 0 : 1);
  if (n < min) throw new Error(`${field} must be >= ${min} paisa, got ${n}`);
  return n;
}
const paisa0 = (v: unknown, f: string) => (v == null ? 0 : assertPaisa(v, f, { allowZero: true }));
export function assertPeriod(period: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) throw new Error(`period must be YYYY-MM, got ${period}`);
  return period;
}
export function assertDate(date: string, field = 'date'): string {
  const s = String(date);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const real = m && (() => {
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1
      && dt.getUTCDate() === Number(m[3]);
  })();
  if (!real) throw new Error(`${field} must be a real YYYY-MM-DD date, got ${date}`);
  return s;
}
const today = (): string => {
  const d = new Date(); // local date (Asia/Dhaka), not UTC
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function requireInstitute(instituteId: string): string {
  if (!instituteId) throw new Error('institute_id is required (tenant isolation)');
  return instituteId;
}
function assertMethod(method: string): PaymentMethod {
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) throw new Error(`method must be one of ${PAYMENT_METHODS.join(', ')}, got ${method}`);
  return method as PaymentMethod;
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}
function periodEnd(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function dueDateFor(period: string, dueDay?: number | null): string {
  const end = periodEnd(period);
  const day = Math.min(Math.max(Math.trunc(Number(dueDay) || 10), 1), Number(end.slice(8)));
  return `${period}-${String(day).padStart(2, '0')}`;
}

// ------------------------------------------------------------- ledger core
export interface LedgerLine { account_head: string; debit?: number; credit?: number }

/** Post one balanced journal. Throws unless sum(debit) === sum(credit) > 0. */
export function postLedger(db: Db, instituteId: string, date: string, refType: string, refId: string, lines: LedgerLine[]): string[] {
  ensureFinanceTables(db);
  assertDate(date);
  const clean = lines
    .map((l) => ({ account_head: String(l.account_head), debit: paisa0(l.debit, 'debit'), credit: paisa0(l.credit, 'credit') }))
    .filter((l) => l.debit > 0 || l.credit > 0);
  if (!clean.length) return [];
  for (const l of clean) if (l.debit > 0 && l.credit > 0) throw new Error(`ledger line ${l.account_head} has both debit and credit`);
  const dr = clean.reduce((s, l) => s + l.debit, 0);
  const cr = clean.reduce((s, l) => s + l.credit, 0);
  if (dr !== cr) throw new Error(`unbalanced journal ${refType}:${refId} debit ${dr} != credit ${cr}`);
  return clean.map((l) => insert(db, 'ledger_entries', {
    institute_id: instituteId, date, account_head: l.account_head,
    debit: l.debit, credit: l.credit, ref_type: refType, ref_id: refId,
  }).id as string);
}

export function moneyHead(method: string, accountId?: string | null): string {
  return accountId ? `${method}:${accountId}` : method;
}
function isMoneyHead(head: string): boolean {
  return (PAYMENT_METHODS as readonly string[]).some((m) => head === m || head.startsWith(`${m}:`));
}
function ledgerNet(db: Db, instituteId: string, head: string, asOf?: string): number {
  return scalar(db, `SELECT COALESCE(SUM(debit-credit),0) FROM ledger_entries
    WHERE institute_id=? AND account_head=? ${asOf ? 'AND date<=?' : ''}`,
    ...(asOf ? [instituteId, head, asOf] : [instituteId, head]));
}

/** Resolve/validate the money account for a movement; returns ledger head. */
function resolveAccount(db: Db, instituteId: string, method: PaymentMethod, accountId?: string | null): { head: string; account?: Row } {
  if (!accountId) return { head: method };
  const account = getRow(db, 'accounts', accountId);
  if (!account || account.deleted_at) throw new Error(`account not found: ${accountId}`);
  if (account.status && String(account.status) !== 'Active') {
    throw new Error(`account is ${account.status}, not Active`);
  }
  if (account.institute_id && account.institute_id !== instituteId) throw new Error('account belongs to another institute');
  if (account.kind && account.kind !== method) throw new Error(`account kind ${account.kind} does not match method ${method}`);
  return { head: moneyHead(method, accountId), account };
}
/** Refresh accounts.balance cache = opening_balance + ledger net for its head. */
function syncAccountBalance(db: Db, accountId?: string | null): void {
  if (!accountId || !hasTable(db, 'accounts')) return;
  const account = getRow(db, 'accounts', accountId);
  if (!account) return;
  const head = moneyHead(String(account.kind || 'Cash'), accountId);
  const balance = Number(account.opening_balance || 0) + ledgerNet(db, String(account.institute_id), head);
  update(db, 'accounts', accountId, { balance });
}

/** Create one Active account per payment method (contract order) if missing. */
export function ensureAccounts(db: Db, instituteId: string, branchId?: string | null): Row[] {
  requireInstitute(instituteId);
  return financeTx(db, () => PAYMENT_METHODS.map((kind) => {
    const existing = one(db, `SELECT * FROM accounts WHERE institute_id=? AND kind=?
      AND COALESCE(status,'Active')='Active'${notDeleted(db,'accounts')} LIMIT 1`, instituteId, kind);
    return existing ?? insert(db, 'accounts', {
      institute_id: instituteId, name: kind === 'Cash' ? 'Cash in Hand' : kind, kind,
      branch_id: branchId ?? null, opening_balance: 0, balance: 0, status: 'Active',
    });
  }));
}

// --------------------------------------------------------------- invoices
export const invoiceNet = (inv: Row): number => Number(inv.amount || 0) - Number(inv.discount || 0) + Number(inv.fine || 0);
export const invoiceDue = (inv: Row): number =>
  String(inv.status) === 'Cancelled' ? 0 : Math.max(invoiceNet(inv) - Number(inv.paid || 0), 0);

function refreshInvoice(db: Db, invoiceId: string): Row {
  const inv = getRow(db, 'invoices', invoiceId)!;
  const paid = scalar(db, 'SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id=?', invoiceId);
  let status = String(inv.status || 'Unpaid');
  if (status !== 'Cancelled') {
    const net = invoiceNet(inv);
    status = net <= 0 ? 'Waived' : paid >= net ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
  }
  update(db, 'invoices', invoiceId, { paid, status });
  return { ...inv, paid, status };
}

function nextDocNo(db: Db, table: string, column: string, instituteId: string, prefix: string): string {
  const existing = scalar(db, `SELECT COUNT(*) FROM ${table} WHERE institute_id=? AND ${column} LIKE ?`, instituteId, `${prefix}%`);
  let n = existing + 1;
  if (hasTable(db, 'counters')) {
    const name = `${table}:${prefix}`;
    const cur = one(db, 'SELECT value FROM counters WHERE institute_id=? AND name=?', instituteId, name);
    n = Math.max(existing, Number(cur?.value || 0)) + 1;
    db.prepare(`INSERT INTO counters(institute_id,name,value) VALUES(?,?,?)
      ON CONFLICT(institute_id,name) DO UPDATE SET value=excluded.value`).run(instituteId, name, n);
  }
  return `${prefix}${String(n).padStart(4, '0')}`;
}

export interface CreateInvoiceInput {
  institute_id: string; student_id: string; enrollment_id?: string | null;
  category?: string; period?: string | null; amount: number;
  discount?: number; fine?: number; due_date?: string | null;
  branch_id?: string | null; notes?: string; invoice_no?: string;
  date?: string; /** journal date, defaults today */
  applyAdvance?: boolean; /** default true: consume held advance oldest-first */
}

export function createInvoice(db: Db, input: CreateInvoiceInput): Row & { due: number; advance_applied: number } {
  const instituteId = requireInstitute(input.institute_id);
  const amount = assertPaisa(input.amount, 'amount');
  const discount = paisa0(input.discount, 'discount');
  const fine = paisa0(input.fine, 'fine');
  if (discount > amount + fine) throw new Error('discount cannot exceed amount + fine');
  if (input.period) assertPeriod(input.period);
  const date = assertDate(input.date || today());
  return financeTx(db, () => {
    const student = getRow(db, 'students', input.student_id);
    if (hasTable(db, 'students') && (!student || student.deleted_at)) throw new Error(`student not found: ${input.student_id}`);
    if (student?.institute_id && student.institute_id !== instituteId) throw new Error('student belongs to another institute');
    if (input.enrollment_id && hasTable(db, 'enrollments')) {
      const enr = getRow(db, 'enrollments', input.enrollment_id);
      if (!enr || enr.deleted_at || String(enr.institute_id) !== instituteId) {
        throw new Error('enrollment not found in this institute');
      }
      if (String(enr.student_id) !== String(input.student_id)) {
        throw new Error('enrollment belongs to another student');
      }
    }
    if (input.branch_id && hasTable(db, 'branches')) {
      const br = getRow(db, 'branches', input.branch_id);
      if (!br || br.deleted_at || String(br.institute_id) !== instituteId) {
        throw new Error('branch not found in this institute');
      }
    }
    if (input.invoice_no && one(db, `SELECT id FROM invoices
        WHERE institute_id=? AND invoice_no=?${notDeleted(db, 'invoices')} LIMIT 1`,
        instituteId, input.invoice_no)) {
      throw new Error(`invoice_no ${input.invoice_no} already exists`);
    }
    const inv = insert(db, 'invoices', {
      institute_id: instituteId,
      invoice_no: input.invoice_no || nextDocNo(db, 'invoices', 'invoice_no', instituteId, `INV-${(input.period || date.slice(0, 7)).replace('-', '')}-`),
      student_id: input.student_id, enrollment_id: input.enrollment_id ?? null,
      category: input.category || 'Monthly Tuition', period: input.period ?? null,
      amount, discount, fine, paid: 0,
      due_date: input.due_date ? assertDate(input.due_date, 'due_date') : input.period ? dueDateFor(input.period) : date,
      branch_id: input.branch_id ?? student?.branch_id ?? null,
      status: 'Unpaid', notes: input.notes ?? null,
    });
    postLedger(db, instituteId, date, 'invoice', inv.id, [
      { account_head: HEADS.receivable, debit: amount + fine },
      { account_head: HEADS.feeIncome, credit: amount },
      { account_head: HEADS.fineIncome, credit: fine },
    ]);
    if (discount > 0) postLedger(db, instituteId, date, 'invoice_discount', inv.id, [
      { account_head: HEADS.discount, debit: discount },
      { account_head: HEADS.receivable, credit: discount },
    ]);
    let advanceApplied = 0;
    if (input.applyAdvance !== false) advanceApplied = applyAdvanceToInvoice(db, instituteId, inv.id, date);
    const fresh = refreshInvoice(db, inv.id);
    return { ...fresh, due: invoiceDue(fresh), advance_applied: advanceApplied };
  });
}

/**
 * Allocate a student's held advance to one invoice, consuming the oldest
 * payments' unallocated remainder first. No cash moves: Dr Advance Cr Receivable.
 */
export function applyAdvanceToInvoice(db: Db, instituteId: string, invoiceId: string, date = today()): number {
  return financeTx(db, () => {
    const inv = getRow(db, 'invoices', invoiceId);
    if (!inv) throw new Error(`invoice not found: ${invoiceId}`);
    let remaining = invoiceDue({ ...inv, paid: scalar(db, 'SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id=?', invoiceId) });
    if (remaining <= 0 || String(inv.status) === 'Cancelled') return 0;
    let applied = 0;
    for (const p of studentPaymentsWithAdvance(db, instituteId, String(inv.student_id))) {
      if (remaining <= 0) break;
      const take = Math.min(p.unallocated, remaining);
      if (take <= 0) continue;
      insert(db, 'payment_allocations', {
        institute_id: instituteId, payment_id: p.id, invoice_id: invoiceId,
        student_id: inv.student_id, amount: take, date,
      });
      applied += take; remaining -= take;
    }
    if (applied > 0) {
      postLedger(db, instituteId, date, 'advance_applied', invoiceId, [
        { account_head: HEADS.advance, debit: applied },
        { account_head: HEADS.receivable, credit: applied },
      ]);
      refreshInvoice(db, invoiceId);
    }
    return applied;
  });
}

/** Completed payments of a student with unallocated (advance) remainder, oldest first. */
function studentPaymentsWithAdvance(db: Db, instituteId: string, studentId: string): (Row & { unallocated: number })[] {
  return all(db, `SELECT p.*, p.amount
      - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id),0)
      - COALESCE((SELECT SUM(r.amount) FROM payments r WHERE r.reference IN ('REF:'||p.id,'REV:'||p.id)
          AND r.status IN ('Refunded','Reversed')),0)
      AS unallocated
    FROM payments p WHERE p.institute_id=? AND p.student_id=? AND p.status='Completed'${notDeleted(db,'payments','p')}
    ORDER BY p.date, ${columns(db,'payments').has('created_at') ? 'p.created_at,' : ''} p.id`, instituteId, studentId)
    .filter((p) => Number(p.unallocated) > 0)
    .map((p) => ({ ...p, unallocated: Number(p.unallocated) }));
}

/** Advance held for one student (liability), or for the whole institute. */
export function studentAdvance(db: Db, instituteId: string, studentId?: string): number {
  ensureFinanceTables(db);
  const received = scalar(db, `SELECT COALESCE(SUM(CASE WHEN status='Completed' THEN amount
      WHEN status IN ('Refunded','Reversed') THEN -amount ELSE 0 END),0)
    FROM payments WHERE institute_id=? ${studentId ? 'AND student_id=?' : ''}${notDeleted(db,'payments')}`,
    ...(studentId ? [instituteId, studentId] : [instituteId]));
  const allocated = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payment_allocations
    WHERE institute_id=? ${studentId ? 'AND student_id=?' : ''}`,
    ...(studentId ? [instituteId, studentId] : [instituteId]));
  return received - allocated;
}

// ------------------------------------------- monthly invoice generation
export interface GenerateMonthlyResult {
  period: string; created: Row[]; created_count: number; skipped_existing: number;
  billed_net: number; advance_applied: number; students: number;
}

/**
 * Generate recurring monthly invoices for `period` (YYYY-MM). Idempotent:
 * an existing non-cancelled invoice for the same enrollment+period+category
 * is skipped, so re-running never double-bills.
 *
 * Fee source per active enrollment, in order:
 *  1. recurring fee_structures matching the enrollment's batch, else its
 *     course, else institute-wide (course_id and batch_id both null).
 *     Every matching structure bills (e.g. tuition + model-test fee).
 *  2. fallback: courses.monthly_fee as one "Monthly Tuition" invoice.
 * Enrollment discount_pct applies to each invoice. Held advance is then
 * applied to the new invoices oldest-payment-first.
 */
export function generateMonthlyInvoices(db: Db, instituteId: string, period: string, opts: { date?: string; branch_id?: string } = {}): GenerateMonthlyResult {
  requireInstitute(instituteId); assertPeriod(period);
  const date = assertDate(opts.date || `${period}-01`);
  return financeTx(db, () => {
    const enrollments = all(db, `SELECT e.*, c.monthly_fee AS course_monthly_fee, s.branch_id AS student_branch_id
      FROM enrollments e
      LEFT JOIN courses c ON c.id=e.course_id${columns(db,'courses').has('deleted_at') ? ' AND c.deleted_at IS NULL' : ''}
      JOIN students s ON s.id=e.student_id${columns(db,'students').has('deleted_at') ? ' AND s.deleted_at IS NULL' : ''}
      WHERE e.institute_id=? AND COALESCE(e.status,'Active')='Active'${notDeleted(db,'enrollments','e')}
      ${opts.branch_id ? 'AND COALESCE(s.branch_id, c.branch_id)=?' : ''}
      ORDER BY e.student_id, e.id`, ...(opts.branch_id ? [instituteId, opts.branch_id] : [instituteId]));
    const structures = hasTable(db, 'fee_structures')
      ? all(db, `SELECT * FROM fee_structures WHERE institute_id=? AND COALESCE(recurring,0) IN (1,'1','true') AND COALESCE(amount,0)>0${notDeleted(db,'fee_structures')}`, instituteId)
      : [];
    const created: Row[] = [];
    let skipped = 0; let advanceApplied = 0;
    for (const enr of enrollments) {
      const branchOk = (s: Row) => !s.branch_id || !enr.student_branch_id
        || String(s.branch_id) === String(enr.student_branch_id);
      const batchFees = structures.filter((s) => s.batch_id && s.batch_id === enr.batch_id);
      const courseFees = structures.filter((s) => !s.batch_id && s.course_id && s.course_id === enr.course_id && branchOk(s));
      const genericFees = structures.filter((s) => !s.batch_id && !s.course_id && branchOk(s));
      const fees = batchFees.length ? batchFees : courseFees.length ? courseFees : genericFees;
      const lines = fees.length
        ? fees.map((s) => ({ category: String(s.category || s.name || 'Monthly Tuition'), amount: Number(s.amount), due_day: s.due_day, branch_id: s.branch_id }))
        : Number(enr.course_monthly_fee) > 0
          ? [{ category: 'Monthly Tuition', amount: Number(enr.course_monthly_fee), due_day: null, branch_id: null }]
          : [];
      const categorySeen = new Map<string, number>();
      for (const line of lines) {
        // Two fee structures may share a category (e.g. two tuition lines):
        // skip only when this occurrence was already billed, so re-running
        // is idempotent without under-billing the second line.
        const occurrence = categorySeen.get(line.category) ?? 0;
        categorySeen.set(line.category, occurrence + 1);
        const existingCount = scalar(db, `SELECT COUNT(*) FROM invoices WHERE institute_id=? AND enrollment_id=? AND period=?
          AND category=? AND COALESCE(status,'')<>'Cancelled'${notDeleted(db,'invoices')}`,
          instituteId, enr.id, period, line.category);
        if (existingCount > occurrence) { skipped++; continue; }
        const pct = Math.min(Math.max(Number(enr.discount_pct) || 0, 0), 100);
        const enrollmentDiscount = Math.round((line.amount * pct) / 100);
        // Active scholarship award (date-gated) competes with, never stacks
        // on, the enrollment discount — one discount path per invoice.
        const discount = Math.min(line.amount, Math.max(enrollmentDiscount,
          scholarshipDiscountFor(db, instituteId, String(enr.student_id), line.amount, date)));
        const inv = createInvoice(db, {
          institute_id: instituteId, student_id: String(enr.student_id), enrollment_id: String(enr.id),
          category: line.category, period, amount: line.amount, discount,
          due_date: dueDateFor(period, line.due_day),
          branch_id: line.branch_id ?? enr.student_branch_id ?? null,
          date, applyAdvance: true,
        });
        advanceApplied += inv.advance_applied;
        created.push(inv);
      }
    }
    return {
      period, created, created_count: created.length, skipped_existing: skipped,
      billed_net: created.reduce((s, i) => s + invoiceNet(i), 0),
      advance_applied: advanceApplied,
      students: new Set(created.map((i) => i.student_id)).size,
    };
  });
}

// ---------------------------------------------------------------- payments
export interface CollectPaymentInput {
  institute_id: string; student_id: string; amount: number;
  method?: PaymentMethod | string; account_id?: string | null;
  date?: string; reference?: string; receipt_no?: string; notes?: string;
  /** Allocate to this invoice first, then oldest dues, remainder = advance. */
  invoice_id?: string | null;
  /** 'oldest-first' (default) spreads over all dues; 'target-only' leaves
      any excess over the target invoice as advance. */
  allocation?: 'oldest-first' | 'target-only';
}
export interface CollectPaymentResult {
  payment: Row; allocations: { invoice_id: string; amount: number }[];
  allocated: number; advance: number; advance_balance: number;
}

/** Pure oldest-first split of `amount` over dues (exported for UI preview/tests). */
export function allocateAmount(amount: number, dues: { invoice_id: string; due: number }[]): { allocations: { invoice_id: string; amount: number }[]; advance: number } {
  assertPaisa(amount, 'amount');
  let remaining = amount;
  const allocations: { invoice_id: string; amount: number }[] = [];
  for (const d of dues) {
    if (remaining <= 0) break;
    const take = Math.min(Math.max(d.due, 0), remaining);
    if (take > 0) { allocations.push({ invoice_id: d.invoice_id, amount: take }); remaining -= take; }
  }
  return { allocations, advance: remaining };
}

/** Open dues of a student, oldest due_date first (allocation order). */
export function openInvoices(db: Db, instituteId: string, studentId: string): (Row & { due: number })[] {
  ensureFinanceTables(db);
  return all(db, `SELECT * FROM invoices WHERE institute_id=? AND student_id=?${notDeleted(db,'invoices')}
      AND COALESCE(status,'Unpaid') <> 'Cancelled'
      ORDER BY COALESCE(due_date,'9999-12-31'), period, ${columns(db,'invoices').has('created_at') ? 'created_at,' : ''} id`, instituteId, studentId)
    .map((inv) => ({ ...inv, due: invoiceDue(inv) }))
    .filter((inv) => inv.due > 0);
}

export function collectPayment(db: Db, input: CollectPaymentInput): CollectPaymentResult {
  const instituteId = requireInstitute(input.institute_id);
  const amount = assertPaisa(input.amount, 'amount');
  const method = assertMethod(input.method || 'Cash');
  const date = assertDate(input.date || today());
  return financeTx(db, () => {
    const student = getRow(db, 'students', input.student_id);
    if (hasTable(db, 'students') && (!student || student.deleted_at)) throw new Error(`student not found: ${input.student_id}`);
    if (student?.institute_id && student.institute_id !== instituteId) throw new Error('student belongs to another institute');
    if (input.receipt_no && one(db, `SELECT id FROM payments
        WHERE institute_id=? AND receipt_no=?${notDeleted(db, 'payments')} LIMIT 1`,
        instituteId, input.receipt_no)) {
      throw new Error(`receipt_no ${input.receipt_no} already exists`);
    }
    const { head } = resolveAccount(db, instituteId, method, input.account_id);
    let dues = openInvoices(db, instituteId, input.student_id);
    if (input.invoice_id) {
      const target = dues.find((d) => d.id === input.invoice_id);
      if (!target) {
        const inv = getRow(db, 'invoices', input.invoice_id);
        if (!inv) throw new Error(`invoice not found: ${input.invoice_id}`);
        if (String(inv.student_id) !== input.student_id) throw new Error('invoice belongs to another student');
        if (invoiceDue(inv) <= 0) throw new Error('invoice has no due amount');
      }
      dues = input.allocation === 'target-only'
        ? dues.filter((d) => d.id === input.invoice_id)
        : [...dues.filter((d) => d.id === input.invoice_id), ...dues.filter((d) => d.id !== input.invoice_id)];
    }
    const { allocations, advance } = allocateAmount(amount, dues.map((d) => ({ invoice_id: String(d.id), due: d.due })));
    const payment = insert(db, 'payments', {
      institute_id: instituteId,
      receipt_no: input.receipt_no || nextDocNo(db, 'payments', 'receipt_no', instituteId, `RCPT-${date.replaceAll('-', '')}-`),
      student_id: input.student_id,
      invoice_id: allocations[0]?.invoice_id ?? input.invoice_id ?? null,
      amount, method, account_id: input.account_id ?? null, date,
      reference: input.reference ?? null, status: 'Completed', notes: input.notes ?? null,
    });
    for (const a of allocations) {
      insert(db, 'payment_allocations', {
        institute_id: instituteId, payment_id: payment.id, invoice_id: a.invoice_id,
        student_id: input.student_id, amount: a.amount, date,
      });
    }
    const allocated = allocations.reduce((s, a) => s + a.amount, 0);
    postLedger(db, instituteId, date, 'payment', payment.id, [
      { account_head: head, debit: amount },
      { account_head: HEADS.receivable, credit: allocated },
      { account_head: HEADS.advance, credit: advance },
    ]);
    for (const a of allocations) refreshInvoice(db, a.invoice_id);
    syncAccountBalance(db, input.account_id);
    return { payment, allocations, allocated, advance, advance_balance: studentAdvance(db, instituteId, input.student_id) };
  });
}

/** Amount already refunded/reversed against an original payment. */
export function refundedAgainst(db: Db, paymentId: string): number {
  ensureFinanceTables(db);
  return scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payments
    WHERE reference IN (?,?) AND status IN ('Refunded','Reversed')`, `REF:${paymentId}`, `REV:${paymentId}`);
}

function refundOrReverse(db: Db, paymentId: string, kind: 'refund' | 'reversal',
  opts: { amount?: number; date?: string; method?: string; account_id?: string | null; reason?: string }): Row & { deallocated: number; from_advance: number } {
  ensureFinanceTables(db);
  const original = getRow(db, 'payments', paymentId);
  if (!original) throw new Error(`payment not found: ${paymentId}`);
  if (String(original.status) !== 'Completed') throw new Error('only a Completed payment can be refunded/reversed');
  const instituteId = String(original.institute_id);
  const already = refundedAgainst(db, paymentId);
  const amount = opts.amount == null ? Number(original.amount) - already : assertPaisa(opts.amount, 'amount');
  if (amount <= 0 || already + amount > Number(original.amount)) {
    throw new Error(`refund/reversal ${amount} exceeds remaining refundable ${Number(original.amount) - already}`);
  }
  const method = assertMethod(opts.method || String(original.method || 'Cash'));
  const accountId = opts.account_id === undefined ? original.account_id : opts.account_id;
  const date = assertDate(opts.date || today());
  return financeTx(db, () => {
    const { head } = resolveAccount(db, instituteId, method, accountId);
    // Deallocate newest allocations first; whatever was never allocated (or
    // already deallocated) comes out of the student's advance balance.
    let remaining = amount; let deallocated = 0;
    const allocs = all(db, `SELECT invoice_id, SUM(amount) AS net FROM payment_allocations
      WHERE payment_id=? GROUP BY invoice_id HAVING net>0 ORDER BY MAX(date) DESC, invoice_id DESC`, paymentId);
    const touched: string[] = [];
    for (const a of allocs) {
      if (remaining <= 0) break;
      const take = Math.min(Number(a.net), remaining);
      insert(db, 'payment_allocations', {
        institute_id: instituteId, payment_id: paymentId, invoice_id: a.invoice_id,
        student_id: original.student_id, amount: -take, date,
      });
      deallocated += take; remaining -= take; touched.push(String(a.invoice_id));
    }
    const fromAdvance = amount - deallocated;
    if (fromAdvance > studentAdvance(db, instituteId, String(original.student_id)) + deallocated) {
      throw new Error('refund exceeds student advance + allocated amount');
    }
    const row = insert(db, 'payments', {
      institute_id: instituteId,
      receipt_no: nextDocNo(db, 'payments', 'receipt_no', instituteId, `RCPT-${date.replaceAll('-', '')}-`),
      student_id: original.student_id, invoice_id: original.invoice_id ?? null,
      amount, method, account_id: accountId ?? null, date,
      reference: `${kind === 'refund' ? 'REF' : 'REV'}:${paymentId}`,
      status: kind === 'refund' ? 'Refunded' : 'Reversed',
      notes: opts.reason ?? null,
    });
    postLedger(db, instituteId, date, kind, row.id, [
      { account_head: HEADS.receivable, debit: deallocated },
      { account_head: HEADS.advance, debit: fromAdvance },
      { account_head: head, credit: amount },
    ]);
    for (const id of touched) refreshInvoice(db, id);
    syncAccountBalance(db, accountId);
    return { ...row, deallocated, from_advance: fromAdvance };
  });
}
/** Money returned to the student. Original payment row is never modified. */
export const refundPayment = (db: Db, paymentId: string, opts: Parameters<typeof refundOrReverse>[3] = {}) =>
  refundOrReverse(db, paymentId, 'refund', opts);
/** Correction of a wrong/bounced collection. Same mechanics, distinct status. */
export const reversePayment = (db: Db, paymentId: string, opts: Parameters<typeof refundOrReverse>[3] = {}) =>
  refundOrReverse(db, paymentId, 'reversal', opts);

// ------------------------------------------------- waiver/discount/fine
export interface AdjustmentInput {
  kind: 'discount' | 'waiver' | 'fine'; amount: number;
  date?: string; reason?: string;
}
/**
 * Apply a discount, waiver (full/partial fee forgiveness) or late fine to an
 * invoice. If the adjustment makes paid > net billed, the excess is
 * deallocated back into the student's advance (never lost, never negative due).
 */
export function applyAdjustment(db: Db, invoiceId: string, input: AdjustmentInput): Row & { due: number; excess_to_advance: number } {
  const amount = assertPaisa(input.amount, 'amount');
  const date = assertDate(input.date || today());
  return financeTx(db, () => {
    const inv = getRow(db, 'invoices', invoiceId);
    if (!inv) throw new Error(`invoice not found: ${invoiceId}`);
    if (String(inv.status) === 'Cancelled') throw new Error('cannot adjust a cancelled invoice');
    const instituteId = String(inv.institute_id);
    if (input.kind === 'fine') {
      update(db, 'invoices', invoiceId, { fine: Number(inv.fine || 0) + amount });
      postLedger(db, instituteId, date, 'fine', invoiceId, [
        { account_head: HEADS.receivable, debit: amount },
        { account_head: HEADS.fineIncome, credit: amount },
      ]);
    } else {
      const newDiscount = Number(inv.discount || 0) + amount;
      if (newDiscount > Number(inv.amount || 0) + Number(inv.fine || 0)) throw new Error('discount/waiver exceeds billed amount + fine');
      update(db, 'invoices', invoiceId, { discount: newDiscount });
      postLedger(db, instituteId, date, input.kind, invoiceId, [
        { account_head: input.kind === 'waiver' ? HEADS.waiver : HEADS.discount, debit: amount },
        { account_head: HEADS.receivable, credit: amount },
      ]);
    }
    // Excess paid over the new net goes back to advance (newest allocation first).
    let excess = 0;
    const fresh = getRow(db, 'invoices', invoiceId)!;
    const paidNow = scalar(db, 'SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id=?', invoiceId);
    let over = paidNow - Math.max(invoiceNet(fresh), 0);
    if (over > 0) {
      const allocs = all(db, `SELECT payment_id, SUM(amount) AS net FROM payment_allocations
        WHERE invoice_id=? GROUP BY payment_id HAVING net>0 ORDER BY MAX(date) DESC`, invoiceId);
      for (const a of allocs) {
        if (over <= 0) break;
        const take = Math.min(Number(a.net), over);
        insert(db, 'payment_allocations', {
          institute_id: instituteId, payment_id: a.payment_id, invoice_id: invoiceId,
          student_id: inv.student_id, amount: -take, date,
        });
        excess += take; over -= take;
      }
      if (excess > 0) postLedger(db, instituteId, date, 'excess_to_advance', invoiceId, [
        { account_head: HEADS.receivable, debit: excess },
        { account_head: HEADS.advance, credit: excess },
      ]);
    }
    const out = refreshInvoice(db, invoiceId);
    return { ...out, due: invoiceDue(out), excess_to_advance: excess };
  });
}
export const applyWaiver = (db: Db, invoiceId: string, amount: number, opts: Omit<AdjustmentInput, 'kind' | 'amount'> = {}) =>
  applyAdjustment(db, invoiceId, { kind: 'waiver', amount, ...opts });
export const applyDiscount = (db: Db, invoiceId: string, amount: number, opts: Omit<AdjustmentInput, 'kind' | 'amount'> = {}) =>
  applyAdjustment(db, invoiceId, { kind: 'discount', amount, ...opts });
export const applyFine = (db: Db, invoiceId: string, amount: number, opts: Omit<AdjustmentInput, 'kind' | 'amount'> = {}) =>
  applyAdjustment(db, invoiceId, { kind: 'fine', amount, ...opts });

/** Cancel an unpaid invoice, reversing its receivable/revenue in the ledger. */
export function cancelInvoice(db: Db, invoiceId: string, opts: { date?: string; reason?: string } = {}): Row {
  const date = assertDate(opts.date || today());
  return financeTx(db, () => {
    const inv = getRow(db, 'invoices', invoiceId);
    if (!inv) throw new Error(`invoice not found: ${invoiceId}`);
    if (String(inv.status) === 'Cancelled') throw new Error('invoice already cancelled');
    const paid = scalar(db, 'SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id=?', invoiceId);
    if (paid > 0) throw new Error('invoice has collected payments; refund/reverse them before cancelling');
    const instituteId = String(inv.institute_id);
    postLedger(db, instituteId, date, 'invoice_cancel', invoiceId, [
      { account_head: HEADS.feeIncome, debit: Number(inv.amount || 0) },
      { account_head: HEADS.fineIncome, debit: Number(inv.fine || 0) },
      { account_head: HEADS.receivable, credit: Number(inv.amount || 0) + Number(inv.fine || 0) },
    ]);
    if (Number(inv.discount || 0) > 0) {
      // Reverse each head as it was posted: a waiver must not reappear as a
      // (negative) Discount Allowed in the P&L after cancellation.
      const posted = all(db, `SELECT account_head, SUM(debit-credit) AS net
        FROM ledger_entries WHERE institute_id=? AND ref_id=?
        AND account_head IN (?,?) GROUP BY account_head`,
        instituteId, invoiceId, HEADS.discount, HEADS.waiver)
        .filter((r) => Number(r.net) > 0);
      const lines: LedgerLine[] = posted.length
          && posted.reduce((n, r) => n + Number(r.net), 0) === Number(inv.discount)
        ? [{ account_head: HEADS.receivable, debit: Number(inv.discount) },
           ...posted.map((r) => ({ account_head: String(r.account_head), credit: Number(r.net) }))]
        : [{ account_head: HEADS.receivable, debit: Number(inv.discount) },
           { account_head: HEADS.discount, credit: Number(inv.discount) }];
      postLedger(db, instituteId, date, 'invoice_cancel_discount', invoiceId, lines);
    }
    update(db, 'invoices', invoiceId, { status: 'Cancelled', paid: 0, notes: opts.reason ?? inv.notes ?? null });
    return getRow(db, 'invoices', invoiceId)!;
  });
}

// ------------------------------------------------------------- due / aging
export type AgingBucket = 'Current' | '1-30' | '31-60' | '61-90' | '90+';
export function agingBucket(dueDate: string | null, asOf: string): AgingBucket {
  if (!dueDate) return 'Current';
  const overdue = daysBetween(dueDate, asOf);
  return overdue <= 0 ? 'Current' : overdue <= 30 ? '1-30' : overdue <= 60 ? '31-60' : overdue <= 90 ? '61-90' : '90+';
}

export function dueList(db: Db, instituteId: string, opts: { asOf?: string; branch_id?: string; student_id?: string } = {}) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const asOf = assertDate(opts.asOf || today(), 'asOf');
  const rows = all(db, `SELECT i.*, s.name AS student_name, s.phone AS student_phone, s.roll AS student_roll
    FROM invoices i LEFT JOIN students s ON s.id=i.student_id
    WHERE i.institute_id=? AND COALESCE(i.status,'Unpaid') <> 'Cancelled'${notDeleted(db,'invoices','i')}
    ${opts.branch_id ? 'AND i.branch_id=?' : ''} ${opts.student_id ? 'AND i.student_id=?' : ''}
    ORDER BY COALESCE(i.due_date,'9999-12-31'), i.period, i.id`,
    instituteId, ...(opts.branch_id ? [opts.branch_id] : []), ...(opts.student_id ? [opts.student_id] : []));
  const items = rows.map((inv): Row & { billed_net: number; due: number; days_overdue: number; aging: AgingBucket } => {
    const due = invoiceDue(inv);
    return {
      ...inv, billed_net: invoiceNet(inv), due,
      days_overdue: inv.due_date ? Math.max(daysBetween(String(inv.due_date), asOf), 0) : 0,
      aging: agingBucket(inv.due_date ? String(inv.due_date) : null, asOf),
    };
  }).filter((i) => i.due > 0);
  const aging: Record<AgingBucket, number> = { Current: 0, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
  for (const i of items) aging[i.aging] += i.due;
  const byStudent = new Map<string, Row>();
  for (const i of items) {
    const cur = byStudent.get(String(i.student_id)) ?? {
      student_id: i.student_id, student_name: i.student_name, student_phone: i.student_phone,
      invoices: 0, due: 0, oldest_due_date: i.due_date, aging: { Current: 0, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 },
    };
    cur.invoices++; cur.due += i.due; cur.aging[i.aging] += i.due;
    byStudent.set(String(i.student_id), cur);
  }
  return {
    asOf, items, total_due: items.reduce((s, i) => s + i.due, 0),
    invoice_count: items.length, aging,
    students: [...byStudent.values()].sort((a, b) => b.due - a.due),
  };
}
export const receivableReport = dueList;

// ------------------------------------------------------ accounts & balances
export interface AccountBalance {
  method: string; opening: number; ledger_movement: number; balance: number;
  accounts: { id: string; name: string; kind: string; opening: number; movement: number; balance: number; cached_balance: number }[];
}
/** Balances for Cash/Bank/Card/bKash/Nagad/Rocket/Upay/Other MFS, in contract order. */
export function accountBalances(db: Db, instituteId: string, opts: { asOf?: string } = {}): AccountBalance[] {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const accounts = hasTable(db, 'accounts')
    ? all(db, `SELECT * FROM accounts WHERE institute_id=?${notDeleted(db,'accounts')} ORDER BY kind, name`, instituteId) : [];
  return PAYMENT_METHODS.map((method) => {
    const mine = accounts.filter((a) => String(a.kind) === method).map((a) => {
      const opening = opts.asOf && a.created_at && String(a.created_at).slice(0, 10) > opts.asOf
        ? 0 : Number(a.opening_balance || 0);
      const movement = ledgerNet(db, instituteId, moneyHead(method, String(a.id)), opts.asOf);
      return {
        id: String(a.id), name: String(a.name || method), kind: method, opening, movement,
        balance: opening + movement, cached_balance: Number(a.balance || 0),
      };
    });
    const unassigned = ledgerNet(db, instituteId, method, opts.asOf);
    const opening = mine.reduce((s, a) => s + a.opening, 0);
    const movement = mine.reduce((s, a) => s + a.movement, 0) + unassigned;
    return { method, opening, ledger_movement: movement, balance: opening + movement, accounts: mine };
  });
}
export const totalCashAndBank = (db: Db, instituteId: string, asOf?: string): number =>
  accountBalances(db, instituteId, { asOf }).reduce((s, a) => s + a.balance, 0);

/** Move money between two accounts (e.g. Cash -> Bank deposit, bKash -> Cash). */
export function transferBetweenAccounts(db: Db, instituteId: string, input: {
  from_account_id: string; to_account_id: string; amount: number; date?: string; notes?: string;
}): { transfer_id: string; amount: number; date: string } {
  requireInstitute(instituteId);
  const amount = assertPaisa(input.amount, 'amount');
  const date = assertDate(input.date || today());
  if (input.from_account_id === input.to_account_id) throw new Error('source and destination accounts differ');
  return financeTx(db, () => {
    const from = getRow(db, 'accounts', input.from_account_id);
    const to = getRow(db, 'accounts', input.to_account_id);
    if (!from || !to) throw new Error('account not found');
    for (const a of [from, to]) if (a.institute_id && String(a.institute_id) !== instituteId) throw new Error('account belongs to another institute');
    const transferId = randomUUID();
    postLedger(db, instituteId, date, 'account_transfer', transferId, [
      { account_head: moneyHead(String(to.kind || 'Cash'), input.to_account_id), debit: amount },
      { account_head: moneyHead(String(from.kind || 'Cash'), input.from_account_id), credit: amount },
    ]);
    syncAccountBalance(db, input.from_account_id);
    syncAccountBalance(db, input.to_account_id);
    return { transfer_id: transferId, amount, date };
  });
}

/** Book a counted-vs-book difference (cash shortage/surplus) with a reason. */
export function reconcileAdjustment(db: Db, instituteId: string, input: {
  method?: string; account_id?: string | null; amount: number; date?: string; reason: string;
}): { adjustment_id: string; amount: number } {
  requireInstitute(instituteId);
  if (!Number.isSafeInteger(input.amount) || input.amount === 0) throw new Error('amount must be non-zero integer paisa (signed)');
  const method = assertMethod(input.method || 'Cash');
  const date = assertDate(input.date || today());
  return financeTx(db, () => {
    const { head } = resolveAccount(db, instituteId, method, input.account_id);
    const id = randomUUID();
    const amt = Math.abs(input.amount);
    postLedger(db, instituteId, date, 'reconciliation_adjustment', id, input.amount > 0
      ? [{ account_head: head, debit: amt }, { account_head: HEADS.reconAdjustment, credit: amt }]
      : [{ account_head: HEADS.reconAdjustment, debit: amt }, { account_head: head, credit: amt }]);
    syncAccountBalance(db, input.account_id);
    return { adjustment_id: id, amount: input.amount };
  });
}

// ---------------------------------------------------------- expenses/income
export interface ExpenseInput {
  institute_id: string; title: string; category?: string; amount: number;
  method?: string; account_id?: string | null; branch_id?: string | null;
  date?: string; notes?: string;
}
function recordExpenseOrIncome(db: Db, kind: 'Expense' | 'Other Income', input: ExpenseInput): Row {
  const instituteId = requireInstitute(input.institute_id);
  const amount = assertPaisa(input.amount, 'amount');
  const method = assertMethod(input.method || 'Cash');
  const date = assertDate(input.date || today());
  if (!String(input.title || '').trim()) throw new Error('title is required');
  return financeTx(db, () => {
    const { head } = resolveAccount(db, instituteId, method, input.account_id);
    const row = insert(db, 'expenses', {
      institute_id: instituteId, title: input.title, kind,
      category: input.category || 'Other', amount, method,
      account_id: input.account_id ?? null, branch_id: input.branch_id ?? null,
      date, notes: input.notes ?? null,
    });
    postLedger(db, instituteId, date, kind === 'Expense' ? 'expense' : 'other_income', row.id, kind === 'Expense'
      ? [{ account_head: `Expense:${row.category}`, debit: amount }, { account_head: head, credit: amount }]
      : [{ account_head: head, debit: amount }, { account_head: HEADS.otherIncome, credit: amount }]);
    syncAccountBalance(db, input.account_id);
    return row;
  });
}
export const recordExpense = (db: Db, input: ExpenseInput) => recordExpenseOrIncome(db, 'Expense', input);
export const recordIncome = (db: Db, input: ExpenseInput) => recordExpenseOrIncome(db, 'Other Income', input);

/** Immutable void: inserts an offsetting negative row + reversing journal. */
export function reverseExpense(db: Db, expenseId: string, opts: { date?: string; reason?: string } = {}): Row {
  const date = assertDate(opts.date || today());
  return financeTx(db, () => {
    const orig = getRow(db, 'expenses', expenseId);
    if (!orig) throw new Error(`expense/income not found: ${expenseId}`);
    if (Number(orig.amount) <= 0) throw new Error('only a positive expense/income row can be reversed');
    const already = scalar(db, `SELECT COALESCE(SUM(-amount),0) FROM expenses WHERE notes LIKE ? AND amount<0`, `%REVEXP:${expenseId}%`);
    if (already >= Number(orig.amount)) throw new Error('already fully reversed');
    const instituteId = String(orig.institute_id);
    const method = assertMethod(String(orig.method || 'Cash'));
    const { head } = resolveAccount(db, instituteId, method, orig.account_id);
    const amount = Number(orig.amount) - already; // never over-reverse
    const row = insert(db, 'expenses', {
      institute_id: instituteId, title: `Reversal: ${orig.title}`, kind: orig.kind,
      category: orig.category, amount: -amount, method, account_id: orig.account_id ?? null,
      branch_id: orig.branch_id ?? null, date,
      notes: `REVEXP:${expenseId}${opts.reason ? ` ${opts.reason}` : ''}`,
    });
    postLedger(db, instituteId, date, 'expense_reversal', row.id, String(orig.kind) === 'Other Income'
      ? [{ account_head: HEADS.otherIncome, debit: amount }, { account_head: head, credit: amount }]
      : [{ account_head: head, debit: amount }, { account_head: `Expense:${orig.category}`, credit: amount }]);
    syncAccountBalance(db, orig.account_id);
    return row;
  });
}

// ----------------------------------------------------------------- payroll
export type SalaryModel = 'Fixed Monthly' | 'Per Class' | 'Per Hour' | 'Per Student' | 'Course Based' | 'Commission';
export interface PayrollComputation { base: number; units: number; model: string; explanation: string }

/**
 * Pure payroll base computation. `rate` is salary_amount (paisa) except
 * Commission where rate <= 100 means percent of `commissionBase` (collected
 * fees), and rate > 100 means a fixed commission amount in paisa.
 * Per Class/Hour/Student/Course Based: base = rate x units.
 */
export function computePayrollBase(model: string, rate: number, units = 0, commissionBase = 0): PayrollComputation {
  assertPaisa(rate, 'salary_amount', { allowZero: true });
  if (!Number.isFinite(units) || units < 0) throw new Error('units must be >= 0');
  switch (model) {
    case 'Per Class': case 'Per Hour': case 'Per Student': case 'Course Based': {
      const base = Math.round(rate * units);
      return { base, units, model, explanation: `${model}: ${rate} paisa x ${units}` };
    }
    case 'Commission': {
      if (rate <= 100) {
        const base = Math.round((commissionBase * rate) / 100);
        return { base, units: rate, model, explanation: `Commission: ${rate}% of collected ${commissionBase}` };
      }
      return { base: rate, units: 1, model, explanation: `Commission: fixed ${rate} paisa` };
    }
    default:
      return { base: rate, units: 1, model: 'Fixed Monthly', explanation: `Fixed Monthly: ${rate} paisa` };
  }
}

function teacherUnits(db: Db, instituteId: string, teacher: Row, period: string, model: string, opts: GeneratePayrollOpts): { units: number; commissionBase: number } {
  const override = opts.units?.[String(teacher.id)];
  let commissionBase = 0;
  if (model === 'Commission') {
    commissionBase = scalar(db, `SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a
      JOIN invoices i ON i.id=a.invoice_id
      JOIN enrollments e ON e.id=i.enrollment_id
      WHERE a.institute_id=? AND substr(a.date,1,7)=?
      AND EXISTS (SELECT 1 FROM batches b WHERE b.course_id=e.course_id
        AND b.teacher_id=? AND b.institute_id=?)`,
      instituteId, period, teacher.id, instituteId);
  }
  if (override != null) return { units: Number(override), commissionBase };
  if (model === 'Per Class' || model === 'Per Hour') {
    const present = hasTable(db, 'attendance')
      ? scalar(db, `SELECT COUNT(*) FROM attendance WHERE institute_id=? AND person_type='Teacher'
          AND person_id=? AND substr(date,1,7)=? AND status IN ('Present','Late')`, instituteId, teacher.id, period)
      : 0;
    // Confirmed substituted classes count for the substitute (Per Class /
    // Per Hour), except on dates the teacher already has a Present/Late
    // attendance record — that day is already counted once above.
    let substituted = 0;
    if (hasTable(db, 'substitutions')) {
      const presentDates = hasTable(db, 'attendance')
        ? new Set(all(db, `SELECT DISTINCT date FROM attendance WHERE institute_id=?
            AND person_type='Teacher' AND person_id=? AND substr(date,1,7)=?
            AND status IN ('Present','Late')`, instituteId, teacher.id, period)
          .map((r) => String(r.date)))
        : new Set<string>();
      substituted = all(db, `SELECT date FROM substitutions WHERE institute_id=?
          AND substitute_teacher_id=? AND substr(date,1,7)=?
          AND status IN ('Confirmed','Completed')`, instituteId, teacher.id, period)
        .filter((r) => !presentDates.has(String(r.date))).length;
    }
    const classes = present + substituted;
    return { units: model === 'Per Hour' ? classes * (opts.hoursPerClass ?? 1) : classes, commissionBase };
  }
  if (model === 'Per Student') {
    const students = scalar(db, `SELECT COUNT(DISTINCT e.student_id) FROM enrollments e
      JOIN batches b ON b.id=e.batch_id
      WHERE e.institute_id=? AND b.teacher_id=? AND COALESCE(e.status,'Active')='Active'
      ${notDeleted(db,'enrollments','e')}${notDeleted(db,'batches','b')}`, instituteId, teacher.id);
    return { units: students, commissionBase };
  }
  if (model === 'Course Based') {
    const courses = scalar(db, `SELECT COUNT(DISTINCT course_id) FROM batches
      WHERE institute_id=? AND teacher_id=? AND course_id IS NOT NULL${notDeleted(db,'batches')}`,
      instituteId, teacher.id);
    return { units: courses, commissionBase }; // no course taught = no course pay
  }
  return { units: 1, commissionBase };
}

export interface GeneratePayrollOpts {
  date?: string;
  /** Explicit units (classes/hours/students/courses) per person_id; wins over derived counts. */
  units?: Record<string, number>;
  bonus?: Record<string, number>; deduction?: Record<string, number>; advance?: Record<string, number>;
  hoursPerClass?: number;
  includeTeachers?: boolean; includeStaff?: boolean;
}
/**
 * Generate payroll for a period for Active teachers (their salary_model) and
 * staff (fixed salary_amount). Idempotent per person+period: existing rows
 * are skipped, never duplicated or overwritten. Net = base + bonus -
 * deduction - advance (floored at 0; the excess is reported, not hidden).
 * Journal: Dr Salary Expense (base+bonus), Cr Salary Payable (net),
 * Cr Deductions Payable, Cr Salary Advance (advance recovery — book the
 * advance itself earlier with paySalaryAdvance).
 */
export function generatePayroll(db: Db, instituteId: string, period: string, opts: GeneratePayrollOpts = {}) {
  requireInstitute(instituteId); assertPeriod(period);
  const date = assertDate(opts.date || periodEnd(period));
  return financeTx(db, () => {
    const people: { person_type: string; person: Row; model: string; rate: number }[] = [];
    if (opts.includeTeachers !== false && hasTable(db, 'teachers')) {
      for (const t of all(db, `SELECT * FROM teachers WHERE institute_id=? AND COALESCE(status,'Active')='Active'${notDeleted(db,'teachers')} ORDER BY name`, instituteId)) {
        people.push({ person_type: 'Teacher', person: t, model: String(t.salary_model || 'Fixed Monthly'), rate: Number(t.salary_amount || 0) });
      }
    }
    if (opts.includeStaff !== false && hasTable(db, 'staff')) {
      for (const s of all(db, `SELECT * FROM staff WHERE institute_id=? AND COALESCE(status,'Active')='Active'${notDeleted(db,'staff')} ORDER BY name`, instituteId)) {
        people.push({ person_type: 'Staff', person: s, model: 'Fixed Monthly', rate: Number(s.salary_amount || 0) });
      }
    }
    const created: Row[] = []; const skipped: string[] = [];
    for (const { person_type, person, model, rate } of people) {
      const exists = one(db, `SELECT id FROM payroll WHERE institute_id=? AND person_type=? AND person_id=? AND period=?${notDeleted(db,'payroll')} LIMIT 1`,
        instituteId, person_type, person.id, period);
      if (exists) { skipped.push(String(person.id)); continue; }
      const { units, commissionBase } = person_type === 'Teacher'
        ? teacherUnits(db, instituteId, person, period, model, opts)
        : { units: opts.units?.[String(person.id)] ?? 1, commissionBase: 0 };
      const { base, explanation } = computePayrollBase(model, rate, units, commissionBase);
      const bonus = paisa0(opts.bonus?.[String(person.id)], 'bonus');
      const deduction = paisa0(opts.deduction?.[String(person.id)], 'deduction');
      const advance = paisa0(opts.advance?.[String(person.id)], 'advance');
      const gross = base + bonus;
      const net = Math.max(gross - deduction - advance, 0);
      const excessDeduction = Math.max(deduction + advance - gross, 0);
      // Recoveries can only be credited up to gross; excess stays unbooked and reported.
      const bookedDeduction = Math.min(deduction, gross);
      const bookedAdvance = Math.min(advance, gross - bookedDeduction);
      const row = insert(db, 'payroll', {
        institute_id: instituteId, person_type, person_id: String(person.id), period,
        base, classes: units, bonus, deduction, advance, net, paid: 0,
        method: 'Cash', status: net === 0 ? 'Paid' : 'Generated',
      });
      if (gross > 0) postLedger(db, instituteId, date, 'payroll', row.id, [
        { account_head: HEADS.salaryExpense, debit: gross },
        { account_head: HEADS.salaryPayable, credit: net },
        { account_head: HEADS.deductionsPayable, credit: bookedDeduction },
        { account_head: HEADS.salaryAdvance, credit: bookedAdvance },
      ]);
      created.push({ ...row, person_name: person.name, model, explanation, excess_deduction: excessDeduction });
    }
    return {
      period, created, created_count: created.length, skipped_existing: skipped.length,
      total_net: created.reduce((s, r) => s + Number(r.net), 0),
      total_base: created.reduce((s, r) => s + Number(r.base), 0),
    };
  });
}

/** Pay (part of) a payroll row. Partial payments keep status Partial. */
export function payPayroll(db: Db, payrollId: string, input: {
  amount?: number; method?: string; account_id?: string | null; date?: string;
} = {}): Row & { remaining: number } {
  const date = assertDate(input.date || today());
  const method = assertMethod(input.method || 'Cash');
  return financeTx(db, () => {
    const row = getRow(db, 'payroll', payrollId);
    if (!row) throw new Error(`payroll not found: ${payrollId}`);
    const instituteId = String(row.institute_id);
    const remainingBefore = Number(row.net || 0) - Number(row.paid || 0);
    const amount = input.amount == null ? remainingBefore : assertPaisa(input.amount, 'amount');
    if (amount <= 0) throw new Error('nothing left to pay on this payroll row');
    if (amount > remainingBefore) throw new Error(`payment ${amount} exceeds remaining payable ${remainingBefore}`);
    const { head } = resolveAccount(db, instituteId, method, input.account_id);
    postLedger(db, instituteId, date, 'payroll_payment', payrollId, [
      { account_head: HEADS.salaryPayable, debit: amount },
      { account_head: head, credit: amount },
    ]);
    const paid = Number(row.paid || 0) + amount;
    const status = paid >= Number(row.net || 0) ? 'Paid' : 'Partial';
    update(db, 'payroll', payrollId, { paid, status, method });
    syncAccountBalance(db, input.account_id);
    return { ...getRow(db, 'payroll', payrollId)!, remaining: Number(row.net || 0) - paid };
  });
}

/** Salary advance paid before payroll generation: Dr Salary Advance, Cr money account. */
export function paySalaryAdvance(db: Db, instituteId: string, input: {
  person_type: 'Teacher' | 'Staff'; person_id: string; amount: number;
  method?: string; account_id?: string | null; date?: string;
}): { advance_id: string; amount: number; date: string } {
  requireInstitute(instituteId);
  const amount = assertPaisa(input.amount, 'amount');
  const method = assertMethod(input.method || 'Cash');
  const date = assertDate(input.date || today());
  if (!['Teacher', 'Staff'].includes(input.person_type)) {
    throw new Error('person_type must be Teacher or Staff');
  }
  return financeTx(db, () => {
    const personTable = input.person_type === 'Teacher' ? 'teachers' : 'staff';
    if (hasTable(db, personTable)) {
      const person = getRow(db, personTable, input.person_id);
      if (!person || person.deleted_at || String(person.institute_id) !== instituteId) {
        throw new Error(`${input.person_type.toLowerCase()} not found in this institute`);
      }
    }
    const { head } = resolveAccount(db, instituteId, method, input.account_id);
    const id = randomUUID();
    postLedger(db, instituteId, date, 'salary_advance', id, [
      { account_head: HEADS.salaryAdvance, debit: amount },
      { account_head: head, credit: amount },
    ]);
    syncAccountBalance(db, input.account_id);
    return { advance_id: id, amount, date };
  });
}

export function payrollList(db: Db, instituteId: string, period?: string): Row[] {
  requireInstitute(instituteId); ensureFinanceTables(db);
  return all(db, `SELECT p.*,
      CASE WHEN p.person_type='Teacher' THEN (SELECT name FROM teachers WHERE id=p.person_id)
           ELSE (SELECT name FROM staff WHERE id=p.person_id) END AS person_name,
      COALESCE(p.net,0)-COALESCE(p.paid,0) AS remaining
    FROM payroll p WHERE p.institute_id=?${notDeleted(db,'payroll','p')} ${period ? 'AND p.period=?' : ''}
    ORDER BY p.period DESC, person_name`, instituteId, ...(period ? [assertPeriod(period)] : []));
}

// ----------------------------------------------------------------- reports
function headBalances(db: Db, instituteId: string, opts: { from?: string; to?: string; asOf?: string } = {}): Map<string, number> {
  ensureFinanceTables(db);
  const clauses = ['institute_id=?']; const args: any[] = [instituteId];
  if (opts.from) { clauses.push('date>=?'); args.push(opts.from); }
  if (opts.to) { clauses.push('date<=?'); args.push(opts.to); }
  if (opts.asOf) { clauses.push('date<=?'); args.push(opts.asOf); }
  const rows = all(db, `SELECT account_head, SUM(debit-credit) AS net FROM ledger_entries
    WHERE ${clauses.join(' AND ')} GROUP BY account_head`, ...args);
  return new Map(rows.map((r) => [String(r.account_head), Number(r.net || 0)]));
}
const INCOME_HEADS = [HEADS.feeIncome, HEADS.fineIncome, HEADS.otherIncome];
function isExpenseHead(head: string): boolean {
  return head.startsWith('Expense:') || head === HEADS.salaryExpense || head === HEADS.discount || head === HEADS.waiver;
}

export function profitAndLoss(db: Db, instituteId: string, from: string, to: string) {
  requireInstitute(instituteId); assertDate(from, 'from'); assertDate(to, 'to');
  const heads = headBalances(db, instituteId, { from, to });
  const income: { head: string; amount: number }[] = INCOME_HEADS.map((head) => ({ head, amount: -(heads.get(head) ?? 0) })).filter((l) => l.amount !== 0);
  const expenses = [...heads.entries()].filter(([h]) => isExpenseHead(h))
    .map(([head, net]) => ({ head, amount: net })).filter((l) => l.amount !== 0)
    .sort((a, b) => b.amount - a.amount);
  const recon = -(heads.get(HEADS.reconAdjustment) ?? 0);
  if (recon > 0) income.push({ head: HEADS.reconAdjustment, amount: recon });
  if (recon < 0) expenses.push({ head: HEADS.reconAdjustment, amount: -recon });
  const totalIncome = income.reduce((s, l) => s + l.amount, 0);
  const totalExpenses = expenses.reduce((s, l) => s + l.amount, 0);
  // Cash view alongside accrual: what actually came in during the window.
  const collected = scalar(db, `SELECT COALESCE(SUM(CASE WHEN status='Completed' THEN amount
      WHEN status IN ('Refunded','Reversed') THEN -amount ELSE 0 END),0)
    FROM payments WHERE institute_id=? AND date BETWEEN ? AND ?${notDeleted(db,'payments')}`,
    instituteId, from, to);
  const billedNet = scalar(db, `SELECT COALESCE(SUM(amount-discount+fine),0) FROM invoices
    WHERE institute_id=? AND COALESCE(status,'')<>'Cancelled'${notDeleted(db,'invoices')}
    AND substr(COALESCE(period,''),1,7) BETWEEN substr(?,1,7) AND substr(?,1,7)`,
    instituteId, from, to);
  return {
    from, to, income, expenses, total_income: totalIncome, total_expenses: totalExpenses,
    net_profit: totalIncome - totalExpenses,
    // Distinct, never conflated:
    billed_net_accrual: billedNet, cash_collected_net: collected,
    salary_expense: heads.get(HEADS.salaryExpense) ?? 0,
    discount_and_waiver: (heads.get(HEADS.discount) ?? 0) + (heads.get(HEADS.waiver) ?? 0),
  };
}

export function trialBalance(db: Db, instituteId: string, asOf?: string) {
  requireInstitute(instituteId);
  const heads = headBalances(db, instituteId, { asOf });
  const lines: { head: string; debit: number; credit: number }[] = [];
  for (const [head, net] of [...heads.entries()].sort()) {
    if (net > 0) lines.push({ head, debit: net, credit: 0 });
    else if (net < 0) lines.push({ head, debit: 0, credit: -net });
  }
  // Opening balances are not ledger-posted; show them so TB ties to BS/accounts.
  let openingTotal = 0;
  for (const a of accountBalances(db, instituteId)) {
    if (a.opening !== 0) { lines.push({ head: `${a.method} (opening)`, debit: Math.max(a.opening, 0), credit: Math.max(-a.opening, 0) }); openingTotal += a.opening; }
  }
  if (openingTotal !== 0) lines.push({ head: HEADS.openingEquity, debit: Math.max(-openingTotal, 0), credit: Math.max(openingTotal, 0) });
  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
  return { asOf: asOf ?? null, lines, total_debit: totalDebit, total_credit: totalCredit, balanced: totalDebit === totalCredit };
}

export function balanceSheet(db: Db, instituteId: string, asOf?: string) {
  requireInstitute(instituteId);
  const heads = headBalances(db, instituteId, { asOf });
  const money = accountBalances(db, instituteId, { asOf });
  const moneyTotal = money.reduce((s, a) => s + a.balance, 0);
  const openingTotal = money.reduce((s, a) => s + a.opening, 0);
  const receivable = heads.get(HEADS.receivable) ?? 0;
  const salaryAdvance = heads.get(HEADS.salaryAdvance) ?? 0;
  const studentAdvanceLiab = -(heads.get(HEADS.advance) ?? 0);
  const salaryPayable = -(heads.get(HEADS.salaryPayable) ?? 0);
  const deductionsPayable = -(heads.get(HEADS.deductionsPayable) ?? 0);
  const classified = new Set<string>([HEADS.receivable, HEADS.salaryAdvance, HEADS.advance, HEADS.salaryPayable, HEADS.deductionsPayable]);
  let otherNet = 0;
  for (const [head, net] of heads) if (!classified.has(head) && !isMoneyHead(head)) otherNet += net;
  const retainedEarnings = -otherNet; // cumulative income - expenses (+ any unclassified head)
  const assets = moneyTotal + receivable + salaryAdvance;
  const liabilities = studentAdvanceLiab + salaryPayable + deductionsPayable;
  const equity = openingTotal + retainedEarnings;
  return {
    asOf: asOf ?? null,
    assets: {
      cash_bank_mfs: moneyTotal, by_method: money.map((m) => ({ method: m.method, balance: m.balance })),
      student_receivable: receivable, salary_advance: salaryAdvance, total: assets,
    },
    liabilities: {
      student_advance: studentAdvanceLiab, salary_payable: salaryPayable,
      deductions_payable: deductionsPayable, total: liabilities,
    },
    equity: { opening_equity: openingTotal, retained_earnings: retainedEarnings, total: equity },
    total_liabilities_and_equity: liabilities + equity,
    balanced: assets === liabilities + equity,
  };
}

export function cashflow(db: Db, instituteId: string, from: string, to: string) {
  requireInstitute(instituteId); assertDate(from, 'from'); assertDate(to, 'to'); ensureFinanceTables(db);
  const dayBefore = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10);
  const opening = totalCashAndBank(db, instituteId, dayBefore);
  const closing = totalCashAndBank(db, instituteId, to);
  const collections = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payments
    WHERE institute_id=? AND status='Completed' AND date BETWEEN ? AND ?${notDeleted(db,'payments')}`, instituteId, from, to);
  const refunds = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payments
    WHERE institute_id=? AND status IN ('Refunded','Reversed') AND date BETWEEN ? AND ?${notDeleted(db,'payments')}`, instituteId, from, to);
  const otherIncome = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
    WHERE institute_id=? AND kind='Other Income' AND date BETWEEN ? AND ?${notDeleted(db,'expenses')}`, instituteId, from, to);
  const expensesPaid = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
    WHERE institute_id=? AND kind='Expense' AND date BETWEEN ? AND ?${notDeleted(db,'expenses')}`, instituteId, from, to);
  const moneyHeads = PAYMENT_METHODS.flatMap((m) => [m]);
  const ledgerOut = (refType: string) => scalar(db, `SELECT COALESCE(SUM(credit-debit),0) FROM ledger_entries
    WHERE institute_id=? AND ref_type=? AND date BETWEEN ? AND ?
    AND (${moneyHeads.map(() => 'account_head=?').join(' OR ')} OR account_head LIKE '%:%')`,
    instituteId, refType, from, to, ...moneyHeads);
  const payrollPaid = ledgerOut('payroll_payment');
  const salaryAdvances = ledgerOut('salary_advance');
  const inflows = collections - refunds + otherIncome;
  const outflows = expensesPaid + payrollPaid + salaryAdvances;
  const netMovement = closing - opening;
  return {
    from, to, opening_balance: opening, closing_balance: closing, net_movement: netMovement,
    inflows: { fee_collections: collections, refunds_and_reversals: -refunds, other_income: otherIncome, total: inflows },
    outflows: { expenses: expensesPaid, payroll_paid: payrollPaid, salary_advances: salaryAdvances, total: outflows },
    // Transfers between own accounts and reconciliation adjustments land here;
    // the statement always ties: inflows - outflows + other = net movement.
    other_movements: netMovement - (inflows - outflows),
    by_method: PAYMENT_METHODS.map((method) => ({
      method,
      collected: scalar(db, `SELECT COALESCE(SUM(CASE WHEN status='Completed' THEN amount WHEN status IN ('Refunded','Reversed') THEN -amount ELSE 0 END),0)
        FROM payments WHERE institute_id=? AND method=? AND date BETWEEN ? AND ?`, instituteId, method, from, to),
      balance: accountBalances(db, instituteId, { asOf: to }).find((a) => a.method === method)?.balance ?? 0,
    })),
  };
}

export function payableReport(db: Db, instituteId: string) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const payroll = payrollList(db, instituteId).filter((p) => Number(p.remaining) > 0);
  const heads = headBalances(db, instituteId);
  return {
    payroll_payable: payroll.reduce((s, p) => s + Number(p.remaining), 0),
    payroll_items: payroll,
    deductions_payable: -(heads.get(HEADS.deductionsPayable) ?? 0),
    student_advance_liability: -(heads.get(HEADS.advance) ?? 0),
    total_payable: payroll.reduce((s, p) => s + Number(p.remaining), 0) - (heads.get(HEADS.deductionsPayable) ?? 0),
  };
}

/** Collection efficiency for a billing period: allocated-to-those-invoices / billed net. */
export function collectionEfficiency(db: Db, instituteId: string, period: string) {
  requireInstitute(instituteId); assertPeriod(period); ensureFinanceTables(db);
  const inv = one(db, `SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS gross,
      COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(fine),0) AS fine,
      COALESCE(SUM(amount-discount+fine),0) AS billed_net
    FROM invoices WHERE institute_id=? AND period=? AND COALESCE(status,'')<>'Cancelled'${notDeleted(db,'invoices')}`, instituteId, period)!;
  const collectedAgainst = scalar(db, `SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a
    JOIN invoices i ON i.id=a.invoice_id
    WHERE a.institute_id=? AND i.period=? AND COALESCE(i.status,'')<>'Cancelled'`, instituteId, period);
  const cashInPeriod = scalar(db, `SELECT COALESCE(SUM(CASE WHEN status='Completed' THEN amount WHEN status IN ('Refunded','Reversed') THEN -amount ELSE 0 END),0)
    FROM payments WHERE institute_id=? AND substr(date,1,7)=?${notDeleted(db,'payments')}`, instituteId, period);
  const billedNet = Number(inv.billed_net);
  return {
    period, invoice_count: Number(inv.n), billed_gross: Number(inv.gross),
    discount_and_waiver: Number(inv.discount), fines: Number(inv.fine), billed_net: billedNet,
    collected_against_period: collectedAgainst,
    receivable_from_period: billedNet - collectedAgainst,
    efficiency_pct: billedNet > 0 ? Math.round((collectedAgainst / billedNet) * 10000) / 100 : 0,
    cash_collected_in_period: cashInPeriod,
    advance_held: studentAdvance(db, instituteId),
  };
}

/**
 * Per-course profitability for a period. Revenue = billed net of invoices
 * whose enrollment is in the course; teacher cost = that period's teacher
 * payroll net split equally across the distinct courses each teacher teaches
 * (via batches). Staff/overhead is reported separately, not allocated.
 */
export function courseProfitability(db: Db, instituteId: string, period: string) {
  requireInstitute(instituteId); assertPeriod(period); ensureFinanceTables(db);
  const courses = hasTable(db, 'courses')
    ? all(db, 'SELECT id, name FROM courses WHERE institute_id=? ORDER BY name', instituteId) : [];
  const teacherCost = new Map<string, number>();
  const payroll = all(db, `SELECT * FROM payroll WHERE institute_id=? AND period=? AND person_type='Teacher'`, instituteId, period);
  for (const p of payroll) {
    const courseIds = all(db, `SELECT DISTINCT course_id FROM batches WHERE institute_id=? AND teacher_id=? AND course_id IS NOT NULL`,
      instituteId, p.person_id).map((r) => String(r.course_id));
    if (!courseIds.length) continue;
    const share = Math.floor(Number(p.net || 0) / courseIds.length);
    courseIds.forEach((cid, i) => teacherCost.set(cid,
      (teacherCost.get(cid) ?? 0) + share + (i === 0 ? Number(p.net || 0) - share * courseIds.length : 0)));
  }
  const rows = courses.map((course) => {
    const inv = one(db, `SELECT COUNT(DISTINCT i.student_id) AS students, COUNT(*) AS invoices,
        COALESCE(SUM(i.amount-i.discount+i.fine),0) AS billed_net
      FROM invoices i JOIN enrollments e ON e.id=i.enrollment_id
      WHERE i.institute_id=? AND i.period=? AND e.course_id=? AND COALESCE(i.status,'')<>'Cancelled'`,
      instituteId, period, course.id)!;
    const collected = scalar(db, `SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a
      JOIN invoices i ON i.id=a.invoice_id JOIN enrollments e ON e.id=i.enrollment_id
      WHERE a.institute_id=? AND i.period=? AND e.course_id=?`, instituteId, period, course.id);
    const billedNet = Number(inv.billed_net);
    const cost = teacherCost.get(String(course.id)) ?? 0;
    return {
      course_id: course.id, course_name: course.name, students: Number(inv.students),
      invoices: Number(inv.invoices), billed_net: billedNet, collected,
      receivable: billedNet - collected, teacher_cost: cost,
      profit: billedNet - cost, cash_profit: collected - cost,
      margin_pct: billedNet > 0 ? Math.round(((billedNet - cost) / billedNet) * 10000) / 100 : 0,
    };
  }).filter((r) => r.invoices > 0 || r.teacher_cost > 0);
  const staffCost = scalar(db, `SELECT COALESCE(SUM(net),0) FROM payroll
    WHERE institute_id=? AND period=? AND person_type='Staff'`, instituteId, period);
  return { period, courses: rows, unallocated_staff_cost: staffCost };
}

export function financeSummary(db: Db, instituteId: string, opts: { period?: string; asOf?: string } = {}) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const period = opts.period ? assertPeriod(opts.period) : today().slice(0, 7);
  const due = dueList(db, instituteId, { asOf: opts.asOf });
  const eff = collectionEfficiency(db, instituteId, period);
  const balances = accountBalances(db, instituteId);
  return {
    period,
    billed_net: eff.billed_net,
    collected_against_period: eff.collected_against_period,
    cash_collected_in_period: eff.cash_collected_in_period,
    collection_efficiency_pct: eff.efficiency_pct,
    total_receivable: due.total_due,
    receivable_aging: due.aging,
    advance_held: studentAdvance(db, instituteId),
    expenses_in_period: scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
      WHERE institute_id=? AND kind='Expense' AND substr(date,1,7)=?${notDeleted(db,'expenses')}`, instituteId, period),
    other_income_in_period: scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
      WHERE institute_id=? AND kind='Other Income' AND substr(date,1,7)=?${notDeleted(db,'expenses')}`, instituteId, period),
    payroll_payable: payableReport(db, instituteId).payroll_payable,
    account_balances: balances,
    total_cash_and_bank: balances.reduce((s, a) => s + a.balance, 0),
  };
}

// ------------------------------------------- daily closing / reconciliation
export function dailyClosing(db: Db, instituteId: string, date: string, opts: {
  counted_cash?: number; notes?: string; force?: boolean;
} = {}) {
  requireInstitute(instituteId); assertDate(date); ensureFinanceTables(db);
  return financeTx(db, () => {
    const existing = one(db, 'SELECT * FROM daily_closings WHERE institute_id=? AND date=?', instituteId, date);
    if (existing && !opts.force) throw new Error(`daily closing already exists for ${date}; pass force to redo`);
    const collections = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payments
      WHERE institute_id=? AND status='Completed' AND date=?${notDeleted(db,'payments')}`, instituteId, date);
    const refunds = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM payments
      WHERE institute_id=? AND status IN ('Refunded','Reversed') AND date=?${notDeleted(db,'payments')}`, instituteId, date);
    const expenses = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
      WHERE institute_id=? AND kind='Expense' AND date=?${notDeleted(db,'expenses')}`, instituteId, date);
    const otherIncome = scalar(db, `SELECT COALESCE(SUM(amount),0) FROM expenses
      WHERE institute_id=? AND kind='Other Income' AND date=?${notDeleted(db,'expenses')}`, instituteId, date);
    const payrollPaid = scalar(db, `SELECT COALESCE(SUM(credit-debit),0) FROM ledger_entries
      WHERE institute_id=? AND ref_type IN ('payroll_payment','salary_advance') AND date=?
      AND (account_head IN (${PAYMENT_METHODS.map(() => '?').join(',')}) OR account_head LIKE '%:%')`,
      instituteId, date, ...PAYMENT_METHODS);
    const cash = accountBalances(db, instituteId, { asOf: date }).find((a) => a.method === 'Cash')!;
    const counted = opts.counted_cash == null ? null : assertPaisa(opts.counted_cash, 'counted_cash', { allowZero: true });
    const data = {
      institute_id: instituteId, date, collections, refunds, expenses,
      payroll_paid: payrollPaid,
      net_movement: collections - refunds + otherIncome - expenses - payrollPaid,
      cash_balance: cash.balance, counted_cash: counted,
      variance: counted == null ? null : counted - cash.balance,
      notes: opts.notes ?? null,
    };
    if (existing) update(db, 'daily_closings', String(existing.id), data);
    else insert(db, 'daily_closings', data);
    return {
      ...data, other_income: otherIncome,
      by_method: PAYMENT_METHODS.map((method) => ({
        method,
        collected: scalar(db, `SELECT COALESCE(SUM(CASE WHEN status='Completed' THEN amount WHEN status IN ('Refunded','Reversed') THEN -amount ELSE 0 END),0)
          FROM payments WHERE institute_id=? AND method=? AND date=?`, instituteId, method, date),
        balance: accountBalances(db, instituteId, { asOf: date }).find((a) => a.method === method)?.balance ?? 0,
      })),
    };
  });
}

/**
 * Cross-checks ledger vs operational tables. Every check must pass if all
 * money moved through this module; rows created by generic CRUD bypassing
 * finance will show up here as discrepancies (by design).
 */
export function reconcile(db: Db, instituteId: string) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const heads = headBalances(db, instituteId);
  const due = dueList(db, instituteId);
  const checks: { name: string; expected: number; actual: number; diff: number; ok: boolean }[] = [];
  const check = (name: string, expected: number, actual: number) =>
    checks.push({ name, expected, actual, diff: actual - expected, ok: actual === expected });
  const totalDr = scalar(db, 'SELECT COALESCE(SUM(debit),0) FROM ledger_entries WHERE institute_id=?', instituteId);
  const totalCr = scalar(db, 'SELECT COALESCE(SUM(credit),0) FROM ledger_entries WHERE institute_id=?', instituteId);
  check('ledger debits = credits', totalCr, totalDr);
  check('receivable ledger = total due', due.total_due, heads.get(HEADS.receivable) ?? 0);
  check('advance ledger = advance held', studentAdvance(db, instituteId), -(heads.get(HEADS.advance) ?? 0));
  check('salary payable ledger = payroll remaining',
    payableReport(db, instituteId).payroll_payable, -(heads.get(HEADS.salaryPayable) ?? 0));
  const paidMismatch = scalar(db, `SELECT COUNT(*) FROM invoices i WHERE i.institute_id=?
    AND COALESCE(i.paid,0) <> COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id),0)`, instituteId);
  check('invoice paid cache = allocations (mismatched invoices)', 0, paidMismatch);
  let cacheMismatch = 0;
  for (const method of accountBalances(db, instituteId)) {
    for (const a of method.accounts) if (a.cached_balance !== a.balance) cacheMismatch++;
  }
  check('account balance cache = opening + ledger (mismatched accounts)', 0, cacheMismatch);
  const overAllocated = scalar(db, `SELECT COUNT(*) FROM payments p WHERE p.institute_id=? AND p.status='Completed'
    AND COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id),0)
      + COALESCE((SELECT SUM(r.amount) FROM payments r WHERE r.reference IN ('REF:'||p.id,'REV:'||p.id)
          AND r.status IN ('Refunded','Reversed')),0) > p.amount`, instituteId);
  check('no payment allocated/refunded beyond its amount (violations)', 0, overAllocated);
  const bs = balanceSheet(db, instituteId);
  check('balance sheet balances', bs.total_liabilities_and_equity, bs.assets.total);
  return { ok: checks.every((c) => c.ok), checks };
}
export const verifyInvariants = reconcile;


// ---------------------------------------------------------------------------
// Competitor-gap waves 1-2 (docs/COMPETITOR_GAP_CM.md §5-6): defaulter
// workflow, installment plans, scholarship schemes. All money stays integer
// paisa and every taka still flows through createInvoice/ledger postings —
// these features annotate or schedule billing, they never create a second
// money path, so billed/collected/receivable/advance invariants are intact.
// ---------------------------------------------------------------------------

// --- 2. Fee defaulter workflow (ageing + promise-to-pay + reminder log) ----
export function defaulterList(db: Db, instituteId: string,
  opts: { asOf?: string; branch_id?: string } = {}) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const asOf = assertDate(opts.asOf || today(), 'asOf');
  const dues = dueList(db, instituteId, { asOf, branch_id: opts.branch_id });
  const students = hasTable(db, 'students')
    ? new Map(all(db, `SELECT * FROM students WHERE institute_id=?${notDeleted(db, 'students')}`,
      instituteId).map((s) => [String(s.id), s])) : new Map<string, Row>();
  const batchNames = hasTable(db, 'batches')
    ? new Map(all(db, `SELECT id,name FROM batches WHERE institute_id=?${notDeleted(db, 'batches')}`,
      instituteId).map((b) => [String(b.id), String(b.name ?? '')])) : new Map<string, string>();
  const batchByStudent = new Map<string, string>();
  if (hasTable(db, 'enrollments')) {
    for (const e of all(db, `SELECT student_id,batch_id FROM enrollments
        WHERE institute_id=? AND COALESCE(status,'Active')='Active'${notDeleted(db, 'enrollments')}`,
      instituteId)) {
      if (e.batch_id && !batchByStudent.has(String(e.student_id))) {
        batchByStudent.set(String(e.student_id), String(e.batch_id));
      }
    }
  }
  const followups = hasTable(db, 'fee_followups')
    ? all(db, `SELECT * FROM fee_followups WHERE institute_id=?${notDeleted(db, 'fee_followups')}
        ORDER BY date DESC, created_at DESC`, instituteId) : [];
  const latestByStudent = new Map<string, Row>();
  for (const f of followups) {
    if (!latestByStudent.has(String(f.student_id))) latestByStudent.set(String(f.student_id), f);
  }
  const stageFor = (aging: Record<string, number>): string =>
    aging['90+'] > 0 ? 'Final Notice' : aging['61-90'] > 0 ? 'Owner Review'
      : aging['31-60'] > 0 ? 'Guardian Call' : aging['1-30'] > 0 ? 'Follow-up' : 'Reminder';
  const studentsOut = dues.students.map((s: Row) => {
    const student = students.get(String(s.student_id));
    const last = latestByStudent.get(String(s.student_id)) ?? null;
    const promiseDate = last?.promise_date ? String(last.promise_date).slice(0, 10) : null;
    return { ...s,
      guardian_phone: student?.guardian_phone ?? student?.phone ?? null,
      batch_id: batchByStudent.get(String(s.student_id)) ?? null,
      batch_name: batchNames.get(batchByStudent.get(String(s.student_id)) ?? '') ?? null,
      stage: stageFor(s.aging),
      last_followup: last,
      promise_date: promiseDate,
      promised_amount: last ? Number(last.promised_amount ?? 0) : 0,
      promise_due_today: promiseDate === asOf,
      promise_overdue: !!promiseDate && promiseDate < asOf,
    };
  });
  return { asOf, total_due: dues.total_due, invoice_count: dues.invoice_count,
    aging: dues.aging, items: dues.items, students: studentsOut,
    promisesDueToday: studentsOut.filter((s: Row) => s.promise_due_today),
    promisesOverdue: studentsOut.filter((s: Row) => s.promise_overdue),
    // Workflow annotations only: totals reconcile exactly with dueList.
    reconcilesWithDueList: dues.total_due ===
      studentsOut.reduce((sum: number, s: Row) => sum + Number(s.due ?? 0), 0) };
}
export function logFeeFollowup(db: Db, instituteId: string, input: {
  student_id: string; invoice_id?: string | null; date?: string; channel?: string;
  promise_date?: string | null; promised_amount?: number; outcome?: string;
  staff_name?: string; notes?: string;
}): Row {
  requireInstitute(instituteId); ensureFinanceTables(db);
  if (!hasTable(db, 'fee_followups')) throw new Error('fee_followups table is not available');
  const student = getRow(db, 'students', input.student_id);
  if (hasTable(db, 'students') && (!student || String(student.institute_id) !== instituteId)) {
    throw new Error(`student not found: ${input.student_id}`);
  }
  if (input.invoice_id && hasTable(db, 'invoices')) {
    const inv = getRow(db, 'invoices', input.invoice_id);
    if (!inv || inv.deleted_at || String(inv.institute_id) !== instituteId
        || String(inv.student_id) !== String(input.student_id)) {
      throw new Error('invoice does not belong to this student');
    }
  }
  const channels = ['Call', 'Visit', 'Message Copied', 'Guardian Meeting', 'Other'];
  const outcomes = ['Promised', 'Paid', 'No Answer', 'Refused', 'Wrong Number', 'Will Visit', 'Other'];
  const channel = input.channel ?? 'Call';
  const outcome = input.outcome ?? 'Promised';
  if (!channels.includes(channel)) throw new Error(`channel must be one of ${channels.join(', ')}`);
  if (!outcomes.includes(outcome)) throw new Error(`outcome must be one of ${outcomes.join(', ')}`);
  return insert(db, 'fee_followups', { institute_id: instituteId,
    student_id: input.student_id, invoice_id: input.invoice_id ?? null,
    date: assertDate(input.date || today(), 'date'), channel,
    promise_date: input.promise_date ? assertDate(input.promise_date, 'promise_date') : null,
    promised_amount: paisa0(input.promised_amount, 'promised_amount'),
    outcome, staff_name: input.staff_name ?? null, notes: input.notes ?? null });
}

// --- 10. Installment plans --------------------------------------------------
/** Split integer paisa; the last installment absorbs the remainder. */
export function splitInstallments(total: number, count: number): number[] {
  assertPaisa(total, 'total_amount');
  if (!Number.isInteger(count) || count < 1 || count > 60) {
    throw new Error('installment count must be between 1 and 60');
  }
  if (total < count) {
    throw new Error('total_amount must be at least 1 paisa per installment');
  }
  const base = Math.floor(total / count);
  const parts = Array.from({ length: count }, () => base);
  parts[count - 1] = total - base * (count - 1);
  return parts;
}
export function addMonthsClamped(date: string, months: number): string {
  assertDate(date);
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function createInstallmentPlan(db: Db, instituteId: string, input: {
  student_id: string; enrollment_id?: string | null; category?: string;
  total_amount: number; installment_count: number; interval_months?: number;
  first_due_date: string; branch_id?: string | null; date?: string; notes?: string;
}) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  if (!hasTable(db, 'installment_plans')) throw new Error('installment_plans table is not available');
  const total = assertPaisa(input.total_amount, 'total_amount');
  const count = Math.trunc(Number(input.installment_count));
  const interval = Math.max(Math.trunc(Number(input.interval_months ?? 1)), 1);
  const firstDue = assertDate(input.first_due_date, 'first_due_date');
  const parts = splitInstallments(total, count);
  return financeTx(db, () => {
    const plan = insert(db, 'installment_plans', { institute_id: instituteId,
      student_id: input.student_id, enrollment_id: input.enrollment_id ?? null,
      category: input.category || 'Course Fee', total_amount: total,
      installment_count: count, interval_months: interval, first_due_date: firstDue,
      branch_id: input.branch_id ?? null, status: 'Active', notes: input.notes ?? null });
    const invoices: Row[] = [];
    parts.forEach((amount, i) => {
      if (amount <= 0) return;
      const dueDate = addMonthsClamped(firstDue, i * interval);
      const inv = createInvoice(db, { institute_id: instituteId,
        student_id: input.student_id, enrollment_id: input.enrollment_id ?? null,
        category: input.category || 'Course Fee', period: dueDate.slice(0, 7),
        amount, due_date: dueDate, branch_id: input.branch_id ?? null,
        date: input.date || today(),
        notes: `Installment ${i + 1} of ${count}` });
      if (columns(db, 'invoices').has('installment_plan_id')) {
        update(db, 'invoices', String(inv.id),
          { installment_plan_id: plan.id, installment_no: i + 1 });
      }
      invoices.push({ ...getRow(db, 'invoices', String(inv.id)), installment_no: i + 1, due: inv.due });
    });
    return { plan: getRow(db, 'installment_plans', String(plan.id)) ?? plan,
      invoices, total_amount: total, installment_count: count };
  });
}
export function installmentPlanProgress(db: Db, instituteId: string, planId: string) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const plan = getRow(db, 'installment_plans', planId);
  if (!plan || String(plan.institute_id) !== instituteId) throw new Error(`installment plan not found: ${planId}`);
  const invoices = columns(db, 'invoices').has('installment_plan_id')
    ? all(db, `SELECT * FROM invoices WHERE institute_id=? AND installment_plan_id=?
        ${notDeleted(db, 'invoices')} ORDER BY installment_no`, instituteId, planId)
    : [];
  const billed = invoices.filter((i) => i.status !== 'Cancelled')
    .reduce((s, i) => s + invoiceNet(i), 0);
  const paid = invoices.reduce((s, i) => s + Number(i.paid ?? 0), 0);
  return { plan, invoices, billed, paid, due: Math.max(billed - paid, 0),
    paidInstallments: invoices.filter((i) => i.status === 'Paid').length,
    totalInstallments: invoices.length };
}
/** Cancel only unpaid installments; collected money is never touched. */
export function cancelInstallmentPlan(db: Db, instituteId: string, planId: string,
  opts: { date?: string; reason?: string } = {}) {
  requireInstitute(instituteId);
  const progress = installmentPlanProgress(db, instituteId, planId);
  return financeTx(db, () => {
    const cancelled: string[] = [], kept: string[] = [];
    for (const inv of progress.invoices) {
      if (inv.status === 'Cancelled') continue;
      if (Number(inv.paid ?? 0) > 0) { kept.push(String(inv.id)); continue; }
      cancelInvoice(db, String(inv.id), { date: opts.date, reason: opts.reason ?? 'Installment plan cancelled' });
      cancelled.push(String(inv.id));
    }
    update(db, 'installment_plans', planId, { status: 'Cancelled' });
    return { planId, cancelled, keptPaid: kept,
      note: 'Paid installments stay billed and collected; only unpaid ones were cancelled' };
  });
}

// --- 11. Scholarship schemes ------------------------------------------------
/**
 * Discount (paisa) an active scholarship award gives on one invoice amount.
 * Date-gated: an expired award stops discounting new invoices only; invoices
 * already billed keep their discount (history is never rewritten).
 */
export function scholarshipDiscountFor(db: Db, instituteId: string,
  studentId: string, amount: number, date: string): number {
  if (!hasTable(db, 'scholarship_awards') || !hasTable(db, 'scholarships')) return 0;
  const awards = all(db, `SELECT a.*, s.value_type, s.value_pct, s.value_amount AS scheme_amount,
      s.status AS scheme_status
    FROM scholarship_awards a JOIN scholarships s ON s.id=a.scholarship_id
    WHERE a.institute_id=? AND a.student_id=? AND COALESCE(a.status,'Active')='Active'
      ${notDeleted(db, 'scholarship_awards', 'a')}`, instituteId, studentId)
    .filter((a) => String(a.scheme_status ?? 'Active') === 'Active'
      && (!a.start_date || String(a.start_date).slice(0, 10) <= date)
      && (!a.end_date || String(a.end_date).slice(0, 10) >= date));
  let best = 0;
  for (const a of awards) {
    const value = a.value_type === 'Fixed Amount'
      ? Math.min(Number(a.scheme_amount ?? a.value_amount ?? 0), amount)
      : Math.round((amount * Math.min(Math.max(Number(a.value_pct ?? 0), 0), 100)) / 100);
    best = Math.max(best, value);
  }
  return Math.min(best, amount);
}
export function awardScholarship(db: Db, instituteId: string, input: {
  student_id: string; scholarship_id: string; enrollment_id?: string | null;
  approved_by?: string; reference_fee?: number; start_date?: string;
  end_date?: string; notes?: string;
}): Row {
  requireInstitute(instituteId); ensureFinanceTables(db);
  if (!hasTable(db, 'scholarships') || !hasTable(db, 'scholarship_awards')) {
    throw new Error('scholarship tables are not available');
  }
  const scheme = getRow(db, 'scholarships', input.scholarship_id);
  if (!scheme || scheme.deleted_at || String(scheme.institute_id) !== instituteId) {
    throw new Error(`scholarship scheme not found: ${input.scholarship_id}`);
  }
  if (String(scheme.status ?? 'Active') !== 'Active') throw new Error('scholarship scheme is not active');
  const student = getRow(db, 'students', input.student_id);
  if (hasTable(db, 'students') && (!student || student.deleted_at || String(student.institute_id) !== instituteId)) {
    throw new Error(`student not found: ${input.student_id}`);
  }
  if (input.enrollment_id && hasTable(db, 'enrollments')) {
    const enr = getRow(db, 'enrollments', input.enrollment_id);
    if (!enr || enr.deleted_at || String(enr.institute_id) !== instituteId
        || String(enr.student_id) !== String(input.student_id)) {
      throw new Error('enrollment does not belong to this student');
    }
  }
  const startDate = input.start_date ? assertDate(input.start_date, 'start_date') : null;
  const endDate = input.end_date ? assertDate(input.end_date, 'end_date') : null;
  if (startDate && endDate && startDate > endDate) {
    throw new Error('start_date cannot be after end_date');
  }
  const active = all(db, `SELECT * FROM scholarship_awards
    WHERE institute_id=? AND scholarship_id=? AND COALESCE(status,'Active')='Active'
      ${notDeleted(db, 'scholarship_awards')}`, instituteId, input.scholarship_id);
  if (active.some((a) => String(a.student_id) === String(input.student_id))) {
    throw new Error('student already holds an active award from this scheme');
  }
  const maxRecipients = Number(scheme.max_recipients ?? 0);
  if (maxRecipients > 0 && active.length >= maxRecipients) {
    throw new Error(`scholarship cap reached (${maxRecipients} recipients)`);
  }
  const referenceFee = paisa0(input.reference_fee, 'reference_fee');
  const valueAmount = scheme.value_type === 'Fixed Amount'
    ? Number(scheme.value_amount ?? 0)
    : Math.round((referenceFee * Math.min(Math.max(Number(scheme.value_pct ?? 0), 0), 100)) / 100);
  const budgetCap = Number(scheme.budget_cap ?? 0);
  if (budgetCap > 0) {
    if (scheme.value_type !== 'Fixed Amount' && referenceFee <= 0) {
      throw new Error('reference_fee is required to check a percent scholarship against its budget cap');
    }
    const committed = active.reduce((s, a) => s + Number(a.value_amount ?? 0), 0);
    if (committed + valueAmount > budgetCap) {
      throw new Error('scholarship budget cap would be exceeded');
    }
  }
  return insert(db, 'scholarship_awards', { institute_id: instituteId,
    student_id: input.student_id, scholarship_id: input.scholarship_id,
    enrollment_id: input.enrollment_id ?? null, approved_by: input.approved_by ?? null,
    reference_fee: referenceFee, value_amount: valueAmount,
    start_date: input.start_date ? assertDate(input.start_date, 'start_date')
      : scheme.valid_from ?? today(),
    end_date: input.end_date ? assertDate(input.end_date, 'end_date') : scheme.valid_to ?? null,
    status: 'Active', notes: input.notes ?? null });
}
export function scholarshipRenewals(db: Db, instituteId: string,
  opts: { asOf?: string; withinDays?: number } = {}) {
  requireInstitute(instituteId); ensureFinanceTables(db);
  const asOf = assertDate(opts.asOf || today(), 'asOf');
  const within = Math.max(Number(opts.withinDays ?? 30), 0);
  const horizon = new Date(Date.parse(asOf) + within * 86400000).toISOString().slice(0, 10);
  const awards = hasTable(db, 'scholarship_awards')
    ? all(db, `SELECT a.*, s.name AS scheme_name, st.name AS student_name
        FROM scholarship_awards a
        LEFT JOIN scholarships s ON s.id=a.scholarship_id
        LEFT JOIN students st ON st.id=a.student_id
        WHERE a.institute_id=? AND COALESCE(a.status,'Active')='Active'
          ${notDeleted(db, 'scholarship_awards', 'a')} ORDER BY a.end_date`, instituteId)
    : [];
  return { asOf, withinDays: within,
    expiring: awards.filter((a) => a.end_date
      && String(a.end_date).slice(0, 10) >= asOf && String(a.end_date).slice(0, 10) <= horizon),
    alreadyExpired: awards.filter((a) => a.end_date && String(a.end_date).slice(0, 10) < asOf) };
}
export function expireScholarshipAwards(db: Db, instituteId: string,
  opts: { asOf?: string } = {}) {
  requireInstitute(instituteId);
  const asOf = assertDate(opts.asOf || today(), 'asOf');
  if (!hasTable(db, 'scholarship_awards')) return { asOf, expired: 0 };
  const rows = all(db, `SELECT id FROM scholarship_awards
    WHERE institute_id=? AND COALESCE(status,'Active')='Active'
      AND end_date IS NOT NULL AND end_date<?${notDeleted(db, 'scholarship_awards')}`,
    instituteId, asOf);
  for (const r of rows) update(db, 'scholarship_awards', String(r.id), { status: 'Expired' });
  return { asOf, expired: rows.length };
}

// --- Service fees (transport / hostel / model test) via normal invoices ----
export function chargeStudentFee(db: Db, instituteId: string, input: {
  student_id: string; enrollment_id?: string | null; category: string;
  amount: number; period?: string | null; due_date?: string | null;
  branch_id?: string | null; date?: string; notes?: string;
}) {
  requireInstitute(instituteId);
  if (!String(input.category ?? '').trim()) throw new Error('category is required');
  return createInvoice(db, { institute_id: instituteId, student_id: input.student_id,
    enrollment_id: input.enrollment_id ?? null, category: input.category,
    period: input.period ?? (input.due_date ? input.due_date.slice(0, 7) : today().slice(0, 7)),
    amount: assertPaisa(input.amount, 'amount'), due_date: input.due_date ?? null,
    branch_id: input.branch_id ?? null, date: input.date || today(),
    notes: input.notes ?? undefined });
}

// ------------------------------------------------------------- bound facade
/** Bound API for service.ts dispatch: const finance = createFinance(db). */
export function createFinance(db: Db) {
  ensureFinanceTables(db);
  return {
    ensureAccounts: (instituteId: string, branchId?: string | null) => ensureAccounts(db, instituteId, branchId),
    createInvoice: (input: CreateInvoiceInput) => createInvoice(db, input),
    generateMonthlyInvoices: (instituteId: string, period: string, opts?: { date?: string; branch_id?: string }) =>
      generateMonthlyInvoices(db, instituteId, period, opts),
    collectPayment: (input: CollectPaymentInput) => collectPayment(db, input),
    refundPayment: (paymentId: string, opts?: Parameters<typeof refundOrReverse>[3]) => refundPayment(db, paymentId, opts),
    reversePayment: (paymentId: string, opts?: Parameters<typeof refundOrReverse>[3]) => reversePayment(db, paymentId, opts),
    applyAdjustment: (invoiceId: string, input: AdjustmentInput) => applyAdjustment(db, invoiceId, input),
    applyWaiver: (invoiceId: string, amount: number, opts?: Omit<AdjustmentInput, 'kind' | 'amount'>) => applyWaiver(db, invoiceId, amount, opts),
    applyDiscount: (invoiceId: string, amount: number, opts?: Omit<AdjustmentInput, 'kind' | 'amount'>) => applyDiscount(db, invoiceId, amount, opts),
    applyFine: (invoiceId: string, amount: number, opts?: Omit<AdjustmentInput, 'kind' | 'amount'>) => applyFine(db, invoiceId, amount, opts),
    cancelInvoice: (invoiceId: string, opts?: { date?: string; reason?: string }) => cancelInvoice(db, invoiceId, opts),
    applyAdvanceToInvoice: (instituteId: string, invoiceId: string, date?: string) => applyAdvanceToInvoice(db, instituteId, invoiceId, date),
    openInvoices: (instituteId: string, studentId: string) => openInvoices(db, instituteId, studentId),
    dueList: (instituteId: string, opts?: { asOf?: string; branch_id?: string; student_id?: string }) => dueList(db, instituteId, opts),
    receivableReport: (instituteId: string, opts?: { asOf?: string; branch_id?: string; student_id?: string }) => dueList(db, instituteId, opts),
    studentAdvance: (instituteId: string, studentId?: string) => studentAdvance(db, instituteId, studentId),
    accountBalances: (instituteId: string, opts?: { asOf?: string }) => accountBalances(db, instituteId, opts),
    transferBetweenAccounts: (instituteId: string, input: Parameters<typeof transferBetweenAccounts>[2]) => transferBetweenAccounts(db, instituteId, input),
    reconcileAdjustment: (instituteId: string, input: Parameters<typeof reconcileAdjustment>[2]) => reconcileAdjustment(db, instituteId, input),
    recordExpense: (input: ExpenseInput) => recordExpense(db, input),
    recordIncome: (input: ExpenseInput) => recordIncome(db, input),
    reverseExpense: (expenseId: string, opts?: { date?: string; reason?: string }) => reverseExpense(db, expenseId, opts),
    generatePayroll: (instituteId: string, period: string, opts?: GeneratePayrollOpts) => generatePayroll(db, instituteId, period, opts),
    payPayroll: (payrollId: string, input?: Parameters<typeof payPayroll>[2]) => payPayroll(db, payrollId, input),
    paySalaryAdvance: (instituteId: string, input: Parameters<typeof paySalaryAdvance>[2]) => paySalaryAdvance(db, instituteId, input),
    payrollList: (instituteId: string, period?: string) => payrollList(db, instituteId, period),
    profitAndLoss: (instituteId: string, from: string, to: string) => profitAndLoss(db, instituteId, from, to),
    trialBalance: (instituteId: string, asOf?: string) => trialBalance(db, instituteId, asOf),
    balanceSheet: (instituteId: string, asOf?: string) => balanceSheet(db, instituteId, asOf),
    cashflow: (instituteId: string, from: string, to: string) => cashflow(db, instituteId, from, to),
    payableReport: (instituteId: string) => payableReport(db, instituteId),
    collectionEfficiency: (instituteId: string, period: string) => collectionEfficiency(db, instituteId, period),
    courseProfitability: (instituteId: string, period: string) => courseProfitability(db, instituteId, period),
    financeSummary: (instituteId: string, opts?: { period?: string; asOf?: string }) => financeSummary(db, instituteId, opts),
    dailyClosing: (instituteId: string, date: string, opts?: Parameters<typeof dailyClosing>[3]) => dailyClosing(db, instituteId, date, opts),
    reconcile: (instituteId: string) => reconcile(db, instituteId),
    defaulterList: (instituteId: string, opts?: { asOf?: string; branch_id?: string }) => defaulterList(db, instituteId, opts),
    logFeeFollowup: (instituteId: string, input: Parameters<typeof logFeeFollowup>[2]) => logFeeFollowup(db, instituteId, input),
    createInstallmentPlan: (instituteId: string, input: Parameters<typeof createInstallmentPlan>[2]) => createInstallmentPlan(db, instituteId, input),
    installmentPlanProgress: (instituteId: string, input: { planId?: string; plan_id?: string; id?: string }) =>
      installmentPlanProgress(db, instituteId, String(input.planId ?? input.plan_id ?? input.id ?? '')),
    cancelInstallmentPlan: (instituteId: string, input: { planId?: string; plan_id?: string; id?: string; date?: string; reason?: string }) =>
      cancelInstallmentPlan(db, instituteId, String(input.planId ?? input.plan_id ?? input.id ?? ''), input),
    awardScholarship: (instituteId: string, input: Parameters<typeof awardScholarship>[2]) => awardScholarship(db, instituteId, input),
    scholarshipRenewals: (instituteId: string, opts?: { asOf?: string; withinDays?: number }) => scholarshipRenewals(db, instituteId, opts),
    expireScholarshipAwards: (instituteId: string, opts?: { asOf?: string }) => expireScholarshipAwards(db, instituteId, opts),
    chargeStudentFee: (instituteId: string, input: Parameters<typeof chargeStudentFee>[2]) => chargeStudentFee(db, instituteId, input),
    postLedger: (instituteId: string, date: string, refType: string, refId: string, lines: LedgerLine[]) =>
      postLedger(db, instituteId, date, refType, refId, lines),
  };
}
export type Finance = ReturnType<typeof createFinance>;
export default createFinance;
