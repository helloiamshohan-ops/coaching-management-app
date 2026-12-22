// MERQO CM print proofs — renders all 32 A4 documents (EN + BN, realistic +
// stress data) through the real print.ts, prints them to PDF with the bundled
// Electron/Chromium (preferCSSPageSize, so the exact @page geometry in
// print.ts decides paper size/margins), rasterises every page with pdftoppm,
// and reports per-document pass/fail: page size, page count, blank pages,
// horizontal overflow in print layout, missing signature/footer/logo.
//
// Usage:  node scripts/print-proofs.mjs [--out design-shots-v020/print]
//                                       [--lang en|bn|both] [--kind <kind>]
// Exit code 1 when any document fails a check.
// Requires: node_modules installed (electron + typescript), pdftoppm/pdfinfo/
// pdftotext (poppler), xvfb-run on headless Linux (auto-detected).

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const OUT = path.resolve(ROOT, opt('out', 'design-shots-v020/print'));
const LANGS = opt('lang', 'both') === 'both' ? ['en', 'bn'] : [opt('lang', 'both')];
const ONLY_KIND = opt('kind', '');

// ------------------------------------------------------------------ sample
const institute = {
  name: 'Medha Coaching Centre — মেধা কোচিং সেন্টার',
  address: 'House 12, Road 5, Dhanmondi, Dhaka 1205, Bangladesh',
  phone: '01711-000001', email: 'info@medhacoaching.example',
  website: 'www.medhacoaching.example', branch: 'Dhanmondi',
  owner_name: 'Shohan Khan',
};
const BN_NAMES = ['আয়েশা রহমান', 'তানভীর হাসান', 'নুসরাত জাহান চৌধুরী',
  'মোহাম্মদ আরিফুল ইসলাম', 'ফারজানা আক্তার', 'সাকিব আল হাসান',
  'মেহজাবিন তাসনিম', 'রাকিবুল হাসান রাকিব', 'শারমিন সুলতানা', 'ইমরান হোসেন'];
const EN_NAMES = ['Ayesha Rahman', 'Tanvir Hasan', 'Nusrat Jahan Chowdhury',
  'Mohammad Ariful Islam', 'Farzana Akter', 'Sakib Al Hasan',
  'Mehjabin Tasnim', 'Rakibul Hasan Rakib', 'Sharmin Sultana', 'Imran Hossain'];
const names = (lang, n) => Array.from({ length: n }, (_, i) =>
  `${(lang === 'bn' ? BN_NAMES : EN_NAMES)[i % 10]}${i >= 10 ? ` ${Math.floor(i / 10) + 1}` : ''}`);

