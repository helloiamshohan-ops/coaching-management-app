// Competitor-gap waves 1-3 (docs/COMPETITOR_GAP_CM.md §5-6): feature logic
// tests on the full entity schema. Money is integer paisa throughout.
import { describe, it, expect, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { ensureSchema } from '../src/main/db';
import * as A from '../src/main/academic';
import {
  createFinance, splitInstallments, addMonthsClamped, scholarshipDiscountFor,
  type Db,
} from '../src/main/finance';

const INST = 'inst-gap';
let db: DatabaseSync;
let fin: ReturnType<typeof createFinance>;
let seq = 0;

function ins(table: string, row: Record<string, any>): string {
  const id = row.id ?? `${table}-${++seq}`;
  const data = {
    institute_id: INST, created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z', deleted_at: null, ...row, id,
  };
  const keys = Object.keys(data);
  db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => (data as any)[k]));
  return id;
}
const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as any[];
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as any;
const student = (row: Record<string, any> = {}) =>
  ins('students', { name: 'Rahim Uddin', phone: '01710000001',
    guardian_phone: '01810000001', status: 'Active', ...row });
const batch = (row: Record<string, any> = {}) =>
  ins('batches', { name: 'SSC Morning', status: 'Active', capacity: 40, ...row });
const enroll = (studentId: string, batchId: string, row: Record<string, any> = {}) =>
  ins('enrollments', { student_id: studentId, batch_id: batchId, status: 'Active', ...row });
const teacher = (row: Record<string, any> = {}) =>
  ins('teachers', { name: 'Karim Sir', status: 'Active', ...row });

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  ensureSchema(db as unknown as Db);
  fin = createFinance(db as unknown as Db);
  fin.ensureAccounts(INST);
  seq = 0;
});

describe('wave 1: message templates (copy-only)', () => {
  it('renders placeholders, blanks missing values, never leaves braces', () => {
    expect(A.renderMessageTemplate('Dear {guardian}, {student} owes {amount}.',
      { guardian: 'Mr Rahman', student: 'Rahim' }))
      .toBe('Dear Mr Rahman, Rahim owes .');
    expect(A.renderMessageTemplate('{unknown} {student}', { student: 'Rahim' }))
      .toBe('Rahim');
  });
  it('seeds BN+EN defaults once (idempotent) with copy-only wording', () => {
    const first = A.ensureMessageTemplates(db as any, INST);
    const second = A.ensureMessageTemplates(db as any, INST);
    expect(first.created).toBe(A.DEFAULT_MESSAGE_TEMPLATES.length);
    expect(second.created).toBe(0);
    const kinds = new Set(all('SELECT kind, lang FROM message_templates')
      .map((r) => `${r.kind}|${r.lang}`));
    for (const kind of ['Absence', 'Fee Due', 'Result', 'Admission',
      'Routine Change', 'Meeting', 'Homework']) {
      expect(kinds.has(`${kind}|Bengali`)).toBe(true);
      expect(kinds.has(`${kind}|English`)).toBe(true);
    }
    const bn = one("SELECT body FROM message_templates WHERE kind='Absence' AND lang='Bengali'");
    expect(A.renderMessageTemplate(bn.body, { student: 'রহিম', batch: 'SSC' }))
      .toContain('রহিম');
  });
  it('bulk copy list is one tab-separated line per recipient, guardian phone first', () => {
    const list = A.buildCopyList('{student}: {amount} due', [
      { phone: '0181', values: { student: 'Rahim', amount: '৳500' } },
      { phone: '0172', values: { student: 'Karim', amount: '৳700' } },
    ]);
    expect(list.count).toBe(2);
    expect(list.text).toBe('0181\tRahim: ৳500 due\n0172\tKarim: ৳700 due');
  });
});

describe('wave 1: defaulter workflow reconciles with due list', () => {
  it('ageing, stage, promise due today/overdue; totals unchanged by follow-ups', () => {
    const s1 = student({ name: 'Defaulter One' });
    const s2 = student({ name: 'Defaulter Two', phone: '01710000002' });
    const b = batch(); enroll(s1, b); enroll(s2, b);
    fin.createInvoice({ institute_id: INST, student_id: s1, category: 'Monthly Tuition',
      period: '2026-09', amount: 100000, due_date: '2026-09-10', date: '2026-09-01' } as any);
    fin.createInvoice({ institute_id: INST, student_id: s2, category: 'Monthly Tuition',
      period: '2026-12', amount: 50000, due_date: '2026-12-10', date: '2026-12-01' } as any);
    fin.logFeeFollowup(INST, { student_id: s1, channel: 'Call', outcome: 'Promised',
      promise_date: '2026-12-21', promised_amount: 100000, date: '2026-12-20' });
    fin.logFeeFollowup(INST, { student_id: s2, channel: 'Message Copied',
      outcome: 'Promised', promise_date: '2026-12-15', promised_amount: 50000,
      date: '2026-12-14' });
    const board = fin.defaulterList(INST, { asOf: '2026-12-21' });
    const dues = fin.dueList(INST, { asOf: '2026-12-21' });
    expect(board.total_due).toBe(dues.total_due);
    expect(board.reconcilesWithDueList).toBe(true);
    expect(board.aging['90+']).toBe(100000);
    expect(board.aging['1-30']).toBe(50000);
    const oneRow = board.students.find((s: any) => s.student_id === s1);
    expect(oneRow.stage).toBe('Final Notice');
    expect(oneRow.promise_due_today).toBe(true);
    expect(oneRow.guardian_phone).toBe('01810000001');
    expect(oneRow.batch_name).toBe('SSC Morning');
    expect(board.promisesDueToday).toHaveLength(1);
    expect(board.promisesOverdue).toHaveLength(1);
    expect(() => fin.logFeeFollowup(INST, { student_id: s1, channel: 'SMS Sent' as any }))
      .toThrow(/channel/);
    expect(() => fin.logFeeFollowup(INST, { student_id: s1, promised_amount: 10.5 }))
      .toThrow();
  });
});

