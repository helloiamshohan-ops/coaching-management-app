// Seed data: system roles + realistic Bangladeshi demo institute (sample data,
// clearly labelled). Dates are relative to today so dashboards look alive.
// Demo builds additionally ROLL the sample dates forward on every launch
// (refreshDemoToday): a demo DB seeded days ago must still open on a rich
// "Today" — collected fees, attendance, classes, exam, events, enquiries —
// on any calendar date, including Fridays and month boundaries.
import { type Db, type Row, id as uuid, nowIso, today, hashPassword, tx } from './db';
import { SEED_ROLES } from '../shared/permissions';
import { DEFAULT_MESSAGE_TEMPLATES } from './academic';

export function ensureRoles(db: Db, instituteId: string): Record<string, string> {
  const out: Record<string, string> = {};
  const now = nowIso();
  for (const role of SEED_ROLES) {
    const existing = db.prepare('SELECT id FROM roles WHERE institute_id=? AND name=?')
      .get(instituteId, role.name) as Row | undefined;
    if (existing) { out[role.name] = String(existing.id); continue; }
    const rid = uuid();
    db.prepare(`INSERT INTO roles(id,institute_id,name,permissions,is_system,created_at,updated_at)
      VALUES(?,?,?,?,1,?,?)`).run(rid, instituteId, role.name, JSON.stringify(role.permissions), now, now);
    out[role.name] = rid;
  }
  return out;
}
export const DEMO_INSTITUTE_NAME = 'Uttaran Academic Coaching';
export const DEMO_OWNER = { username: 'owner', password: 'demo12345' };

