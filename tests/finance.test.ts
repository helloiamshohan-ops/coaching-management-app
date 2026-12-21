// Finance domain tests: in-memory node:sqlite with minimal entity tables.
// All money is integer paisa (100000 = ৳1,000).
import { describe, it, expect, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import {
  createFinance, computePayrollBase, allocateAmount, agingBucket,
  PAYMENT_METHODS, type Db,
} from '../src/main/finance';
import { ensureSchema } from '../src/main/db';

const INST = 'inst1';
let db: Db;
let fin: ReturnType<typeof createFinance>;

function makeDb(): Db {
  const d = new DatabaseSync(':memory:') as unknown as Db;
  d.exec(`
    CREATE TABLE students(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, phone TEXT, roll TEXT, branch_id TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE courses(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, monthly_fee INTEGER, branch_id TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE batches(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, course_id TEXT, teacher_id TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE enrollments(id TEXT PRIMARY KEY, institute_id TEXT, student_id TEXT, course_id TEXT, batch_id TEXT, discount_pct REAL, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE teachers(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, salary_model TEXT, salary_amount INTEGER, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE staff(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, salary_amount INTEGER, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE attendance(id TEXT PRIMARY KEY, institute_id TEXT, person_type TEXT, person_id TEXT, batch_id TEXT, date TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE fee_structures(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, category TEXT, course_id TEXT, batch_id TEXT, branch_id TEXT, amount INTEGER, recurring INTEGER, due_day INTEGER, created_at TEXT, updated_at TEXT);
    CREATE TABLE invoices(id TEXT PRIMARY KEY, institute_id TEXT, invoice_no TEXT, student_id TEXT, enrollment_id TEXT, category TEXT, period TEXT, amount INTEGER, discount INTEGER, fine INTEGER, paid INTEGER, due_date TEXT, branch_id TEXT, status TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE payments(id TEXT PRIMARY KEY, institute_id TEXT, receipt_no TEXT, student_id TEXT, invoice_id TEXT, amount INTEGER, method TEXT, account_id TEXT, date TEXT, reference TEXT, status TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE accounts(id TEXT PRIMARY KEY, institute_id TEXT, name TEXT, kind TEXT, branch_id TEXT, opening_balance INTEGER, balance INTEGER, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE expenses(id TEXT PRIMARY KEY, institute_id TEXT, title TEXT, kind TEXT, category TEXT, amount INTEGER, method TEXT, account_id TEXT, branch_id TEXT, date TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE payroll(id TEXT PRIMARY KEY, institute_id TEXT, person_type TEXT, person_id TEXT, period TEXT, base INTEGER, classes REAL, bonus INTEGER, deduction INTEGER, advance INTEGER, net INTEGER, paid INTEGER, method TEXT, status TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE ledger_entries(id TEXT PRIMARY KEY, institute_id TEXT, date TEXT, account_head TEXT, debit INTEGER, credit INTEGER, ref_type TEXT, ref_id TEXT);
  `);
  const ins = (sql: string, ...a: any[]) => d.prepare(sql).run(...a);
  ins(`INSERT INTO students VALUES('s1',?,'Ayesha','0171','01',NULL,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO students VALUES('s2',?,'Rahim','0172','02',NULL,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO courses VALUES('c1',?,'HSC Physics',150000,NULL,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO teachers VALUES('t1',?,'Karim Sir','Per Class',50000,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO batches VALUES('b1',?,'HSC-A','c1','t1','Active',NULL,NULL)`, INST);
  ins(`INSERT INTO enrollments VALUES('e1',?,'s1','c1','b1',10,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO enrollments VALUES('e2',?,'s2','c1','b1',0,'Active',NULL,NULL)`, INST);
  ins(`INSERT INTO fee_structures VALUES('fs1',?,'Monthly Tuition','Monthly Tuition','c1',NULL,NULL,200000,1,10,NULL,NULL)`, INST);
  return d;
}
const row = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as any;
const rows = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as any[];

beforeEach(() => { db = makeDb(); fin = createFinance(db); fin.ensureAccounts(INST); });

describe('monthly invoice generation', () => {
  it('bills recurring fee structure with enrollment discount, idempotently', () => {
    const r = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    expect(r.created_count).toBe(2);
    expect(r.billed_net).toBe(180000 + 200000); // s1 gets 10% discount
    const inv = row(`SELECT * FROM invoices WHERE student_id='s1'`);
    expect(inv.due_date).toBe('2026-01-10');
    expect(inv.status).toBe('Unpaid');
    const again = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-02' });
    expect(again.created_count).toBe(0);
    expect(again.skipped_existing).toBe(2);
    expect(row('SELECT COUNT(*) n FROM invoices').n).toBe(2);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('skips soft-deleted enrollments (deleted_at)', () => {
    db.exec(`ALTER TABLE enrollments ADD COLUMN deleted_at TEXT;
             UPDATE enrollments SET deleted_at='2026-01-01' WHERE id='e2'`);
    const r = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    expect(r.created_count).toBe(1);
    expect(r.created[0].student_id).toBe('s1');
  });

  it('falls back to course monthly_fee when no fee structure matches', () => {
    db.exec(`DELETE FROM fee_structures`);
    const r = fin.generateMonthlyInvoices(INST, '2026-02', { date: '2026-02-01' });
    expect(r.billed_net).toBe(135000 + 150000);
  });
});

describe('payment allocation, partial and advance', () => {
  it('allocates oldest-first, remainder becomes advance; four numbers stay distinct', () => {
    const jan = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, period: '2026-01', due_date: '2026-01-10', date: '2026-01-01' });
    const feb = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, period: '2026-02', due_date: '2026-02-10', date: '2026-02-01' });
    const pay = fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 250000, method: 'bKash', date: '2026-02-05' });
    expect(pay.allocations).toEqual([
      { invoice_id: jan.id, amount: 100000 },
      { invoice_id: feb.id, amount: 100000 },
    ]);
    expect(pay.advance).toBe(50000);
    expect(fin.studentAdvance(INST, 's1')).toBe(50000);
    expect(fin.dueList(INST).total_due).toBe(0);
    const summary = fin.financeSummary(INST, { period: '2026-02' });
    expect(summary.billed_net).toBe(100000);          // billed
    expect(summary.cash_collected_in_period).toBe(250000); // collected cash
    expect(summary.total_receivable).toBe(0);          // receivable
    expect(summary.advance_held).toBe(50000);          // advance
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('partial payment leaves Partial status and exact due', () => {
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-01-01', due_date: '2026-01-10' });
    const pay = fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 40000, date: '2026-01-05' });
    expect(pay.advance).toBe(0);
    const after = row('SELECT * FROM invoices WHERE id=?', inv.id);
    expect(after.status).toBe('Partial');
    expect(after.paid).toBe(40000);
    expect(fin.dueList(INST).total_due).toBe(60000);
  });

  it('held advance auto-applies to the next invoice, oldest payment first', () => {
    fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 80000, date: '2026-01-01' }); // pure advance
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-02-01' });
    expect(inv.advance_applied).toBe(80000);
    expect(inv.due).toBe(20000);
    expect(inv.status).toBe('Partial');
    expect(fin.studentAdvance(INST, 's1')).toBe(0);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('target-only allocation leaves excess as advance instead of spreading', () => {
    const a = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 50000, date: '2026-01-01', due_date: '2026-01-10' });
    fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 50000, date: '2026-01-01', due_date: '2026-01-20' });
    const pay = fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 80000, invoice_id: a.id, allocation: 'target-only', date: '2026-01-05' });
    expect(pay.allocated).toBe(50000);
    expect(pay.advance).toBe(30000);
    expect(fin.dueList(INST).total_due).toBe(50000);
  });
});