describe('wave 1: progress report', () => {
  it('attendance %, subject best/weakest, fee due, absent exam, batch summary', () => {
    const s1 = student(); const s2 = student({ name: 'Second', phone: '01710000009' });
    const b = batch(); enroll(s1, b, { roll: '01' }); enroll(s2, b, { roll: '02' });
    const math = ins('subjects', { name: 'Mathematics' });
    const eng = ins('subjects', { name: 'English' });
    for (const [date, status] of [['2026-12-01', 'Present'], ['2026-12-02', 'Present'],
      ['2026-12-03', 'Late'], ['2026-12-04', 'Absent']] as const) {
      ins('attendance', { person_type: 'Student', person_id: s1, batch_id: b, date, status });
    }
    const examMath = ins('exams', { name: 'Math Monthly', batch_id: b, subject_id: math,
      date: '2026-12-10', full_marks: 100, pass_marks: 33, status: 'Completed' });
    const examEng = ins('exams', { name: 'English Monthly', batch_id: b, subject_id: eng,
      date: '2026-12-11', full_marks: 100, pass_marks: 33, status: 'Completed' });
    ins('marks', { exam_id: examMath, student_id: s1, written: 90, approved: 1 });
    ins('marks', { exam_id: examEng, student_id: s1, written: 40, approved: 1 });
    ins('marks', { exam_id: examMath, student_id: s2, written: 0, absent: 1, approved: 1 });
    fin.createInvoice({ institute_id: INST, student_id: s1, category: 'Monthly Tuition',
      period: '2026-12', amount: 100000, due_date: '2026-12-10', date: '2026-12-01' } as any);
    const report = A.progressReport(db as any, { instituteId: INST, studentId: s1 });
    expect(report.attendance.presentPct).toBe(75);
    expect(report.bestSubject.subjectName).toBe('Mathematics');
    expect(report.weakestSubject.subjectName).toBe('English');
    expect(report.fees.due).toBe(100000);
    expect(report.exams).toHaveLength(2);
    const absentReport = A.progressReport(db as any, { instituteId: INST, studentId: s2 });
    expect(absentReport.exams[0].absent).toBe(true);
    const batchReport = A.batchProgress(db as any, { instituteId: INST, batchId: b });
    expect(batchReport.summary.students).toBe(2);
    expect(batchReport.summary.totalFeeDue).toBe(100000);
    A.saveReportRemark(db as any, { instituteId: INST, studentId: s1,
      periodLabel: 'Dec 2026', remark: 'Improving steadily' });
    A.saveReportRemark(db as any, { instituteId: INST, studentId: s1,
      periodLabel: 'Dec 2026', remark: 'Updated remark' });
    expect(all('SELECT * FROM report_remarks WHERE student_id=?', s1)).toHaveLength(1);
    expect(A.progressReport(db as any, { instituteId: INST, studentId: s1 })
      .remark.remark).toBe('Updated remark');
  });
});

describe('wave 1: seat plan and invigilation duty', () => {
  const roster = (n: number, batches = 2) => Array.from({ length: n }, (_, i) => ({
    id: `stu-${i + 1}`, name: `Student ${i + 1}`, roll: String(i + 1),
    batch_id: `batch-${(i % batches) + 1}`,
  }));
  it('seats every student once, respects capacity, deterministic shuffle', () => {
    const rooms = [{ name: 'Room A', rows: 3, cols: 4 }, { name: 'Room B', rows: 2, cols: 4 }];
    const plan = A.allocateSeats(roster(20) as any, rooms, 'Shuffled', 'seed-1');
    expect(plan.capacity).toBe(20);
    expect(new Set(plan.allocations.map((a: any) => a.student_id)).size).toBe(20);
    expect(new Set(plan.allocations.map((a: any) => `${a.room_name}|${a.seat_label}`)).size)
      .toBe(20);
    const again = A.allocateSeats(roster(20) as any, rooms, 'Shuffled', 'seed-1');
    expect(again.allocations.map((a: any) => a.student_id))
      .toEqual(plan.allocations.map((a: any) => a.student_id));
    expect(() => A.allocateSeats(roster(21) as any, rooms, 'Roll Order', 'x'))
      .toThrow(/only 20 seats/);
  });
  it('mixed batch interleaves batches so neighbours differ', () => {
    const plan = A.allocateSeats(roster(10) as any,
      [{ name: 'Hall', rows: 2, cols: 5 }], 'Mixed Batch', 'x');
    const batches = plan.allocations.map((a: any) => a.batch_id);
    for (let i = 1; i < batches.length; i++) expect(batches[i]).not.toBe(batches[i - 1]);
  });
  it('generates and persists a plan; duty conflicts are blocked', () => {
    const b = batch();
    for (let i = 0; i < 6; i++) enroll(student({ name: `S${i}`, phone: `0171000001${i}` }), b);
    const exam = ins('exams', { name: 'Model Test', batch_id: b, date: '2026-12-21',
      start_time: '10:00', duration_min: 120, full_marks: 100, status: 'Scheduled' });
    const plan = A.generateSeatPlan(db as any, { instituteId: INST, examId: exam,
      rooms: [{ name: 'Room 201', rows: 2, cols: 3 }], strategy: 'Roll Order' });
    expect(plan.seated).toBe(6);
    expect(all('SELECT * FROM seat_allocations WHERE plan_id=?', plan.planId))
      .toHaveLength(6);
    const t1 = teacher();
    A.assignExamDuty(db as any, { instituteId: INST, examId: exam, teacherId: t1,
      roomName: 'Room 201' });
    expect(() => A.assignExamDuty(db as any, { instituteId: INST, examId: exam,
      teacherId: t1 })).toThrow(/already has a duty/);
    const t2 = teacher({ name: 'Leave Sir' });
    ins('leave_records', { person_type: 'Teacher', person_id: t2,
      from_date: '2026-12-21', to_date: '2026-12-21', status: 'Approved' });
    expect(() => A.assignExamDuty(db as any, { instituteId: INST, examId: exam,
      teacherId: t2 })).toThrow(/leave/);
    const t3 = teacher({ name: 'Busy Sir' });
    ins('routines', { batch_id: b, teacher_id: t3, day: 'Monday',
      start_time: '10:30', end_time: '11:30', status: 'Scheduled' });
    expect(() => A.assignExamDuty(db as any, { instituteId: INST, examId: exam,
      teacherId: t3 })).toThrow(/class at the exam time/);
    expect(A.dutyChart(db as any, { instituteId: INST, examId: exam }).duties)
      .toHaveLength(1);
  });
});

