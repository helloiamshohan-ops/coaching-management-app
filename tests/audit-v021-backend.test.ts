// MERQO CM v0.2.1 backend audit regression tests (part 1).
// Every test pins a defect found by reading service/finance/academic/db
// critically, not by trusting the previous suite: calculation invariants,
// CRUD validation, RBAC fail-closed, LAN idempotency, backup/restore,
// CSV, search, demo and multi-institute/branch isolation.
import { describe, it, expect, afterEach, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { MerqoCmService } from '../src/main/service';
import { ensureSchema, parseCsv, toCsv } from '../src/main/db';
import * as F from '../src/main/finance';
import * as A from '../src/main/academic';
import { generateKeyPair, generateLicense, verifyLicense } from '../src/main/licensing';

const INST = 'inst-audit';
function makeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  ensureSchema(db as any);
  return db;
}
let seq = 0;
function ins(db: DatabaseSync, table: string, row: Record<string, any>): string {
  const id = row.id ?? `${table}-${++seq}`;
  const data = { institute_id: INST, created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z', ...row, id };
  const keys = Object.keys(data);
  db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => (data as any)[k]));
  return id;
}
const one = (db: DatabaseSync, sql: string, ...p: any[]) => db.prepare(sql).get(...p) as any;

// ---------------------------------------------------------------- finance
describe('finance invariants (audit v0.2.1)', () => {
  it('rejects impossible dates and non-paisa amounts', () => {
    expect(() => F.assertDate('2026-02-31')).toThrow(/real/);
    expect(() => F.assertDate('2026-13-01')).toThrow();
    expect(F.assertDate('2026-02-28')).toBe('2026-02-28');
    expect(() => F.assertPaisa(true, 'amount')).toThrow();
    expect(() => F.assertPaisa('', 'amount')).toThrow();
    expect(() => F.assertPaisa('10.5', 'amount')).toThrow();
    expect(() => F.splitInstallments(2, 3)).toThrow(/1 paisa per installment/);
    expect(F.splitInstallments(100, 3)).toEqual([33, 33, 34]);
  });

  it('two fee structures sharing a category both bill; rerun stays idempotent', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const stu = ins(db, 'students', { name: 'Ayesha', status: 'Active' });
    const course = ins(db, 'courses', { name: 'HSC', status: 'Active', monthly_fee: 0 });
    const batch = ins(db, 'batches', { name: 'B1', course_id: course, status: 'Active' });
    ins(db, 'enrollments', { student_id: stu, course_id: course, batch_id: batch, status: 'Active' });
    ins(db, 'fee_structures', { name: 'Tuition A', category: 'Monthly Tuition', course_id: course, amount: 100000, recurring: 1 });
    ins(db, 'fee_structures', { name: 'Tuition B', category: 'Monthly Tuition', course_id: course, amount: 50000, recurring: 1 });
    const r = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    expect(r.created_count).toBe(2);
    expect(r.billed_net).toBe(150000);
    const again = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-02' });
    expect(again.created_count).toBe(0);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('generic fee structure of another branch does not bill this branch', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    ins(db, 'branches', { id: 'br-1', name: 'Main', status: 'Active' });
    ins(db, 'branches', { id: 'br-2', name: 'Other', status: 'Active' });
    const stu = ins(db, 'students', { name: 'Rahim', status: 'Active', branch_id: 'br-1' });
    const course = ins(db, 'courses', { name: 'SSC', status: 'Active', monthly_fee: 70000 });
    ins(db, 'enrollments', { student_id: stu, course_id: course, status: 'Active' });
    ins(db, 'fee_structures', { name: 'Other branch fee', category: 'Monthly Tuition',
      branch_id: 'br-2', amount: 99900, recurring: 1 });
    const r = fin.generateMonthlyInvoices(INST, '2026-01', { date: '2026-01-01' });
    expect(r.billed_net).toBe(70000); // course fallback, not the other branch fee
  });

  it('invoice enrollment/branch/number and receipt number are validated', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const s1 = ins(db, 'students', { name: 'S1', status: 'Active' });
    const s2 = ins(db, 'students', { name: 'S2', status: 'Active' });
    const enr = ins(db, 'enrollments', { student_id: s2, status: 'Active' });
    expect(() => fin.createInvoice({ institute_id: INST, student_id: s1,
      enrollment_id: enr, amount: 1000, date: '2026-01-01' })).toThrow(/another student/);
    expect(() => fin.createInvoice({ institute_id: INST, student_id: s1,
      branch_id: 'nope', amount: 1000, date: '2026-01-01' })).toThrow(/branch/);
    fin.createInvoice({ institute_id: INST, student_id: s1, amount: 1000,
      invoice_no: 'INV-X', date: '2026-01-01' });
    expect(() => fin.createInvoice({ institute_id: INST, student_id: s1, amount: 1000,
      invoice_no: 'INV-X', date: '2026-01-01' })).toThrow(/already exists/);
    fin.collectPayment({ institute_id: INST, student_id: s1, amount: 500,
      receipt_no: 'RCPT-X', date: '2026-01-02' });
    expect(() => fin.collectPayment({ institute_id: INST, student_id: s1, amount: 500,
      receipt_no: 'RCPT-X', date: '2026-01-02' })).toThrow(/already exists/);
  });

  it('inactive account cannot receive money; salary advance needs a real person', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const acc = ins(db, 'accounts', { name: 'Old Cash', kind: 'Cash', status: 'Inactive' });
    expect(() => fin.collectPayment({ institute_id: INST, student_id: stu, amount: 1000,
      account_id: acc, date: '2026-01-01' })).toThrow(/not Active/);
    expect(() => fin.paySalaryAdvance(INST, { person_type: 'Teacher',
      person_id: 'ghost', amount: 1000, date: '2026-01-01' })).toThrow(/not found/);
  });

  it('cancelling a waived invoice reverses Waiver, not Discount Allowed', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const inv = fin.createInvoice({ institute_id: INST, student_id: stu, amount: 100000, date: '2026-01-01' });
    fin.applyWaiver(inv.id, 40000, { date: '2026-01-02' });
    fin.cancelInvoice(inv.id, { date: '2026-01-03' });
    const pnl = fin.profitAndLoss(INST, '2026-01-01', '2026-01-31');
    expect(pnl.discount_and_waiver).toBe(0);
    expect(pnl.net_profit).toBe(0);
    expect(fin.reconcile(INST).ok).toBe(true);
  });

  it('commission base is not multiplied by batch count; course-based needs a course', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const course = ins(db, 'courses', { name: 'HSC', status: 'Active' });
    const teacher = ins(db, 'teachers', { name: 'T1', status: 'Active',
      salary_model: 'Commission', salary_amount: 10 });
    ins(db, 'batches', { name: 'B1', course_id: course, teacher_id: teacher, status: 'Active' });
    ins(db, 'batches', { name: 'B2', course_id: course, teacher_id: teacher, status: 'Active' });
    const enr = ins(db, 'enrollments', { student_id: stu, course_id: course, status: 'Active' });
    const inv = fin.createInvoice({ institute_id: INST, student_id: stu,
      enrollment_id: enr, amount: 100000, date: '2026-01-01' });
    fin.collectPayment({ institute_id: INST, student_id: stu, amount: 100000,
      invoice_id: inv.id, date: '2026-01-05' });
    const pay = fin.generatePayroll(INST, '2026-01', {});
    expect(pay.created[0].base).toBe(10000); // 10% of 100000, once
    const db2 = makeDb();
    const fin2 = F.createFinance(db2 as any);
    ins(db2, 'teachers', { name: 'T2', status: 'Active',
      salary_model: 'Course Based', salary_amount: 50000 });
    expect(fin2.generatePayroll(INST, '2026-01', {}).created[0].base).toBe(0);
  });

  it('non-completed payments never subtract in cashflow/collection sums', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    ins(db, 'payments', { student_id: stu, amount: 50000, method: 'Cash',
      date: '2026-01-10', status: 'Pending' });
    const cf = fin.cashflow(INST, '2026-01-01', '2026-01-31');
    expect(cf.by_method.find((m: any) => m.method === 'Cash')?.collected).toBe(0);
    expect(fin.collectionEfficiency(INST, '2026-01').cash_collected_in_period).toBe(0);
    expect(fin.dailyClosing(INST, '2026-01-10', {})
      .by_method.find((m: any) => m.method === 'Cash')?.collected).toBe(0);
  });

  it('follow-up invoice and scholarship dates/enrollment are validated', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const s1 = ins(db, 'students', { name: 'S1', status: 'Active' });
    const s2 = ins(db, 'students', { name: 'S2', status: 'Active' });
    const inv = fin.createInvoice({ institute_id: INST, student_id: s2, amount: 1000, date: '2026-01-01' });
    expect(() => fin.logFeeFollowup(INST, { student_id: s1, invoice_id: inv.id }))
      .toThrow(/does not belong/);
    const scheme = ins(db, 'scholarships', { name: 'Merit', status: 'Active',
      value_type: 'Percent', value_pct: 50 });
    expect(() => fin.awardScholarship(INST, { student_id: s1, scholarship_id: scheme,
      start_date: '2026-06-01', end_date: '2026-01-01' })).toThrow(/after end_date/);
  });
});