describe('waiver / discount / fine', () => {
  it('waiver beyond paid moves excess back to advance; fine reopens due', () => {
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-01-01', due_date: '2026-01-10' });
    fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-01-05' });
    const waived = fin.applyWaiver(inv.id, 30000, { date: '2026-01-06', reason: 'merit' });
    expect(waived.excess_to_advance).toBe(30000);
    expect(waived.due).toBe(0);
    expect(fin.studentAdvance(INST, 's1')).toBe(30000);
    const fined = fin.applyFine(inv.id, 5000, { date: '2026-01-07' });
    expect(fined.due).toBe(5000);
    expect(() => fin.applyDiscount(inv.id, 999999)).toThrow(/exceeds/);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('full waiver marks invoice Waived with zero due', () => {
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 50000, date: '2026-01-01' });
    const out = fin.applyWaiver(inv.id, 50000, { date: '2026-01-02' });
    expect(out.status).toBe('Waived');
    expect(fin.dueList(INST).total_due).toBe(0);
  });
});

describe('refund / reversal immutability', () => {
  it('partial refund deallocates and reopens due; original row untouched; cap enforced', () => {
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-01-01', due_date: '2026-01-10' });
    const pay = fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 100000, method: 'Cash', date: '2026-01-05' });
    const refund = fin.refundPayment(pay.payment.id, { amount: 40000, date: '2026-01-06', reason: 'withdrew' });
    expect(refund.deallocated).toBe(40000);
    expect(row('SELECT * FROM payments WHERE id=?', pay.payment.id).status).toBe('Completed');
    expect(row('SELECT paid FROM invoices WHERE id=?', inv.id).paid).toBe(60000);
    expect(fin.dueList(INST).total_due).toBe(40000);
    expect(() => fin.refundPayment(pay.payment.id, { amount: 70000 })).toThrow(/exceeds/);
    fin.reversePayment(pay.payment.id, { amount: 60000, date: '2026-01-07' });
    expect(fin.dueList(INST).total_due).toBe(100000);
    expect(fin.studentAdvance(INST, 's1')).toBe(0);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('refunding an advance payment reduces advance, not receivable', () => {
    const pay = fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 50000, date: '2026-01-01' });
    const refund = fin.refundPayment(pay.payment.id, { date: '2026-01-02' });
    expect(refund.from_advance).toBe(50000);
    expect(fin.studentAdvance(INST, 's1')).toBe(0);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('cancel requires no collected money and reverses the ledger', () => {
    const inv = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 70000, discount: 10000, date: '2026-01-01' });
    fin.cancelInvoice(inv.id, { date: '2026-01-02' });
    expect(fin.dueList(INST).total_due).toBe(0);
    const inv2 = fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 70000, date: '2026-01-01' });
    fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 10000, date: '2026-01-03' });
    expect(() => fin.cancelInvoice(inv2.id)).toThrow(/refund/);
    expect(fin.reconcile(INST).ok).toBe(true);
  });
});