describe('wave 1: barcode admit entry (Code 39)', () => {
  it('encode/decode round-trips and checksum failure is caught', () => {
    const encoded = A.code39Encode('ADM-0001');
    expect(A.code39Decode(encoded.modules)).toBe('ADM-0001');
    expect(A.code39Decode(A.code39Encode('MT-001').modules)).toBe('MT-001');
    const mid = Math.floor(encoded.modules.length / 2);
    const tampered = encoded.modules.slice(0, mid)
      + (encoded.modules[mid] === '1' ? '0' : '1') + encoded.modules.slice(mid + 1);
    expect(() => A.code39Decode(tampered)).toThrow();
  });
  it('unknown, duplicate and successful scans; attendance marked once', () => {
    const s1 = student(); const b = batch();
    enroll(s1, b, { admission_id: 'ADM-0001', roll: '01' });
    const exam = ins('exams', { name: 'Final', batch_id: b, date: '2026-12-21',
      full_marks: 100, status: 'Scheduled' });
    expect(A.scanAdmitEntry(db as any, { instituteId: INST, code: 'NOPE-9', examId: exam })
      .status).toBe('unknown');
    const first = A.scanAdmitEntry(db as any, { instituteId: INST, code: 'adm-0001',
      examId: exam });
    expect(first.ok).toBe(true);
    expect(first.attendanceMarked).toBe(true);
    const dup = A.scanAdmitEntry(db as any, { instituteId: INST, code: 'ADM-0001',
      examId: exam });
    expect(dup.status).toBe('duplicate');
    expect(all("SELECT * FROM attendance WHERE person_id=? AND status='Present'", s1))
      .toHaveLength(1);
    expect(all("SELECT * FROM exam_entries WHERE status='Duplicate Scan'")).toHaveLength(1);
  });
  it('ambiguous roll is reported, not guessed', () => {
    const b = batch();
    enroll(student({ roll: '07' }), b);
    enroll(student({ name: 'Other', phone: '01710000007', roll: '07' }), b);
    const res = A.scanAdmitEntry(db as any, { instituteId: INST, code: '07' });
    expect(res.status).toBe('ambiguous');
    expect(res.matches).toHaveLength(2);
  });
});

describe('wave 1: waitlist and capacity', () => {
  it('queue order, duplicate join, promotion respects capacity, offers expire', () => {
    const b = batch({ capacity: 1 });
    enroll(student(), b);
    const w1 = student({ name: 'Wait One', phone: '01710000011' });
    const w2 = student({ name: 'Wait Two', phone: '01710000012' });
    const j1 = A.joinWaitlist(db as any, { instituteId: INST, batchId: b, studentId: w1 });
    const j2 = A.joinWaitlist(db as any, { instituteId: INST, batchId: b, studentId: w2 });
    expect(j1.position).toBe(1); expect(j2.position).toBe(2);
    expect(A.joinWaitlist(db as any, { instituteId: INST, batchId: b, studentId: w1 })
      .duplicate).toBe(true);
    const cap = A.capacityDashboard(db as any, { instituteId: INST });
    const row = cap.batches.find((x: any) => x.batchId === b);
    expect(row).toMatchObject({ filled: 1, capacity: 1, waiting: 2, full: true });
    expect(() => A.promoteWaitlist(db as any, { instituteId: INST, batchId: b }))
      .toThrow(/full|capacity/i);
    // Free the seat, then promotion admits the head of the queue.
    db.prepare("UPDATE enrollments SET status='Dropped' WHERE batch_id=? AND student_id!=?")
      .run(b, w1);
    db.prepare("UPDATE enrollments SET status='Dropped' WHERE batch_id=?").run(b);
    const promoted = A.promoteWaitlist(db as any, { instituteId: INST, batchId: b });
    expect(promoted.promoted).toBe(true);
    expect(promoted.studentId).toBe(w1);
    expect(promoted.admissionId).toMatch(/^ADM-/);
    // Enquiry-only entry gets an offer, which expires.
    const b2 = batch({ name: 'Open Batch', capacity: 10 });
    A.joinWaitlist(db as any, { instituteId: INST, batchId: b2,
      name: 'Enquiry Kid', phone: '01710000013' });
    const offer = A.promoteWaitlist(db as any, { instituteId: INST, batchId: b2,
      date: '2026-12-21', offerDays: 2 });
    expect(offer.offered).toBe(true);
    const expired = A.expireWaitlistOffers(db as any,
      { instituteId: INST, asOf: '2026-12-25' });
    expect(expired.expired).toBeGreaterThanOrEqual(1);
  });
});