function sampleData(kind, lang) {
  const bn = lang === 'bn';
  const student = bn ? 'আয়েশা রহমান' : 'Ayesha Rahman';
  const course = bn ? 'এসএসসি ২০২৭ বিজ্ঞান বিভাগ' : 'SSC 2027 Science';
  const batch = bn ? 'এসএসসি-ক সকাল ব্যাচ' : 'SSC-A Morning';
  const base = {
    student_name: student, name: student, roll: '101',
    admission_id: 'ADM-2026-001', phone: '01811-000002',
    guardian_name: bn ? 'মোঃ আব্দুর রহমান' : 'Md. Abdur Rahman',
    guardian_phone: '01811-000002', course_name: course, batch_name: batch,
    session_name: '2026-27', date: '2026-12-21',
  };
  switch (kind) {
    case 'admission-form': return { ...base,
      dob: '2010-03-15', gender: bn ? 'মেয়ে' : 'Female',
      email: 'ayesha@example.com', institution: bn ? 'ধানমন্ডি গভ. বয়েজ হাই স্কুল' : 'Dhanmondi Govt. Boys High School',
      class_level: bn ? 'দশম শ্রেণি' : 'Class 10', group_name: bn ? 'বিজ্ঞান' : 'Science',
      emergency_contact: '01911-000003',
      present_address: bn ? 'বাসা ৪৫, রোড ৮, ধানমন্ডি, ঢাকা ১২০৫' : 'House 45, Road 8, Dhanmondi, Dhaka 1205',
      permanent_address: bn ? 'গ্রাম: চরপাড়া, ডাকঘর: ময়মনসিংহ সদর, জেলা: ময়মনসিংহ' : 'Village Charpara, PO Mymensingh Sadar, District Mymensingh',
      admission_date: '2026-12-21' };
    case 'admission-receipt': return { ...base, receipt_no: 'RCPT-2026-0001',
      amount: 850000, paid: 850000, discount: 50000, method: 'bKash',
      reference: 'TXN9K2LMNOP', received_by: bn ? 'রিসেপশন' : 'Front Desk',
      items: [
        { description: bn ? 'ভর্তি ফি' : 'Admission fee', period: '2026-12', amount: 500000 },
        { description: bn ? 'প্রথম মাসের বেতন (ডিসেম্বর)' : 'First month tuition (December)', period: '2026-12', amount: 300000 },
        { description: bn ? 'স্টাডি ম্যাটেরিয়াল ও নোট' : 'Study material & notes', period: '2026-12', amount: 100000 },
      ] };
    case 'payment-receipt': return { ...base, receipt_no: 'RCPT-2026-0142',
      amount: 300000, paid: 250050, method: 'Cash', received_by: bn ? 'হিসাব বিভাগ' : 'Accounts',
      items: [{ description: bn ? 'মাসিক বেতন — ডিসেম্বর ২০২৬' : 'Monthly tuition — December 2026',
        period: '2026-12', amount: 300000 }] };
    case 'fee-invoice': return { ...base, invoice_no: 'INV-2026-0315',
      amount: 450000, discount: 50000, fine: 10000, paid: 0,
      period: '2026-12', due_date: '2027-01-10', status: 'Unpaid',
      items: [
        { description: bn ? 'মাসিক বেতন' : 'Monthly tuition', period: '2026-12', amount: 300000 },
        { description: bn ? 'মডেল টেস্ট ফি' : 'Model test fee', period: '2026-12', amount: 100000 },
        { description: bn ? 'লাইব্রেরি ও ল্যাব ফি' : 'Library & lab fee', period: '2026-12', amount: 50000 },
      ] };
    case 'due-statement': return { ...base, period: '2026-12',
      rows: Array.from({ length: 14 }, (_, i) => ({
        invoice_no: `INV-2026-${String(200 + i)}`,
        category: bn ? 'মাসিক বেতন' : 'Monthly tuition',
        period: `2026-${String((i % 12) + 1).padStart(2, '0')}`,
        due_date: `2026-${String((i % 12) + 1).padStart(2, '0')}-10`,
        amount: 300000, paid: i % 3 === 0 ? 300000 : i % 3 === 1 ? 150000 : 0,
        status: i % 3 === 0 ? 'Paid' : i % 3 === 1 ? 'Partial' : 'Unpaid',
      })) };
    case 'attendance-sheet': {
      // Stress: full month grid, 40 students x 31 date columns (landscape).
      const dates = Array.from({ length: 31 }, (_, i) =>
        `2026-12-${String(i + 1).padStart(2, '0')}`);
      return { batch_name: batch, course_name: course,
        subject_name: bn ? 'উচ্চতর গণিত' : 'Higher Math',
        teacher_name: bn ? 'জনাব করিম উদ্দিন' : 'Mr. Karim Uddin',
        period: '2026-12', dates,
        rows: names(lang, 40).map((n, i) => ({
          roll: String(101 + i), student_name: n,
          marks: Object.fromEntries(dates.map((d, j) => [d,
            (i + j) % 11 === 0 ? 'A' : (i + j) % 17 === 0 ? 'L' : 'P'])),
        })) };
    }
    case 'class-routine': return { batch_name: batch, course_name: course,
      rows: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']
        .flatMap((day, di) => [0, 1, 2].map((s) => ({
          day, start_time: `${16 + s}:00`, end_time: `${16 + s}:50`,
          batch_name: batch,
          subject_name: (bn ? ['উচ্চতর গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান', 'ইংরেজি', 'বাংলা']
            : ['Higher Math', 'Physics', 'Chemistry', 'Biology', 'English', 'Bangla'])[(di + s) % 6],
          teacher_name: names(lang, 6)[(di + s) % 6],
          room_name: bn ? `রুম ${s + 1}` : `Room ${s + 1}`,
          kind: bn ? 'নিয়মিত' : 'Regular', status: 'Active',
        }))) };
    case 'exam-routine': return { course_name: course, batch_name: batch,
      instructions: bn ? 'পরীক্ষা শুরুর ৩০ মিনিট আগে হলে উপস্থিত থাকতে হবে। প্রবেশপত্র সঙ্গে আনতে হবে।'
        : 'Report 30 minutes before the exam. Bring your admit card.',
      rows: Array.from({ length: 8 }, (_, i) => ({
        date: `2027-01-${String(5 + i).padStart(2, '0')}`, start_time: '10:00',
        name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা' : 'Monthly Assessment',
        subject_name: (bn ? ['বাংলা', 'ইংরেজি', 'গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান', 'আইসিটি', 'বাংলাদেশ ও বিশ্বপরিচয়']
          : ['Bangla', 'English', 'Math', 'Physics', 'Chemistry', 'Biology', 'ICT', 'Bangladesh Studies'])[i],
        batch_name: batch, duration_min: 120, full_marks: 100,
        room_name: bn ? 'হল ১' : 'Hall 1', invigilator: names(lang, 8)[i],
      })) };
    case 'question-paper': case 'answer-key': return {
      exam_name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা — ডিসেম্বর' : 'Monthly Assessment — December',
      subject_name: bn ? 'পদার্থবিজ্ঞান' : 'Physics', course_name: course,
      batch_name: batch, date: '2026-12-28', duration_min: 60,
      instructions: bn ? 'সব প্রশ্নের উত্তর দাও। প্রতিটি প্রশ্নের মান ১। ক্যালকুলেটর ব্যবহার করা যাবে না।'
        : 'Answer all questions. Each question carries 1 mark. Calculators are not allowed.',
      questions: Array.from({ length: 25 }, (_, i) => ({
        question: bn
          ? `প্রশ্ন ${i + 1}: একটি বস্তু স্থির অবস্থা থেকে সমত্বরণে চলতে শুরু করলে ${i + 2} সেকেন্ডে অতিক্রান্ত দূরত্ব কোনটির সমানুপাতিক হবে?`
          : `A body starts from rest with uniform acceleration. The distance covered in ${i + 2} seconds is proportional to which of the following quantities?`,
        options: bn ? ['সময়ের বর্গ', 'সময়', 'ত্বরণের বর্গমূল', 'ভরের বর্গ']
          : ['Square of time', 'Time', 'Square root of acceleration', 'Square of mass'],
        answer: bn ? 'সময়ের বর্গ' : 'Square of time',
        explanation: bn ? 's = ½at², তাই দূরত্ব সময়ের বর্গের সমানুপাতিক।'
          : 's = ½at², so distance is proportional to the square of time.',
        marks: 1,
      })) };
    case 'answer-sheet': return { ...base,
      exam_name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা' : 'Monthly Assessment',
      subject_name: bn ? 'পদার্থবিজ্ঞান' : 'Physics',
      question_count: 50, option_count: 4 };
    case 'admit-card': return { ...base,
      exam_name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা — ডিসেম্বর ২০২৬' : 'Monthly Assessment — December 2026',
      subject_name: bn ? 'সকল বিষয়' : 'All subjects', date: '2026-12-28',
      start_time: '10:00', center: bn ? 'মেধা কোচিং সেন্টার, হল ১' : 'Medha Coaching Centre, Hall 1',
      instructions: bn ? 'প্রবেশপত্র ছাড়া পরীক্ষায় বসা যাবে না। মোবাইল ফোন সম্পূর্ণ নিষিদ্ধ।'
        : 'No entry without this admit card. Mobile phones are strictly prohibited.' };
    case 'marksheet': return { ...base,
      exam_name: bn ? 'বার্ষিক পরীক্ষা ২০২৬' : 'Annual Examination 2026',
      grade: 'A+', gpa: 5, result: bn ? 'উত্তীর্ণ' : 'Passed', rank: 3,
      remarks: bn ? 'অসাধারণ ফলাফল, ধারাবাহিকতা বজায় রাখো।' : 'Excellent result; keep it up.',
      rows: (bn ? ['বাংলা ১ম পত্র', 'বাংলা ২য় পত্র', 'ইংরেজি ১ম পত্র', 'ইংরেজি ২য় পত্র',
          'সাধারণ গণিত', 'উচ্চতর গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান', 'আইসিটি',
          'বাংলাদেশ ও বিশ্বপরিচয়', 'ইসলাম শিক্ষা']
        : ['Bangla 1st', 'Bangla 2nd', 'English 1st', 'English 2nd', 'General Math',
          'Higher Math', 'Physics', 'Chemistry', 'Biology', 'ICT',
          'Bangladesh Studies', 'Islamic Studies'])
        .map((s, i) => ({ subject_name: s, full_marks: 100,
          written: 52 + (i % 10), mcq: 20 + (i % 4),
          practical: i % 3 === 0 ? 10 : 0, viva: 0, grade: 'A+', gpa: 5 })) };
    case 'merit-list': return {
      exam_name: bn ? 'বার্ষিক পরীক্ষা ২০২৬' : 'Annual Examination 2026',
      course_name: course, batch_name: batch, date: '2026-12-30',
      rows: names(lang, 40).map((n, i) => ({ rank: i + 1, roll: String(101 + i),
        student_name: n, batch_name: batch, obtained: 1150 - i * 7,
        full_marks: 1200, grade: i < 15 ? 'A+' : 'A', gpa: i < 15 ? 5 : 4.5 })) };
    case 'salary-slip': return {
      person_name: bn ? 'জনাব করিম উদ্দিন' : 'Mr. Karim Uddin',
      person_type: 'Teacher', person_id: 'TCH-001',
      designation: bn ? 'সিনিয়র শিক্ষক' : 'Senior Teacher',
      department: bn ? 'গণিত বিভাগ' : 'Mathematics',
      salary_model: bn ? 'মাসিক নির্দিষ্ট' : 'Monthly fixed', classes: 42,
      period: '2026-12', date: '2026-12-31', status: 'Paid',
      base: 4500000, bonus: 300000, deduction: 100000, advance: 500000,
      paid: 4200000, method: 'Bank', reference: 'SAL-2026-12-001' };
    case 'defaulter-list': return { asOf: '2026-12-21',
      total_due: 30 * 450000,
      students: names(lang, 30).map((n, i) => ({ roll: String(101 + i),
        student_name: n, batch_name: batch, guardian_phone: '01811-000002',
        invoices: 2 + (i % 3), oldest_due_date: '2026-10-10',
        aging: { '61-90': 300000, '31-60': 100000, '1-30': 50000 },
        stage: ['Reminder', 'Follow-up', 'Guardian Call', 'Owner Review'][i % 4],
        promise_date: '2026-12-25', due: 450000 })) };
    case 'progress-card': return {
      student: { name: student, roll: '101', phone: '01811-000002' },
      batches: [{ batchName: batch, roll: '101', admissionId: 'ADM-2026-001' }],
      from: '2026-09-01', to: '2026-12-21',
      attendance: { Present: 64, Absent: 3, Late: 2, Leave: 1, Excused: 0,
        total: 70, presentPct: 94.29 },
      overallPct: 88.5,
      exams: Array.from({ length: 6 }, (_, i) => ({
        examName: bn ? `মাসিক পরীক্ষা ${i + 1}` : `Monthly Test ${i + 1}`,
        date: `2026-${String(7 + i).padStart(2, '0')}-10`,
        obtained: 78 + i * 2, fullMarks: 100, pct: 78 + i * 2,
        grade: 'A+', merit: 5 - (i % 3) })),
      subjects: (bn ? ['বাংলা', 'ইংরেজি', 'গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান']
        : ['Bangla', 'English', 'Math', 'Physics', 'Chemistry', 'Biology'])
        .map((n, i) => ({ subjectName: n, exams: 6, avgPct: 82 + i })),
      fees: { billed: 1800000, paid: 1500000, due: 300000 },
      remark: { remark: bn ? 'নিয়মিত অনুশীলন চালিয়ে যাও, ফলাফল খুব ভালো।'
        : 'Keep practising regularly; the result is very good.' } };
    case 'batch-progress': return { batch: { name: batch },
      from: '2026-09-01', to: '2026-12-21',
      summary: { students: 35, avgAttendancePct: 91.4, avgOverallPct: 76.8,
        totalFeeDue: 35 * 150000 },
      students: names(lang, 35).map((n, i) => ({ roll: String(101 + i),
        studentName: n, attendancePct: 96 - (i % 12),
        overallPct: 95 - i, examsTaken: 6,
        weakestSubject: bn ? 'রসায়ন' : 'Chemistry', feeDue: 150000 })) };
    case 'seat-plan': return {
      exam: { name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা' : 'Monthly Assessment',
        date: '2026-12-28', start_time: '10:00' },
      seated: 40, capacity: 48,
      allocations: names(lang, 40).map((n, i) => ({
        room_name: bn ? `হল ${(i % 2) + 1}` : `Hall ${(i % 2) + 1}`,
        seat_label: `${String.fromCharCode(65 + Math.floor(i / 5))}${(i % 5) + 1}`,
        roll: String(101 + i), student_name: n, batch_name: batch,
        admission_id: `ADM-2026-${String(i + 1).padStart(3, '0')}` })) };
    case 'duty-chart': return {
      exam: { name: bn ? 'মাসিক মূল্যায়ন পরীক্ষা' : 'Monthly Assessment',
        date: '2026-12-28', start_time: '10:00' },
      duties: names(lang, 10).map((n, i) => ({ teacher_name: n,
        room_label: bn ? `হল ${(i % 3) + 1}` : `Hall ${(i % 3) + 1}`,
        role: ['Chief Invigilator', 'Invigilator', 'Reliever'][i % 3],
        status: 'Assigned' })) };
    case 'waitlist': return { batch_name: batch, course_name: course,
      rows: names(lang, 18).map((n, i) => ({ position: i + 1,
        student_name: n, phone: '01911-000003', batch_name: batch,
        joined_on: '2026-12-01', status: i < 2 ? 'Offered' : 'Waiting',
        offer_expires_on: i < 2 ? '2026-12-28' : '' })) };
    case 'class-diary': return { batch: { name: batch },
      from: '2026-12-14', to: '2026-12-21',
      entries: Array.from({ length: 12 }, (_, i) => ({
        date: `2026-12-${String(14 + (i % 7)).padStart(2, '0')}`,
        subject_name: (bn ? ['পদার্থবিজ্ঞান', 'রসায়ন', 'গণিত']
          : ['Physics', 'Chemistry', 'Math'])[i % 3],
        chapter_name: bn ? `অধ্যায় ${i + 1}` : `Chapter ${i + 1}`,
        topic_taught: bn ? 'গতির সমীকরণ ও প্রয়োগ' : 'Equations of motion and applications',
        homework: bn ? 'অনুশীলনী ৩.১ এর সব অঙ্ক' : 'All problems of Exercise 3.1',
        homework_due: '2026-12-23',
        next_topic: bn ? 'বল ও নিউটনের সূত্র' : 'Force and Newton laws',
        teacher_name: names(lang, 3)[i % 3] })) };
    case 'scholarship-letter': return { ...base,
      scheme_name: bn ? 'মেধা বৃত্তি ২০২৭' : 'Merit Scholarship 2027',
      kind: 'Merit', value_amount: 150000, start_date: '2027-01-01',
      end_date: '2027-06-30', approved_by: 'Shohan Khan',
      notes: bn ? 'প্রতি মাসের বেতনে প্রয়োগ হবে।' : 'Applied to monthly tuition.' };
    case 'meeting-schedule': return {
      meeting: { name: bn ? 'অভিভাবক সভা — ডিসেম্বর' : 'Guardian Meeting — December',
        date: '2026-12-27', venue: bn ? 'হল ১' : 'Hall 1',
        agenda: bn ? 'ফলাফল ও বকেয়া আলোচনা' : 'Results and dues discussion' },
      batch_name: batch,
      slots: names(lang, 24).map((n, i) => ({
        slot_time: `${16 + Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, '0')}`,
        student_name: n, roll: String(101 + i),
        guardian_name: names(lang, 24)[(i + 5) % 24],
        guardian_phone: '01811-000002', status: 'Invited' })) };
    case 'meeting-slip': return {
      meeting: { name: bn ? 'অভিভাবক সভা — ডিসেম্বর' : 'Guardian Meeting — December',
        date: '2026-12-27', venue: bn ? 'হল ১' : 'Hall 1',
        agenda: bn ? 'ফলাফল ও বকেয়া আলোচনা' : 'Results and dues discussion' },
      slot: { student_name: student,
        guardian_name: bn ? 'মোঃ আব্দুর রহমান' : 'Md. Abdur Rahman',
        guardian_phone: '01811-000002', slot_time: '16:30' },
      roll: '101', batch_name: batch };
    case 'online-class-sheet': return { from: '2026-12-21',
      classes: Array.from({ length: 14 }, (_, i) => ({
        scheduled_date: `2026-12-${String(22 + (i % 7)).padStart(2, '0')}`,
        scheduled_time: '20:00',
        name: bn ? 'লাইভ ক্লাস' : 'Live Class', batch_name: batch,
        subject_name: (bn ? ['পদার্থবিজ্ঞান', 'রসায়ন', 'গণিত']
          : ['Physics', 'Chemistry', 'Math'])[i % 3],
        teacher_name: names(lang, 3)[i % 3],
        platform: ['Zoom', 'Google Meet', 'YouTube'][i % 3],
        link: 'https://meet.example.com/merqo-class-2026',
        status: 'Scheduled' })) };
    case 'item-analysis': return {
      test: { name: bn ? 'এমসিকিউ মডেল টেস্ট ১' : 'MCQ Model Test 1' },
      attempts: 42,
      questions: Array.from({ length: 25 }, (_, i) => ({
        position: i + 1,
        question: bn ? `প্রশ্ন ${i + 1}: গতির সমীকরণ অনুযায়ী সঠিক উত্তর কোনটি?`
          : `Question ${i + 1}: Which answer follows from the equations of motion?`,
        chapterName: bn ? `অধ্যায় ${(i % 5) + 1}` : `Chapter ${(i % 5) + 1}`,
        correct: 42 - (i % 20), wrong: i % 20, unanswered: i % 3,
        correctPct: Math.round(((42 - (i % 20)) / 42) * 10000) / 100,
        mostChosenWrong: { letter: 'B',
          option: bn ? 'ভুল অপশন' : 'Wrong option', count: 3 + (i % 5) } })),
      chapters: Array.from({ length: 5 }, (_, i) => ({
        chapterName: bn ? `অধ্যায় ${i + 1}` : `Chapter ${i + 1}`,
        accuracyPct: 38 + i * 12 })) };
    case 'alumni-list': return { count: 28,
      alumni: names(lang, 28).map((n, i) => ({ student_name: n,
        completion_year: 2022 + (i % 4), result_achieved: i % 3 ? 'A+' : 'A',
        institution_now: bn ? 'ঢাকা বিশ্ববিদ্যালয়' : 'University of Dhaka',
        designation: bn ? 'সিএসই' : 'CSE', phone: '01711-000001',
        consent_publish: i % 2, status: 'Active' })) };
    case 'omr-sheet': return { ...base,
      test: { name: bn ? 'এমসিকিউ মডেল টেস্ট ১' : 'MCQ Model Test 1' },
      questionCount: 50 };
    case 'hostel-occupancy': return { totalBeds: 24, occupied: 18,
      rooms: Array.from({ length: 6 }, (_, r) => ({
        building: bn ? 'মূল ভবন' : 'Main Building',
        name: bn ? `রুম ${r + 1}` : `Room ${r + 1}`, beds: 4,
        occupied: 3, freeBeds: 1, status: 'Available',
        allocations: names(lang, 3).map((n, i) => ({
          student_name: n, bed_label: `B${i + 1}`,
          from_date: '2026-12-01', to_date: '2027-05-31',
          status: 'Active' })) })) };
    case 'transport-route': return {
      route: { name: bn ? 'ধানমন্ডি রুট' : 'Dhanmondi Route',
        stops: 'Kalabagan, Science Lab, New Market' },
      vehicle: { name: bn ? 'মাইক্রোবাস ১' : 'Microbus 1',
        driver_name: bn ? 'জনাব চালক' : 'Mr. Driver',
        driver_phone: '01611-000004', capacity: 28 },
      assigned: 24, capacity: 28, seatsFree: 4,
      rows: names(lang, 24).map((n, i) => ({ student_name: n,
        roll: String(101 + i), batch_name: batch,
        pickup_point: ['Kalabagan', 'Science Lab', 'New Market'][i % 3],
        guardian_phone: '01811-000002', start_date: '2026-12-01',
        status: 'Active' })) };
    case 'certificate': return { ...base, cert_no: 'CERT-2026-001',
      kind: bn ? 'কোর্স সমাপনী সার্টিফিকেট' : 'Course Completion Certificate',
      result: 'A+', issued_on: '2026-12-30',
      signatory: bn ? 'শোহান খান, পরিচালক' : 'Shohan Khan, Director' };
    default: return base;
  }
}