const d = (offsetDays: number): string => {
  const x = new Date(); x.setDate(x.getDate() + offsetDays);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const period = (offsetMonths = 0): string => {
  const x = new Date(); x.setMonth(x.getMonth() + offsetMonths);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};
const tk = (taka: number): number => Math.round(taka * 100);
/** Local timestamp on a YYYY-MM-DD date at a wall-clock hour (ISO/UTC stored). */
const atTime = (date: string, hour: number, minute = 0): string => {
  const [y, m, dd] = date.split('-').map(Number);
  return new Date(y, m - 1, dd, hour, minute).toISOString();
};
/** Offset date clamped so it never crosses into the previous month. */
const dInMonth = (offsetDays: number): string => {
  const now = new Date();
  return d(Math.max(offsetDays, -(now.getDate() - 1)));
};
/** Payment day offsets by student index: six collections land TODAY (spread
 *  across the day for the intraday chart), the rest trail over the past week
 *  so 7d/30d/month ranges are alive too. Unpaid indices (4,9,14,19) absent. */
const PAYMENT_OFFSET: Record<number, number> = {
  0: 0, 1: 0, 2: 0, 3: -1, 5: 0, 6: 0, 7: 0, 8: -1, 10: -1, 11: -1,
  12: -2, 13: -2, 15: -2, 16: -3, 17: -3, 18: -5, 20: -5, 21: -7,
};
const PAYMENT_HOUR: Record<number, number> = {
  0: 9, 1: 10, 2: 11, 3: 12, 5: 13, 6: 15, 7: 17, 8: 10, 10: 12, 11: 16,
  12: 10, 13: 14, 15: 17, 16: 11, 17: 15, 18: 12, 20: 16, 21: 10,
};

const STUDENT_NAMES = [
  'Ariful Islam', 'Fatema Akter', 'Tanvir Hasan', 'Nusrat Jahan', 'Mehedi Hasan',
  'Sharmin Akter', 'Rakibul Islam', 'Tasnim Rahman', 'Sakib Chowdhury', 'Mitu Rani Das',
  'Imran Hossain', 'Sabina Yasmin', 'Fahim Ahmed', 'Ruma Khatun', 'Naimul Islam',
  'Priya Saha', 'Hasibul Hasan', 'Farhana Islam', 'Shanto Barua', 'Ayesha Siddiqua',
  'Rifat Khan', 'Sumaiya Akter', 'Arman Hossain', 'Nabila Rahman',
];
const GUARDIAN_NAMES = [
  'Abdul Karim', 'Mohammad Selim', 'Nur Islam', 'Shahidul Islam', 'Golam Mostafa',
  'Abdur Rahim', 'Mizanur Rahman', 'Harunur Rashid', 'Shamsul Haque', 'Anwar Hossain',
  'Delwar Hossain', 'Kamrul Hasan',
];

/** Insert sample data into an existing institute. Idempotent per institute. */
export function seedSampleData(db: Db, instituteId: string, mainBranchId?: string): { seeded: boolean; instituteId: string } {
  const existing = db.prepare('SELECT COUNT(*) c FROM students WHERE institute_id=? AND deleted_at IS NULL')
    .get(instituteId) as Row;
  if (Number(existing.c) > 0) return { seeded: false, instituteId };
  const P = `s${instituteId.replace(/[^a-z0-9]/gi, '').slice(0, 8)}-`; // id prefix
  const now = nowIso();
  const TABLE: Record<string, string> = { gradeScales: 'grade_scales', feeStructures: 'fee_structures',
    mcqTests: 'mcq_tests', mcqAttempts: 'mcq_attempts', bookIssues: 'book_issues', leave: 'leave_records',
    messageTemplates: 'message_templates', feeFollowups: 'fee_followups',
    reportRemarks: 'report_remarks', seatPlans: 'seat_plans', seatAllocations: 'seat_allocations',
    examDuties: 'exam_duties', examEntries: 'exam_entries', classDiary: 'class_diary',
    installmentPlans: 'installment_plans', scholarshipAwards: 'scholarship_awards',
    meetingSlots: 'meeting_slots', onlineClasses: 'online_classes', stockItems: 'stock_items',
    stockMoves: 'stock_moves', transportRoutes: 'transport_routes',
    transportAssignments: 'transport_assignments', hostelRooms: 'hostel_rooms',
    hostelAllocations: 'hostel_allocations', studentNotes: 'student_notes',
    studentDocuments: 'student_documents', modelTestRegistrations: 'model_test_registrations',
    couponRedemptions: 'coupon_redemptions', trialClasses: 'trial_classes',
    feedbackResponses: 'feedback_responses', doubtTickets: 'doubt_tickets',
    batchTransfers: 'batch_transfers', purchaseOrders: 'purchase_orders',
    leaveAllocations: 'leave_allocations', discountApprovals: 'discount_approvals',
    recheckRequests: 'recheck_requests', recurringExpenses: 'recurring_expenses',
    achievementBadges: 'achievement_badges' };
  const ins = (entityKey: string, row: Row): string => {
    const table = TABLE[entityKey] ?? entityKey;
    const r: Row = { id: row.id ?? uuid(), institute_id: instituteId, created_at: now, updated_at: now, ...row };
    if (table === 'institutes') delete r.institute_id;
    const keys = Object.keys(r);
    db.prepare(`INSERT OR IGNORE INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`)
      .run(...keys.map((k) => r[k]));
    return String(r.id);
  };
  return tx(db, () => {
    const branchMain = mainBranchId ?? ins('branches', { id: `${P}br-main`, name: 'Mirpur Main Branch', address: 'House 12, Road 5, Mirpur 10, Dhaka 1216', phone: '01711000001', manager: 'Md. Rezaul Karim', status: 'Active' });
    const branchUttara = ins('branches', { id: `${P}br-uttara`, name: 'Uttara Branch', address: 'Sector 7, Uttara, Dhaka 1230', phone: '01711000002', manager: 'Sharmin Nahar', status: 'Active' });
    const session = ins('sessions', { id: `${P}ses`, name: `${new Date().getFullYear()} Academic Session`, start_date: d(-150), end_date: d(210), is_current: 1 });
    ins('departments', { id: `${P}dep-sci`, name: 'Science', branch_id: branchMain });
    ins('departments', { id: `${P}dep-lang`, name: 'Language & IT', branch_id: branchUttara });
    for (const [i, lvl] of ['Class 9', 'Class 10 (SSC)', 'Class 11', 'Class 12 (HSC)', 'Admission', 'IELTS'].entries()) {
      ins('levels', { id: `${P}lvl-${i}`, name: lvl, kind: 'Class', sort: i + 1 });
    }
    const courses: Record<string, string> = {};
    const courseDefs: [string, string, string, number, number, number][] = [
      ['ssc', 'SSC Science Batch 2027', 'SSC', 18000, 2000, 1500],
      ['hsc', 'HSC Science Batch 2027', 'HSC', 24000, 3000, 2000],
      ['adm', 'University Admission (Science)', 'University Admission', 15000, 2000, 0],
      ['ielts', 'IELTS Foundation to Advanced', 'IELTS', 12000, 1000, 0],
      ['it', 'Computer & Freelancing Basics', 'Computer', 10000, 1000, 0],
    ];
    for (const [key, name, category, fee, admFee, monthly] of courseDefs) {
      courses[key] = ins('courses', { id: `${P}crs-${key}`, name, category, branch_id: key === 'ielts' || key === 'it' ? branchUttara : branchMain,
        duration_months: key === 'ssc' || key === 'hsc' ? 12 : 4, start_date: d(-120), end_date: d(240),
        course_fee: tk(fee), admission_fee: tk(admFee), monthly_fee: tk(monthly), capacity: 40, status: 'Active',
        description: 'Sample course — replace with your own.' });
    }
    const subjects: Record<string, string> = {};
    for (const [key, name, code, course] of [
      ['phy', 'Physics', 'PHY', 'hsc'], ['chem', 'Chemistry', 'CHE', 'hsc'], ['math', 'Higher Mathematics', 'HM', 'hsc'],
      ['bio', 'Biology', 'BIO', 'hsc'], ['eng', 'English', 'ENG', 'ssc'], ['ict', 'ICT', 'ICT', 'hsc'],
    ] as const) {
      subjects[key] = ins('subjects', { id: `${P}sub-${key}`, name, code, course_id: courses[course], difficulty: 'Medium' });
    }
    const chapters: string[] = [];
    for (const [i, ch] of ['Vector', 'Newtonian Mechanics', 'Work, Energy & Power', 'Gravitation'].entries()) {
      chapters.push(ins('chapters', { id: `${P}ch-${i}`, name: ch, subject_id: subjects.phy, kind: 'Chapter', sort: i + 1 }));
    }
    const rooms: string[] = [];
    for (const [i, room] of ['Room 201', 'Room 202', 'Room 301', 'Computer Lab'].entries()) {
      rooms.push(ins('classrooms', { id: `${P}room-${i}`, name: room, branch_id: i === 3 ? branchUttara : branchMain,
        floor: String(2 + Math.floor(i / 2)), capacity: i === 3 ? 20 : 40, kind: i === 3 ? 'Lab' : 'Classroom', status: 'Available' }));
    }
    const teachers: string[] = [];
    const teacherDefs: [string, string, string, number][] = [
      ['Engr. Kamrul Hasan', 'Physics', 'BSc, BUET', 45000], ['Dr. Farhana Rahman', 'Chemistry', 'PhD, Dhaka University', 50000],
      ['Md. Shafiqul Islam', 'Higher Mathematics', 'MSc, Rajshahi University', 42000],
      ['Nusrat Sharmin', 'Biology', 'MSc, Jahangirnagar University', 38000],
      ['Tanvir Ahmed', 'English / IELTS', 'MA, Dhaka University; IELTS 8.0', 40000],
      ['Arif Chowdhury', 'ICT / Programming', 'BSc CSE, DIU', 36000],
    ];
    teacherDefs.forEach(([name, spec, qual, salary], i) => {
      teachers.push(ins('teachers', { id: `${P}tch-${i}`, name, phone: `0181100000${i + 1}`,
        email: `teacher${i + 1}@example.com`, qualification: qual, experience: `${5 + i} years`,
        specialization: spec, branch_id: i >= 4 ? branchUttara : branchMain, joining_date: d(-400 - i * 30),
        employment_type: 'Full-time', salary_model: 'Fixed Monthly', salary_amount: tk(salary), status: 'Active' }));
    });
    const staffDefs: [string, string, number][] = [
      ['Rezaul Karim', 'Administrative Officer', 30000], ['Sharmin Nahar', 'Admission Officer', 25000],
      ['Abul Kalam', 'Accountant', 28000], ['Rina Akter', 'Receptionist', 18000],
    ];
    staffDefs.forEach(([name, designation, salary], i) => {
      ins('staff', { id: `${P}stf-${i}`, name, phone: `0191100000${i + 1}`, designation,
        department: 'Administration', branch_id: branchMain, joining_date: d(-300 - i * 20),
        salary_amount: tk(salary), status: 'Active' });
    });
    const guardians: string[] = GUARDIAN_NAMES.map((name, i) =>
      ins('guardians', { id: `${P}grd-${i}`, name, phone: `017120000${String(i + 1).padStart(2, '0')}`,
        relationship: i % 3 === 2 ? 'Mother' : 'Father', occupation: ['Business', 'Service', 'Teacher', 'Farmer'][i % 4],
        address: 'Mirpur, Dhaka' }));
    const students: string[] = STUDENT_NAMES.map((name, i) => {
      const hsc = i < 14;
      return ins('students', { id: `${P}stu-${i}`, name, roll: String(i + 1).padStart(3, '0'),
        phone: `016120000${String(i + 1).padStart(2, '0')}`, guardian_id: guardians[i % guardians.length],
        guardian_phone: `017120000${String((i % guardians.length) + 1).padStart(2, '0')}`,
        dob: d(-365 * (hsc ? 17 : 15) - i * 17), gender: i % 2 ? 'Female' : 'Male',
        present_address: 'Mirpur, Dhaka', permanent_address: ['Barisal', 'Comilla', 'Khulna', 'Rajshahi'][i % 4],
        institution: hsc ? 'Dhaka College' : 'Mirpur Bangla High School',
        class_level: hsc ? 'Class 12' : 'Class 10', group_name: 'Science',
        branch_id: branchMain, session_id: session, admission_date: d(-110 + i),
        emergency_contact: `017120000${String((i % guardians.length) + 1).padStart(2, '0')}`,
        status: i === 23 ? 'Pending' : 'Active' });
    });
    const batches: Record<string, string> = {};
    const batchDefs: [string, string, string, number, number][] = [
      ['hsc-a', 'HSC 27 Physics A', 'hsc', 0, 2000], ['hsc-b', 'HSC 27 Chemistry B', 'hsc', 1, 2000],
      ['ssc-a', 'SSC 27 Science A', 'ssc', 2, 1500], ['ielts-a', 'IELTS Morning', 'ielts', 4, 3000],
    ];
    batchDefs.forEach(([key, name, course, teacher, fee], i) => {
      batches[key] = ins('batches', { id: `${P}bat-${key}`, name, course_id: courses[course],
        subject_id: [subjects.phy, subjects.chem, subjects.math, subjects.eng][i], session_id: session,
        teacher_id: teachers[teacher], branch_id: key === 'ielts-a' ? branchUttara : branchMain,
        room_id: rooms[i % rooms.length], start_date: d(-110), end_date: d(250), capacity: 40,
        fee: tk(fee), status: 'Active' });
    });
    const enrollments: string[] = [];
    students.forEach((studentId, i) => {
      const batch = i < 14 ? batches['hsc-a'] : batches['ssc-a'];
      enrollments.push(ins('enrollments', { id: `${P}enr-${i}`, student_id: studentId,
        course_id: i < 14 ? courses.hsc : courses.ssc, batch_id: batch, session_id: session,
        admission_id: `ADM-${String(i + 1).padStart(4, '0')}`, roll: String(i + 1).padStart(3, '0'),
        enrolled_on: d(-110 + i), discount_pct: i % 7 === 0 ? 10 : 0, status: 'Active' }));
    });
    const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    days.forEach((day, i) => {
      ins('routines', { id: `${P}rou-${i}`, batch_id: batches['hsc-a'], subject_id: [subjects.phy, subjects.chem, subjects.math][i % 3],
        teacher_id: teachers[i % 3], room_id: rooms[0], day, start_time: '16:00', end_time: '17:30', kind: 'Regular', status: 'Scheduled' });
      ins('routines', { id: `${P}rou2-${i}`, batch_id: batches['ssc-a'], subject_id: [subjects.math, subjects.eng, subjects.ict][i % 3],
        teacher_id: teachers[2 + (i % 3)], room_id: rooms[1], day, start_time: '18:00', end_time: '19:30', kind: 'Regular', status: 'Scheduled' });
    });
    // Friday special classes: every weekday, Friday included, has classes
    // today — the dashboard must never open on "no classes" in the demo.
    ins('routines', { id: `${P}rou-fri-1`, batch_id: batches['hsc-a'], subject_id: subjects.phy,
      teacher_id: teachers[0], room_id: rooms[0], day: 'Friday', start_time: '10:00', end_time: '11:30', kind: 'Special', status: 'Scheduled' });
    ins('routines', { id: `${P}rou-fri-2`, batch_id: batches['ssc-a'], subject_id: subjects.math,
      teacher_id: teachers[2], room_id: rooms[1], day: 'Friday', start_time: '15:00', end_time: '16:30', kind: 'Special', status: 'Scheduled' });
    ins('routines', { id: `${P}rou-fri-3`, batch_id: batches['ielts-a'], subject_id: subjects.eng,
      teacher_id: teachers[4], room_id: rooms[3], day: 'Friday', start_time: '17:00', end_time: '18:30', kind: 'Special', status: 'Scheduled' });
    for (let back = 6; back >= 0; back--) {
      students.slice(0, 20).forEach((studentId, i) => {
        ins('attendance', { id: `${P}att-${back}-${i}`, person_type: 'Student', person_id: studentId,
          batch_id: i < 14 ? batches['hsc-a'] : batches['ssc-a'], date: d(-back),
          status: (i + back) % 11 === 0 ? 'Absent' : (i + back) % 7 === 0 ? 'Late' : 'Present' });
      });
    }
    ins('leave', { id: `${P}lv-1`, person_type: 'Teacher', person_id: teachers[3], leave_type: 'Sick',
      from_date: d(1), to_date: d(2), status: 'Pending', notes: 'Sample leave request' });
    const exam = ins('exams', { id: `${P}exm-1`, name: 'HSC Physics Monthly Test', exam_type: 'Monthly Test',
      course_id: courses.hsc, batch_id: batches['hsc-a'], subject_id: subjects.phy, date: d(-5),
      start_time: '16:00', duration_min: 60, full_marks: 50, pass_marks: 20, negative_mark: 0.25,
      room_id: rooms[0], invigilator: teacherDefs[0][0], status: 'Result Published' });
    ins('exams', { id: `${P}exm-today`, name: 'HSC Chemistry Weekly Test', exam_type: 'Weekly Test',
      course_id: courses.hsc, batch_id: batches['hsc-b'], subject_id: subjects.chem, date: today(),
      start_time: '16:00', duration_min: 60, full_marks: 50, pass_marks: 20, negative_mark: 0.25,
      room_id: rooms[1], invigilator: teacherDefs[1][0], status: 'Scheduled' });
    ins('exams', { id: `${P}exm-2`, name: 'SSC Model Test 1', exam_type: 'Model Test', course_id: courses.ssc,
      batch_id: batches['ssc-a'], subject_id: subjects.math, date: d(3), start_time: '10:00',
      duration_min: 120, full_marks: 100, pass_marks: 33, room_id: rooms[1], status: 'Scheduled' });
    students.slice(0, 14).forEach((studentId, i) => {
      ins('marks', { id: `${P}mrk-${i}`, exam_id: exam, student_id: studentId,
        written: 18 + ((i * 7) % 14), mcq: 10 + ((i * 5) % 9), correct: 10 + ((i * 5) % 9),
        wrong: (i * 3) % 5, unanswered: i % 3, absent: 0, approved: 1 });
    });
    ins('gradeScales', { id: `${P}gs-1`, name: 'Bangladesh Board Scale', pass_pct: 33,
      rules: JSON.stringify([{ min: 80, grade: 'A+', gpa: 5 }, { min: 70, grade: 'A', gpa: 4 },
        { min: 60, grade: 'A-', gpa: 3.5 }, { min: 50, grade: 'B', gpa: 3 },
        { min: 40, grade: 'C', gpa: 2 }, { min: 33, grade: 'D', gpa: 1 }, { min: 0, grade: 'F', gpa: 0 }]) });
    const qDefs: [string, string, string][] = [
      ['What is the SI unit of force?', 'Newton\nJoule\nWatt\nPascal', 'A'],
      ['Which quantity is a vector?', 'Mass\nSpeed\nVelocity\nTemperature', 'C'],
      ['Acceleration due to gravity g is approximately —', '9.8 m/s²\n10.8 m/s²\n8.9 m/s²\n11.2 m/s²', 'A'],
      ['Work done is zero when force and displacement are —', 'Parallel\nPerpendicular\nOpposite\nEqual', 'B'],
      ['The dimension of momentum is —', '[MLT⁻¹]\n[ML²T⁻²]\n[MLT⁻²]\n[M²LT⁻¹]', 'A'],
      ['Which is a scalar quantity?', 'Displacement\nForce\nEnergy\nMomentum', 'C'],
      ['1 kWh equals —', '3.6×10⁶ J\n3.6×10⁵ J\n6.3×10⁶ J\n1.6×10⁻¹⁹ J', 'A'],
      ['Free fall acceleration does not depend on —', 'Height\nMass of the body\nLatitude\nDepth', 'B'],
    ];
    const questionIds = qDefs.map(([q, options, answer], i) => ins('questions', {
      id: `${P}q-${i}`, question: q, subject_id: subjects.phy, chapter_id: chapters[i % chapters.length],
      difficulty: ['Easy', 'Medium', 'Hard'][i % 3], qtype: 'MCQ', options, answer,
      explanation: 'Sample explanation.', marks: 1, negative: 0.25, tags: 'physics,sample', status: 'Active' }));
    ins('papers', { id: `${P}pap-1`, name: 'Physics Monthly Question Paper', exam_id: exam,
      question_ids: JSON.stringify(questionIds), total_marks: 50, duration_min: 60,
      instructions: 'Answer all questions. Negative marking applies.' });
    const mcqTest = ins('mcqTests', { id: `${P}mcq-1`, name: 'Physics MCQ Practice 1', batch_id: batches['hsc-a'],
      subject_id: subjects.phy, question_ids: JSON.stringify(questionIds), duration_min: 15,
      negative_mark: 0.25, randomize: 1, status: 'Live' });
    students.slice(0, 5).forEach((studentId, i) => {
      ins('mcqAttempts', { id: `${P}attm-${i}`, test_id: mcqTest, student_id: studentId,
        answers: JSON.stringify({}), score: 5 + i * 0.75, correct: 5 + (i % 3), wrong: i % 2, status: 'Submitted' });
    });
    // Finance sample: accounts, fee structures, current-month invoices/payments.
    const accounts: Record<string, string> = {};
    for (const [key, name, kind, opening] of [
      ['cash', 'Cash', 'Cash', 25000], ['bank', 'Bank — Dutch-Bangla', 'Bank', 180000],
      ['bkash', 'bKash Merchant', 'bKash', 32000], ['nagad', 'Nagad', 'Nagad', 8500],
    ] as const) {
      accounts[key] = ins('accounts', { id: `${P}acc-${key}`, name, kind, branch_id: branchMain,
        opening_balance: tk(opening), balance: tk(opening), status: 'Active' });
    }
    ins('feeStructures', { id: `${P}fee-hsc`, name: 'HSC Monthly Tuition', category: 'Monthly Tuition',
      course_id: courses.hsc, batch_id: batches['hsc-a'], branch_id: branchMain, amount: tk(2000), recurring: 1, due_day: 10 });
    ins('feeStructures', { id: `${P}fee-ssc`, name: 'SSC Monthly Tuition', category: 'Monthly Tuition',
      course_id: courses.ssc, batch_id: batches['ssc-a'], branch_id: branchMain, amount: tk(1500), recurring: 1, due_day: 10 });
    const methods = ['Cash', 'bKash', 'Bank', 'Nagad'];
    let receipt = 0;
    students.slice(0, 22).forEach((studentId, i) => {
      const amount = tk(i < 14 ? 2000 : 1500);
      const discount = i % 7 === 0 ? tk(200) : 0;
      const net = amount - discount;
      // Paid never exceeds the net billed amount (D-13): a discounted
      // full-payer pays the discounted net, not the gross amount.
      const paid = i % 5 === 4 ? 0 : i % 5 === 3 ? Math.floor(net / 2) : net;
      // Invoices issued across this month (several today) so Billed is
      // non-zero in the Today range as well as This month.
      const issuedOn = i < 8 ? today() : dInMonth(-(1 + (i % 6)));
      const invoiceId = ins('invoices', { id: `${P}inv-${i}`, invoice_no: `INV-${period()}-${String(i + 1).padStart(4, '0')}`,
        student_id: studentId, enrollment_id: enrollments[i], category: 'Monthly Tuition', period: period(),
        amount, discount, fine: 0, paid, due_date: `${period()}-10`,
        branch_id: branchMain, status: paid === 0 ? 'Unpaid' : paid < net ? 'Partial' : 'Paid',
        created_at: atTime(issuedOn, 9 + (i % 8), (i * 7) % 60),
        updated_at: atTime(issuedOn, 9 + (i % 8), (i * 7) % 60) });
      if (paid > 0) {
        receipt++;
        const payDate = d(PAYMENT_OFFSET[i] ?? -1);
        ins('payments', { id: `${P}pay-${i}`, receipt_no: `RCPT-${String(receipt).padStart(5, '0')}`,
          student_id: studentId, invoice_id: invoiceId, amount: paid, method: methods[i % 4],
          account_id: accounts[['cash', 'bkash', 'bank', 'nagad'][i % 4]], date: payDate,
          reference: i % 4 === 1 ? `TXN${880000 + i}` : '', status: 'Completed',
          created_at: atTime(payDate, PAYMENT_HOUR[i] ?? 11, (i * 11) % 60),
          updated_at: atTime(payDate, PAYMENT_HOUR[i] ?? 11, (i * 11) % 60) });
      }
    });
    const expenseDefs: [string, string, number][] = [
      ['Office Rent — Mirpur', 'Office Rent', 45000], ['Electricity Bill', 'Electricity', 6800],
      ['Internet Bill', 'Internet', 2500], ['Facebook Marketing', 'Marketing', 5000],
      ['Question Printing', 'Printing', 3200],
    ];
    const expenseOffsets = [null, -2, -4, -1, 0] as const; // rent on month start, printing today
    expenseDefs.forEach(([title, category, amount], i) => {
      ins('expenses', { id: `${P}exp-${i}`, title, kind: 'Expense', category, amount: tk(amount),
        method: i === 0 ? 'Bank' : 'Cash', account_id: i === 0 ? accounts.bank : accounts.cash,
        branch_id: branchMain,
        date: expenseOffsets[i] === null ? dInMonth(-31) : dInMonth(expenseOffsets[i]) });
    });
    teachers.forEach((teacherId, i) => {
      const base = tk(teacherDefs[i][3]);
      ins('payroll', { id: `${P}payr-${i}`, person_type: 'Teacher', person_id: teacherId, period: period(-1),
        base, classes: 24, bonus: 0, deduction: 0, advance: 0, net: base, paid: base, method: 'Bank', status: 'Paid' });
    });
    const enquiryStatuses = ['New', 'Contacted', 'Interested', 'Follow-up Required', 'Admission Confirmed'];
    for (let i = 0; i < 6; i++) {
      ins('enquiries', { id: `${P}enq-${i}`, name: ['Rahim Uddin', 'Sadia Islam', 'Kamal Hossain', 'Tania Akter', 'Shakil Khan', 'Mousumi Das'][i],
        phone: `0151200000${i + 1}`, guardian_phone: `0171200001${i}`, course_id: [courses.hsc, courses.ssc, courses.ielts][i % 3],
        enquiry_date: d([0, 0, 0, -1, -2, -3][i]), source: ['Walk-in', 'Facebook', 'Phone', 'Referral'][i % 4],
        assigned_to: 'Sharmin Nahar', followup_date: d([0, 1, 2, 0, 3, 4][i]), status: enquiryStatuses[i % enquiryStatuses.length] });
    }
    const assignment = ins('assignments', { id: `${P}asg-1`, name: 'Physics Chapter 2 Problems', batch_id: batches['hsc-a'],
      subject_id: subjects.phy, chapter_id: chapters[1], issued: d(-4), deadline: d(2), marks: 20,
      description: 'Solve problems 1–10 from the chapter exercise.', status: 'Open' });
    students.slice(0, 8).forEach((studentId, i) => {
      ins('submissions', { id: `${P}subm-${i}`, assignment_id: assignment, student_id: studentId,
        submitted_on: i < 4 ? today() : d(-1), score: i < 5 ? 14 + i : 0, status: i < 5 ? 'Evaluated' : 'Submitted' });
    });
    ins('materials', { id: `${P}mat-1`, name: 'Physics Vector Notes (PDF)', course_id: courses.hsc,
      batch_id: batches['hsc-a'], subject_id: subjects.phy, kind: 'PDF Notes', file_path: '', notes: 'Sample material entry' });
    ins('certificates', { id: `${P}cert-1`, cert_no: 'CERT-0001', student_id: students[0], kind: 'Merit',
      course_id: courses.hsc, issued_on: d(-12), signatory: 'Md. Rezaul Karim', status: 'Issued' });
    ins('notices', { id: `${P}not-1`, name: 'Monthly Test Routine Published', body: 'The monthly test routine is available at the office and notice board.',
      audience: 'Institute-wide', branch_id: branchMain, publish_on: d(-1), status: 'Published' });
    ins('notices', { id: `${P}not-2`, name: 'Fee Payment Reminder', body: 'Please clear this month\'s tuition fee by the 10th.',
      audience: 'Students', branch_id: branchMain, publish_on: today(), status: 'Published' });
    const book = ins('books', { id: `${P}book-1`, name: 'Physics 1st Paper — Dr. Shahjahan Tapan', isbn: '9789840000001',
      author: 'Dr. Shahjahan Tapan', publisher: 'Hasan Book House', category: 'Physics', total_copies: 10, available: 8 });
    ins('books', { id: `${P}book-2`, name: 'Higher Mathematics 1st Paper', isbn: '9789840000002',
      author: 'S.U. Ahmed', publisher: 'Akshorpatra', category: 'Mathematics', total_copies: 8, available: 8 });
    ins('bookIssues', { id: `${P}bi-1`, book_id: book, person_type: 'Student', person_id: students[1],
      issued_on: d(-6), due_on: d(8), status: 'Issued' });
    ins('events', { id: `${P}ev-today`, name: 'Admission Counselling Day', kind: 'Admission', date: today(),
      branch_id: branchMain, notes: 'Sample event — walk-in admission counselling all day' });
    ins('events', { id: `${P}ev-1`, name: 'Parent Meeting — HSC Batch', kind: 'Parent Meeting', date: d(4),
      branch_id: branchMain, notes: 'Sample event' });
    ins('events', { id: `${P}ev-2`, name: 'Weekly Holiday', kind: 'Holiday', date: d(7), branch_id: branchMain });

    // --- Competitor-gap waves 1-3 sample data (copy-only messages, A4-only) ---
    DEFAULT_MESSAGE_TEMPLATES.forEach((t, i) => {
      ins('messageTemplates', { id: `${P}tpl-${i}`, name: t.name, kind: t.kind,
        lang: t.lang, body: t.body, status: 'Active' });
    });
    [4, 9, 14, 19].forEach((si, i) => {
      ins('feeFollowups', { id: `${P}ff-${i}`, student_id: students[si],
        invoice_id: `${P}inv-${si}`, date: d([-1, -3, -2, -4][i]), channel: ['Call', 'Message Copied', 'Visit', 'Call'][i],
        promise_date: [d(0), d(-1), d(2), d(4)][i], promised_amount: tk(si < 14 ? 2000 : 1500),
        outcome: 'Promised', staff_name: 'Rina Akter', notes: 'Sample follow-up' });
    });
    students.slice(0, 3).forEach((studentId, i) => {
      ins('reportRemarks', { id: `${P}rr-${i}`, student_id: studentId,
        period_label: 'Current term', from_date: d(-90), to_date: today(),
        teacher_id: teachers[0], guardian_signature: 1,
        remark: ['Consistent effort; keep practising numerical problems daily.',
          'Good progress in theory; needs more timed MCQ practice.',
          'Improving steadily; revise vector chapter once more.'][i] });
    });
    const seatPlan = ins('seatPlans', { id: `${P}sp-1`, name: 'HSC Physics Monthly Test — Seat Plan',
      exam_id: exam, strategy: 'Mixed Batch', seed: 'demo-seed',
      rooms_json: JSON.stringify([{ id: rooms[0], name: 'Room 201', rows: 5, cols: 4 }]), status: 'Final' });
    students.slice(0, 14).forEach((studentId, i) => {
      ins('seatAllocations', { id: `${P}sa-${i}`, plan_id: seatPlan, exam_id: exam,
        student_id: studentId, batch_id: batches['hsc-a'], room_id: rooms[0], room_name: 'Room 201',
        seat_label: `${String.fromCharCode(65 + Math.floor(i / 4))}${(i % 4) + 1}`,
        row_no: Math.floor(i / 4) + 1, col_no: (i % 4) + 1 });
    });
    ins('examDuties', { id: `${P}duty-1`, exam_id: exam, room_id: rooms[0], room_name: 'Room 201',
      teacher_id: teachers[1], role: 'Chief Invigilator', status: 'Confirmed' });
    ins('examDuties', { id: `${P}duty-2`, exam_id: exam, room_id: rooms[0], room_name: 'Room 201',
      teacher_id: teachers[3], role: 'Invigilator', status: 'Assigned' });
    students.slice(0, 3).forEach((studentId, i) => {
      ins('examEntries', { id: `${P}ee-${i}`, exam_id: exam, student_id: studentId,
        batch_id: batches['hsc-a'], code: `ADM-${String(i + 1).padStart(4, '0')}`,
        date: d(-5), entered_at: `${d(-5)}T16:0${i}:00`, source: 'Barcode Scan', status: 'Entered' });
    });
    [['Nusrat Karim', '01713000001', 'Waiting', 1], ['Hasan Mahmud', '01713000002', 'Waiting', 2],
     ['Farzana Ahmed', '01713000003', 'Offered', 3]].forEach(([name, phone, status, position], i) => {
      ins('waitlist', { id: `${P}wl-${i}`, name, phone, batch_id: batches['hsc-a'],
        position, joined_on: d(-6 + i), offer_expires_on: status === 'Offered' ? d(2) : null,
        status, notes: 'Sample waitlist entry' });
    });
    for (let back = 5; back >= 0; back--) {
      ins('classDiary', { id: `${P}diary-${back}`, batch_id: batches['hsc-a'], date: d(-back),
        subject_id: [subjects.phy, subjects.chem, subjects.math][back % 3],
        teacher_id: teachers[back % 3], chapter_id: chapters[back % chapters.length],
        topic_taught: ['Vector addition and components', 'Chemical equilibrium basics',
          'Differentiation rules', 'Newton laws numericals', 'Organic naming practice',
          'Integration by parts'][back],
        homework: 'Chapter exercise questions 1-8', homework_due: d(-back + 2),
        next_topic: 'Problem-solving class', remarks: 'Sample diary entry' });
    }
    // One clear absence streak for the at-risk demo.
    for (const back of [0, 1, 2]) {
      db.prepare(`UPDATE attendance SET status='Absent' WHERE id=?`).run(`${P}att-${back}-5`);
    }
    ins('substitutions', { id: `${P}sub-1`, date: today(), routine_id: `${P}rou-0`,
      batch_id: batches['hsc-a'], subject_id: subjects.phy,
      absent_teacher_id: teachers[0], substitute_teacher_id: teachers[5],
      start_time: '16:00', end_time: '17:30', status: 'Confirmed', notes: 'Sample substitution' });
    ins('substitutions', { id: `${P}sub-2`, date: d(1), batch_id: batches['ssc-a'],
      subject_id: subjects.eng, absent_teacher_id: teachers[4], substitute_teacher_id: teachers[3],
      start_time: '18:00', end_time: '19:30', status: 'Planned', notes: 'Sample substitution' });
    const plan = ins('installmentPlans', { id: `${P}plan-1`, student_id: students[2],
      enrollment_id: enrollments[2], category: 'Course Fee', total_amount: tk(15000),
      installment_count: 3, interval_months: 1, first_due_date: d(-30),
      branch_id: branchMain, status: 'Active', notes: 'Sample installment plan' });
    [0, 1, 2].forEach((i) => {
      ins('invoices', { id: `${P}inst-inv-${i}`, invoice_no: `INV-INST-${String(i + 1).padStart(4, '0')}`,
        student_id: students[2], enrollment_id: enrollments[2], category: 'Course Fee',
        period: period(i - 1), amount: tk(5000), discount: 0, fine: 0,
        paid: i === 0 ? tk(5000) : 0, due_date: d(-30 + i * 30),
        installment_plan_id: plan, installment_no: i + 1, branch_id: branchMain,
        status: i === 0 ? 'Paid' : 'Unpaid', notes: `Installment ${i + 1} of 3` });
    });
    const merit = ins('scholarships', { id: `${P}sch-1`, name: 'Merit Scholarship (Half Fee)',
      kind: 'Merit', value_type: 'Percent', value_pct: 50, value_amount: 0,
      max_recipients: 10, budget_cap: tk(100000), criteria: 'Top merit position in monthly test',
      valid_from: d(-60), valid_to: d(300), status: 'Active' });
    const need = ins('scholarships', { id: `${P}sch-2`, name: 'Need-Based Support',
      kind: 'Need Based', value_type: 'Fixed Amount', value_pct: 0, value_amount: tk(500),
      max_recipients: 20, budget_cap: tk(60000), criteria: 'Guardian income review by owner',
      valid_from: d(-60), valid_to: d(300), status: 'Active' });
    ins('scholarshipAwards', { id: `${P}awd-1`, student_id: students[0], scholarship_id: merit,
      enrollment_id: enrollments[0], approved_by: 'Demo Owner', reference_fee: tk(2000),
      value_amount: tk(1000), start_date: d(-30), end_date: d(25), status: 'Active' });
    ins('scholarshipAwards', { id: `${P}awd-2`, student_id: students[6], scholarship_id: need,
      enrollment_id: enrollments[6], approved_by: 'Demo Owner', reference_fee: tk(2000),
      value_amount: tk(500), start_date: d(-30), end_date: d(240), status: 'Active' });
    const meeting = ins('meetings', { id: `${P}meet-1`, name: 'Guardian Meeting — HSC Physics A',
      batch_id: batches['hsc-a'], course_id: courses.hsc, date: d(4), start_time: '16:00',
      venue: 'Room 201', agenda: 'Progress, attendance and fee update', status: 'Scheduled' });
    students.slice(0, 6).forEach((studentId, i) => {
      ins('meetingSlots', { id: `${P}slot-${i}`, meeting_id: meeting, student_id: studentId,
        guardian_id: guardians[i % guardians.length],
        guardian_name: GUARDIAN_NAMES[i % GUARDIAN_NAMES.length],
        guardian_phone: `017120000${String((i % guardians.length) + 1).padStart(2, '0')}`,
        slot_time: `16:${String(i * 10).padStart(2, '0')}`,
        status: i < 2 ? 'Confirmed' : 'Invited' });
    });
    ins('onlineClasses', { id: `${P}oc-1`, name: 'Physics Vector Revision (Online)',
      batch_id: batches['hsc-a'], subject_id: subjects.phy, teacher_id: teachers[0],
      platform: 'Zoom', link: 'https://zoom.us/j/1234567890', meeting_id: '123 456 7890',
      passcode_note: 'Shared with batch guardians', scheduled_date: today(), scheduled_time: '20:00',
      status: 'Scheduled', notes: 'Link record only — class runs on Zoom' });
    ins('onlineClasses', { id: `${P}oc-2`, name: 'IELTS Speaking Practice (Online)',
      batch_id: batches['ielts-a'], subject_id: subjects.eng, teacher_id: teachers[4],
      platform: 'Google Meet', link: 'https://meet.google.com/abc-defg-hij',
      scheduled_date: d(1), scheduled_time: '21:00', status: 'Scheduled' });
    ins('onlineClasses', { id: `${P}oc-3`, name: 'Chemistry Recorded Revision',
      batch_id: batches['hsc-b'], subject_id: subjects.chem, teacher_id: teachers[1],
      platform: 'YouTube', link: 'https://youtube.com/watch?v=sample',
      recording_link: 'https://youtube.com/watch?v=sample',
      scheduled_date: d(-3), scheduled_time: '20:00', status: 'Completed' });
    ins('alumni', { id: `${P}alum-1`, student_id: students[0], completion_year: new Date().getFullYear() - 1,
      result_achieved: 'BUET admission', institution_now: 'BUET', designation: 'CSE student',
      phone: '01612000001', consent_publish: 1, success_story: 1, status: 'Active',
      notes: 'Sample alumni success story' });
    ins('alumni', { id: `${P}alum-2`, student_id: students[1], completion_year: new Date().getFullYear() - 1,
      result_achieved: 'Dhaka Medical College admission', institution_now: 'Dhaka Medical College',
      designation: 'MBBS student', phone: '01612000002', consent_publish: 1, success_story: 1,
      status: 'Active', notes: 'Sample alumni success story' });
    // MCQ attempt answers so chapter/item analysis has real data.
    students.slice(0, 5).forEach((_studentId, i) => {
      const responses: Record<string, number> = {};
      questionIds.forEach((qid, qi) => { responses[qid] = (qi + i) % 4; });
      db.prepare(`UPDATE mcq_attempts SET answers=? WHERE id=?`)
        .run(JSON.stringify({ responses, source: 'sample' }), `${P}attm-${i}`);
    });
    // (enq-0 follow-up is due today — see enquiry seed above.)
    [['Projector — Room 201', 'Projector', 'PRJ-1001', 65000, rooms[0]],
     ['Desktop Computer — Office', 'Computer', 'PC-2001', 55000, rooms[3]],
     ['Printer — Office', 'Printer', 'PRN-3001', 28000, rooms[0]],
     ['Whiteboard — Room 202', 'Furniture', 'WB-4001', 12000, rooms[1]]].forEach(
      ([name, category, serial, cost, room], i) => {
        ins('assets', { id: `${P}asset-${i}`, name, category, serial_no: serial,
          purchase_date: d(-300 + i * 40), purchase_cost: tk(Number(cost)),
          warranty_end: d(40 + i * 90), room_id: room, assigned_to: 'Office',
          status: 'In Use', maintenance_note: 'Sample asset' });
      });
    const sheets = ins('stockItems', { id: `${P}stock-1`, name: 'Physics Lecture Sheet Set',
      category: 'Lecture Sheet', unit: 'set', low_stock_level: 50, unit_cost: tk(120), status: 'Active' });
    const paper = ins('stockItems', { id: `${P}stock-2`, name: 'A4 Exam Paper',
      category: 'Exam Paper', unit: 'ream', low_stock_level: 5, unit_cost: tk(450), status: 'Active' });
    const marker = ins('stockItems', { id: `${P}stock-3`, name: 'Whiteboard Marker',
      category: 'Stationery', unit: 'piece', low_stock_level: 12, unit_cost: tk(60), status: 'Active' });
    ins('stockMoves', { id: `${P}sm-1`, item_id: sheets, date: d(-20), kind: 'Stock In', quantity: 200, reason: 'Printed for HSC batch' });
    ins('stockMoves', { id: `${P}sm-2`, item_id: sheets, date: d(-5), kind: 'Stock Out', quantity: 165, reason: 'Issued to HSC Physics A' });
    ins('stockMoves', { id: `${P}sm-3`, item_id: paper, date: d(-15), kind: 'Stock In', quantity: 20, reason: 'Monthly purchase' });
    ins('stockMoves', { id: `${P}sm-4`, item_id: paper, date: d(-4), kind: 'Stock Out', quantity: 6, reason: 'Monthly test printing' });
    ins('stockMoves', { id: `${P}sm-5`, item_id: marker, date: d(-10), kind: 'Stock In', quantity: 36, reason: 'Stationery purchase' });
    ins('stockMoves', { id: `${P}sm-6`, item_id: marker, date: d(-2), kind: 'Stock Out', quantity: 10, reason: 'Classroom issue' });
    const vehicle = ins('vehicles', { id: `${P}veh-1`, name: 'Microbus 1', plate_no: 'DHAKA-METRO-CHA-11-2233',
      driver_name: 'Md. Jalal Uddin', driver_phone: '01813000001', capacity: 12, status: 'Active' });
    const route = ins('transportRoutes', { id: `${P}route-1`, name: 'Mirpur 10 — Pallabi — Mirpur 12',
      vehicle_id: vehicle, stops: 'Mirpur 10, Mirpur 11, Pallabi, Mirpur 12',
      monthly_fee: tk(1200), status: 'Active' });
    students.slice(0, 4).forEach((studentId, i) => {
      ins('transportAssignments', { id: `${P}ta-${i}`, student_id: studentId, route_id: route,
        pickup_point: ['Mirpur 10', 'Mirpur 11', 'Pallabi', 'Mirpur 12'][i],
        start_date: d(-60), status: 'Active' });
    });
    const hostelRoom = ins('hostelRooms', { id: `${P}hr-1`, building: 'Main Hostel', name: 'Room H-101',
      beds: 4, monthly_rent: tk(3500), status: 'Available' });
    ins('hostelRooms', { id: `${P}hr-2`, building: 'Main Hostel', name: 'Room H-102',
      beds: 4, monthly_rent: tk(3500), status: 'Available' });
    students.slice(4, 6).forEach((studentId, i) => {
      ins('hostelAllocations', { id: `${P}ha-${i}`, student_id: studentId, room_id: hostelRoom,
        bed_label: `B${i + 1}`, from_date: d(-45), status: 'Active' });
    });
    ins('studentNotes', { id: `${P}sn-1`, student_id: students[5], kind: 'Guardian Communication',
      date: d(-1), note: 'Guardian informed about three-day absence; promised to send medical note.',
      recorded_by: 'Rina Akter', visibility: 'Staff Only', status: 'Open' });
    ins('studentNotes', { id: `${P}sn-2`, student_id: students[0], kind: 'Achievement',
      date: d(-6), note: 'First position in physics monthly test.', recorded_by: 'Engr. Kamrul Hasan',
      visibility: 'Guardian Visible', status: 'Resolved' });
    ins('complaints', { id: `${P}comp-1`, name: 'Abdul Karim', phone: '01712000001',
      student_id: students[0], batch_id: batches['hsc-a'], category: 'Routine',
      description: 'Request to move Saturday class earlier.', date: d(-4),
      assigned_to: 'Rezaul Karim', followup_date: d(-1), status: 'In Progress' });
    ins('complaints', { id: `${P}comp-2`, name: 'Mohammad Selim', phone: '01712000002',
      student_id: students[1], batch_id: batches['hsc-a'], category: 'Facility',
      description: 'Fan noise in Room 201.', date: d(-8), assigned_to: 'Rezaul Karim',
      followup_date: d(-5), resolution: 'Fan serviced.', status: 'Resolved' });
    ['Photo', 'Birth Certificate', 'SSC Certificate', 'Transcript', 'Guardian NID'].forEach((kind, i) => {
      ins('studentDocuments', { id: `${P}doc-${i}`, student_id: students[0], document_kind: kind,
        status: i < 4 ? 'Received' : 'Missing', received_on: i < 4 ? d(-100) : null,
        file_path: '', notes: 'Sample checklist' });
    });
    students.slice(14, 17).forEach((studentId, i) => {
      ins('modelTestRegistrations', { id: `${P}mtr-${i}`, exam_id: `${P}exm-2`, student_id: studentId,
        name: STUDENT_NAMES[14 + i], phone: `016120000${15 + i}`, guardian_phone: '01712000005',
        institution: 'Mirpur Bangla High School', roll: `MT-${String(i + 1).padStart(3, '0')}`,
        fee: tk(300), status: 'Registered', notes: 'Sample open model-test registration' });
    });
    // --- Competitor-gap wave 2 sample data (growth & controls) ---
    const coupon = ins('coupons', { id: `${P}cpn-1`, code: 'NEWYEAR20',
      name: 'New Year Admission Offer', kind: 'Percent', value_pct: 20,
      max_discount: tk(2000), starts_on: d(-10), ends_on: d(20), max_uses: 50,
      status: 'Active', notes: 'Sample coupon campaign' });
    ins('coupons', { id: `${P}cpn-2`, code: 'FRIEND500', name: 'Bring a Friend',
      kind: 'Fixed Amount', value_amount: tk(500), starts_on: d(-30),
      ends_on: d(30), max_uses: 100, status: 'Active', notes: 'Sample coupon' });
    ins('couponRedemptions', { id: `${P}cpnr-1`, coupon_id: coupon,
      student_id: students[2], amount_basis: tk(10000), discount_amount: tk(2000),
      redeemed_on: d(-3), status: 'Applied', notes: 'Sample redemption' });
    ins('referrals', { id: `${P}ref-1`, referrer_student_id: students[0],
      referrer_name: STUDENT_NAMES[0], referred_name: 'Shakib Rahman',
      referred_phone: '01714000001', reward_kind: 'Fee Discount',
      reward_amount: tk(500), date: d(-6), status: 'Reward Due', notes: 'Sample referral' });
    ins('referrals', { id: `${P}ref-2`, referrer_student_id: students[1],
      referrer_name: STUDENT_NAMES[1], referred_name: 'Mim Akter',
      referred_phone: '01714000002', reward_kind: 'Fee Discount',
      reward_amount: tk(500), date: d(-2), status: 'Pending', notes: 'Sample referral' });
    ins('trialClasses', { id: `${P}tc-1`, name: 'Rahim Uddin', phone: '01715000001',
      course_id: courses.hsc, batch_id: batches['hsc-a'], teacher_id: teachers[0],
      date: d(1), time: '16:00', status: 'Booked', notes: 'Sample trial class' });
    ins('trialClasses', { id: `${P}tc-2`, name: 'Sadia Islam', phone: '01715000002',
      course_id: courses.ssc, batch_id: batches['ssc-a'], teacher_id: teachers[1],
      date: d(-2), time: '15:00', status: 'Converted',
      outcome: 'Admitted after trial', notes: 'Sample trial class' });
    ins('trialClasses', { id: `${P}tc-3`, name: 'Kamal Hossain', phone: '01715000003',
      course_id: courses.hsc, batch_id: batches['hsc-a'], teacher_id: teachers[0],
      date: d(-1), time: '16:00', status: 'No-show', notes: 'Sample trial class' });
    [[5, 1], [4, 1], [5, 0], [3, 1]].forEach(([rating, anonymous], i) => {
      ins('feedbackResponses', { id: `${P}fb-${i}`, category: 'Teacher',
        respondent_type: 'Student', teacher_id: teachers[i % 2],
        batch_id: batches['hsc-a'], rating, anonymous, date: d(-i - 1),
        comment: 'Sample feedback', status: 'New' });
    });
    ins('doubtTickets', { id: `${P}dt-1`, student_id: students[3],
      subject_id: subjects.phy, teacher_id: teachers[0],
      question: 'Why does the sign change in relative velocity problems?',
      asked_on: d(-4), priority: 'High', status: 'Open', notes: 'Sample doubt' });
    ins('doubtTickets', { id: `${P}dt-2`, student_id: students[4],
      subject_id: subjects.math, teacher_id: teachers[2],
      question: 'Integration by parts: which function to choose first?',
      answer: 'Use LIATE order; sample answer recorded by teacher.',
      asked_on: d(-3), answered_on: d(-2), priority: 'Normal', status: 'Answered' });
    ins('batchTransfers', { id: `${P}bt-1`, student_id: students[6],
      from_batch_id: batches['hsc-a'], to_batch_id: batches['ssc-a'],
      date: today(), reason: 'Guardian requested morning batch',
      fee_adjustment: 0, status: 'Pending', notes: 'Sample transfer request' });
    ins('cheques', { id: `${P}chq-1`, student_id: students[7], bank: 'Dutch-Bangla Bank',
      cheque_no: 'DBBL-778899', amount: tk(6000), received_on: d(-2),
      presentation_date: d(3), status: 'Received', notes: 'Sample cheque' });
    const vendor = ins('vendors', { id: `${P}ven-1`, name: 'Rahim Printing Press',
      phone: '01716000001', category: 'Printing', status: 'Active',
      notes: 'Sample vendor' });
    ins('purchaseOrders', { id: `${P}po-1`, vendor_id: vendor,
      item: 'Physics lecture sheets (500 sets)', qty: 500, unit_cost: tk(120),
      total: tk(60000), paid_amount: tk(20000), order_date: d(-5),
      expected_date: d(2), branch_id: branchMain, status: 'Partially Received',
      notes: 'Sample purchase order' });
    ins('visitors', { id: `${P}vis-1`, name: 'Abdul Karim', phone: '01712000001',
      purpose: 'Guardian meeting', person_to_meet: 'Md. Rezaul Karim',
      visit_date: today(), check_in: '10:15', status: 'Inside', notes: 'Sample visitor' });
    ins('leaveAllocations', { id: `${P}la-1`, person_type: 'Teacher',
      person_id: teachers[0], leave_type: 'Casual',
      year: new Date().getFullYear(), allocated_days: 10, notes: 'Sample allocation' });
    ins('leaveAllocations', { id: `${P}la-2`, person_type: 'Teacher',
      person_id: teachers[0], leave_type: 'Sick',
      year: new Date().getFullYear(), allocated_days: 7, notes: 'Sample allocation' });
    ins('discountApprovals', { id: `${P}da-1`, student_id: students[8],
      requested_by: 'Rina Akter', discount_pct: 25, discount_amount: tk(2500),
      reason: 'Merit + sibling combined request above counsellor limit',
      date: today(), status: 'Pending', notes: 'Sample approval request' });
    ins('recheckRequests', { id: `${P}rc-1`, student_id: students[9],
      exam_id: exam, subject_id: subjects.phy, original_marks: 42,
      fee: tk(200), date: d(-1), status: 'Under Review', notes: 'Sample recheck' });
    ins('recurringExpenses', { id: `${P}re-1`, name: 'Office rent — Mirpur',
      category: 'Office Rent', amount: tk(45000), frequency: 'Monthly',
      next_due: d(3), branch_id: branchMain, status: 'Active', notes: 'Sample recurring expense' });
    ins('recurringExpenses', { id: `${P}re-2`, name: 'Internet bill',
      category: 'Internet', amount: tk(2500), frequency: 'Monthly',
      next_due: d(5), branch_id: branchMain, status: 'Active', notes: 'Sample recurring expense' });
    ins('budgets', { id: `${P}bud-1`, name: 'Printing budget',
      category: 'Printing', period_month: today().slice(0, 7),
      amount: tk(30000), branch_id: branchMain, status: 'Active', notes: 'Sample budget' });
    ins('achievementBadges', { id: `${P}badge-1`, student_id: students[0],
      badge_name: 'Physics Star', criteria: 'First in monthly physics test',
      awarded_on: d(-6), awarded_by: 'Engr. Kamrul Hasan', status: 'Awarded' });
    ins('achievementBadges', { id: `${P}badge-2`, student_id: students[1],
      badge_name: 'Perfect Attendance', criteria: 'No absence this month',
      awarded_on: d(-2), awarded_by: 'Rina Akter', status: 'Awarded' });
    return { seeded: true, instituteId };
  });
}


/** Bump when the demo sample shape changes; older demo DBs are topped up
 *  (missing rows inserted, dates rolled) on next launch — never wiped. */
export const DEMO_SEED_VERSION = 2;
const DEMO_SEED_VERSION_KEY = 'demo_seed_version';
const DEMO_SEED_REFRESHED_KEY = 'demo_seed_refreshed_on';

/**
 * Roll the DEMO sample data forward so "Today" is rich on any launch date.
 * Demo is view-only, so mutating its sample rows is safe; this is never run
 * for a real institute that opted into sample data at setup (seedSampleData
 * alone), whose data must age naturally. Idempotent per calendar day via
 * settings markers; inserts rows newer seed versions added (Friday classes,
 * today's exam/event) into older demo DBs instead of forcing a reseed.
 */
export function refreshDemoToday(db: Db, instituteId: string): { refreshed: boolean; date: string } {
  const day = today();
  const P = `s${instituteId.replace(/[^a-z0-9]/gi, '').slice(0, 8)}-`;
  const sample = db.prepare('SELECT id FROM students WHERE id=? AND institute_id=? AND deleted_at IS NULL')
    .get(`${P}stu-0`, instituteId) as Row | undefined;
  if (!sample) return { refreshed: false, date: day };
  const getSetting = (key: string): string | null => {
    const r = db.prepare('SELECT value FROM settings WHERE institute_id=? AND key=?')
      .get(instituteId, key) as Row | undefined;
    return r ? String(r.value) : null;
  };
  if (getSetting(DEMO_SEED_REFRESHED_KEY) === day
    && Number(getSetting(DEMO_SEED_VERSION_KEY) ?? 0) >= DEMO_SEED_VERSION) {
    return { refreshed: false, date: day };
  }
  const now = nowIso();
  return tx(db, () => {
    const upd = (sql: string, ...args: unknown[]) => { db.prepare(sql).run(...(args as never[])); };
    const byId = (table: string, id: string, sets: Record<string, unknown>) => {
      const keys = Object.keys(sets);
      upd(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')}, updated_at=?
           WHERE id=? AND institute_id=? AND deleted_at IS NULL`,
        ...keys.map((k) => sets[k]), now, id, instituteId);
    };
    const insIgnore = (table: string, row: Row) => {
      const r: Row = { institute_id: instituteId, created_at: now, updated_at: now, ...row };
      const keys = Object.keys(r);
      upd(`INSERT OR IGNORE INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`,
        ...keys.map((k) => r[k]));
    };
    // Top-up rows added in seed v2 (older demo DBs lack them).
    insIgnore('routines', { id: `${P}rou-fri-1`, batch_id: `${P}bat-hsc-a`, subject_id: `${P}sub-phy`,
      teacher_id: `${P}tch-0`, room_id: `${P}room-0`, day: 'Friday', start_time: '10:00', end_time: '11:30', kind: 'Special', status: 'Scheduled' });
    insIgnore('routines', { id: `${P}rou-fri-2`, batch_id: `${P}bat-ssc-a`, subject_id: `${P}sub-math`,
      teacher_id: `${P}tch-2`, room_id: `${P}room-1`, day: 'Friday', start_time: '15:00', end_time: '16:30', kind: 'Special', status: 'Scheduled' });
    insIgnore('routines', { id: `${P}rou-fri-3`, batch_id: `${P}bat-ielts-a`, subject_id: `${P}sub-eng`,
      teacher_id: `${P}tch-4`, room_id: `${P}room-3`, day: 'Friday', start_time: '17:00', end_time: '18:30', kind: 'Special', status: 'Scheduled' });
    insIgnore('exams', { id: `${P}exm-today`, name: 'HSC Chemistry Weekly Test', exam_type: 'Weekly Test',
      course_id: `${P}crs-hsc`, batch_id: `${P}bat-hsc-b`, subject_id: `${P}sub-chem`, date: day,
      start_time: '16:00', duration_min: 60, full_marks: 50, pass_marks: 20, negative_mark: 0.25,
      room_id: `${P}room-1`, invigilator: 'Dr. Farhana Rahman', status: 'Scheduled' });
    insIgnore('events', { id: `${P}ev-today`, name: 'Admission Counselling Day', kind: 'Admission',
      date: day, branch_id: `${P}br-main`, notes: 'Sample event — walk-in admission counselling all day' });
    // Attendance: last 7 days ending today, present-heavy, one absence streak.
    for (let back = 6; back >= 0; back--) {
      for (let i = 0; i < 20; i++) {
        byId('attendance', `${P}att-${back}-${i}`, {
          date: d(-back),
          status: i === 5 && back <= 2 ? 'Absent'
            : (i + back) % 11 === 0 ? 'Absent' : (i + back) % 7 === 0 ? 'Late' : 'Present',
        });
      }
    }
    // Finance: invoices belong to the current month; six payments today.
    for (let i = 0; i < 22; i++) {
      const issuedOn = i < 8 ? day : dInMonth(-(1 + (i % 6)));
      byId('invoices', `${P}inv-${i}`, {
        invoice_no: `INV-${period()}-${String(i + 1).padStart(4, '0')}`,
        period: period(), due_date: `${period()}-10`,
        created_at: atTime(issuedOn, 9 + (i % 8), (i * 7) % 60),
      });
    }
    for (const [idx, offset] of Object.entries(PAYMENT_OFFSET)) {
      const i = Number(idx); const payDate = d(offset);
      byId('payments', `${P}pay-${i}`, {
        date: payDate,
        created_at: atTime(payDate, PAYMENT_HOUR[i] ?? 11, (i * 11) % 60),
      });
    }
    [null, -2, -4, -1, 0].forEach((offset, i) => {
      byId('expenses', `${P}exp-${i}`, { date: offset === null ? dInMonth(-31) : dInMonth(offset) });
    });
    for (let i = 0; i < 6; i++) {
      byId('payroll', `${P}payr-${i}`, { period: period(-1) });
    }
    [0, 1, 2].forEach((i) => {
      byId('invoices', `${P}inst-inv-${i}`, { period: period(i - 1), due_date: d(-30 + i * 30) });
    });
    // Exams / events / notices / enquiries anchored to today.
    byId('exams', `${P}exm-1`, { date: d(-5) });
    byId('exams', `${P}exm-today`, { date: day, status: 'Scheduled' });
    byId('exams', `${P}exm-2`, { date: d(3), status: 'Scheduled' });
    byId('events', `${P}ev-today`, { date: day });
    byId('events', `${P}ev-1`, { date: d(4) });
    byId('events', `${P}ev-2`, { date: d(7) });
    byId('notices', `${P}not-1`, { publish_on: d(-1), status: 'Published' });
    byId('notices', `${P}not-2`, { publish_on: day, status: 'Published' });
    for (let i = 0; i < 6; i++) {
      byId('enquiries', `${P}enq-${i}`, {
        enquiry_date: d([0, 0, 0, -1, -2, -3][i]),
        followup_date: d([0, 1, 2, 0, 3, 4][i]),
      });
    }
    [4, 9, 14, 19].forEach((_si, i) => {
      byId('fee_followups', `${P}ff-${i}`, {
        date: d([-1, -3, -2, -4][i]), promise_date: d([0, -1, 2, 4][i]),
      });
    });
    // Daily operations around today.
    byId('substitutions', `${P}sub-1`, { date: day, status: 'Confirmed' });
    byId('substitutions', `${P}sub-2`, { date: d(1), status: 'Planned' });
    for (let back = 5; back >= 0; back--) {
      byId('class_diary', `${P}diary-${back}`, { date: d(-back), homework_due: d(-back + 2) });
    }
    byId('assignments', `${P}asg-1`, { issued: d(-4), deadline: d(2), status: 'Open' });
    for (let i = 0; i < 8; i++) {
      byId('submissions', `${P}subm-${i}`, { submitted_on: i < 4 ? day : d(-1) });
    }
    byId('online_classes', `${P}oc-1`, { scheduled_date: day, status: 'Scheduled' });
    byId('online_classes', `${P}oc-2`, { scheduled_date: d(1), status: 'Scheduled' });
    byId('online_classes', `${P}oc-3`, { scheduled_date: d(-3), status: 'Completed' });
    byId('meetings', `${P}meet-1`, { date: d(4), status: 'Scheduled' });
    byId('leave_records', `${P}lv-1`, { from_date: d(1), to_date: d(2), status: 'Pending' });
    byId('waitlist', `${P}wl-2`, { offer_expires_on: d(2) });
    byId('book_issues', `${P}bi-1`, { issued_on: d(-6), due_on: d(8), status: 'Issued' });
    byId('scholarship_awards', `${P}awd-1`, { end_date: d(25), status: 'Active' });
    byId('scholarship_awards', `${P}awd-2`, { end_date: d(240), status: 'Active' });
    // Term windows stay current however old the demo DB is.
    byId('sessions', `${P}ses`, {
      name: `${new Date().getFullYear()} Academic Session`, start_date: d(-150), end_date: d(210), is_current: 1,
    });
    for (const key of ['ssc', 'hsc', 'adm', 'ielts', 'it']) {
      byId('courses', `${P}crs-${key}`, { start_date: d(-120), end_date: d(240), status: 'Active' });
    }
    for (const key of ['hsc-a', 'hsc-b', 'ssc-a', 'ielts-a']) {
      byId('batches', `${P}bat-${key}`, { start_date: d(-110), end_date: d(250), status: 'Active' });
    }
    const setSetting = (key: string, value: string) => upd(
      `INSERT INTO settings(institute_id,key,value,updated_at) VALUES(?,?,?,?)
       ON CONFLICT(institute_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
      instituteId, key, value, now);
    setSetting(DEMO_SEED_VERSION_KEY, String(DEMO_SEED_VERSION));
    setSetting(DEMO_SEED_REFRESHED_KEY, day);
    return { refreshed: true, date: day };
  });
}

/** Demo build: create demo institute + owner + sample data if DB is empty. */
export function seedDemoData(db: Db): { instituteId: string } {
  let inst = db.prepare('SELECT id FROM institutes ORDER BY created_at LIMIT 1').get() as Row | undefined;
  const now = nowIso();
  if (!inst) {
    const instituteId = 'demo-institute';
    db.prepare(`INSERT INTO institutes(id,name,category,address,phone,email,website,owner_name,established,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(instituteId, DEMO_INSTITUTE_NAME, 'Academic Coaching',
      'House 12, Road 5, Mirpur 10, Dhaka 1216', '01711000001', 'demo@example.com', '',
      'Demo Owner', d(-1500), now, now);
    inst = { id: instituteId };
  }
  const instituteId = String(inst.id);
  const roles = ensureRoles(db, instituteId);
  const user = db.prepare('SELECT id FROM users WHERE institute_id=? AND username=?').get(instituteId, DEMO_OWNER.username) as Row | undefined;
  if (!user) {
    db.prepare(`INSERT INTO users(id,institute_id,username,password_hash,name,role_id,active,created_at,updated_at)
      VALUES(?,?,?,?,?,?,1,?,?)`).run('demo-owner', instituteId, DEMO_OWNER.username,
      hashPassword(DEMO_OWNER.password), 'Demo Owner', roles.Owner, now, now);
  }
  seedSampleData(db, instituteId);
  refreshDemoToday(db, instituteId);
  return { instituteId };
}
export const seedDemo = seedDemoData;