describe('due aging', () => {
  it('buckets by days overdue and totals per student', () => {
    fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 10000, date: '2025-09-01', due_date: '2025-09-10' });
    fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 20000, date: '2026-01-01', due_date: '2026-01-20' });
    fin.createInvoice({ institute_id: INST, student_id: 's2', amount: 30000, date: '2026-02-01', due_date: '2026-02-10' });
    const due = fin.dueList(INST, { asOf: '2026-02-01' });
    expect(due.total_due).toBe(60000);
    expect(due.aging['90+']).toBe(10000);
    expect(due.aging['1-30']).toBe(20000);
    expect(due.aging.Current).toBe(30000);
    expect(due.students[0].student_id).toBe('s1');
    expect(agingBucket('2026-01-01', '2026-01-31')).toBe('1-30');
    expect(agingBucket('2026-01-01', '2026-03-15')).toBe('61-90');
  });
});

describe('accounts, expenses, income, transfer', () => {
  it('balances follow contract method order and track movements', () => {
    const accounts = fin.ensureAccounts(INST);
    const bkash = accounts.find((a) => a.kind === 'bKash');
    const cash = accounts.find((a) => a.kind === 'Cash');
    fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100000, date: '2026-01-01' });
    fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 100000, method: 'bKash', account_id: bkash.id, date: '2026-01-05' });
    fin.recordExpense({ institute_id: INST, title: 'Office rent', category: 'Office Rent', amount: 30000, method: 'Cash', account_id: cash.id, date: '2026-01-06' });
    fin.recordIncome({ institute_id: INST, title: 'Book sale', amount: 5000, method: 'Cash', account_id: cash.id, date: '2026-01-06' });
    fin.transferBetweenAccounts(INST, { from_account_id: bkash.id, to_account_id: cash.id, amount: 40000, date: '2026-01-07' });
    const balances = fin.accountBalances(INST);
    expect(balances.map((b) => b.method)).toEqual([...PAYMENT_METHODS]);
    expect(balances.find((b) => b.method === 'bKash')!.balance).toBe(60000);
    expect(balances.find((b) => b.method === 'Cash')!.balance).toBe(15000);
    expect(() => fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 100, method: 'Cash', account_id: bkash.id }))
      .toThrow(/does not match/);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('expense reversal is an offsetting row; P&L nets to zero for it', () => {
    const exp = fin.recordExpense({ institute_id: INST, title: 'Printing', category: 'Printing', amount: 12000, date: '2026-01-05' });
    fin.reverseExpense(exp.id, { date: '2026-01-06' });
    expect(rows('SELECT * FROM expenses').length).toBe(2);
    expect(fin.profitAndLoss(INST, '2026-01-01', '2026-01-31').total_expenses).toBe(0);
    expect(() => fin.reverseExpense(exp.id)).toThrow(/already/);
    expect(fin.reconcile(INST).ok).toBe(true);
  });
});