// ------------------------------------------------------- compile print.ts
function compilePrint(tmp) {
  const tsc = path.join(ROOT, 'node_modules/typescript/bin/tsc');
  const r = spawnSync(process.execPath, [tsc,
    path.join(ROOT, 'src/main/print.ts'),
    '--module', 'commonjs', '--target', 'es2022', '--moduleResolution', 'node',
    '--esModuleInterop', '--skipLibCheck', '--outDir', tmp],
    { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`tsc print.ts failed:\n${r.stdout}\n${r.stderr}`);
  return createRequire(import.meta.url)(path.join(tmp, 'print.js'));
}

// ------------------------------------------------------------ electron run
const HARNESS = `
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
// Electron keeps CLI switches in process.argv; args follow the harness path.
const ARGV = process.argv.slice(process.argv.findIndex(a => a.endsWith('harness.cjs')) + 1);
const jobs = JSON.parse(fs.readFileSync(ARGV[0], 'utf8'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  // show:true on the virtual display: a hidden window's renderer is
  // throttled and printToPDF/executeJavaScript can hang indefinitely.
  const win = new BrowserWindow({ show: true, width: 1200, height: 900,
    webPreferences: { sandbox: true, backgroundThrottling: false } });
  const results = [];
  for (const job of jobs) {
    // Overflow probe in PRINT media at exact printable-content width
    // (A4 minus @page margins: portrait 186mm, landscape 277mm @96dpi):
    // any element sticking past that edge clips on paper.
    win.setContentSize(job.landscape ? 1047 : 703, 900);
    await win.loadFile(job.htmlPath);
    try {
      win.webContents.debugger.attach('1.3');
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',
        { media: 'print' });
    } catch { /* probe falls back to screen layout */ }
    await new Promise(r => setTimeout(r, 120));
    const probe = await win.webContents.executeJavaScript(\`(() => {
      const W = document.documentElement.clientWidth;
      const bad = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        if (r.right > W + 1 || r.left < -1) {
          bad.push({ tag: el.tagName.toLowerCase(),
            cls: String(el.className || '').slice(0, 40),
            left: Math.round(r.left), right: Math.round(r.right), pageW: W,
            text: (el.textContent || '').trim().slice(0, 60) });
          if (bad.length >= 12) break;
        }
      }
      return { scrollW: document.documentElement.scrollWidth, clientW: W, bad };
    })()\`);
    const pdf = await win.webContents.printToPDF({
      preferCSSPageSize: true, printBackground: true,
      margins: { marginType: 'none' },
    });
    fs.writeFileSync(job.pdfPath, pdf);
    results.push({ id: job.id, probe });
  }
  fs.writeFileSync(ARGV[1], JSON.stringify(results));
  app.quit();
}).catch((e) => { console.error(e); process.exit(1); });
`;

function runElectron(jobs, tmp) {
  const harnessPath = path.join(tmp, 'harness.cjs');
  const jobsPath = path.join(tmp, 'jobs.json');
  const resultsPath = path.join(tmp, 'results.json');
  fs.writeFileSync(harnessPath, HARNESS);
  fs.writeFileSync(jobsPath, JSON.stringify(jobs));
  const electron = path.join(ROOT, 'node_modules/electron/dist/electron');
  const env = { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' };
  let cmd = electron; let argv = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--user-data-dir=${path.join(tmp, 'profile')}`, harnessPath, jobsPath, resultsPath];
  if (process.platform === 'linux' && !process.env.DISPLAY) {
    cmd = 'xvfb-run'; argv = ['-a', '-s', '-screen 0 1920x1200x24', electron, ...argv];
  }
  const r = spawnSync(cmd, argv, { encoding: 'utf8', env, timeout: 300000 });
  if (r.status !== 0) throw new Error(`electron harness failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
}

// ------------------------------------------------------------------- main
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-print-'));
try {
  const print = compilePrint(tmp);
  const kinds = print.PRINT_KINDS.filter((k) => !ONLY_KIND || k === ONLY_KIND);
  const jobs = []; const meta = new Map();
  for (const lang of LANGS) {
    fs.mkdirSync(path.join(OUT, lang), { recursive: true });
    for (const kind of kinds) {
      const variants = kind === 'answer-key'
        ? [{ suffix: '', authorized: true }, { suffix: '-protected', authorized: false }]
        : [{ suffix: '', authorized: true }];
      for (const v of variants) {
        const id = `${lang}/${kind}${v.suffix}`;
        const html = print.renderPrintDocument(kind, sampleData(kind, lang), {
          lang, institute, authorized: v.authorized,
          printedAt: '2026-12-21T10:00:00Z',
        });
        const htmlPath = path.join(OUT, lang, `${kind}${v.suffix}.html`);
        const pdfPath = path.join(OUT, lang, `${kind}${v.suffix}.pdf`);
        fs.writeFileSync(htmlPath, html);
        const landscape = /@page\{size:297mm 210mm/.test(html);
        jobs.push({ id, htmlPath, pdfPath, landscape });
        meta.set(id, { kind, lang, landscape, html, protected: !v.authorized,
          hasSignature: /class="sigs"|class="sig"/.test(html),
          hasFooter: html.includes('MERQO Coaching Management Suite'),
          hasLogo: /<svg|<img/.test(html),
          hasPageRule: /@page\{size:(210mm 297mm|297mm 210mm);margin:/.test(html) });
      }
    }
  }
  console.log(`Rendering ${jobs.length} documents via Electron printToPDF...`);
  const results = new Map(runElectron(jobs, tmp).map((r) => [r.id, r.probe]));

  const report = [];
  for (const job of jobs) {
    const m = meta.get(job.id);
    const info = spawnSync('pdfinfo', [job.pdfPath], { encoding: 'utf8' }).stdout;
    const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] || 0);
    const size = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(info);
    const pageMm = size ? [Math.round(Number(size[1]) / 72 * 25.4),
      Math.round(Number(size[2]) / 72 * 25.4)] : [0, 0];
    const expectMm = m.landscape ? [297, 210] : [210, 297];
    // Rasterise + per-page text (blank-page detection).
    const prefix = job.pdfPath.replace(/\.pdf$/, '');
    spawnSync('pdftoppm', ['-png', '-r', '110', job.pdfPath, prefix],
      { encoding: 'utf8' });
    const text = spawnSync('pdftotext', ['-layout', job.pdfPath, '-'],
      { encoding: 'utf8' }).stdout;
    const pageTexts = text.split('\f').slice(0, pages)
      .map((t) => t.replace(/\s+/g, ' ').trim());
    const blankPages = pageTexts.map((t, i) => (t.length < 25 ? i + 1 : 0))
      .filter(Boolean);
    const probe = results.get(job.id) || { bad: [], scrollW: 0, clientW: 0 };
    const fails = [];
    if (!m.hasPageRule) fails.push('missing exact @page rule');
    if (pageMm[0] !== expectMm[0] || pageMm[1] !== expectMm[1])
      fails.push(`page size ${pageMm.join('x')}mm != A4 ${expectMm.join('x')}mm`);
    if (pages < 1) fails.push('no pages');
    if (blankPages.length) fails.push(`blank page(s): ${blankPages.join(',')}`);
    const lastText = pageTexts[pageTexts.length - 1] || '';
    if (pages > 1 && lastText.length < 140 && lastText.includes('MERQO Coaching'))
      fails.push('orphan footer alone on last page');
    if (probe.bad.length)
      fails.push(`overflow past paper edge: ${probe.bad.length} element(s), `
        + `worst right=${Math.max(...probe.bad.map((b) => b.right))}px vs page ${probe.clientW}px `
        + `(e.g. <${probe.bad[0].tag} class="${probe.bad[0].cls}"> "${probe.bad[0].text}")`);
    if (!m.hasFooter) fails.push('missing footer');
    if (!m.hasLogo) fails.push('missing logo/mark');
    if (!m.hasSignature && !m.protected
        && !['due-statement', 'merit-list'].includes(m.kind))
      fails.push('missing signature block');
    report.push({ id: job.id, kind: m.kind, lang: m.lang,
      orientation: m.landscape ? 'landscape' : 'portrait',
      pages, pageMm, blankPages, pageTextLengths: pageTexts.map((t) => t.length),
      overflow: probe.bad,
      signature: m.hasSignature, pass: fails.length === 0, fails,
      pdf: path.relative(ROOT, job.pdfPath) });
    console.log(`${fails.length ? 'FAIL' : 'PASS'} ${job.id.padEnd(28)} `
      + `${m.landscape ? 'landscape' : 'portrait '} pages=${pages} `
      + `${pageMm.join('x')}mm${fails.length ? '  ' + fails.join(' | ') : ''}`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), documents: report,
    passed: report.filter((r) => r.pass).length, total: report.length,
  }, null, 2));
  console.log(`\n${report.filter((r) => r.pass).length}/${report.length} documents pass. `
    + `Proofs + report.json in ${path.relative(ROOT, OUT)}/`);
  process.exit(report.every((r) => r.pass) ? 0 : 1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