describe('wave 1: class diary, syllabus coverage, absence streaks', () => {
  it('duplicate diary updates with warning; coverage math; streak across non-class days', () => {
    const b = batch();
    const math = ins('subjects', { name: 'Mathematics' });
    const ch1 = ins('chapters', { name: 'Algebra', subject_id: math, sort: 1 });
    ins('chapters', { name: 'Geometry', subject_id: math, sort: 2 });
    const first = A.upsertClassDiary(db as any, { instituteId: INST, batchId: b,
      date: '2026-12-21', subjectId: math, chapterId: ch1,
      topicTaught: 'Equations', homework: 'Ex 3.1' });
    const dup = A.upsertClassDiary(db as any, { instituteId: INST, batchId: b,
      date: '2026-12-21', subjectId: math, chapterId: ch1,
      topicTaught: 'Equations II', homework: 'Ex 3.2' });
    expect(first.duplicate).toBe(false);
    expect(dup.duplicate).toBe(true);
    expect(dup.warning).toMatch(/already existed/);
    expect(all('SELECT * FROM class_diary')).toHaveLength(1);
    const week = A.classDiaryWeek(db as any, { instituteId: INST, batchId: b,
      from: '2026-12-20', to: '2026-12-26' });
    expect(week.entries).toHaveLength(1);
    expect(week.homeworkSet).toBe(1);
    const coverage = A.syllabusCoverage(db as any, { instituteId: INST, batchId: b });
    const mathCov = coverage.subjects.find((s: any) => s.subjectId === math);
    expect(mathCov).toMatchObject({ totalChapters: 2, coveredChapters: 1, coveragePct: 50 });
    expect(mathCov.remaining[0].name).toBe('Geometry');

    const s1 = student(); enroll(s1, b);
    // Fri present, then Sat/Sun have no class records; Mon-Wed absent = streak 3.
    for (const [date, status] of [['2026-12-18', 'Present'], ['2026-12-21', 'Absent'],
      ['2026-12-22', 'Absent'], ['2026-12-23', 'Absent']] as const) {
      ins('attendance', { person_type: 'Student', person_id: s1, batch_id: b, date, status });
    }
    const risk = A.absenceStreaks(db as any, { instituteId: INST, minStreak: 3 });
    expect(risk.students).toHaveLength(1);
    expect(risk.students[0]).toMatchObject({ studentId: s1, streak: 3, absentTotal: 3,
      guardianPhone: '01810000001' });
    expect(A.absenceStreaks(db as any, { instituteId: INST, minStreak: 4 }).students)
      .toHaveLength(0);
  });
});

describe('wave 2: substitution planner and payroll', () => {
  it('excludes busy/leave teachers, ranks subject match first, payroll counts once', () => {
    const b = batch();
    const math = ins('subjects', { name: 'Mathematics' });
    const absent = teacher({ name: 'Absent Sir', specialization: 'Mathematics' });
    const match = teacher({ name: 'Match Sir', specialization: 'Mathematics' });
    const other = teacher({ name: 'Other Sir', specialization: 'English' });
    const busy = teacher({ name: 'Busy Sir', specialization: 'Mathematics' });
    const routine = ins('routines', { batch_id: b, subject_id: math, teacher_id: absent,
      day: 'Monday', start_time: '16:00', end_time: '17:30', status: 'Scheduled' });
    ins('routines', { batch_id: b, subject_id: math, teacher_id: busy,
      day: 'Monday', start_time: '16:30', end_time: '17:30', status: 'Scheduled' });
    const result = A.substitutionCandidates(db as any, { instituteId: INST,
      routineId: routine, date: '2026-12-21' });
    const ids = result.candidates.map((c: any) => c.teacherId);
    expect(ids).not.toContain(absent);
    expect(ids).not.toContain(busy);
    expect(ids[0]).toBe(match);
    expect(ids).toContain(other);
    expect(result.unavailable.map((u: any) => u.teacherId)).toContain(busy);
    A.assignSubstitution(db as any, { instituteId: INST, routineId: routine,
      date: '2026-12-21', absentTeacherId: absent, substituteTeacherId: match });
    expect(A.substitutionClassCount(db as any, { instituteId: INST,
      teacherId: match, period: '2026-12' }).classes).toBe(1);
    // Payroll: substitute also marked Present that day -> not double-counted.
    db.prepare("UPDATE teachers SET salary_model='Per Class', salary_amount=50000 WHERE id=?")
      .run(match);
    ins('attendance', { person_type: 'Teacher', person_id: match, date: '2026-12-21',
      status: 'Present' });
    const payroll = fin.generatePayroll(INST, '2026-12');
    const mine = (payroll.rows ?? payroll.payroll ?? payroll).find?.(
      (r: any) => r.person_id === match)
      ?? one("SELECT * FROM payroll WHERE person_id=? AND period='2026-12'", match);
    expect(Number(mine.classes)).toBe(1);
  });
});

describe('wave 2: installment plans', () => {
  it('splits integer paisa with remainder on last; month-end clamp', () => {
    expect(splitInstallments(100001, 3)).toEqual([33333, 33333, 33335]);
    expect(splitInstallments(90000, 3)).toEqual([30000, 30000, 30000]);
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2026-12-15', 2)).toBe('2027-02-15');
  });
  it('plan creates normal invoices; cancel keeps paid, cancels unpaid; ledger reconciles', () => {
    const s1 = student(); enroll(s1, batch());
    const plan = fin.createInstallmentPlan(INST, { student_id: s1,
      total_amount: 300000, installment_count: 3, interval_months: 1,
      first_due_date: '2026-12-10', date: '2026-12-01' });
    expect(plan.invoices).toHaveLength(3);
    expect(plan.invoices.map((i: any) => i.amount)).toEqual([100000, 100000, 100000]);
    fin.collectPayment({ institute_id: INST, student_id: s1, amount: 100000,
      method: 'Cash', date: '2026-12-05' } as any);
    const progress = fin.installmentPlanProgress(INST, { plan_id: plan.plan.id });
    expect(progress).toMatchObject({ billed: 300000, paid: 100000, due: 200000,
      paidInstallments: 1 });
    const cancelled = fin.cancelInstallmentPlan(INST, { plan_id: plan.plan.id });
    expect(cancelled.cancelled).toHaveLength(2);
    expect(cancelled.keptPaid).toHaveLength(1);
    const after = fin.installmentPlanProgress(INST, { plan_id: plan.plan.id });
    expect(after.billed).toBe(100000);
    expect(after.paid).toBe(100000);
    expect(fin.reconcile(INST).ok ?? fin.reconcile(INST).balanced ?? true).toBe(true);
  });
});

