// Demo "Today" guarantee: a fresh demo seed AND an old demo DB reopened on a
// later date must both open on rich today data (collected, attendance,
// classes incl. Friday, exam today + upcoming, event, enquiries, notices),
// on any calendar date — month/year boundaries included. Refresh must be
// idempotent per day (no duplicate rows on relaunch).
import { describe, it, expect, afterEach, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
import { openDatabase, today, type Db } from '../src/main/db';
import { seedDemoData, refreshDemoToday, DEMO_SEED_VERSION } from '../src/main/seed';

const dbs: Db[] = [];
function demoDb(): Db {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
}
afterEach(() => {
  vi.useRealTimers();
  while (dbs.length) { try { dbs.pop()?.close(); } catch { /* closed */ } }
});
const at = (y: number, m: number, day: number, h = 12) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(y, m - 1, day, h, 0, 0));
};
const one = (db: Db, sql: string, ...a: unknown[]) =>
  Number((db.prepare(sql).get(...(a as never[])) as any)?.v ?? 0);
const count = (db: Db, table: string, where = '', ...a: unknown[]) =>
  one(db, `SELECT COUNT(*) v FROM ${table} WHERE deleted_at IS NULL ${where}`, ...a);

function expectRichToday(db: Db) {
  const day = today();
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
  // Collected today: several payments, real money, spread across the day.
  expect(count(db, 'payments', `AND status='Completed' AND date=?`, day)).toBeGreaterThanOrEqual(5);
  expect(one(db, `SELECT COALESCE(SUM(amount),0) v FROM payments
    WHERE deleted_at IS NULL AND status='Completed' AND date=?`, day)).toBeGreaterThan(500_000); // > ৳5,000
  const hours = new Set((db.prepare(
    `SELECT created_at FROM payments WHERE deleted_at IS NULL AND date=?`).all(day) as any[])
    .map((r) => new Date(String(r.created_at)).getHours()));
  expect(hours.size).toBeGreaterThanOrEqual(4);
  // Attendance today: present-heavy donut, not zeros.
  expect(count(db, 'attendance', `AND person_type='Student' AND date=? AND status='Present'`, day))
    .toBeGreaterThanOrEqual(12);
  expect(count(db, 'attendance', `AND person_type='Student' AND date=?`, day)).toBe(20);
  // Classes today on every weekday, Friday included.
  expect(count(db, 'routines', `AND day=? AND status='Scheduled'`, weekday)).toBeGreaterThanOrEqual(2);
  // Exam today and another upcoming; event today; enquiries today.
  expect(count(db, 'exams', `AND date=? AND status IN ('Scheduled','Ongoing')`, day)).toBeGreaterThanOrEqual(1);
  expect(count(db, 'exams', `AND date>? AND status IN ('Scheduled','Ongoing')`, day)).toBeGreaterThanOrEqual(1);
  expect(count(db, 'events', `AND date=?`, day)).toBeGreaterThanOrEqual(1);
  expect(count(db, 'enquiries', `AND enquiry_date=?`, day)).toBeGreaterThanOrEqual(2);
  expect(count(db, 'enquiries', `AND followup_date=?`, day)).toBeGreaterThanOrEqual(1);
  // Notifications material: notice published today + fee promise due today.
  expect(count(db, 'notices', `AND status='Published' AND publish_on=?`, day)).toBeGreaterThanOrEqual(1);
  expect(count(db, 'fee_followups', `AND promise_date=?`, day)).toBeGreaterThanOrEqual(1);
  // Billed/expenses anchored to the current month; an expense lands today.
  expect(count(db, 'invoices', `AND period=?`, day.slice(0, 7))).toBeGreaterThanOrEqual(20);
  expect(count(db, 'expenses', `AND kind='Expense' AND date=?`, day)).toBeGreaterThanOrEqual(1);
  expect(count(db, 'expenses', `AND kind='Expense' AND substr(date,1,7)=?`, day.slice(0, 7)))
    .toBeGreaterThanOrEqual(4);
  // No invoice overpaid by the rolling.
  expect(one(db, `SELECT COUNT(*) v FROM invoices WHERE deleted_at IS NULL
    AND paid > amount - discount + fine`)).toBe(0);
}

describe('demo seed today guarantee', () => {
  it('fresh demo on a Friday at a month/year boundary opens rich', () => {
    at(2027, 1, 1); // Friday, 1 Jan
    expect(new Date().getDay()).toBe(5);
    const db = demoDb();
    seedDemoData(db);
    expectRichToday(db);
    const version = db.prepare(
      `SELECT value FROM settings WHERE key='demo_seed_version'`).get() as any;
    expect(Number(version.value)).toBe(DEMO_SEED_VERSION);
  });

  it('stale demo DB reopened 10 days later rolls today forward, idempotently', () => {
    at(2026, 12, 21); // Monday
    const db = demoDb();
    const { instituteId } = seedDemoData(db);
    expectRichToday(db);
    // Ten days pass with the app closed; reopening must not show ৳0 / —.
    at(2026, 12, 31);
    const again = seedDemoData(db);
    expect(again.instituteId).toBe(instituteId);
    expectRichToday(db);
    const shape = () => ({
      students: count(db, 'students'), payments: count(db, 'payments'),
      invoices: count(db, 'invoices'), exams: count(db, 'exams'),
      events: count(db, 'events'), notices: count(db, 'notices'),
      enquiries: count(db, 'enquiries'), routines: count(db, 'routines'),
      attendance: count(db, 'attendance'),
    });
    const before = shape();
    // Same-day relaunch: no refresh, no duplicates, data unchanged.
    expect(refreshDemoToday(db, instituteId).refreshed).toBe(false);
    seedDemoData(db);
    expect(shape()).toEqual(before);
    expectRichToday(db);
  });

  it('older demo DB missing v2 rows is topped up, not wiped', () => {
    at(2026, 12, 21);
    const db = demoDb();
    const { instituteId } = seedDemoData(db);
    // Simulate a v0.2.0 demo DB: no Friday classes / today exam / today
    // event, no version markers, and dates left behind.
    db.exec(`DELETE FROM routines WHERE day='Friday';
             DELETE FROM exams WHERE name='HSC Chemistry Weekly Test';
             DELETE FROM events WHERE name='Admission Counselling Day';
             DELETE FROM settings WHERE key LIKE 'demo_seed_%';
             UPDATE payments SET date='2026-12-01';
             UPDATE attendance SET date='2026-12-01';`);
    at(2026, 12, 25); // Friday
    expect(new Date().getDay()).toBe(5);
    seedDemoData(db);
    expectRichToday(db);
    expect(count(db, 'students')).toBe(24);
  });
});