// ---------------------------------------------------------------- academic
describe('academic invariants (audit v0.2.1)', () => {
  it('impossible dates rejected; attendance needs a real enrolled person', () => {
    const db = makeDb(); seq = 0;
    expect(() => A.assertDate('2026-02-31')).toThrow(/real/);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    ins(db, 'batches', { name: 'B1', status: 'Active' });
    expect(() => A.bulkMarkAttendance(db as any, { instituteId: INST, date: '2026-01-05',
      entries: [{ personId: 'ghost', status: 'Present' }] })).toThrow(/not found/);
    expect(() => A.bulkMarkAttendance(db as any, { instituteId: INST, date: '2026-01-05',
      personType: 'Alien' as any, entries: [] })).toThrow(/person type/);
  });

  it('recordMarks dedupes entries and rejects over-full totals', () => {
    const db = makeDb(); seq = 0;
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const exam = ins(db, 'exams', { name: 'E1', full_marks: 100, pass_marks: 33, status: 'Scheduled' });
    const out = A.recordMarks(db as any, { instituteId: INST, examId: exam, entries: [
      { studentId: stu, written: 40 }, { studentId: stu, written: 55 }] });
    expect(out.recorded).toBe(1);
    expect(out.results[0].total).toBe(55);
    expect(() => A.recordMarks(db as any, { instituteId: INST, examId: exam,
      entries: [{ studentId: stu, written: 80, mcq: 40 }] })).toThrow(/exceed/);
  });

  it('paper duplicates, MCQ deadline by default, bad answer key', () => {
    const db = makeDb(); seq = 0;
    const q1 = ins(db, 'questions', { question: 'Q1', qtype: 'MCQ', options: 'A\nB', answer: 'A', marks: 1, status: 'Active' });
    expect(() => A.buildQuestionPaper(db as any, { instituteId: INST, title: 'P',
      questionIds: [q1, q1] })).toThrow(/more than once/);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const test = ins(db, 'mcq_tests', { name: 'T', question_ids: JSON.stringify([q1]),
      duration_min: 30, status: 'Live' });
    const started = A.startMcqAttempt(db as any, { instituteId: INST, testId: test,
      studentId: stu, at: '2026-01-01T10:00:00.000Z' });
    expect(() => A.submitMcqAttempt(db as any, { instituteId: INST,
      attemptId: String(started.attempt.id), answers: { [q1]: 0 },
      at: '2026-01-01T11:00:00.000Z' })).toThrow(/deadline/i);
    const badQ = ins(db, 'questions', { question: 'Q2', qtype: 'MCQ', options: 'A\nB', answer: 'Zebra', marks: 1, status: 'Active' });
    const test2 = ins(db, 'mcq_tests', { name: 'T2', question_ids: JSON.stringify([badQ]), status: 'Live' });
    const started2 = A.startMcqAttempt(db as any, { instituteId: INST, testId: test2, studentId: stu });
    expect(() => A.submitMcqAttempt(db as any, { instituteId: INST,
      attemptId: String(started2.attempt.id), answers: { [badQ]: 0 } })).toThrow(/answer/);
  });

  it('exam duty cannot double-book across overlapping exams', () => {
    const db = makeDb(); seq = 0;
    const teacher = ins(db, 'teachers', { name: 'T1', status: 'Active' });
    const e1 = ins(db, 'exams', { name: 'E1', date: '2026-02-01', start_time: '10:00', duration_min: 60, status: 'Scheduled' });
    const e2 = ins(db, 'exams', { name: 'E2', date: '2026-02-01', start_time: '10:30', duration_min: 60, status: 'Scheduled' });
    A.assignExamDuty(db as any, { instituteId: INST, examId: e1, teacherId: teacher });
    expect(() => A.assignExamDuty(db as any, { instituteId: INST, examId: e2, teacherId: teacher }))
      .toThrow(/another exam/);
  });

  it('waitlist offers reserve seats; promotion cannot duplicate enrollment', () => {
    const db = makeDb(); seq = 0;
    const batch = ins(db, 'batches', { name: 'B1', capacity: 1, status: 'Active' });
    const w1 = A.joinWaitlist(db as any, { instituteId: INST, batchId: batch, name: 'One', phone: '0171' });
    const w2 = A.joinWaitlist(db as any, { instituteId: INST, batchId: batch, name: 'Two', phone: '0172' });
    const offer = A.promoteWaitlist(db as any, { instituteId: INST, batchId: batch, waitlistId: String(w1.id) });
    expect(offer.offered).toBe(true);
    expect(() => A.promoteWaitlist(db as any, { instituteId: INST, batchId: batch, waitlistId: String(w2.id) }))
      .toThrow(/capacity/);
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const batch2 = ins(db, 'batches', { name: 'B2', capacity: 10, status: 'Active' });
    const w3 = A.joinWaitlist(db as any, { instituteId: INST, batchId: batch2, studentId: stu });
    ins(db, 'enrollments', { student_id: stu, batch_id: batch2, status: 'Active' });
    expect(() => A.promoteWaitlist(db as any, { instituteId: INST, batchId: batch2, waitlistId: String(w3.id) }))
      .toThrow(/already actively enrolled/);
  });

  it('meeting slots dedupe; hostel/transport one active assignment; scan rejects inactive', () => {
    const db = makeDb(); seq = 0;
    const stu = ins(db, 'students', { name: 'S1', status: 'Active', roll: '07' });
    const meeting = ins(db, 'meetings', { name: 'M', start_time: '16:00', status: 'Scheduled' });
    const slots = A.generateMeetingSlots(db as any, { instituteId: INST, meetingId: meeting,
      studentIds: [stu, stu] });
    expect(slots.createdCount).toBe(1);
    const room1 = ins(db, 'hostel_rooms', { name: 'R1', beds: 2, status: 'Active' });
    const room2 = ins(db, 'hostel_rooms', { name: 'R2', beds: 2, status: 'Active' });
    A.allocateHostelBed(db as any, { instituteId: INST, studentId: stu, roomId: room1, bedLabel: 'A1' });
    expect(() => A.allocateHostelBed(db as any, { instituteId: INST, studentId: stu, roomId: room2, bedLabel: 'B1' }))
      .toThrow(/already has an active hostel bed/);
    const route1 = ins(db, 'transport_routes', { name: 'Route 1', status: 'Active' });
    const route2 = ins(db, 'transport_routes', { name: 'Route 2', status: 'Active' });
    A.assignTransport(db as any, { instituteId: INST, studentId: stu, routeId: route1 });
    expect(() => A.assignTransport(db as any, { instituteId: INST, studentId: stu, routeId: route2 }))
      .toThrow(/another route/);
    db.prepare(`UPDATE students SET status='Dropped' WHERE id=?`).run(stu);
    const scan = A.scanAdmitEntry(db as any, { instituteId: INST, code: '07' });
    expect(scan.ok).toBe(false);
    expect(scan.status).toBe('inactive');
  });

  it('certificate numbers are never reused after soft delete; split cannot smuggle institute', () => {
    const db = makeDb(); seq = 0;
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const cert = A.issueCertificate(db as any, { instituteId: INST, studentId: stu,
      kind: 'Completion', issuedOn: '2026-01-10' });
    db.prepare(`UPDATE certificates SET deleted_at='2026-01-11' WHERE id=?`).run(cert.certificate.id);
    expect(A.nextCertificateNo(db as any, { instituteId: INST, year: 2026 }))
      .not.toBe(cert.certNo);
    const batch = ins(db, 'batches', { name: 'B1', status: 'Active', capacity: 10 });
    ins(db, 'enrollments', { student_id: stu, batch_id: batch, status: 'Active' });
    const split = A.splitBatch(db as any, { instituteId: INST, sourceBatchId: batch,
      groups: [{ newBatch: { name: 'B1-A', institute_id: 'other-inst', id: 'smuggled' } as any,
        studentIds: [stu] }] });
    const created = one(db, 'SELECT * FROM batches WHERE id=?', split.groups[0].batchId);
    expect(created.institute_id).toBe(INST);
    expect(created.id).not.toBe('smuggled');
  });

  it('merge duplicates moves payment allocations and dedupes marks', () => {
    const db = makeDb(); seq = 0;
    const fin = F.createFinance(db as any);
    const keep = ins(db, 'students', { name: 'Keep', status: 'Active' });
    const merge = ins(db, 'students', { name: 'Merge', status: 'Active' });
    const inv = fin.createInvoice({ institute_id: INST, student_id: merge, amount: 100000, date: '2026-01-01' });
    fin.collectPayment({ institute_id: INST, student_id: merge, amount: 150000,
      invoice_id: inv.id, date: '2026-01-02' });
    const exam = ins(db, 'exams', { name: 'E1', full_marks: 100, status: 'Scheduled' });
    ins(db, 'marks', { exam_id: exam, student_id: keep, written: 50 });
    ins(db, 'marks', { exam_id: exam, student_id: merge, written: 40 });
    A.mergeDuplicateStudents(db as any, { instituteId: INST, keepId: keep, mergeId: merge });
    expect(fin.studentAdvance(INST, keep)).toBe(50000);
    expect(fin.studentAdvance(INST, merge)).toBe(0);
    const marks = db.prepare(`SELECT COUNT(*) c FROM marks WHERE student_id=? AND deleted_at IS NULL`).get(keep) as any;
    expect(marks.c).toBe(1);
  });

  it('OMR duplicate student entries rejected', () => {
    const db = makeDb(); seq = 0;
    const q1 = ins(db, 'questions', { question: 'Q1', qtype: 'MCQ', options: 'A\nB', answer: 'A', marks: 1, status: 'Active' });
    const stu = ins(db, 'students', { name: 'S1', status: 'Active' });
    const test = ins(db, 'mcq_tests', { name: 'T', question_ids: JSON.stringify([q1]), status: 'Live' });
    expect(() => A.submitOmrEntries(db as any, { instituteId: INST, testId: test,
      entries: [{ studentId: stu, answers: 'A' }, { studentId: stu, answers: 'B' }] }))
      .toThrow(/more than once/);
  });
});