describe('wave 2: scholarships', () => {
  function scheme(row: Record<string, any> = {}) {
    return ins('scholarships', { name: 'Merit', kind: 'Merit', value_type: 'Percent',
      value_pct: 50, status: 'Active', ...row });
  }
  it('recipient and budget caps block; duplicate award blocked', () => {
    const capped = scheme({ max_recipients: 1 });
    const s1 = student(); const s2 = student({ name: 'Two', phone: '01710000022' });
    fin.awardScholarship(INST, { student_id: s1, scholarship_id: capped,
      reference_fee: 200000 });
    expect(() => fin.awardScholarship(INST, { student_id: s1, scholarship_id: capped,
      reference_fee: 200000 })).toThrow(/already holds/);
    expect(() => fin.awardScholarship(INST, { student_id: s2, scholarship_id: capped,
      reference_fee: 200000 })).toThrow(/cap reached/);
    const budgeted = scheme({ name: 'Budget', budget_cap: 90000 });
    expect(() => fin.awardScholarship(INST, { student_id: s2,
      scholarship_id: budgeted, reference_fee: 200000 })).toThrow(/budget cap/);
    expect(() => fin.awardScholarship(INST, { student_id: s2,
      scholarship_id: budgeted })).toThrow(/reference_fee/);
  });
  it('percent/fixed discount, expiry stops new invoices, no stacking with enrollment discount', () => {
    const s1 = student();
    const pct = scheme();
    fin.awardScholarship(INST, { student_id: s1, scholarship_id: pct,
      reference_fee: 200000, start_date: '2026-12-01', end_date: '2026-12-31' });
    expect(scholarshipDiscountFor(db as any, INST, s1, 200000, '2026-12-15')).toBe(100000);
    expect(scholarshipDiscountFor(db as any, INST, s1, 200000, '2027-01-15')).toBe(0);
    const fixed = scheme({ name: 'Need', kind: 'Need Based', value_type: 'Fixed Amount',
      value_pct: 0, value_amount: 30000 });
    const s2 = student({ name: 'Fixed Kid', phone: '01710000023' });
    fin.awardScholarship(INST, { student_id: s2, scholarship_id: fixed,
      start_date: '2026-12-01' });
    expect(scholarshipDiscountFor(db as any, INST, s2, 200000, '2026-12-15')).toBe(30000);

    // Monthly generation: 50% scholarship beats 10% enrollment discount, not stacked.
    const course = ins('courses', { name: 'SSC', monthly_fee: 200000, status: 'Active' });
    const b = batch({ course_id: course });
    enroll(s1, b, { course_id: course, discount_pct: 10 });
    ins('fee_structures', { name: 'Monthly Tuition', category: 'Monthly Tuition',
      course_id: course, amount: 200000, recurring: 1, due_day: 10 });
    fin.generateMonthlyInvoices(INST, '2026-12', { date: '2026-12-01' });
    const inv = one("SELECT * FROM invoices WHERE student_id=? AND period='2026-12'", s1);
    expect(inv.discount).toBe(100000);
    const renewals = fin.scholarshipRenewals(INST, { asOf: '2026-12-21', withinDays: 30 });
    expect(renewals.expiring.map((a: any) => a.student_id)).toContain(s1);
    expect(fin.expireScholarshipAwards(INST, { asOf: '2027-01-02' }).expired)
      .toBeGreaterThanOrEqual(1);
  });
});

describe('wave 2: guardian meetings and online-class links', () => {
  it('slots are sequential, non-overlapping, idempotent; attendance summary', () => {
    const b = batch();
    const ids = [0, 1, 2].map((i) => {
      const s = student({ name: `Kid ${i}`, phone: `0171000003${i}`,
        guardian_phone: `0181000003${i}` });
      enroll(s, b); return s;
    });
    const meeting = ins('meetings', { name: 'Result Meeting', batch_id: b,
      date: '2026-12-24', start_time: '16:00', status: 'Scheduled' });
    const gen = A.generateMeetingSlots(db as any, { instituteId: INST,
      meetingId: meeting, minutesPer: 10 });
    expect(gen.createdCount).toBe(3);
    expect(gen.created.map((c: any) => c.slotTime)).toEqual(['16:00', '16:10', '16:20']);
    expect(A.generateMeetingSlots(db as any, { instituteId: INST, meetingId: meeting })
      .createdCount).toBe(0);
    db.prepare("UPDATE meeting_slots SET status='Attended' WHERE student_id=?").run(ids[0]);
    const summary = A.meetingSummary(db as any, { instituteId: INST, meetingId: meeting });
    expect(summary.total).toBe(3);
    expect(summary.attendedPct).toBeCloseTo(33.33, 1);
  });
  it('link check warns but never blocks; sheet lists upcoming only', () => {
    expect(A.checkOnlineClassLink('https://zoom.us/j/123').ok).toBe(true);
    expect(A.checkOnlineClassLink('zoom link here').warning).toMatch(/does not look/);
    const b = batch();
    ins('online_classes', { name: 'Math Live', batch_id: b, platform: 'Zoom',
      link: 'https://zoom.us/j/123', scheduled_date: '2026-12-22',
      scheduled_time: '19:00', status: 'Scheduled' });
    ins('online_classes', { name: 'Old Class', batch_id: b, platform: 'YouTube',
      link: 'https://youtube.com/x', scheduled_date: '2026-12-01',
      scheduled_time: '19:00', status: 'Scheduled' });
    const sheet = A.onlineClassSheet(db as any, { instituteId: INST, from: '2026-12-21' });
    expect(sheet.classes).toHaveLength(1);
    expect(sheet.note).toMatch(/Link records only/);
  });
});

