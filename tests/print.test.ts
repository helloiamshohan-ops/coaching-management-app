import { describe, it, expect } from 'vitest';
import {
  PRINT_KINDS, renderPrintDocument, formatMoneyPaisa, formatPrintDate,
  formatPeriod, amountInWords, toBnDigits, isValidLogoDataUrl, escapeHtml,
  code39Modules, barcodeSvg,
  type PrintKind,
} from '../src/main/print';

/** Embedded-font base64 can contain the substrings 'NaN'/'undefined' by
 *  chance; strip @font-face rules before asserting on document content. */
const stripFontFace = (html: string): string =>
  html.replace(/@font-face\{[^}]*\}/g, '');

const institute = {
  name: 'Medha Coaching Centre', address: 'House 12, Dhanmondi, Dhaka',
  phone: '01700000000', email: 'info@example.com', branch: 'Dhanmondi',
};
const opts = { institute, printedAt: '2026-12-21T10:00:00Z' };

const sample: Partial<Record<PrintKind, Record<string, unknown>>> = {
  'admission-form': { student_name: 'Ayesha Rahman', roll: '101', admission_id: 'ADM-2026-001', course_name: 'SSC 2027', guardian_phone: '01800000000' },
  'admission-receipt': { receipt_no: 'RCPT-001', student_name: 'Ayesha Rahman', amount: 500000, paid: 500000, method: 'bKash', date: '2026-12-21' },
  'payment-receipt': { receipt_no: 'RCPT-002', student_name: 'Ayesha Rahman', amount: 250050, paid: 250050, method: 'Cash', date: '2026-12-21' },
  'fee-invoice': { invoice_no: 'INV-001', student_name: 'Ayesha Rahman', amount: 300000, discount: 50000, fine: 10000, period: '2026-12', due_date: '2027-01-10' },
  'due-statement': { student_name: 'Ayesha Rahman', rows: [
    { invoice_no: 'INV-001', category: 'Monthly Tuition', period: '2026-11', amount: 300000, paid: 300000, status: 'Paid' },
    { invoice_no: 'INV-002', category: 'Monthly Tuition', period: '2026-12', amount: 300000, paid: 100000, status: 'Partial' },
  ] },
  'attendance-sheet': { batch_name: 'SSC-A', date: '2026-12-21', rows: [
    { roll: '101', student_name: 'Ayesha Rahman', status: 'Present' },
    { roll: '102', student_name: 'Tanvir Hasan', status: 'Absent' },
  ] },
  'class-routine': { batch_name: 'SSC-A', rows: [
    { day: 'Saturday', start_time: '16:00', end_time: '17:30', subject_name: 'Higher Math', teacher_name: 'Mr. Karim', room_name: 'Room 3' },
  ] },
  'exam-routine': { rows: [
    { date: '2027-01-05', start_time: '10:00', name: 'Monthly Test', subject_name: 'Physics', duration_min: 60, full_marks: 50, room_name: 'Hall 1' },
  ] },
  'question-paper': { exam_name: 'Monthly Test', subject_name: 'Physics', duration_min: 60,
    instructions: 'Answer all questions.',
    questions: [{ question: 'What is the SI unit of force?', options: ['Newton', 'Joule', 'Watt', 'Pascal'], answer: 'Newton', marks: 1 }] },
  'answer-sheet': { exam_name: 'Monthly Test', student_name: 'Ayesha Rahman', roll: '101', question_count: 20 },
  'answer-key': { exam_name: 'Monthly Test',
    questions: [{ question: 'What is the SI unit of force?', options: ['Newton', 'Joule'], answer: 'Newton', explanation: 'F = ma', marks: 1 }] },
  'admit-card': { student_name: 'Ayesha Rahman', roll: '101', admission_id: 'ADM-2026-001', exam_name: 'Monthly Test', date: '2027-01-05', start_time: '10:00', center: 'Hall 1' },
  marksheet: { student_name: 'Ayesha Rahman', roll: '101', exam_name: 'Monthly Test', grade: 'A+', gpa: 5, result: 'Passed',
    rows: [{ subject_name: 'Physics', full_marks: 100, written: 65, mcq: 23, practical: 0, viva: 0, grade: 'A+' }] },
  'merit-list': { exam_name: 'Monthly Test', rows: [
    { rank: 1, roll: '101', student_name: 'Ayesha Rahman', obtained: 88, full_marks: 100, grade: 'A+' },
  ] },
  'salary-slip': { person_name: 'Mr. Karim', person_type: 'Teacher', period: '2026-12', base: 4000000, bonus: 200000, deduction: 100000, advance: 500000, method: 'Bank' },
  certificate: { cert_no: 'CERT-2026-001', student_name: 'Ayesha Rahman', kind: 'Course Completion', course_name: 'SSC 2027', issued_on: '2026-12-21', signatory: 'Shohan Khan' },
  'defaulter-list': { asOf: '2026-12-21', total_due: 450000, students: [
    { roll: '101', student_name: 'Ayesha Rahman', batch_name: 'SSC-A',
      guardian_phone: '01800000000', invoices: 2, oldest_due_date: '2026-11-10',
      aging: { '31-60': 300000, '1-30': 150000 }, stage: 'Guardian Call',
      promise_date: '2026-12-25', due: 450000 }] },
  'progress-card': { student: { name: 'Ayesha Rahman', roll: '101' },
    batches: [{ batchName: 'SSC-A', roll: '101', admissionId: 'ADM-2026-001' }],
    attendance: { Present: 40, Absent: 2, Late: 1, Leave: 1, Excused: 0,
      total: 44, presentPct: 93.18 },
    overallPct: 88.5,
    exams: [{ examName: 'Monthly Test', date: '2026-12-10', obtained: 88,
      fullMarks: 100, pct: 88, grade: 'A+', merit: 3 }],
    subjects: [{ subjectName: 'Physics', exams: 2, avgPct: 90 }],
    fees: { billed: 600000, paid: 450000, due: 150000 },
    remark: { remark: 'Keep it up.' } },
  'batch-progress': { batch: { name: 'SSC-A' },
    summary: { students: 1, avgAttendancePct: 93.18, avgOverallPct: 88.5,
      totalFeeDue: 150000 },
    students: [{ roll: '101', studentName: 'Ayesha Rahman',
      attendancePct: 93.18, overallPct: 88.5, examsTaken: 2,
      weakestSubject: 'Chemistry', feeDue: 150000 }] },
  'seat-plan': { exam: { name: 'Monthly Test', date: '2027-01-05',
      start_time: '10:00' }, seated: 1, capacity: 20,
    allocations: [{ room_name: 'Hall 1', seat_label: 'A1', roll: '101',
      student_name: 'Ayesha Rahman', batch_name: 'SSC-A',
      admission_id: 'ADM-2026-001' }] },
  'duty-chart': { exam: { name: 'Monthly Test', date: '2027-01-05' },
    duties: [{ teacher_name: 'Mr. Karim', room_label: 'Hall 1',
      role: 'Chief Invigilator', status: 'Assigned' }] },
  waitlist: { batch_name: 'SSC-A', rows: [
    { position: 1, student_name: 'Tanvir Hasan', phone: '01900000000',
      batch_name: 'SSC-A', joined_on: '2026-12-01', status: 'Waiting',
      offer_expires_on: '2026-12-28' }] },
  'class-diary': { batch: { name: 'SSC-A' }, from: '2026-12-15',
    to: '2026-12-21', entries: [
      { date: '2026-12-21', subject_name: 'Physics', chapter_name: 'Motion',
        topic_taught: 'Equations of motion', homework: 'Ex 3.1',
        homework_due: '2026-12-23', next_topic: 'Force',
        teacher_name: 'Mr. Karim' }] },
  'scholarship-letter': { student_name: 'Ayesha Rahman', roll: '101',
    scheme_name: 'Merit Scholarship', kind: 'Merit', value_amount: 150000,
    course_name: 'SSC 2027', batch_name: 'SSC-A', start_date: '2027-01-01',
    end_date: '2027-06-30', approved_by: 'Shohan Khan', date: '2026-12-21' },
  'meeting-schedule': { meeting: { name: 'Guardian Meeting',
      date: '2026-12-27', venue: 'Hall 1' },
    slots: [{ slot_time: '16:00', student_name: 'Ayesha Rahman', roll: '101',
      guardian_name: 'Md. Rahman', guardian_phone: '01800000000',
      status: 'Invited' }] },
  'meeting-slip': { meeting: { name: 'Guardian Meeting', date: '2026-12-27',
      venue: 'Hall 1' },
    slot: { student_name: 'Ayesha Rahman', guardian_name: 'Md. Rahman',
      guardian_phone: '01800000000', slot_time: '16:00' }, roll: '101' },
  'online-class-sheet': { from: '2026-12-21', classes: [
    { scheduled_date: '2026-12-22', scheduled_time: '20:00',
      name: 'Physics Live', batch_name: 'SSC-A', subject_name: 'Physics',
      teacher_name: 'Mr. Karim', platform: 'Zoom',
      link: 'https://example.com/class', status: 'Scheduled' }] },
  'item-analysis': { test: { name: 'MCQ Test 1' }, attempts: 30,
    questions: [{ position: 1, question: 'SI unit of force?',
      chapterName: 'Motion', correct: 25, wrong: 4, unanswered: 1,
      correctPct: 83.33,
      mostChosenWrong: { letter: 'B', option: 'Joule', count: 3 } }],
    chapters: [{ chapterName: 'Motion', accuracyPct: 83.33 }] },
  'alumni-list': { count: 1, alumni: [
    { student_name: 'Old Student', completion_year: 2024,
      result_achieved: 'A+', institution_now: 'Dhaka University',
      designation: 'CSE', phone: '01700000000', consent_publish: 1,
      status: 'Active' }] },
  'omr-sheet': { test: { name: 'MCQ Test 1' }, questionCount: 25,
    student_name: 'Ayesha Rahman', roll: '101',
    admission_id: 'ADM-2026-001' },
  'hostel-occupancy': { totalBeds: 4, occupied: 1, rooms: [
    { building: 'Main', name: 'Room 1', beds: 4, occupied: 1, freeBeds: 3,
      status: 'Available',
      allocations: [{ student_name: 'Ayesha Rahman', bed_label: 'B1',
        from_date: '2026-12-01', status: 'Active' }] }] },
  'transport-route': { route: { name: 'Dhanmondi Route', stops: 'Kalabagan, Science Lab' },
    vehicle: { name: 'Microbus 1', driver_name: 'Mr. Driver',
      driver_phone: '01600000000', capacity: 12 },
    assigned: 1, capacity: 12, seatsFree: 11,
    rows: [{ student_name: 'Ayesha Rahman', roll: '101', batch_name: 'SSC-A',
      pickup_point: 'Kalabagan', guardian_phone: '01800000000',
      start_date: '2026-12-01', status: 'Active' }] },
};

