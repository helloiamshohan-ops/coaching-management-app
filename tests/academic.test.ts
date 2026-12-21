// Academic + exam domain tests. In-memory DB with minimal entity tables
// (numeric/bool columns NOT NULL DEFAULT 0, mirroring src/main/db.ts):
// id / institute_id / created_at / updated_at / deleted_at + entity fields.
import { describe, it, expect, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import * as A from '../src/main/academic';

const INST = 'inst-1';
const OTHER = 'inst-2';
let db: DatabaseSync;
let seq = 0;

const TABLES: Record<string, string> = {
  students: 'name TEXT, roll TEXT, phone TEXT, guardian_id TEXT, guardian_phone TEXT, dob TEXT, gender TEXT, email TEXT, institution TEXT, class_level TEXT, group_name TEXT, branch_id TEXT, session_id TEXT, admission_date TEXT, status TEXT, notes TEXT',
  teachers: 'name TEXT, phone TEXT, email TEXT, branch_id TEXT, status TEXT, notes TEXT',
  subjects: 'name TEXT, code TEXT, course_id TEXT, difficulty TEXT',
  chapters: 'name TEXT, subject_id TEXT, kind TEXT, sort INTEGER',
  batches: 'name TEXT, course_id TEXT, subject_id TEXT, session_id TEXT, teacher_id TEXT, assistant_id TEXT, branch_id TEXT, room_id TEXT, start_date TEXT, end_date TEXT, capacity INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0, status TEXT',
  enrollments: 'student_id TEXT, course_id TEXT, batch_id TEXT, session_id TEXT, admission_id TEXT, roll TEXT, enrolled_on TEXT, discount_pct REAL NOT NULL DEFAULT 0, status TEXT',
  routines: 'batch_id TEXT, subject_id TEXT, teacher_id TEXT, room_id TEXT, day TEXT, start_time TEXT, end_time TEXT, kind TEXT, status TEXT, date_override TEXT',
  attendance: 'person_type TEXT, person_id TEXT, batch_id TEXT, date TEXT, status TEXT, remarks TEXT',
  exams: 'name TEXT, exam_type TEXT, course_id TEXT, batch_id TEXT, subject_id TEXT, date TEXT, full_marks REAL NOT NULL DEFAULT 0 NOT NULL DEFAULT 0, pass_marks REAL NOT NULL DEFAULT 0 NOT NULL DEFAULT 0, negative_mark REAL NOT NULL DEFAULT 0, room_id TEXT, invigilator TEXT, status TEXT',
  marks: 'exam_id TEXT, student_id TEXT, written REAL NOT NULL DEFAULT 0, mcq REAL NOT NULL DEFAULT 0, practical REAL NOT NULL DEFAULT 0, viva REAL NOT NULL DEFAULT 0, correct REAL NOT NULL DEFAULT 0, wrong REAL NOT NULL DEFAULT 0, unanswered REAL NOT NULL DEFAULT 0, grace REAL NOT NULL DEFAULT 0, absent INTEGER NOT NULL DEFAULT 0, approved INTEGER NOT NULL DEFAULT 0',
  grade_scales: 'name TEXT, rules TEXT, pass_pct REAL NOT NULL DEFAULT 0',
  questions: 'question TEXT, subject_id TEXT, chapter_id TEXT, difficulty TEXT, qtype TEXT, options TEXT, answer TEXT, explanation TEXT, marks REAL NOT NULL DEFAULT 0, negative REAL NOT NULL DEFAULT 0, tags TEXT, status TEXT',
  papers: 'name TEXT, exam_id TEXT, question_ids TEXT, total_marks REAL NOT NULL DEFAULT 0 NOT NULL DEFAULT 0, duration_min INTEGER NOT NULL DEFAULT 0, instructions TEXT',
  mcq_tests: 'name TEXT, batch_id TEXT, subject_id TEXT, question_ids TEXT, duration_min INTEGER NOT NULL DEFAULT 0, negative_mark REAL NOT NULL DEFAULT 0, randomize INTEGER NOT NULL DEFAULT 0, status TEXT',
  mcq_attempts: 'test_id TEXT, student_id TEXT, answers TEXT, score REAL NOT NULL DEFAULT 0, correct REAL NOT NULL DEFAULT 0, wrong REAL NOT NULL DEFAULT 0, status TEXT',
  mcq_answers: 'attempt_id TEXT, test_id TEXT, student_id TEXT, question_id TEXT, selected TEXT, selected_index INTEGER, correct_answer TEXT, correct_index INTEGER, is_correct INTEGER, outcome TEXT, marks_awarded REAL',
  certificates: 'cert_no TEXT, student_id TEXT, kind TEXT, course_id TEXT, issued_on TEXT, signatory TEXT, status TEXT, notes TEXT',
  assignments: 'name TEXT, batch_id TEXT, subject_id TEXT, chapter_id TEXT, marks REAL NOT NULL DEFAULT 0, status TEXT',
  submissions: 'assignment_id TEXT, student_id TEXT, submitted_on TEXT, score REAL NOT NULL DEFAULT 0, status TEXT',
};

function makeDb(): DatabaseSync {
  const d = new DatabaseSync(':memory:');
  for (const [table, cols] of Object.entries(TABLES)) {
    d.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, institute_id TEXT, ${cols},
      created_at TEXT, updated_at TEXT, deleted_at TEXT)`);
  }
  return d;
}
function ins(table: string, row: Record<string, any>): string {
  const id = row.id ?? `${table}-${++seq}`;
  const data = {
    institute_id: INST, created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null, ...row, id,
  };
  const keys = Object.keys(data);
  db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => (data as any)[k]));
  return id;
}
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as any;
const student = (row: Record<string, any> = {}) =>
  ins('students', { name: 'Rahim Uddin', status: 'Active', ...row });
const batch = (row: Record<string, any> = {}) =>
  ins('batches', { name: 'SSC Morning', course_id: 'course-1', status: 'Active', ...row });
const enroll = (studentId: string, batchId: string, row: Record<string, any> = {}) =>
  ins('enrollments', { student_id: studentId, batch_id: batchId, status: 'Active', ...row });
const question = (row: Record<string, any> = {}) => ins('questions', {
  question: 'Capital of Bangladesh?', subject_id: 'sub-1', chapter_id: 'ch-1',
  difficulty: 'Easy', qtype: 'MCQ', options: 'Dhaka\nKhulna\nSylhet\nRajshahi',
  answer: 'Dhaka', marks: 1, status: 'Active', ...row,
});

beforeEach(() => { db = makeDb(); seq = 0; });

// ---------------------------------------------------------------------------
describe('normalisation helpers', () => {
  it('normalises BD phones incl. +880 and Bengali digits', () => {
    expect(A.normalizePhone('+880 1712-345678')).toBe('01712345678');
    expect(A.normalizePhone('8801712345678')).toBe('01712345678');
    expect(A.normalizePhone('০১৭১২৩৪৫৬৭৮')).toBe('01712345678');
    expect(A.normalizePhone('1712345678')).toBe('01712345678');
    expect(A.normalizePhone('')).toBe('');
  });
  it('folds name aliases and measures similarity', () => {
    expect(A.normalizeName('Mohammad  Rahim.')).toBe('md rahim');
    expect(A.nameSimilarity('Md. Rahim Uddin', 'Mohammad Rahim Uddin')).toBe(1);
    expect(A.nameSimilarity('Rahim Uddin', 'Karim Uddin')).toBeLessThan(0.85);
  });
  it('seeded shuffle is deterministic and a permutation', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(A.shuffleSeeded(xs, 'seed-1')).toEqual(A.shuffleSeeded(xs, 'seed-1'));
    expect([...A.shuffleSeeded(xs, 'seed-1')].sort()).toEqual(xs);
    expect(A.shuffleSeeded(xs, 'seed-2')).not.toEqual(A.shuffleSeeded(xs, 'seed-1'));
  });
});

// ---------------------------------------------------------------------------
describe('duplicate student detection', () => {
  it('flags same phone + name as definite, guardian-only as possible', () => {
    const existing = student({ phone: '01712345678', guardian_phone: '01899999999', dob: '2010-05-01' });
    const sibling = student({ name: 'Fatema Begum', phone: '01611111111', guardian_phone: '01899999999' });
    const found = A.findDuplicateStudents(db, {
      instituteId: INST,
      student: { name: 'Rahim Uddin', phone: '+8801712345678', guardian_phone: '01899999999', dob: '2010-05-01' },
    });
    expect(found[0].student.id).toBe(existing);
    expect(found[0].level).toBe('definite');
    expect(found[0].reasons).toContain('same student phone');
    const sib = found.find((f) => f.student.id === sibling);
    expect(sib?.level).toBe('possible'); // shared guardian phone alone is weak evidence
  });
  it('excludes self and other institutes', () => {
    const me = student({ phone: '01712345678' });
    student({ phone: '01712345678', institute_id: OTHER });
    const found = A.findDuplicateStudents(db, {
      instituteId: INST, excludeId: me,
      student: { name: 'Rahim Uddin', phone: '01712345678' },
    });
    expect(found).toHaveLength(0);
  });
  it('finds duplicate pairs already in the DB', () => {
    student({ phone: '01712345678', email: 'a@x.com' });
    student({ phone: '01712345678', email: 'a@x.com' });
    student({ name: 'Someone Else', phone: '01500000000' });
    const { pairs } = A.findDuplicateGroups(db, { instituteId: INST });
    expect(pairs).toHaveLength(1);
    expect(pairs[0].level).toBe('definite');
  });
});

// ---------------------------------------------------------------------------
describe('student lifecycle', () => {
  it('transitions, preserves history in notes, closes enrollments', () => {
    const s = student({ notes: 'Admitted via Facebook' });
    const b = batch(); const e = enroll(s, b);
    const out = A.transitionStudent(db, {
      instituteId: INST, studentId: s, to: 'Dropped', reason: 'Moved abroad', actor: 'admin',
    });
    expect(out.from).toBe('Active');
    expect(out.enrollmentsClosed).toBe(1);
    expect(out.student.status).toBe('Dropped');
    expect(out.student.notes).toContain('Admitted via Facebook');
    expect(out.student.notes).toContain('Active → Dropped');
    expect(one('SELECT status FROM enrollments WHERE id=?', e).status).toBe('Withdrawn');
    // re-admission is allowed and does not resurrect the old enrollment
    A.transitionStudent(db, { instituteId: INST, studentId: s, to: 'Active' });
    expect(one('SELECT status FROM enrollments WHERE id=?', e).status).toBe('Withdrawn');
  });
  it('rejects invalid transitions and cross-tenant access', () => {
    const s = student({ status: 'Pending' });
    expect(() => A.transitionStudent(db, { instituteId: INST, studentId: s, to: 'Graduated' }))
      .toThrowError(/cannot move/);
    expect(() => A.transitionStudent(db, { instituteId: OTHER, studentId: s, to: 'Active' }))
      .toThrowError(/not found/);
    expect(A.canTransition('Active', 'Alumni')).toBe(true);
    expect(A.canTransition('Archived', 'Graduated')).toBe(false);
  });
  it('graduation completes enrollments', () => {
    const s = student(); const e = enroll(s, batch());
    A.transitionStudent(db, { instituteId: INST, studentId: s, to: 'Graduated' });
    expect(one('SELECT status FROM enrollments WHERE id=?', e).status).toBe('Completed');
  });
});

// ---------------------------------------------------------------------------
describe('attendance', () => {
  it('bulk marks, upserts on re-mark, last entry wins', () => {
    const b = batch(); const s1 = student(); const s2 = student({ name: 'Karim' });
    const r1 = A.bulkMarkAttendance(db, {
      instituteId: INST, batchId: b, date: '2026-01-05',
      entries: [
        { personId: s1, status: 'Present' }, { personId: s2, status: 'Absent' },
        { personId: s2, status: 'Late' },
      ],
    });
    expect(r1).toMatchObject({ marked: 2, inserted: 2, updated: 0 });
    const r2 = A.bulkMarkAttendance(db, {
      instituteId: INST, batchId: b, date: '2026-01-05',
      entries: [{ personId: s1, status: 'Absent', remarks: 'sick' }],
    });
    expect(r2).toMatchObject({ inserted: 0, updated: 1 });
    const day = A.attendanceForDate(db, { instituteId: INST, batchId: b, date: '2026-01-05' });
    expect(day.rows).toHaveLength(2);
    expect(day.counts).toEqual({ Absent: 1, Late: 1 });
    expect(() => A.bulkMarkAttendance(db, {
      instituteId: INST, date: '05-01-2026', entries: [],
    })).toThrowError(/YYYY-MM-DD/);
  });
  it('markBatchPresent marks enrolled students with exceptions', () => {
    const b = batch(); const s1 = student(); const s2 = student({ name: 'Karim' });
    enroll(s1, b); enroll(s2, b);
    enroll(student({ name: 'Withdrawn One' }), b, { status: 'Withdrawn' });
    A.markBatchPresent(db, {
      instituteId: INST, batchId: b, date: '2026-01-06',
      exceptions: [{ personId: s2, status: 'Leave' }],
    });
    const day = A.attendanceForDate(db, { instituteId: INST, batchId: b, date: '2026-01-06' });
    expect(day.counts).toEqual({ Present: 1, Leave: 1 });
  });
  it('analytics: pct excludes leave/excused, flags low and chronic, streaks', () => {
    const b = batch();
    const good = student({ name: 'Good' }); const lowS = student({ name: 'Low' });
    const chronicS = student({ name: 'Chronic' });
    const days = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05',
      '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10'];
    const plan: Record<string, A.AttendanceStatus[]> = {
      [good]: ['Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Leave', 'Excused'],
      [lowS]: ['Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Absent', 'Absent', 'Absent'],
      [chronicS]: ['Absent', 'Absent', 'Absent', 'Absent', 'Absent', 'Present', 'Present', 'Present', 'Present', 'Present'],
    };
    days.forEach((date, i) => A.bulkMarkAttendance(db, {
      instituteId: INST, batchId: b, date,
      entries: Object.entries(plan).map(([personId, ss]) => ({ personId, status: ss[i] })),
    }));
    const out = A.attendanceAnalytics(db, { instituteId: INST, batchId: b, from: days[0], to: days[9] });
    const byId = Object.fromEntries(out.people.map((p) => [p.personId, p]));
    expect(byId[good]).toMatchObject({ pct: 100, classification: 'good', countable: 8 });
    expect(byId[lowS]).toMatchObject({ pct: 70, classification: 'low', currentAbsentStreak: 3 });
    expect(byId[chronicS]).toMatchObject({ pct: 50, classification: 'chronic', longestAbsentStreak: 5 });
    expect(out.summary).toMatchObject({ people: 3, records: 30, low: 1, chronic: 1 });
    expect(out.people[0].personId).toBe(chronicS); // worst first
    expect(out.daily).toHaveLength(10);
  });
});

// ---------------------------------------------------------------------------
describe('routine conflicts', () => {
  const base = {
    batch_id: 'b1', teacher_id: 't1', room_id: 'r1', day: 'Saturday',
    start_time: '10:00', end_time: '11:00', status: 'Scheduled',
  };
  it('detects teacher, room and batch overlaps; touching times are fine', () => {
    const clash = { ...base, id: 'x2', batch_id: 'b2', start_time: '10:30', end_time: '11:30' };
    const types = A.detectRoutineConflicts([{ ...base, id: 'x1' }], clash).map((c) => c.type).sort();
    expect(types).toEqual(['room', 'teacher']);
    const touching = { ...base, id: 'x3', start_time: '11:00', end_time: '12:00' };
    expect(A.detectRoutineConflicts([{ ...base, id: 'x1' }], touching)).toHaveLength(0);
    const otherDay = { ...base, id: 'x4', day: 'Sunday' };
    expect(A.detectRoutineConflicts([{ ...base, id: 'x1' }], otherDay)).toHaveLength(0);
    const cancelled = { ...base, id: 'x5', status: 'Cancelled' };
    expect(A.detectRoutineConflicts([cancelled], { ...base, id: 'x6' })).toHaveLength(0);
  });
  it('date_override clashes with the weekly entry on that weekday', () => {
    // 2026-01-03 is a Saturday
    expect(A.weekdayOf('2026-01-03')).toBe('Saturday');
    const oneOff = { ...base, id: 'x7', day: undefined, date_override: '2026-01-03' };
    expect(A.detectRoutineConflicts([{ ...base, id: 'x1' }], oneOff).length).toBeGreaterThan(0);
    const otherDate = { ...base, id: 'x8', day: undefined, date_override: '2026-01-04' };
    expect(A.detectRoutineConflicts([{ ...base, id: 'x1' }], otherDate)).toHaveLength(0);
  });
  it('DB check excludes the entry being edited and validates times', () => {
    const b = batch(); const t = ins('teachers', { name: 'Teacher One' });
    const r = ins('routines', {
      batch_id: b, teacher_id: t, room_id: 'room-1', day: 'Monday',
      start_time: '09:00', end_time: '10:00', status: 'Scheduled',
    });
    const candidate = {
      batch_id: 'other-batch', teacher_id: t, room_id: 'room-2', day: 'Monday',
      start_time: '09:30', end_time: '10:30',
    };
    expect(A.checkRoutineConflicts(db, { instituteId: INST, candidate }).ok).toBe(false);
    expect(A.checkRoutineConflicts(db, { instituteId: INST, candidate, excludeId: r }).ok).toBe(true);
    expect(() => A.checkRoutineConflicts(db, {
      instituteId: INST, candidate: { ...candidate, end_time: '09:00' },
    })).toThrowError(/must be after/);
  });
});

// ---------------------------------------------------------------------------
describe('marks computation', () => {
  it('sums components, deducts negative, caps grace at full marks', () => {
    const r = A.computeMarkTotal(
      { written: 40, mcq: 20, practical: 10, wrong: 4, grace: 50 },
      { fullMarks: 100, passMarks: 33, negativePerWrong: 0.25 },
    );
    expect(r.rawTotal).toBe(69);
    expect(r.negativeDeducted).toBe(1);
    expect(r.graceApplied).toBe(31); // cannot exceed full marks
    expect(r.total).toBe(100);
    expect(r.passed).toBe(true);
  });
  it('derives MCQ gross from correct count; grace-only-to-pass', () => {
    const r = A.computeMarkTotal(
      { written: 20, correct: 10, wrong: 2, grace: 10 },
      { fullMarks: 100, passMarks: 33, negativePerWrong: 0.5, graceOnlyToPass: true },
    );
    expect(r.mcqGross).toBe(10);
    expect(r.rawTotal).toBe(29);
    expect(r.graceApplied).toBe(4); // only up to pass
    expect(r.total).toBe(33);
    const already = A.computeMarkTotal({ written: 50, grace: 5 },
      { fullMarks: 100, passMarks: 33, graceOnlyToPass: true });
    expect(already.graceApplied).toBe(0);
  });
  it('absent scores zero; negative totals floor at zero; invalid rejected', () => {
    expect(A.computeMarkTotal({ written: 80, absent: true }, { fullMarks: 100 }))
      .toMatchObject({ total: 0, absent: true, passed: false });
    expect(A.computeMarkTotal({ correct: 0, wrong: 10 }, { negativePerWrong: 1 }).total).toBe(0);
    expect(A.computeMarkTotal({ correct: 0, wrong: 10 },
      { negativePerWrong: 1, allowNegativeTotal: true }).total).toBe(-10);
    expect(() => A.computeMarkTotal({ written: -5 })).toThrowError(/non-negative/);
  });
});

describe('grading, GPA, merit, admission', () => {
  it('BD default scale boundaries', () => {
    expect(A.letterGrade(80)).toBe('A+');
    expect(A.letterGrade(79.9)).toBe('A');
    expect(A.letterGrade(33)).toBe('D');
    expect(A.letterGrade(32.9)).toBe('F');
    expect(A.gradeFor(85).gpa).toBe(5);
  });
  it('configurable scale from JSON rules', () => {
    const scale = A.parseGradeScale('[{"min":90,"grade":"A","gpa":4},{"min":60,"grade":"B","gpa":3},{"min":0,"grade":"F","gpa":0}]');
    expect(A.letterGrade(75, scale)).toBe('B');
    expect(() => A.parseGradeScale('[{"min":50,"grade":"X","gpa":1},{"min":50,"grade":"Y","gpa":2}]'))
      .toThrowError(/Duplicate/);
    expect(A.parseGradeScale('')).toEqual(A.DEFAULT_BD_SCALE);
  });
  it('GPA is credit-weighted; a fail zeroes it by default', () => {
    expect(A.computeGpa([{ pct: 85 }, { pct: 75 }, { pct: 65 }]).gpa).toBe(4.17); // (5+4+3.5)/3
    expect(A.computeGpa([{ pct: 85, credit: 2 }, { pct: 65, credit: 1 }]).gpa).toBe(4.5);
    expect(A.computeGpa([{ pct: 85 }, { pct: 20 }]).gpa).toBe(0);
    expect(A.computeGpa([{ pct: 85 }, { pct: 20 }], { failZero: false }).gpa).toBe(2.5);
  });
  it('merit ranking: competition ranks, dense ranks, percentiles', () => {
    const ranked = A.meritRanking([
      { name: 'a', total: 90 }, { name: 'b', total: 80 },
      { name: 'c', total: 80 }, { name: 'd', total: 70 },
    ]);
    expect(ranked.map((r) => [r.name, r.rank, r.denseRank])).toEqual([
      ['a', 1, 1], ['b', 2, 2], ['c', 2, 2], ['d', 4, 3],
    ]);
    expect(ranked[0].percentile).toBe(100);
    expect(ranked[3].percentile).toBe(0);
  });
  it('admission score with configurable weights', () => {
    const r = A.bdAdmissionScore({ sscGpa: 5, hscGpa: 4, testScore: 80 });
    expect(r.total).toBe(85); // 25 + 20 + 40
    expect(r.maxTotal).toBe(100);
    const custom = A.admissionScore([
      { name: 'SSC', score: 4.5, full: 5, weight: 40 },
      { name: 'Test', score: 60, full: 120, weight: 60 },
    ]);
    expect(custom.total).toBe(66);
    const ranked = A.rankAdmissionCandidates([
      { name: 'x', sscGpa: 5, hscGpa: 5, testScore: 90 },
      { name: 'y', sscGpa: 4, hscGpa: 4, testScore: 90 },
    ]);
    expect(ranked[0].name).toBe('x');
    expect(ranked[0].rank).toBe(1);
  });
});

describe('exam marks in DB', () => {
  it('records, upserts, computes results with grade + merit; absent last', () => {
    const exam = ins('exams', {
      name: 'Model Test 1', full_marks: 100, pass_marks: 33, negative_mark: 0.25, status: 'Completed',
    });
    const s1 = student({ name: 'Top' }); const s2 = student({ name: 'Mid' });
    const s3 = student({ name: 'Absent One' });
    A.recordMarks(db, {
      instituteId: INST, examId: exam,
      entries: [
        { studentId: s1, written: 60, correct: 25, wrong: 0 },
        { studentId: s2, written: 40, correct: 20, wrong: 4 },
        { studentId: s3, absent: true },
      ],
    });
    // correction upserts instead of duplicating
    A.recordMarks(db, {
      instituteId: INST, examId: exam,
      entries: [{ studentId: s2, written: 45, correct: 20, wrong: 4 }],
    });
    expect(one('SELECT COUNT(*) c FROM marks').c).toBe(3);
    const { results, summary } = A.examResults(db, { instituteId: INST, examId: exam });
    expect(results[0]).toMatchObject({ student_id: s1, total: 85, grade: 'A+', rank: 1 });
    expect(results[1]).toMatchObject({ student_id: s2, total: 64, grade: 'A-', rank: 2 });
    expect(results[2]).toMatchObject({ student_id: s3, grade: 'Absent', rank: null });
    expect(summary).toMatchObject({ students: 3, present: 2, absent: 1, passed: 2, highest: 85 });
    expect(A.examMeritList(db, { instituteId: INST, examId: exam })).toHaveLength(2);
  });
  it('uses a stored grade scale when scaleId given', () => {
    const scaleId = ins('grade_scales', {
      name: 'Coaching', rules: '[{"min":50,"grade":"Pass","gpa":1},{"min":0,"grade":"Fail","gpa":0}]',
    });
    const exam = ins('exams', { name: 'Quiz', full_marks: 10, pass_marks: 5 });
    const s = student();
    A.recordMarks(db, { instituteId: INST, examId: exam, entries: [{ studentId: s, written: 6 }] });
    const { results } = A.examResults(db, { instituteId: INST, examId: exam, scaleId });
    expect(results[0].grade).toBe('Pass');
  });
});

// ---------------------------------------------------------------------------
describe('question paper builder', () => {
  function seedBank() {
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      ids.push(question({
        question: `Easy Q${i}`, difficulty: 'Easy', answer: 'B',
        options: `wrong${i}a\nright${i}\nwrong${i}b\nwrong${i}c`,
      }));
    }
    for (let i = 0; i < 4; i++) {
      ids.push(question({
        question: `Hard Q${i}`, difficulty: 'Hard', chapter_id: 'ch-2',
        answer: 'Khulna', options: 'Dhaka\nKhulna\nSylhet\nRajshahi', marks: 2,
      }));
    }
    question({ question: 'Archived Q', status: 'Archived' });
    return ids;
  }
  it('manual paper preserves order, separates answer key, persists row', () => {
    const ids = seedBank();
    const paper = A.buildQuestionPaper(db, {
      instituteId: INST, title: 'Manual Paper', mode: 'manual',
      questionIds: [ids[7], ids[0]], durationMin: 30,
    });
    expect(paper.questions.map((q) => q.questionId)).toEqual([ids[7], ids[0]]);
    expect(paper.totalMarks).toBe(3);
    expect(paper.answerKey[0]).toMatchObject({ answer: 'B', answerText: 'Khulna' });
    expect((paper.questions[0] as any).answer).toBeUndefined();
    const row = one('SELECT * FROM papers WHERE id=?', paper.paperId);
    expect(JSON.parse(row.question_ids)).toEqual([ids[7], ids[0]]);
    expect(() => A.buildQuestionPaper(db, {
      instituteId: INST, title: 'Bad', mode: 'manual', questionIds: ['nope'],
    })).toThrowError(/not found/);
  });
  it('random blueprint by difficulty/chapter is seeded and reproducible', () => {
    seedBank();
    const opts = {
      instituteId: INST, title: 'Random Paper', seed: 'paper-42',
      blueprint: [
        { count: 3, difficulty: 'Easy' },
        { count: 2, difficulty: 'Hard', chapterId: 'ch-2' },
      ],
      shuffleQuestions: true, shuffleOptions: true,
    };
    const p1 = A.buildQuestionPaper(db, opts);
    const p2 = A.buildQuestionPaper(db, opts);
    expect(p1.questions).toHaveLength(5);
    expect(p1.questions.map((q) => q.questionId)).toEqual(p2.questions.map((q) => q.questionId));
    expect(p1.answerKey).toEqual(p2.answerKey);
    // shuffled options: the key still points at the correct text
    for (const key of p1.answerKey) {
      const q = p1.questions[key.position - 1];
      expect(q.options[key.answerIndex!]).toBe(key.answerText);
      expect(key.answerText).toMatch(/^(right\d|Khulna)$/);
    }
    const otherSeed = A.buildQuestionPaper(db, { ...opts, seed: 'paper-43' });
    expect(otherSeed.questions.map((q) => q.questionId))
      .not.toEqual(p1.questions.map((q) => q.questionId));
  });
  it('insufficient bank throws unless allowShortfall', () => {
    seedBank();
    expect(() => A.buildQuestionPaper(db, {
      instituteId: INST, title: 'Too Big', seed: 's',
      blueprint: [{ count: 99, difficulty: 'Easy' }],
    })).toThrowError(/cannot fill/);
    const partial = A.buildQuestionPaper(db, {
      instituteId: INST, title: 'Partial', seed: 's', allowShortfall: true,
      blueprint: [{ count: 99, difficulty: 'Easy' }],
    });
    expect(partial.questions).toHaveLength(6); // archived excluded
    expect(partial.shortfalls[0]).toMatchObject({ requested: 99, available: 6 });
  });
  it('resolves answers as text, letter, prefixed letter and number', () => {
    const options = ['Dhaka', 'Khulna', 'Sylhet'];
    expect(A.resolveAnswerIndex('Khulna', options)).toBe(1);
    expect(A.resolveAnswerIndex('b', options)).toBe(1);
    expect(A.resolveAnswerIndex('B. Khulna', options)).toBe(1);
    expect(A.resolveAnswerIndex('2', options)).toBe(1);
    expect(A.resolveAnswerIndex('Barisal', options)).toBeNull();
    expect(A.parseOptions('A. Dhaka\nB) Khulna\nSylhet')).toEqual(['Dhaka', 'Khulna', 'Sylhet']);
  });
});

// ---------------------------------------------------------------------------
describe('MCQ engine', () => {
  function seedTest(row: Record<string, any> = {}) {
    const q1 = question({ question: 'Q1', answer: 'Dhaka', chapter_id: 'ch-1' });
    const q2 = question({ question: 'Q2', answer: 'B', chapter_id: 'ch-1', options: 'a\nb\nc\nd' });
    const q3 = question({ question: 'Q3', answer: 'Sylhet', chapter_id: 'ch-2', difficulty: 'Hard', marks: 2 });
    const test = ins('mcq_tests', {
      name: 'Weekly MCQ', question_ids: JSON.stringify([q1, q2, q3]),
      duration_min: 10, negative_mark: 0.25, randomize: 0, status: 'Live', ...row,
    });
    return { q1, q2, q3, test };
  }
  it('pure scoring: correct/wrong/unanswered with negative marking', () => {
    const qs = [
      { id: 'a', options: 'x\ny', answer: 'x', marks: 1, subject_id: 's1', chapter_id: 'c1' },
      { id: 'b', options: 'x\ny', answer: 'y', marks: 1, subject_id: 's1', chapter_id: 'c1' },
      { id: 'c', options: 'x\ny', answer: 'x', marks: 2, subject_id: 's2', chapter_id: 'c2' },
    ];
    const r = A.scoreMcq(qs as any, { a: 0, b: 0 }, { negativeMark: 0.25 });
    expect(r).toMatchObject({ score: 0.75, totalMarks: 4, correct: 1, wrong: 1, unanswered: 1 });
    expect(r.byChapter['c1']).toMatchObject({ correct: 1, wrong: 1, accuracyPct: 50 });
    expect(r.bySubject['s2'].unanswered).toBe(1);
  });
  it('start → submit once → ranking + analysis; duplicate submit rejected', () => {
    const { q1, q2, q3, test } = seedTest();
    const s1 = student({ name: 'First' }); const s2 = student({ name: 'Second' });
    const started = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s1 });
    expect(started.resumed).toBe(false);
    expect(started.questions.map((q) => q.id)).toEqual([q1, q2, q3]);
    expect((started.questions[0] as any).answer).toBeUndefined();
    // resume returns the same attempt
    const resumed = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s1 });
    expect(resumed.resumed).toBe(true);
    expect(resumed.attempt.id).toBe(started.attempt.id);

    const submitted = A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(started.attempt.id),
      answers: { [q1]: 0, [q2]: 0 }, // q1 correct (+1), q2 wrong (-0.25), q3 unanswered
    });
    expect(submitted).toMatchObject({ score: 0.75, correct: 1, wrong: 1, unanswered: 1, totalMarks: 4 });
    expect(submitted.byChapter['ch-1'].accuracyPct).toBe(50);
    expect(one('SELECT COUNT(*) c FROM mcq_answers WHERE attempt_id=?', started.attempt.id).c).toBe(3);
    expect(() => A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(started.attempt.id), answers: {},
    })).toThrowError(/already been submitted/);
    expect(() => A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s1 }))
      .toThrowError(/already submitted/);

    const a2 = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s2 });
    A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(a2.attempt.id),
      answers: { [q1]: 0, [q2]: 1, [q3]: 2 }, // all correct: 1+1+2
    });
    const ranking = A.mcqRanking(db, { instituteId: INST, testId: test });
    expect(ranking.map((r) => [r.student_id, r.score, r.rank])).toEqual([[s2, 4, 1], [s1, 0.75, 2]]);
    const analysis = A.mcqTestAnalysis(db, { instituteId: INST, testId: test });
    expect(analysis.attempts).toBe(2);
    expect(analysis.averageScore).toBe(2.38);
    expect(analysis.questions.find((q) => q.questionId === q1)?.facilityPct).toBe(100);
    expect(analysis.questions.find((q) => q.questionId === q3)?.facilityPct).toBe(50);
  });
  it('randomised order is stable per student; draft tests cannot start', () => {
    const ids = Array.from({ length: 8 }, (_, i) => question({ question: `RQ${i}` }));
    const test = ins('mcq_tests', {
      name: 'Random', question_ids: JSON.stringify(ids), randomize: 1, status: 'Live', duration_min: 5,
    });
    const s = student();
    const a = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s });
    const b = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s });
    expect(a.questions.map((q) => q.id)).toEqual(b.questions.map((q) => q.id));
    expect([...a.questions.map((q) => q.id)].sort()).toEqual([...ids].sort());
    const draft = ins('mcq_tests', {
      name: 'Draft', question_ids: JSON.stringify(ids), status: 'Draft',
    });
    expect(() => A.startMcqAttempt(db, { instituteId: INST, testId: draft, studentId: s }))
      .toThrowError(/not Live/);
  });
  it('deadline enforcement on submit', () => {
    const { test } = seedTest();
    const s = student();
    const a = A.startMcqAttempt(db, {
      instituteId: INST, testId: test, studentId: s, at: '2026-01-01T10:00:00.000Z',
    });
    expect(a.deadline).toBe('2026-01-01T10:10:00.000Z');
    expect(() => A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(a.attempt.id), answers: {},
      at: '2026-01-01T10:20:00.000Z', enforceDeadline: true,
    })).toThrowError(/deadline/);
    const ok = A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(a.attempt.id), answers: {},
      at: '2026-01-01T10:09:00.000Z', enforceDeadline: true,
    });
    expect(ok.unanswered).toBe(3);
  });
});

// ---------------------------------------------------------------------------
describe('performance analytics', () => {
  it('series trend labels', () => {
    expect(A.analyzeSeries([40, 50, 60, 70]).label).toBe('Improving');
    expect(A.analyzeSeries([70, 60, 50, 40]).label).toBe('Declining');
    expect(A.analyzeSeries([60, 61, 59, 60]).label).toBe('Stable');
    expect(A.analyzeSeries([60]).label).toBe('Insufficient data');
    expect(A.analyzeSeries([40, 50, 60, 70]).delta).toBe(20);
  });
  it('weak/strong subjects and topics, improvement, cohort at-risk', () => {
    ins('subjects', { id: 'sub-math', name: 'Math' });
    ins('subjects', { id: 'sub-eng', name: 'English' });
    ins('chapters', { id: 'ch-algebra', name: 'Algebra', subject_id: 'sub-math' });
    const s = student(); const other = student({ name: 'Weak Student' });
    const mkExam = (subject: string, date: string) => ins('exams', {
      name: `Exam ${date}`, subject_id: subject, date, full_marks: 100, pass_marks: 33,
    });
    const entries: [string, string, number][] = [
      ['sub-math', '2026-01-01', 40], ['sub-math', '2026-02-01', 45],
      ['sub-eng', '2026-01-15', 85], ['sub-eng', '2026-02-15', 90],
    ];
    for (const [subject, date, written] of entries) {
      A.recordMarks(db, {
        instituteId: INST, examId: mkExam(subject, date),
        entries: [{ studentId: s, written }, { studentId: other, written: 30 }],
      });
    }
    // MCQ: algebra topic mostly wrong
    const qs = Array.from({ length: 4 }, (_, i) => question({
      question: `Alg ${i}`, subject_id: 'sub-math', chapter_id: 'ch-algebra', answer: 'Dhaka',
    }));
    const test = ins('mcq_tests', {
      name: 'Algebra MCQ', question_ids: JSON.stringify(qs), status: 'Live', negative_mark: 0,
    });
    const attempt = A.startMcqAttempt(db, { instituteId: INST, testId: test, studentId: s });
    A.submitMcqAttempt(db, {
      instituteId: INST, attemptId: String(attempt.attempt.id),
      answers: { [qs[0]]: 0, [qs[1]]: 1, [qs[2]]: 1, [qs[3]]: 1 },
    });
    const assignment = ins('assignments', { name: 'HW1', subject_id: 'sub-eng', marks: 20, status: 'Open' });
    ins('submissions', { assignment_id: assignment, student_id: s, score: 18, status: 'Evaluated' });

    const perf = A.studentPerformance(db, { instituteId: INST, studentId: s });
    expect(perf.examsTaken).toBe(4);
    expect(perf.weakSubjects).toContain('Math');
    expect(perf.strongSubjects).toContain('English');
    expect(perf.weakTopics).toContain('Algebra');
    expect(perf.mcq).toMatchObject({ attempts: 1, accuracyPct: 25 });
    expect(perf.assignments.avgPct).toBe(90);
    expect(perf.improvement.count).toBe(4);

    const cohort = A.cohortPerformance(db, { instituteId: INST });
    expect(cohort.students[0].studentId).toBe(s);
    expect(cohort.atRisk.map((r) => r.studentId)).toContain(other);
    expect(cohort.subjects.find((x) => x.subjectId === 'sub-math')?.avgPct).toBeLessThan(50);
  });
});

// ---------------------------------------------------------------------------
describe('certificates', () => {
  it('sequential numbering per year, duplicate guard, revoke keeps number', () => {
    const s1 = student(); const s2 = student({ name: 'Karim' });
    const c1 = A.issueCertificate(db, {
      instituteId: INST, studentId: s1, kind: 'Course Completion', issuedOn: '2026-03-01',
    });
    expect(c1.certNo).toBe('MEDH-2026-0001');
    expect(() => A.issueCertificate(db, {
      instituteId: INST, studentId: s1, kind: 'Course Completion', issuedOn: '2026-03-02',
    })).toThrowError(/already holds/);
    A.revokeCertificate(db, { instituteId: INST, certificateId: String(c1.certificate.id), reason: 'Issued in error' });
    expect(A.verifyCertificate(db, { instituteId: INST, certNo: 'MEDH-2026-0001' }))
      .toMatchObject({ found: true, valid: false });
    // revoked number is never reused
    const c2 = A.issueCertificate(db, {
      instituteId: INST, studentId: s2, kind: 'Merit', issuedOn: '2026-03-05',
    });
    expect(c2.certNo).toBe('MEDH-2026-0002');
    expect(A.verifyCertificate(db, { instituteId: INST, certNo: c2.certNo }))
      .toMatchObject({ found: true, valid: true, studentName: 'Karim' });
    expect(A.verifyCertificate(db, { instituteId: INST, certNo: 'MEDH-2026-9999' }).found).toBe(false);
    expect(() => A.revokeCertificate(db, { instituteId: INST, certificateId: String(c1.certificate.id) }))
      .toThrowError(/already revoked/);
    // other institute has its own sequence
    const sOther = student({ institute_id: OTHER });
    expect(A.nextCertificateNo(db, { instituteId: OTHER, year: 2026 })).toBe('MEDH-2026-0001');
    expect(sOther).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
describe('batch transfer / merge / split', () => {
  it('transfer closes old enrollment, opens new, enforces capacity', () => {
    const s = student(); const b1 = batch({ name: 'B1' });
    const b2 = batch({ name: 'B2', capacity: 1 });
    const old = enroll(s, b1, { admission_id: 'ADM-1', roll: '7', discount_pct: 10 });
    const out = A.transferStudent(db, { instituteId: INST, studentId: s, toBatchId: b2, reason: 'Timing' });
    expect(out.fromBatchId).toBe(b1);
    expect(one('SELECT status FROM enrollments WHERE id=?', old).status).toBe('Transferred');
    const fresh = one('SELECT * FROM enrollments WHERE id=?', out.enrollmentId);
    expect(fresh).toMatchObject({ batch_id: b2, status: 'Active', admission_id: 'ADM-1', roll: '7' });
    expect(() => A.transferStudent(db, { instituteId: INST, studentId: s, toBatchId: b2 }))
      .toThrowError(/already actively enrolled/);
    const s2 = student({ name: 'Late' }); enroll(s2, b1);
    expect(() => A.transferStudent(db, { instituteId: INST, studentId: s2, toBatchId: b2 }))
      .toThrowError(/capacity/);
  });
  it('merge moves students, de-duplicates, archives sources', () => {
    const target = batch({ name: 'Target' });
    const srcA = batch({ name: 'Src A' }); const srcB = batch({ name: 'Src B' });
    const s1 = student({ name: 'S1' }); const s2 = student({ name: 'S2' }); const s3 = student({ name: 'S3' });
    enroll(s1, target); enroll(s1, srcA); // duplicate across target/source
    enroll(s2, srcA); enroll(s3, srcB);
    const out = A.mergeBatches(db, { instituteId: INST, sourceBatchIds: [srcA, srcB], targetBatchId: target });
    expect(out).toMatchObject({ moved: 2, deduplicated: 1 });
    expect(one("SELECT COUNT(*) c FROM enrollments WHERE batch_id=? AND status='Active'", target).c).toBe(3);
    expect(one('SELECT status FROM batches WHERE id=?', srcA).status).toBe('Archived');
    expect(one("SELECT COUNT(*) c FROM enrollments WHERE status='Transferred'").c).toBe(3);
  });
  it('split creates a new batch copying source settings; validates membership', () => {
    const src = batch({ name: 'Big Batch', teacher_id: 't-1', room_id: 'room-9', fee: 500000 });
    const s1 = student({ name: 'S1' }); const s2 = student({ name: 'S2' }); const s3 = student({ name: 'S3' });
    enroll(s1, src); enroll(s2, src); enroll(s3, src);
    const out = A.splitBatch(db, {
      instituteId: INST, sourceBatchId: src,
      groups: [{ newBatch: { name: 'Big Batch — B' }, studentIds: [s2, s3] }],
    });
    expect(out.remaining).toBe(1);
    expect(out.groups[0]).toMatchObject({ created: true, moved: 2, batchName: 'Big Batch — B' });
    const created = one('SELECT * FROM batches WHERE id=?', out.groups[0].batchId);
    expect(created).toMatchObject({ teacher_id: 't-1', room_id: 'room-9', fee: 500000, course_id: 'course-1' });
    const outsider = student({ name: 'Outsider' });
    expect(() => A.splitBatch(db, {
      instituteId: INST, sourceBatchId: src,
      groups: [{ newBatch: { name: 'Nope' }, studentIds: [outsider] }],
    })).toThrowError(/no active enrollment/);
    // failed split left no half-created batch behind (transaction)
    expect(one("SELECT COUNT(*) c FROM batches WHERE name='Nope'").c).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('teacher workload', () => {
  it('counts classes/minutes/students, flags overload and conflicts', () => {
    const t1 = ins('teachers', { name: 'Teacher One' });
    const t2 = ins('teachers', { name: 'Teacher Two' });
    const b1 = batch({ name: 'B1', teacher_id: t1 });
    const b2 = batch({ name: 'B2', teacher_id: t2, assistant_id: t1 });
    enroll(student({ name: 'A' }), b1); enroll(student({ name: 'B' }), b1);
    enroll(student({ name: 'C' }), b2);
    const routine = (row: Record<string, any>) => ins('routines', { status: 'Scheduled', ...row });
    routine({ batch_id: b1, teacher_id: t1, subject_id: 'sub-1', day: 'Saturday', start_time: '09:00', end_time: '10:30' });
    routine({ batch_id: b1, teacher_id: t1, subject_id: 'sub-1', day: 'Monday', start_time: '09:00', end_time: '10:00' });
    routine({ batch_id: b2, teacher_id: t1, subject_id: 'sub-2', day: 'Monday', start_time: '09:30', end_time: '10:30' }); // clash
    routine({ batch_id: b2, teacher_id: t2, subject_id: 'sub-2', day: 'Tuesday', start_time: '11:00', end_time: '12:00' });
    ins('exams', { name: 'Final', invigilator: 'Teacher One', status: 'Scheduled' });

    const { teachers } = A.teacherWorkload(db, { instituteId: INST, maxClassesPerWeek: 2 });
    const w1 = teachers.find((t) => t.teacherId === t1)!;
    expect(w1.classesPerWeek).toBe(3);
    expect(w1.minutesPerWeek).toBe(210);
    expect(w1.hoursPerWeek).toBe(3.5);
    expect(w1.studentsTaught).toBe(3);
    expect(w1.batchesAsTeacher).toBe(1);
    expect(w1.batchesAsAssistant).toBe(1);
    expect(w1.examsInvigilated).toBe(1);
    expect(w1.conflicts).toBe(1);
    expect(w1.overloaded).toBe(true);
    expect(teachers[0].teacherId).toBe(t1); // heaviest first
    const single = A.teacherWorkload(db, { instituteId: INST, teacherId: t2 });
    expect(single.teachers).toHaveLength(1);
    expect(single.teachers[0].overloaded).toBe(false);
  });
});

describe('dispatch registry', () => {
  it('exposes every DB method for service delegation', () => {
    for (const name of [
      'academic.findDuplicates', 'academic.transitionStudent', 'academic.bulkAttendance',
      'academic.attendanceAnalytics', 'academic.checkRoutineConflicts', 'academic.recordMarks',
      'academic.examResults', 'academic.buildQuestionPaper', 'academic.startMcqAttempt',
      'academic.submitMcqAttempt', 'academic.mcqRanking', 'academic.studentPerformance',
      'academic.issueCertificate', 'academic.mergeBatches', 'academic.splitBatch',
      'academic.teacherWorkload',
    ]) {
      expect(typeof A.ACADEMIC_DB_METHODS[name]).toBe('function');
    }
  });
});