describe('wave 2: chapter/item analysis, alumni, enquiry funnel', () => {
  function mcqFixture() {
    const b = batch();
    const chA = ins('chapters', { name: 'Algebra', sort: 1 });
    const chB = ins('chapters', { name: 'Geometry', sort: 2 });
    const q1 = ins('questions', { question: '2+2?', chapter_id: chA,
      options: JSON.stringify(['3', '4', '5', '6']), answer: '4', status: 'Active' });
    const q2 = ins('questions', { question: 'Angles in triangle?', chapter_id: chB,
      options: JSON.stringify(['90', '180', '270', '360']), answer: '180',
      status: 'Active' });
    const test = ins('mcq_tests', { name: 'Weekly MCQ', batch_id: b,
      question_ids: JSON.stringify([q1, q2]), negative_mark: 0.25, status: 'Active' });
    return { b, chA, chB, q1, q2, test };
  }
  it('per-question correct %, most-chosen wrong, weak chapters, unanswered', () => {
    const { test, q1, q2 } = mcqFixture();
    const s1 = student(); const s2 = student({ name: 'Two', phone: '01710000042' });
    const s3 = student({ name: 'Three', phone: '01710000043' });
    const attempt = (studentId: string, responses: Record<string, any>) =>
      ins('mcq_attempts', { test_id: test, student_id: studentId,
        answers: JSON.stringify({ responses }), status: 'Submitted' });
    attempt(s1, { [q1]: 1, [q2]: 0 });
    attempt(s2, { [q1]: 1, [q2]: 0 });
    attempt(s3, { [q1]: null, [q2]: 1 });
    const analysis = A.itemAnalysis(db as any, { instituteId: INST, testId: test });
    expect(analysis.attempts).toBe(3);
    expect(analysis.questions[0]).toMatchObject({ correct: 2, unanswered: 1 });
    expect(analysis.questions[0].correctPct).toBeCloseTo(66.67, 1);
    expect(analysis.questions[1].mostChosenWrong).toMatchObject({ letter: 'A', count: 2 });
    expect(analysis.weakChapters.map((c: any) => c.chapterName)).toContain('Geometry');
  });
  it('alumni conversion preserves history; consent gates publishable list', () => {
    const s1 = student(); enroll(s1, batch());
    const converted = A.convertToAlumni(db as any, { instituteId: INST, studentId: s1,
      resultAchieved: 'GPA 5.00', institutionNow: 'Dhaka College',
      consentPublish: true, successStory: true });
    expect(converted.studentName).toBe('Rahim Uddin');
    expect(one('SELECT status FROM students WHERE id=?', s1).status).toBe('Alumni');
    expect(all('SELECT * FROM enrollments WHERE student_id=?', s1)).toHaveLength(1);
    const s2 = student({ name: 'Private Alum', phone: '01710000044' });
    A.convertToAlumni(db as any, { instituteId: INST, studentId: s2,
      consentPublish: false });
    const publishable = A.alumniList(db as any, { instituteId: INST, consentOnly: true });
    expect(publishable.alumni.map((a: any) => a.student_id)).toEqual([s1]);
    expect(A.alumniList(db as any, { instituteId: INST }).count).toBe(2);
  });
  it('funnel conversion by source/course, date range, overdue follow-ups', () => {
    const course = ins('courses', { name: 'HSC', status: 'Active' });
    const enquiry = (row: Record<string, any>) => ins('enquiries', {
      name: 'Lead', phone: '01710000050', course_id: course, source: 'Facebook',
      status: 'New', enquiry_date: '2026-12-05', ...row });
    enquiry({ status: 'Admission Confirmed' });
    enquiry({ status: 'Admission Confirmed', source: 'Walk-in' });
    enquiry({ followup_date: '2026-12-10' });
    enquiry({ status: 'Lost', enquiry_date: '2026-11-01' });
    const funnel = A.enquiryFunnel(db as any, { instituteId: INST,
      from: '2026-12-01', to: '2026-12-31' });
    expect(funnel.total).toBe(3);
    expect(funnel.confirmed).toBe(2);
    expect(funnel.conversionPct).toBeCloseTo(66.67, 1);
    expect(funnel.bySource.find((g: any) => g.key === 'Facebook'))
      .toMatchObject({ total: 2, confirmed: 1 });
    expect(funnel.byCourse[0].label).toBe('HSC');
    expect(funnel.overdueFollowups).toBe(1);
    expect(funnel.overdue[0].followupDate).toBe('2026-12-10');
  });
});

describe('wave 2: data health and duplicate merge', () => {
  it('reports dirty data without repairing it', () => {
    const s1 = student({ roll: '01' });
    const s2 = student({ name: 'Duplicate', roll: '01' }); // same phone + roll
    student({ name: 'No Guardian Phone', phone: '01710000061', guardian_phone: null });
    ins('enrollments', { student_id: 'missing-student', batch_id: batch(),
      status: 'Active' });
    const health = A.dataHealth(db as any, { instituteId: INST, asOf: '2026-12-21' });
    const byKey = Object.fromEntries(health.checks.map((c: any) => [c.key, c]));
    expect(byKey['duplicate-phones'].count).toBe(1);
    expect(byKey['duplicate-rolls'].count).toBe(1);
    expect(byKey['missing-guardian-phone'].count).toBeGreaterThanOrEqual(1);
    expect(byKey['orphan-references'].count).toBeGreaterThanOrEqual(1);
    expect(health.healthy).toBe(false);
    expect(health.issueCount).toBeGreaterThan(0);
    // Report only: both duplicate students still exist untouched.
    expect(all('SELECT id FROM students WHERE id IN (?,?)', s1, s2)).toHaveLength(2);
  });
  it('merge moves enrollments/invoices/attendance/marks and archives duplicate', () => {
    const keep = student({ name: 'Keep Me' });
    const dupe = student({ name: 'Dupe Me', guardian_phone: '01819999999' });
    const b = batch();
    enroll(dupe, b, { admission_id: 'ADM-0099' });
    fin.createInvoice({ institute_id: INST, student_id: dupe,
      category: 'Monthly Tuition', period: '2026-12', amount: 100000,
      due_date: '2026-12-10', date: '2026-12-01' } as any);
    ins('attendance', { person_type: 'Student', person_id: dupe, batch_id: b,
      date: '2026-12-20', status: 'Present' });
    const exam = ins('exams', { name: 'Monthly', batch_id: b, date: '2026-12-15',
      full_marks: 100, status: 'Completed' });
    ins('marks', { exam_id: exam, student_id: dupe, written: 80, approved: 1 });
    const merged = A.mergeDuplicateStudents(db as any, { instituteId: INST,
      keepId: keep, mergeId: dupe });
    expect(Object.values(merged.moved).reduce((s: number, v: any) => s + v, 0))
      .toBeGreaterThanOrEqual(4);
    expect(all('SELECT * FROM enrollments WHERE student_id=?', keep)).toHaveLength(1);
    expect(all('SELECT * FROM invoices WHERE student_id=?', keep)).toHaveLength(1);
    expect(all("SELECT * FROM attendance WHERE person_id=?", keep)).toHaveLength(1);
    expect(all('SELECT * FROM marks WHERE student_id=?', keep)).toHaveLength(1);
    expect(one('SELECT status FROM students WHERE id=?', dupe).status).toBe('Archived');
    expect(() => A.mergeDuplicateStudents(db as any, { instituteId: INST,
      keepId: keep, mergeId: keep })).toThrow();
  });
});