describe('print kinds', () => {
  it('renders every kind as a complete A4 HTML document with header/footer', () => {
    expect(PRINT_KINDS).toHaveLength(32);
    for (const kind of PRINT_KINDS) {
      const html = renderPrintDocument(kind, sample[kind] || {},
        { ...opts, authorized: true });
      expect(html.startsWith('<!DOCTYPE html>'), kind).toBe(true);
      expect(html, kind).toContain('Medha Coaching Centre');
      expect(html, kind).toContain('MERQO Coaching Management Suite');
      expect(html, kind).toMatch(/@page\{size:(210mm 297mm|297mm 210mm);margin:/);
      expect(stripFontFace(html), kind).not.toContain('undefined');
      expect(stripFontFace(html), kind).not.toContain('NaN');
    }
  });

  it('uses exact portrait and landscape margins', () => {
    expect(renderPrintDocument('payment-receipt', {}, opts))
      .toContain('@page{size:210mm 297mm;margin:14mm 12mm 16mm 12mm}');
    expect(renderPrintDocument('certificate', {}, opts))
      .toContain('@page{size:297mm 210mm;margin:10mm 10mm 12mm 10mm}');
  });

  it('has signature space on signed documents', () => {
    for (const kind of ['admission-form', 'payment-receipt', 'admit-card',
      'marksheet', 'salary-slip'] as PrintKind[]) {
      expect(renderPrintDocument(kind, sample[kind] || {}, opts), kind)
        .toContain('class="sigs"');
    }
  });

  it('never produces ID cards', () => {
    expect(PRINT_KINDS.join(' ')).not.toMatch(/id-?card/i);
    expect(() => renderPrintDocument('id-card' as PrintKind, {}, opts)).toThrow();
  });
});

describe('money, dates, digits', () => {
  it('formats integer paisa as taka with lakh grouping', () => {
    expect(formatMoneyPaisa(250050)).toBe('৳2,500.50');
    expect(formatMoneyPaisa(123456789)).toBe('৳12,34,567.89');
    expect(formatMoneyPaisa(0)).toBe('৳0.00');
    expect(formatMoneyPaisa(-50000)).toBe('-৳500.00');
    expect(formatMoneyPaisa('৳500')).toBe('৳500');
    expect(formatMoneyPaisa(null)).toBe('—');
  });

  it('uses Bengali digits and month names in BN mode', () => {
    expect(toBnDigits('2026')).toBe('২০২৬');
    expect(formatMoneyPaisa(250050, 'bn')).toBe('৳২,৫০০.৫০');
    expect(formatPrintDate('2026-12-21', 'bn')).toBe('২১ ডিসেম্বর ২০২৬');
    expect(formatPrintDate('2026-12-21', 'en')).toBe('21 Dec 2026');
    expect(formatPeriod('2026-12', 'bn')).toBe('ডিসেম্বর ২০২৬');
  });

  it('amount in words uses lakh/crore scale', () => {
    expect(amountInWords(250050)).toBe('Two Thousand Five Hundred Taka and Fifty Poisha Only');
    expect(amountInWords(10000000)).toBe('One Lakh Taka Only');
    expect(amountInWords(0)).toBe('Zero Taka Only');
  });

  it('BN documents keep identifiers Latin', () => {
    const html = renderPrintDocument('payment-receipt', sample['payment-receipt']!,
      { ...opts, lang: 'bn' });
    expect(html).toContain('পেমেন্ট রসিদ');
    expect(html).toContain('RCPT-002');
    expect(html).toContain('৳২,৫০০.৫০');
    expect(html).toContain('২১ ডিসেম্বর ২০২৬');
  });
});

describe('financial separation', () => {
  it('invoice shows discount, fine, payable and balance due distinctly', () => {
    const html = renderPrintDocument('fee-invoice', sample['fee-invoice']!, opts);
    expect(html).toContain('৳3,000.00'); // billed
    expect(html).toContain('-৳500.00'); // discount
    expect(html).toContain('৳2,600.00'); // payable = 3000 - 500 + 100
    expect(html).toContain('Balance Due');
  });

  it('due statement totals billed vs collected vs outstanding', () => {
    const html = renderPrintDocument('due-statement', sample['due-statement']!, opts);
    expect(html).toContain('৳6,000.00');
    expect(html).toContain('৳4,000.00');
    expect(html).toContain('৳2,000.00');
  });

  it('salary slip computes net = base + bonus - deduction - advance', () => {
    const html = renderPrintDocument('salary-slip', sample['salary-slip']!, opts);
    expect(html).toContain('৳36,000.00');
    expect(html).toContain('Thirty Six Thousand Taka Only');
  });
});

describe('question paper / answer key protection', () => {
  it('question paper never leaks answers', () => {
    const html = renderPrintDocument('question-paper', sample['question-paper']!, opts);
    expect(html).toContain('Newton'); // as an option
    expect(html).not.toContain('Answer:');
    expect(html).toContain('<span class="ol">A.</span> Newton');
  });

  it('answer key fails closed without authorization', () => {
    for (const authorized of [undefined, false]) {
      const html = renderPrintDocument('answer-key', sample['answer-key']!,
        { ...opts, authorized });
      expect(html).toContain('Protected Document');
      expect(html).not.toContain('F = ma');
      expect(html).not.toContain('SI unit');
    }
  });

  it('authorized answer key shows answers with CONFIDENTIAL watermark', () => {
    const html = renderPrintDocument('answer-key', sample['answer-key']!,
      { ...opts, authorized: true });
    expect(html).toContain('Answer:');
    expect(html).toContain('F = ma');
    expect(html).toContain('CONFIDENTIAL');
    expect(html).toContain('watermark');
  });

  it('BN option letters are Bengali', () => {
    const html = renderPrintDocument('question-paper', sample['question-paper']!,
      { ...opts, lang: 'bn' });
    expect(html).toContain('<span class="ol">ক.</span> Newton');
    expect(html).toContain('প্রশ্নপত্র');
  });
});

describe('safety and branding', () => {
  it('escapes HTML in user data', () => {
    const html = renderPrintDocument('admit-card',
      { student_name: '<script>alert(1)</script>' }, opts);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(escapeHtml('"x"')).toBe('&quot;x&quot;');
  });

  it('validates logo data URLs and falls back to the MERQO ribbon mark', () => {
    expect(isValidLogoDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isValidLogoDataUrl('https://evil.example/x.png')).toBe(false);
    expect(isValidLogoDataUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    const bad = renderPrintDocument('admit-card', {},
      { institute: { name: 'X', logo: 'javascript:alert(1)' } });
    expect(bad).not.toContain('javascript:');
    expect(bad).toContain('aria-label="MERQO"');
    const good = renderPrintDocument('admit-card', {},
      { institute: { name: 'X', logo: 'data:image/png;base64,iVBORw0KGgo=' } });
    expect(good).toContain('<img src="data:image/png;base64,iVBORw0KGgo="');
  });

  it('empty data still renders (blank printable forms)', () => {
    for (const kind of PRINT_KINDS) {
      expect(() => renderPrintDocument(kind, {}, { authorized: true })).not.toThrow();
    }
  });
});

describe('competitor-gap print kinds (v0.2.0)', () => {
  it('renders all 16 gap kinds EN + BN with Bengali titles/digits', () => {
    const gapKinds = PRINT_KINDS.slice(16);
    expect(gapKinds).toHaveLength(16);
    for (const kind of gapKinds) {
      const en = renderPrintDocument(kind, sample[kind] || {}, opts);
      const bn = renderPrintDocument(kind, sample[kind] || {},
        { ...opts, lang: 'bn' });
      expect(stripFontFace(en), kind).not.toContain('NaN');
      expect(stripFontFace(bn), kind).not.toContain('undefined');
      expect(bn, kind).toMatch(/[\u0980-\u09FE]/);
    }
    expect(renderPrintDocument('defaulter-list', sample['defaulter-list']!,
      { ...opts, lang: 'bn' })).toContain('বকেয়া আদায় তালিকা');
    expect(renderPrintDocument('progress-card', sample['progress-card']!, opts))
      .toContain('93.18%');
    expect(renderPrintDocument('defaulter-list', sample['defaulter-list']!, opts))
      .toContain('৳4,500.00');
  });

  it('admit card carries Code 39 barcode + plain-text admission ID', () => {
    const html = renderPrintDocument('admit-card', sample['admit-card']!, opts);
    expect(html).toContain('class="barcode"');
    expect(html).toContain('ADM-2026-001');
    expect(html).toContain('aria-label="Code 39 barcode ADM-2026-001"');
    const { payload, modules } = code39Modules('ADM-2026-001');
    expect(payload).toBe('ADM-2026-001');
    expect(modules).toMatch(/^[01]+$/);
    expect(barcodeSvg('')).toBe('');
    // BN mode keeps the identifier Latin under the bars.
    expect(renderPrintDocument('admit-card', sample['admit-card']!,
      { ...opts, lang: 'bn' })).toContain('ADM-2026-001');
  });

  it('classic premium system: navy/gold, Playfair, zebra, MERQO CM footer ref', () => {
    const html = renderPrintDocument('payment-receipt',
      sample['payment-receipt']!, opts);
    expect(html).toContain('#101736'); // deep navy
    expect(html).toContain('#C9A227'); // gold accent
    expect(html).toContain('Playfair Display');
    expect(html).toContain('tbody tr:nth-child(even)'); // zebra rows
    expect(html).toContain('<b>MERQO CM</b>');
    expect(html).toContain('class="fref">RCPT-002'); // doc reference
    const cert = renderPrintDocument('certificate', sample.certificate!, opts);
    expect(cert).toContain('class="corner tl"'); // ornate frame
    expect(cert).toContain('class="seal"');
    expect(cert).not.toContain('class="doctitle"'); // no duplicate title
    const ms = renderPrintDocument('marksheet', sample.marksheet!, opts);
    expect(ms).toContain('class="summary"'); // brand summary band
  });

  it('signature blocks keep 20mm clear space, max width 70mm', () => {
    const html = renderPrintDocument('payment-receipt',
      sample['payment-receipt']!, opts);
    expect(html).toContain('padding-top:20mm');
    expect(html).toContain('max-width:70mm');
  });
});
