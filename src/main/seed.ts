// Seed data: system roles + realistic Bangladeshi demo institute (sample data,
// clearly labelled). Dates are relative to today so dashboards look alive.
import { type Db, type Row, id as uuid, nowIso, today, hashPassword, tx } from './db';
import { SEED_ROLES } from '../shared/permissions';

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
    mcqTests: 'mcq_tests', mcqAttempts: 'mcq_attempts', bookIssues: 'book_issues', leave: 'leave_records' };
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
    for (let back = 6; back >= 0; back--) {
      students.slice(0, 20).forEach((studentId, i) => {
        ins('attendance', { id: `${P}att-${back}-${i}`, person_type: 'Student', person_id: studentId,
          batch_id: i < 14 ? batches['hsc-a'] : batches['ssc-a'], date: d(-back),
          status: (i + back) % 11 === 0 ? 'Absent' : (i + back) % 7 === 0 ? 'Late' : 'Present' });
      });
    }
    ins('leave', { id: `${P}lv-1`, person_type: 'Teacher', person_id: teachers[3], leave_type: 'Sick',
      from_date: d(2), to_date: d(3), status: 'Pending', notes: 'Sample leave request' });
    const exam = ins('exams', { id: `${P}exm-1`, name: 'HSC Physics Monthly Test', exam_type: 'Monthly Test',
      course_id: courses.hsc, batch_id: batches['hsc-a'], subject_id: subjects.phy, date: d(-5),
      start_time: '16:00', duration_min: 60, full_marks: 50, pass_marks: 20, negative_mark: 0.25,
      room_id: rooms[0], invigilator: teacherDefs[0][0], status: 'Result Published' });
    ins('exams', { id: `${P}exm-2`, name: 'SSC Model Test 1', exam_type: 'Model Test', course_id: courses.ssc,
      batch_id: batches['ssc-a'], subject_id: subjects.math, date: d(6), start_time: '10:00',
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
      const invoiceId = ins('invoices', { id: `${P}inv-${i}`, invoice_no: `INV-${period()}-${String(i + 1).padStart(4, '0')}`,
        student_id: studentId, enrollment_id: enrollments[i], category: 'Monthly Tuition', period: period(),
        amount, discount, fine: 0, paid, due_date: `${period()}-10`,
        branch_id: branchMain, status: paid === 0 ? 'Unpaid' : paid < net ? 'Partial' : 'Paid' });
      if (paid > 0) {
        receipt++;
        ins('payments', { id: `${P}pay-${i}`, receipt_no: `RCPT-${String(receipt).padStart(5, '0')}`,
          student_id: studentId, invoice_id: invoiceId, amount: paid, method: methods[i % 4],
          account_id: accounts[['cash', 'bkash', 'bank', 'nagad'][i % 4]], date: d(-(i % 9)),
          reference: i % 4 === 1 ? `TXN${880000 + i}` : '', status: 'Completed' });
      }
    });
    const expenseDefs: [string, string, number][] = [
      ['Office Rent — Mirpur', 'Office Rent', 45000], ['Electricity Bill', 'Electricity', 6800],
      ['Internet Bill', 'Internet', 2500], ['Facebook Marketing', 'Marketing', 5000],
      ['Question Printing', 'Printing', 3200],
    ];
    expenseDefs.forEach(([title, category, amount], i) => {
      ins('expenses', { id: `${P}exp-${i}`, title, kind: 'Expense', category, amount: tk(amount),
        method: i === 0 ? 'Bank' : 'Cash', account_id: i === 0 ? accounts.bank : accounts.cash,
        branch_id: branchMain, date: d(-3 - i * 2) });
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
        enquiry_date: d(-i), source: ['Walk-in', 'Facebook', 'Phone', 'Referral'][i % 4],
        assigned_to: 'Sharmin Nahar', followup_date: d(i + 1), status: enquiryStatuses[i % enquiryStatuses.length] });
    }
    const assignment = ins('assignments', { id: `${P}asg-1`, name: 'Physics Chapter 2 Problems', batch_id: batches['hsc-a'],
      subject_id: subjects.phy, chapter_id: chapters[1], issued: d(-4), deadline: d(3), marks: 20,
      description: 'Solve problems 1–10 from the chapter exercise.', status: 'Open' });
    students.slice(0, 8).forEach((studentId, i) => {
      ins('submissions', { id: `${P}subm-${i}`, assignment_id: assignment, student_id: studentId,
        submitted_on: d(-1), score: i < 5 ? 14 + i : 0, status: i < 5 ? 'Evaluated' : 'Submitted' });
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
    ins('events', { id: `${P}ev-1`, name: 'Parent Meeting — HSC Batch', kind: 'Parent Meeting', date: d(9),
      branch_id: branchMain, notes: 'Sample event' });
    ins('events', { id: `${P}ev-2`, name: 'Weekly Holiday', kind: 'Holiday', date: d(4), branch_id: branchMain });
    return { seeded: true, instituteId };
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
  return { instituteId };
}
export const seedDemo = seedDemoData;