// ---------------------------------------------------------------- CSV
describe('CSV (audit v0.2.1)', () => {
  it('quote inside an unquoted field is literal; duplicate headers rejected; BN round-trip', () => {
    const rows = parseCsv('name,phone\nAb"dul,0171\n');
    expect(rows[0].name).toBe('Ab"dul');
    expect(() => parseCsv('name,name\nA,B\n')).toThrow(/duplicate/);
    const csv = toCsv(['নাম', 'ফি'], [{ 'নাম': '=SUM(A1:A2)', 'ফি': '১,০০০.৫০' }]);
    expect(csv).toContain("'=SUM"); // formula injection neutralised
    const back = parseCsv(csv);
    expect(back[0]['ফি']).toBe('১,০০০.৫০');
  });
});

// ---------------------------------------------------------------- service
const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const COMPONENTS = { systemUuid: hex('uuid-1'), motherboardSerial: hex('mb-1'),
  biosSerial: hex('bios-1'), machineId: hex('mid-1') };
const FINGERPRINT = hex('device-1');
const keys = generateKeyPair();
const services: MerqoCmService[] = [];
const dirs: string[] = [];
function makeService(): MerqoCmService {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-audit-'));
  dirs.push(dir);
  const svc = new MerqoCmService({ dbPath: path.join(dir, 'cm.db'), dataDir: dir,
    verifyLicense: ((key: string, dev: any) =>
      verifyLicense(key, dev, { publicKeyPem: keys.publicKeyPem })) as any,
    getFingerprint: async () => ({ fingerprint: FINGERPRINT, components: { ...COMPONENTS }, sources: {}, weak: false }),
  } as any);
  services.push(svc);
  return svc;
}
afterEach(() => {
  while (services.length) { try { services.pop()?.close(); } catch { /* closed */ } }
  while (dirs.length) { try { fs.rmSync(dirs.pop() as string, { recursive: true, force: true }); } catch { /* tmp */ } }
});
const PW = 'OwnerPass123';
async function owner(svc: MerqoCmService): Promise<{ token: string; instituteId: string; branchId: string }> {
  const license = generateLicense({ instituteId: 'inst-main', instituteName: 'Audit Coaching',
    ownerName: 'Owner One', deviceFingerprint: FINGERPRINT,
    deviceComponents: { ...COMPONENTS }, type: 'lifetime' } as any, keys.privateKeyPem);
  await svc.dispatch('system.activate', { licenseKey: license });
  const setup: any = await svc.dispatch('system.setup', { instituteName: 'Audit Coaching',
    ownerName: 'Owner One', username: 'owner', password: PW });
  const login: any = await svc.dispatch('auth.login', { username: 'owner', password: PW });
  return { token: login.token, instituteId: setup.instituteId, branchId: setup.branchId };
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'OK'; } catch (e: any) { return String(e?.code ?? e?.message ?? e); }
};