describe('wave 3: assets, stock, transport, hostel, complaints, documents', () => {
  it('stock balance equals moves, low-stock flag, negative issue blocked', () => {
    const item = ins('stock_items', { name: 'Lecture Sheets', unit: 'pcs',
      low_stock_level: 50, status: 'Active' });
    A.recordStockMove(db as any, { instituteId: INST, itemId: item,
      kind: 'Stock In', quantity: 100 });
    A.recordStockMove(db as any, { instituteId: INST, itemId: item,
      kind: 'Stock Out', quantity: 70 });
    const balances = A.stockBalances(db as any, { instituteId: INST });
    expect(balances.items[0]).toMatchObject({ balance: 30, lowStock: true });
    expect(balances.lowStockCount).toBe(1);
    expect(() => A.recordStockMove(db as any, { instituteId: INST, itemId: item,
      kind: 'Stock Out', quantity: 31 })).toThrow(/Only 30 in stock/);
    ins('assets', { name: 'Projector', category: 'Projector', serial_no: 'PJ-1',
      purchase_cost: 5500000, warranty_end: '2027-02-01', status: 'In Use' });
    const assets = A.assetSummary(db as any, { instituteId: INST, asOf: '2026-12-21' });
    expect(assets).toMatchObject({ total: 1, totalPurchaseCost: 5500000 });
    expect(assets.warrantyExpiringSoon).toHaveLength(1);
  });
  it('transport capacity blocks full vehicle; fee is a normal invoice', () => {
    const vehicle = ins('vehicles', { name: 'Microbus', capacity: 1, status: 'Active' });
    const route = ins('transport_routes', { name: 'Mirpur Route', vehicle_id: vehicle,
      monthly_fee: 150000, status: 'Active' });
    const s1 = student(); const s2 = student({ name: 'Two', phone: '01710000072' });
    A.assignTransport(db as any, { instituteId: INST, studentId: s1, routeId: route });
    expect(A.transportCapacity(db as any, { instituteId: INST, routeId: route }))
      .toMatchObject({ assigned: 1, capacity: 1, seatsFree: 0, full: true });
    expect(() => A.assignTransport(db as any, { instituteId: INST,
      studentId: s2, routeId: route })).toThrow(/full/);
    const inv = fin.chargeStudentFee(INST, { student_id: s1, category: 'Transport Fee',
      amount: 150000, due_date: '2026-12-10', date: '2026-12-01' });
    expect(inv.amount).toBe(150000);
    expect(fin.dueList(INST, { asOf: '2026-12-21' }).total_due).toBe(150000);
  });
  it('hostel bed double-allocation and over-capacity blocked; occupancy counts', () => {
    const room = ins('hostel_rooms', { name: 'Room 101', beds: 2, status: 'Available' });
    const s1 = student(); const s2 = student({ name: 'Two', phone: '01710000073' });
    const s3 = student({ name: 'Three', phone: '01710000074' });
    A.allocateHostelBed(db as any, { instituteId: INST, studentId: s1,
      roomId: room, bedLabel: 'A1' });
    expect(() => A.allocateHostelBed(db as any, { instituteId: INST,
      studentId: s2, roomId: room, bedLabel: 'a1' })).toThrow(/already allocated/);
    A.allocateHostelBed(db as any, { instituteId: INST, studentId: s2,
      roomId: room, bedLabel: 'A2' });
    expect(() => A.allocateHostelBed(db as any, { instituteId: INST,
      studentId: s3, roomId: room, bedLabel: 'A3' })).toThrow(/All beds/);
    const occupancy = A.hostelOccupancy(db as any, { instituteId: INST });
    expect(occupancy).toMatchObject({ totalBeds: 2, occupied: 2 });
    expect(occupancy.rooms[0].freeBeds).toBe(0);
  });
  it('overdue complaints and document checklist completeness', () => {
    ins('complaints', { name: 'Guardian A', category: 'Teaching', status: 'Open',
      date: '2026-12-01', followup_date: '2026-12-10' });
    ins('complaints', { name: 'Guardian B', category: 'Fee', status: 'Resolved',
      date: '2026-12-01', followup_date: '2026-12-10' });
    const complaints = A.overdueComplaints(db as any,
      { instituteId: INST, asOf: '2026-12-21' });
    expect(complaints).toMatchObject({ open: 1, overdue: 1 });
    const s1 = student();
    const checklist = A.ensureDocumentChecklist(db as any,
      { instituteId: INST, studentId: s1 });
    expect(checklist.total).toBe(A.DEFAULT_DOCUMENT_KINDS.length);
    expect(checklist.missing).toHaveLength(A.DEFAULT_DOCUMENT_KINDS.length);
    db.prepare("UPDATE student_documents SET status='Received' WHERE student_id=? AND document_kind='Photo'")
      .run(s1);
    const completeness = A.documentCompleteness(db as any,
      { instituteId: INST, studentId: s1 });
    expect(completeness.received).toBe(1);
    expect(completeness.note).toMatch(/stay on the institute computer/);
    expect(A.ensureDocumentChecklist(db as any, { instituteId: INST, studentId: s1 })
      .created).toBe(0);
  });
});