describe('payroll models', () => {
  it('pure computation for every model', () => {
    expect(computePayrollBase('Fixed Monthly', 3000000).base).toBe(3000000);
    expect(computePayrollBase('Per Class', 50000, 12).base).toBe(600000);
    expect(computePayrollBase('Per Hour', 80000, 7.5).base).toBe(600000);
    expect(computePayrollBase('Per Student', 20000, 35).base).toBe(700000);
    expect(computePayrollBase('Course Based', 1000000, 2).base).toBe(2000000);
    expect(computePayrollBase('Commission', 10, 0, 5000000).base).toBe(500000); // 10%
    expect(computePayrollBase('Commission', 250000, 0, 5000000).base).toBe(250000); // fixed paisa
  });

  it('generates teacher+staff payroll, partial pay, advance recovery, idempotent', () => {
    db.prepare(`INSERT INTO staff VALUES('st1',?,'Receptionist',1500000,'Active',NULL,NULL)`).run(INST);
    for (let i = 1; i <= 10; i++) {
      db.prepare(`INSERT INTO attendance VALUES(?,?, 'Teacher','t1','b1',?,'Present',NULL,NULL)`)
        .run(`att${i}`, INST, `2026-01-${String(i).padStart(2, '0')}`);
    }
    fin.paySalaryAdvance(INST, { person_type: 'Teacher', person_id: 't1', amount: 100000, date: '2026-01-15' });
    const gen = fin.generatePayroll(INST, '2026-01', {
      bonus: { t1: 50000 }, deduction: { t1: 20000 }, advance: { t1: 100000 },
    });
    expect(gen.created_count).toBe(2);
    const teacher = gen.created.find((r) => r.person_id === 't1')!;
    expect(teacher.base).toBe(500000); // 10 classes x 50000
    expect(teacher.net).toBe(500000 + 50000 - 20000 - 100000);
    expect(fin.generatePayroll(INST, '2026-01').created_count).toBe(0); // idempotent
    const partial = fin.payPayroll(teacher.id, { amount: 200000, method: 'Bank', date: '2026-02-01' });
    expect(partial.status).toBe('Partial');
    expect(partial.remaining).toBe(230000);
    expect(() => fin.payPayroll(teacher.id, { amount: 999999 })).toThrow(/exceeds/);
    const done = fin.payPayroll(teacher.id, { date: '2026-02-02' });
    expect(done.status).toBe('Paid');
    expect(fin.payableReport(INST).payroll_payable).toBe(1500000); // staff still unpaid
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('per-student and commission units derive from enrollments/collections', () => {
    db.prepare(`UPDATE teachers SET salary_model='Per Student', salary_amount=20000 WHERE id='t1'`).run();
    const gen = fin.generatePayroll(INST, '2026-01', { includeStaff: false });
    expect(gen.created[0].base).toBe(40000); // 2 students in b1
    db.exec(`DELETE FROM payroll; DELETE FROM ledger_entries WHERE ref_type='payroll'`);
    db.prepare(`UPDATE teachers SET salary_model='Commission', salary_amount=10 WHERE id='t1'`).run();
    fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    fin.collectPayment({ institute_id: INST, student_id: 's2', amount: 200000, date: '2026-01-05' });
    const gen2 = fin.generatePayroll(INST, '2026-01', { includeStaff: false });
    expect(gen2.created[0].base).toBe(20000); // 10% of 200000 collected
  });
});

describe('reports', () => {
  beforeEach(() => {
    fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' }); // billed net 380000
    fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 180000, method: 'Cash', date: '2026-01-05' });
    fin.collectPayment({ institute_id: INST, student_id: 's2', amount: 100000, method: 'bKash', date: '2026-01-06' });
    fin.recordExpense({ institute_id: INST, title: 'Rent', category: 'Office Rent', amount: 50000, date: '2026-01-07' });
    fin.generatePayroll(INST, '2026-01', { units: { t1: 8 } }); // base 400000
  });

  it('P&L is accrual, cashflow ties opening to closing, TB and BS balance', () => {
    const pl = fin.profitAndLoss(INST, '2026-01-01', '2026-01-31');
    expect(pl.total_income).toBe(400000); // gross fee income
    expect(pl.discount_and_waiver).toBe(20000);
    expect(pl.salary_expense).toBe(400000);
    expect(pl.net_profit).toBe(400000 - 20000 - 50000 - 400000);
    expect(pl.cash_collected_net).toBe(280000);
    const cf = fin.cashflow(INST, '2026-01-01', '2026-01-31');
    expect(cf.inflows.total - cf.outflows.total + cf.other_movements).toBe(cf.net_movement);
    expect(cf.closing_balance).toBe(280000 - 50000);
    expect(fin.trialBalance(INST).balanced).toBe(true);
    const bs = fin.balanceSheet(INST);
    expect(bs.balanced).toBe(true);
    expect(bs.assets.student_receivable).toBe(100000);
    expect(bs.liabilities.salary_payable).toBe(400000);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('collection efficiency and course profitability', () => {
    const eff = fin.collectionEfficiency(INST, '2026-01');
    expect(eff.billed_net).toBe(380000);
    expect(eff.collected_against_period).toBe(280000);
    expect(eff.receivable_from_period).toBe(100000);
    expect(eff.efficiency_pct).toBeCloseTo(73.68, 2);
    const prof = fin.courseProfitability(INST, '2026-01');
    expect(prof.courses).toHaveLength(1);
    expect(prof.courses[0].teacher_cost).toBe(400000);
    expect(prof.courses[0].profit).toBe(380000 - 400000);
  });

  it('daily closing records variance and refuses silent redo', () => {
    const close = fin.dailyClosing(INST, '2026-01-05', { counted_cash: 179000 });
    expect(close.collections).toBe(180000);
    expect(close.cash_balance).toBe(180000);
    expect(close.variance).toBe(-1000);
    expect(() => fin.dailyClosing(INST, '2026-01-05')).toThrow(/already exists/);
    expect(fin.dailyClosing(INST, '2026-01-05', { force: true }).collections).toBe(180000);
  });
});

describe('validation & tenancy', () => {
  it('rejects non-integer paisa, bad method, bad period, cross-tenant student', () => {
    expect(() => fin.createInvoice({ institute_id: INST, student_id: 's1', amount: 100.5 })).toThrow(/integer paisa/);
    expect(() => fin.collectPayment({ institute_id: INST, student_id: 's1', amount: 100, method: 'Bitcoin' })).toThrow(/method/);
    expect(() => fin.generateMonthlyInvoices(INST, '2026-13')).toThrow(/YYYY-MM/);
    expect(() => fin.createInvoice({ institute_id: 'other', student_id: 's1', amount: 100 })).toThrow(/another institute/);
    expect(allocateAmount(100, [{ invoice_id: 'a', due: 60 }, { invoice_id: 'b', due: 60 }]))
      .toEqual({ allocations: [{ invoice_id: 'a', amount: 60 }, { invoice_id: 'b', amount: 40 }], advance: 0 });
  });
});

describe('integration with real db.ts schema', () => {
  it('generates, collects and reconciles on ensureSchema tables', () => {
    const real = new DatabaseSync(':memory:') as unknown as Db;
    ensureSchema(real);
    const f = createFinance(real);
    const now = new Date().toISOString();
    const ins = (sql: string, ...a: any[]) => real.prepare(sql).run(...a);
    ins(`INSERT INTO institutes(id,name,created_at,updated_at) VALUES(?,?,?,?)`, INST, 'Demo', now, now);
    ins(`INSERT INTO students(id,institute_id,name,status,created_at,updated_at) VALUES('s1',?,'Ayesha','Active',?,?)`, INST, now, now);
    ins(`INSERT INTO courses(id,institute_id,name,monthly_fee,status,created_at,updated_at) VALUES('c1',?,'HSC',150000,'Active',?,?)`, INST, now, now);
    ins(`INSERT INTO enrollments(id,institute_id,student_id,course_id,discount_pct,status,created_at,updated_at) VALUES('e1',?,'s1','c1',0,'Active',?,?)`, INST, now, now);
    f.ensureAccounts(INST);
    const gen = f.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    expect(gen.created_count).toBe(1);
    expect(gen.billed_net).toBe(150000);
    const pay = f.collectPayment({ institute_id: INST, student_id: 's1', amount: 200000, method: 'bKash', date: '2026-01-05' });
    expect(pay.advance).toBe(50000);
    expect(f.reconcile(INST).ok).toBe(true);
    expect(f.balanceSheet(INST).balanced).toBe(true);
    const close = f.dailyClosing(INST, '2026-01-05', { counted_cash: 0 });
    expect(close.collections).toBe(200000);
  });
});