describe('service isolation and CRUD guards (audit v0.2.1)', () => {
  it('sibling sharing guardian phone is not blocked as a duplicate', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    await svc.dispatch('students.create', { _token: token, name: 'Arif Islam',
      phone: '01711111111', guardian_phone: '01811111111', status: 'Active' });
    const sibling: any = await svc.dispatch('students.create', { _token: token,
      name: 'Sharif Islam', phone: '01722222222', guardian_phone: '01811111111', status: 'Active' });
    expect(sibling.id).toBeTruthy();
    expect(await code(svc.dispatch('students.create', { _token: token, name: 'Arif Islam',
      phone: '01711111111', guardian_phone: '01811111111', status: 'Active' }))).toBe('DUPLICATE');
  });

  it('soft-deleted records stay hidden even with includeDeleted', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const stu: any = await svc.dispatch('students.create', { _token: token,
      name: 'Ghost Student', phone: '01733333333', status: 'Active' });
    await svc.dispatch('students.remove', { _token: token, id: stu.id });
    const list: any = await svc.dispatch('students.list', { _token: token, includeDeleted: true });
    expect(list.rows.some((r: any) => r.id === stu.id)).toBe(false);
    expect(await code(svc.dispatch('students.get', { _token: token, id: stu.id, includeDeleted: true })))
      .toBe('NOT_FOUND');
    const restored: any = await svc.dispatch('students.restore', { _token: token, id: stu.id });
    expect(restored.id).toBe(stu.id);
  });

  it('concurrent idempotent retries execute once', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const params = { _token: token, _idem: 'retry-1', name: 'Concurrent Course',
      category: 'SSC', status: 'Active' };
    const [a, b]: any[] = await Promise.all([
      svc.dispatch('courses.create', { ...params }),
      svc.dispatch('courses.create', { ...params }),
    ]);
    expect(a.id).toBe(b.id);
    const list: any = await svc.dispatch('courses.list', { _token: token, search: 'Concurrent' });
    expect(list.total).toBe(1);
  });

  it('generic CRUD guards: marks duplicate, book copies, opening balance, pct range, update into full batch', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const stu: any = await svc.dispatch('students.create', { _token: token,
      name: 'Guard Student', phone: '01744444444', status: 'Active' });
    const exam: any = await svc.dispatch('exams.create', { _token: token, name: 'Guard Exam',
      full_marks: 100, pass_marks: 33, status: 'Scheduled' });
    await svc.dispatch('marks.create', { _token: token, exam_id: exam.id, student_id: stu.id, written: 50 });
    expect(await code(svc.dispatch('marks.create', { _token: token, exam_id: exam.id,
      student_id: stu.id, written: 60 }))).toBe('VALIDATION');
    const book: any = await svc.dispatch('books.create', { _token: token, name: 'Guard Book',
      total_copies: 1, available: 1 });
    const issue: any = await svc.dispatch('bookIssues.create', { _token: token, book_id: book.id,
      person_type: 'Student', person_id: stu.id, status: 'Issued' });
    const afterIssue: any = await svc.dispatch('books.get', { _token: token, id: book.id });
    expect(afterIssue.available).toBe(0);
    expect(await code(svc.dispatch('bookIssues.create', { _token: token, book_id: book.id,
      person_type: 'Student', person_id: stu.id, status: 'Issued' }))).toBe('VALIDATION');
    await svc.dispatch('bookIssues.update', { _token: token, id: issue.id, status: 'Returned' });
    expect((await svc.dispatch('books.get', { _token: token, id: book.id }) as any).available).toBe(1);
    const acc: any = await svc.dispatch('accounts.create', { _token: token, name: 'Cash Box',
      kind: 'Cash', opening_balance: 1000, status: 'Active' });
    expect(await code(svc.dispatch('accounts.update', { _token: token, id: acc.id,
      opening_balance: 999999 }))).toBe('VALIDATION');
    const course: any = await svc.dispatch('courses.create', { _token: token,
      name: 'Guard Course', category: 'SSC', status: 'Active' });
    const batch: any = await svc.dispatch('batches.create', { _token: token, name: 'Tiny Batch',
      course_id: course.id, capacity: 1, status: 'Active' });
    const stu2: any = await svc.dispatch('students.create', { _token: token,
      name: 'Second Student', phone: '01755555555', status: 'Active' });
    await svc.dispatch('enrollments.create', { _token: token, student_id: stu.id,
      batch_id: batch.id, status: 'Active' });
    const enr2: any = await svc.dispatch('enrollments.create', { _token: token,
      student_id: stu2.id, status: 'Active' });
    expect(await code(svc.dispatch('enrollments.update', { _token: token, id: enr2.id,
      batch_id: batch.id }))).toBe('BATCH_FULL');
    expect(await code(svc.dispatch('enrollments.create', { _token: token, student_id: stu2.id,
      discount_pct: 150, status: 'Active' }))).toBe('VALIDATION');
  });

  it('teacher cannot force lifecycle, pull due report, or see dashboard finance; can print', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    await svc.dispatch('users.create', { _token: token, username: 'teacher1',
      password: PW, name: 'Teacher One', role: 'Teacher' });
    const tLogin: any = await svc.dispatch('auth.login', { username: 'teacher1', password: PW });
    const stu: any = await svc.dispatch('students.create', { _token: token,
      name: 'Force Student', phone: '01766666666', status: 'Active' });
    await svc.dispatch('academic.transitionStudent', { _token: token, studentId: stu.id, to: 'Graduated' });
    // Graduated -> Dropped is not an allowed transition; force must be stripped.
    expect(await code(svc.dispatch('academic.transitionStudent', { _token: tLogin.token,
      studentId: stu.id, to: 'Dropped', force: true }))).not.toBe('OK');
    expect(await code(svc.dispatch('reports.run', { _token: tLogin.token, name: 'due-list' })))
      .toBe('FORBIDDEN');
    const dash: any = await svc.dispatch('dashboard.summary', { _token: tLogin.token });
    expect(dash.finance.dueTotal).toBe(0);
    expect(dash.recentPayments).toEqual([]);
    const print: any = await svc.dispatch('print.render', { _token: tLogin.token, kind: 'class-routine' });
    expect(print.html).toContain('Audit Coaching');
  });

  it('dashboard billed excludes cancelled invoices', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const stu: any = await svc.dispatch('students.create', { _token: token,
      name: 'Bill Student', phone: '01777777777', status: 'Active' });
    const period = new Date().toISOString().slice(0, 7);
    const inv: any = await svc.dispatch('finance.createInvoice', { _token: token,
      student_id: stu.id, amount: 100000, period });
    await svc.dispatch('finance.cancelInvoice', { _token: token, id: inv.id });
    const dash: any = await svc.dispatch('dashboard.summary', { _token: token });
    expect(dash.finance.billedThisMonth).toBe(0);
    expect(dash.finance.dueTotal).toBe(0);
  });

  it('cross-institute finance delegate by id is refused; backup filename scoped', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const stu: any = await svc.dispatch('students.create', { _token: token,
      name: 'Main Student', phone: '01788888888', status: 'Active' });
    const inv: any = await svc.dispatch('finance.createInvoice', { _token: token,
      student_id: stu.id, amount: 50000 });
    const pay: any = await svc.dispatch('finance.collectPayment', { _token: token,
      student_id: stu.id, amount: 50000, invoice_id: inv.id });
    const backup: any = await svc.dispatch('backup.create', { _token: token });
    // Second institute with its own owner on the same device.
    await svc.dispatch('system.setupInstitute', { _token: token,
      instituteName: 'Second Coaching', ownerName: 'Owner Two',
      username: 'owner2', password: PW });
    const login2: any = await svc.dispatch('auth.login', { username: 'owner2', password: PW });
    expect(await code(svc.dispatch('finance.refundPayment', { _token: login2.token,
      id: pay.payment.id }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('finance.applyWaiver', { _token: login2.token,
      id: inv.id, amount: 1000 }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('backup.export', { _token: login2.token,
      filename: backup.filename }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('backup.delete', { _token: login2.token,
      filename: backup.filename }))).toBe('NOT_FOUND');
    const stillThere: any = await svc.dispatch('backup.list', { _token: token });
    expect(stillThere.rows.some((r: any) => r.filename === backup.filename)).toBe(true);
  });

  it('restore refuses a newer-schema backup without touching the live DB', async () => {
    const svc = makeService(); const { token } = await owner(svc);
    const backup: any = await svc.dispatch('backup.create', { _token: token, includeContent: true });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-newer-'));
    dirs.push(dir);
    const file = path.join(dir, 'newer.db');
    fs.writeFileSync(file, Buffer.from(backup.contentBase64, 'base64'));
    const db = new DatabaseSync(file);
    db.exec('PRAGMA user_version = 99');
    db.close();
    const contentBase64 = fs.readFileSync(file).toString('base64');
    expect(await code(svc.dispatch('backup.restore', { _token: token, contentBase64 })))
      .toBe('INVALID_BACKUP');
    const dash: any = await svc.dispatch('dashboard.summary', { _token: token });
    expect(dash).toBeTruthy(); // live DB still works
  });

  it('branch-restricted admin cannot reset another branch user', async () => {
    const svc = makeService(); const { token, branchId } = await owner(svc);
    const branch2: any = await svc.dispatch('branches.create', { _token: token,
      name: 'Branch Two', status: 'Active' });
    // Custom role: admin edit/manage but branch-restricted (not Owner/Admin).
    const role: any = await svc.dispatch('roles.create', { _token: token, name: 'Branch Admin',
      permissions: { dashboard: ['view'], admin: ['view', 'create', 'edit', 'manage'] } });
    await svc.dispatch('users.create', { _token: token, username: 'branchadmin',
      password: PW, name: 'Branch Admin', role_id: role.id, branch_id: branchId });
    const victim: any = await svc.dispatch('users.create', { _token: token, username: 'victim',
      password: PW, name: 'Victim', role: 'Receptionist', branch_id: branch2.id });
    const login: any = await svc.dispatch('auth.login', { username: 'branchadmin', password: PW });
    expect(await code(svc.dispatch('users.resetPassword', { _token: login.token,
      id: victim.id, password: 'HackedPass123' }))).toBe('FORBIDDEN');
    const list: any = await svc.dispatch('users.list', { _token: login.token });
    expect(list.rows.some((r: any) => r.username === 'victim')).toBe(false);
  });
});