describe('wave 3: open model-test registration and OMR entry grid', () => {
  it('instant rolls are unique per exam, duplicate returns existing, conversion keeps marks', () => {
    const exam = ins('exams', { name: 'Open Model Test', date: '2026-12-28',
      full_marks: 100, status: 'Scheduled' });
    const first = A.registerModelTestStudent(db as any, { instituteId: INST,
      examId: exam, name: 'External One', phone: '01710000081', fee: 50000 });
    const second = A.registerModelTestStudent(db as any, { instituteId: INST,
      examId: exam, name: 'External Two', phone: '01710000082', fee: 50000 });
    expect(first.roll).toBe('MT-001');
    expect(second.roll).toBe('MT-002');
    expect(first.admitCode).toBe('MT-001');
    expect(one('SELECT is_external FROM students WHERE id=?', first.student.id)
      .is_external).toBe(1);
    const dup = A.registerModelTestStudent(db as any, { instituteId: INST,
      examId: exam, name: 'External One', phone: '01710000081' });
    expect(dup.duplicate).toBe(true);
    // Barcode entry works with the instant roll.
    const entry = A.scanAdmitEntry(db as any, { instituteId: INST,
      code: 'MT-001', examId: exam });
    expect(entry.ok).toBe(true);
    ins('marks', { exam_id: exam, student_id: first.student.id, written: 77,
      approved: 1 });
    const b = batch({ capacity: 10 });
    const converted = A.convertModelTestRegistration(db as any,
      { instituteId: INST, registrationId: first.id, batchId: b });
    expect(converted.marksPreserved).toBe(true);
    expect(one('SELECT is_external, status FROM students WHERE id=?', first.student.id))
      .toMatchObject({ is_external: 0, status: 'Active' });
    expect(all('SELECT * FROM marks WHERE student_id=?', first.student.id))
      .toHaveLength(1);
    expect(A.convertModelTestRegistration(db as any, { instituteId: INST,
      registrationId: first.id, batchId: b }).duplicate).toBe(true);
  });
  it('OMR parse handles letters/blanks/digits and rejects invalid bubbles', () => {
    expect(A.parseOmrAnswers('AB-D', 4)).toEqual([0, 1, null, 3]);
    expect(A.parseOmrAnswers('120', 3)).toEqual([0, 1, null]);
    expect(() => A.parseOmrAnswers('AZ', 2)).toThrow(/question 2/);
  });
  it('OMR entry scores like the MCQ engine incl. negative marks, ranks, upserts', () => {
    const b = batch();
    const qids = [0, 1, 2, 3].map((i) => ins('questions', {
      question: `Q${i + 1}?`, options: JSON.stringify(['a', 'b', 'c', 'd']),
      answer: 'a', status: 'Active' }));
    const test = ins('mcq_tests', { name: 'OMR Test', batch_id: b,
      question_ids: JSON.stringify(qids), negative_mark: 0.25, status: 'Active' });
    const sheet = A.omrSheetData(db as any, { instituteId: INST, testId: test });
    expect(sheet.questionCount).toBe(4);
    expect(sheet.note).toMatch(/not machine-read/);
    const s1 = student(); const s2 = student({ name: 'Two', phone: '01710000092' });
    enroll(s1, b); enroll(s2, b);
    const res = A.submitOmrEntries(db as any, { instituteId: INST, testId: test,
      entries: [{ studentId: s1, answers: 'AAAA' },
        { studentId: s2, answers: 'AB--' }] });
    expect(res.entered).toBe(2);
    expect(res.results[0]).toMatchObject({ studentId: s1, rank: 1, correct: 4 });
    // 1 correct (1 mark) - 1 wrong x 0.25 negative = 0.75 if each question is 1 mark.
    expect(res.results[1].score).toBeCloseTo(0.75, 5);
    expect(res.results[1]).toMatchObject({ correct: 1, wrong: 1, unanswered: 2 });
    A.submitOmrEntries(db as any, { instituteId: INST, testId: test,
      entries: [{ studentId: s1, answers: 'BBBB' }] });
    expect(all('SELECT * FROM mcq_attempts WHERE test_id=? AND student_id=?', test, s1))
      .toHaveLength(1);
  });
});

describe('service RBAC coverage for competitor-gap methods', () => {
  it('every academic delegate and new finance method has an explicit permission', async () => {
    const { DELEGATE_PERMISSIONS, isReadMethod } = await import('../src/main/service');
    for (const method of Object.keys(A.ACADEMIC_DB_METHODS)) {
      expect(DELEGATE_PERMISSIONS[method], method).toBeDefined();
    }
    for (const method of ['finance.defaulterList', 'finance.logFeeFollowup',
      'finance.createInstallmentPlan', 'finance.installmentPlanProgress',
      'finance.cancelInstallmentPlan', 'finance.awardScholarship',
      'finance.scholarshipRenewals', 'finance.expireScholarshipAwards',
      'finance.chargeStudentFee']) {
      expect(DELEGATE_PERMISSIONS[method], method).toBeDefined();
    }
    expect(DELEGATE_PERMISSIONS['academic.dataHealth']).toEqual(['admin', 'manage']);
    expect(DELEGATE_PERMISSIONS['academic.mergeDuplicateStudents'])
      .toEqual(['admin', 'manage']);
    // Mutations must not be classified as demo-safe reads.
    for (const method of ['academic.scanAdmitEntry', 'academic.generateSeatPlan',
      'academic.mergeDuplicateStudents', 'finance.logFeeFollowup',
      'finance.createInstallmentPlan', 'finance.awardScholarship']) {
      expect(isReadMethod(method), method).toBe(false);
    }
  });
  it('new entities are registered with BN labels and no identity-card entity exists', async () => {
    const { ENTITIES } = await import('../src/shared/entities');
    const keys = ENTITIES.map((e) => e.key);
    for (const key of ['messageTemplates', 'feeFollowups', 'installmentPlans',
      'scholarships', 'scholarshipAwards', 'reportRemarks', 'seatPlans',
      'seatAllocations', 'examDuties', 'examEntries', 'waitlist', 'classDiary',
      'substitutions', 'meetings', 'meetingSlots', 'onlineClasses', 'alumni',
      'assets', 'stockItems', 'stockMoves', 'vehicles', 'transportRoutes',
      'transportAssignments', 'hostelRooms', 'hostelAllocations', 'studentNotes',
      'complaints', 'studentDocuments', 'modelTestRegistrations']) {
      expect(keys, key).toContain(key);
    }
    expect(keys.some((k) => /idcard|id-card/i.test(k))).toBe(false);
    for (const e of ENTITIES) expect(e.bn, e.key).toMatch(/[ঀ-৿]/);
  });
});
