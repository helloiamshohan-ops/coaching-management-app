// MERQO Coaching Management Suite (Merqo CM) — A4 print documents.
//
// Pure HTML-string builders: no Electron, DB or filesystem dependency, so the
// service layer can call renderPrintDocument() and hand the result to a
// hidden BrowserWindow (printToPDF / webContents.print) or the renderer's
// print preview iframe. All CSS is inline; documents work fully offline.
//
// Conventions (see docs/CONTRACT.md):
//  - A4 only. Portrait default; routine / attendance / merit / certificate
//    default to landscape. @page size is the exact paper size in mm with
//    exact margins (portrait 14mm 12mm 16mm, landscape 10mm 10mm 12mm).
//  - Money values are INTEGER PAISA (contract: integer paisa). Fields whose
//    names are money (amount, paid, base, net, ...) are formatted as taka
//    with two decimals. A pre-formatted string is passed through untouched.
//  - BN mode: labels, digits, dates and money in Bengali (Hind Siliguri
//    first in the font stack). Identifiers (receipt/invoice/certificate
//    numbers, rolls, admission IDs, phone numbers as entered) stay Latin /
//    as-entered in both languages.
//  - Every document carries the institute header (logo or MERQO ribbon fallback
//    mark, name, address, phone, email), a footer with the software
//    identity, and signature space where the document is signed.
//  - NO student/teacher ID cards exist in this module, by product rule.
//  - The answer key is protected: unless options.authorized === true the
//    renderer emits a refusal page containing no answers at all. The
//    service layer must check the caller's RBAC permission before setting
//    authorized; this module fails closed on its own as a second line.

export type PrintLang = 'en' | 'bn';

export type PrintKind =
  | 'admission-form'
  | 'admission-receipt'
  | 'payment-receipt'
  | 'fee-invoice'
  | 'due-statement'
  | 'attendance-sheet'
  | 'class-routine'
  | 'exam-routine'
  | 'question-paper'
  | 'answer-sheet'
  | 'answer-key'
  | 'admit-card'
  | 'marksheet'
  | 'merit-list'
  | 'salary-slip'
  | 'certificate';

export const PRINT_KINDS: PrintKind[] = [
  'admission-form', 'admission-receipt', 'payment-receipt', 'fee-invoice',
  'due-statement', 'attendance-sheet', 'class-routine', 'exam-routine',
  'question-paper', 'answer-sheet', 'answer-key', 'admit-card',
  'marksheet', 'merit-list', 'salary-slip', 'certificate',
];

export interface InstituteInfo {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  branch?: string;
  /** data:image/...;base64,... only — validated before embedding. */
  logo?: string;
  owner_name?: string;
}

export interface PrintOptions {
  lang?: PrintLang;
  institute?: InstituteInfo;
  orientation?: 'portrait' | 'landscape';
  /** Required (=== true) to render an answer key. Fail-closed. */
  authorized?: boolean;
  /** ISO timestamp shown in the footer; defaults to now. */
  printedAt?: string;
  footerNote?: string;
  /** Signature block labels; defaults depend on the document kind. */
  signatories?: string[];
  /** Diagonal watermark text (answer key defaults to CONFIDENTIAL). */
  watermark?: string;
}

/** Loose record shape: fields mirror src/shared/entities.ts column names,
 *  plus display-name companions (student_name, course_name, ...) resolved
 *  by the service layer, and `rows`/`items`/`questions` arrays per kind. */
export type PrintData = Record<string, unknown>;

// ---------------------------------------------------------------- helpers

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export function toBnDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}
const digits = (value: string | number, lang: PrintLang): string =>
  lang === 'bn' ? toBnDigits(value) : String(value);

/** Integer paisa -> "৳1,250.00" (BN digits in bn mode). Strings pass through. */
export function formatMoneyPaisa(value: unknown, lang: PrintLang = 'en'): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  const paisa = Math.round(Number(value) || 0);
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  const taka = Math.floor(abs / 100);
  const poisha = abs % 100;
  const grouped = taka.toLocaleString('en-IN'); // lakh-style grouping (BD)
  const text = `${sign}৳${grouped}.${String(poisha).padStart(2, '0')}`;
  return digits(text, lang);
}

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** ISO date/datetime -> "21 Dec 2026" / "২১ ডিসেম্বর ২০২৬". Non-ISO passes through. */
export function formatPrintDate(value: unknown, lang: PrintLang = 'en'): string {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  const [, y, mo, d] = m;
  const month = lang === 'bn' ? BN_MONTHS[Number(mo) - 1] : EN_MONTHS[Number(mo) - 1];
  if (!month) return s;
  return digits(`${Number(d)} ${month} ${y}`, lang);
}

/** "2026-12" period -> "Dec 2026" / "ডিসেম্বর ২০২৬". */
export function formatPeriod(value: unknown, lang: PrintLang = 'en'): string {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{2})$/);
  if (!m) return s;
  const month = lang === 'bn' ? BN_MONTHS[Number(m[2]) - 1] : EN_MONTHS[Number(m[2]) - 1];
  return month ? digits(`${month} ${m[1]}`, lang) : s;
}

/** Plain number (marks, counts) with BN digits in bn mode. */
export function formatNumber(value: unknown, lang: PrintLang = 'en'): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const text = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return digits(text, lang);
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven',
  'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty',
  'Seventy', 'Eighty', 'Ninety'];
function wordsUnder1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} Hundred`); n %= 100; }
  if (n >= 20) { parts.push(TENS[Math.floor(n / 10)]); n %= 10; }
  if (n > 0) parts.push(ONES[n]);
  return parts.join(' ');
}
/** Amount in words (English, lakh/crore scale) from integer paisa. */
export function amountInWords(paisaValue: unknown): string {
  const paisa = Math.round(Math.abs(Number(paisaValue) || 0));
  let taka = Math.floor(paisa / 100);
  const poisha = paisa % 100;
  if (taka === 0 && poisha === 0) return 'Zero Taka Only';
  const parts: string[] = [];
  const crore = Math.floor(taka / 10000000); taka %= 10000000;
  const lakh = Math.floor(taka / 100000); taka %= 100000;
  const thousand = Math.floor(taka / 1000); taka %= 1000;
  if (crore) parts.push(`${wordsUnder1000(crore)} Crore`);
  if (lakh) parts.push(`${wordsUnder1000(lakh)} Lakh`);
  if (thousand) parts.push(`${wordsUnder1000(thousand)} Thousand`);
  if (taka) parts.push(wordsUnder1000(taka));
  let text = parts.length ? `${parts.join(' ')} Taka` : '';
  if (poisha) text += `${text ? ' and ' : ''}${wordsUnder1000(poisha)} Poisha`;
  return `${text} Only`;
}

/** Only raster/SVG data URLs may be embedded as the institute logo. */
export function isValidLogoDataUrl(value: unknown): boolean {
  return typeof value === 'string' &&
    /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value.trim());
}

/** MERQO Ascending Ribbon mark (identical to Merqo ES / build/icon.svg):
 *  Catmull-Rom centreline, tapered width, emerald->teal->gold ramp on a
 *  deep-emerald tile. Generated, not pasted, so print fallback = EXE icon. */
export function merqoMarkSvg(size = 54): string {
  const pts = [[96, 398], [120, 292], [176, 196], [232, 178], [266, 312],
    [322, 206], [386, 120], [428, 150], [414, 300], [452, 262], [486, 196]];
  const stops: [number, string][] = [[0, '#B2F0E4'], [0.25, '#0E9F8A'],
    [0.5, '#04503C'], [0.72, '#8A6D1A'], [1, '#E3B93E']];
  const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const ramp = (t: number): string => {
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const [t0, c0] = stops[i - 1]; const [t1, c1] = stops[i];
        const f = (t - t0) / (t1 - t0);
        const a = hexRgb(c0); const b = hexRgb(c1);
        return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
      }
    }
    return stops[stops.length - 1][1];
  };
  const ext = [pts[0], ...pts, pts[pts.length - 1]];
  const curve: number[][] = [];
  for (let i = 0; i < ext.length - 3; i++) {
    const [p0, p1, p2, p3] = [ext[i], ext[i + 1], ext[i + 2], ext[i + 3]];
    for (let j = 0; j < 16; j++) {
      const t = j / 16; const t2 = t * t; const t3 = t2 * t;
      curve.push([0, 1].map((k) => 0.5 * ((2 * p1[k])
        + (-p0[k] + p2[k]) * t
        + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
        + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  curve.push(pts[pts.length - 1]);
  const widthAt = (t: number): number => {
    const taper = Math.min(t, 1 - t) < 0.10
      ? Math.min(1, (Math.min(t, 1 - t) / 0.12) * 0.72 + 0.28) : 1;
    return 68 * taper * (0.94 + 0.10 * Math.sin(Math.PI * t));
  };
  const seg = 44; const paths: string[] = [];
  for (let i = 0; i < seg; i++) {
    const a = Math.floor((i / seg) * (curve.length - 1));
    const b = Math.floor(((i + 1) / seg) * (curve.length - 1));
    const t = (i + 0.5) / seg;
    const d = curve.slice(a, b + 1)
      .map(([x, y], j) => `${j ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    paths.push(`<path d="${d}" fill="none" stroke="${ramp(t)}"`
      + ` stroke-width="${widthAt(t).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 512 512" role="img" aria-label="MERQO">`
    + `<defs><linearGradient id="merqo-tile" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0" stop-color="#064E3B"/><stop offset="1" stop-color="#032E22"/>`
    + `</linearGradient></defs>`
    + `<rect width="512" height="512" rx="112" fill="url(#merqo-tile)"/>`
    + `<g transform="translate(27.9,62.3) scale(0.78125)">${paths.join('')}</g></svg>`;
}

// ------------------------------------------------------------------ labels

const L = {
  en: {
    'admission-form': 'Admission Form', 'admission-receipt': 'Admission Receipt',
    'payment-receipt': 'Payment Receipt', 'fee-invoice': 'Fee Invoice',
    'due-statement': 'Due Statement', 'attendance-sheet': 'Attendance Sheet',
    'class-routine': 'Class Routine', 'exam-routine': 'Exam Routine',
    'question-paper': 'Question Paper', 'answer-sheet': 'Answer Sheet',
    'answer-key': 'Answer Key', 'admit-card': 'Admit Card',
    marksheet: 'Marksheet', 'merit-list': 'Merit List',
    'salary-slip': 'Salary Slip', certificate: 'Certificate',
    student: 'Student', guardian: 'Guardian', teacher: 'Teacher', staff: 'Staff',
    name: 'Name', roll: 'Roll', phone: 'Phone', email: 'Email', address: 'Address',
    course: 'Course', batch: 'Batch', session: 'Session', subject: 'Subject',
    date: 'Date', receiptNo: 'Receipt No', invoiceNo: 'Invoice No',
    admissionId: 'Admission ID', certNo: 'Certificate No', period: 'Period',
    amount: 'Amount', paid: 'Paid', due: 'Due', discount: 'Discount / Waiver',
    fine: 'Late Fine', total: 'Total', subtotal: 'Subtotal', method: 'Payment Method',
    reference: 'Reference', receivedBy: 'Received By', authorizedBy: 'Authorized Signature',
    guardianSign: 'Guardian Signature', studentSign: 'Student Signature',
    invigilator: 'Invigilator Signature', principal: 'Principal / Director',
    description: 'Description', category: 'Category', dueDate: 'Due Date',
    status: 'Status', remarks: 'Remarks', present: 'P', absent: 'A', late: 'L',
    signature: 'Signature', day: 'Day', time: 'Time', room: 'Room', exam: 'Exam',
    fullMarks: 'Full Marks', passMarks: 'Pass Marks', duration: 'Duration',
    minutes: 'minutes', instructions: 'Instructions', question: 'Question',
    marks: 'Marks', written: 'Written', mcq: 'MCQ', practical: 'Practical',
    viva: 'Viva', obtained: 'Obtained', grade: 'Grade', gpa: 'GPA', result: 'Result',
    rank: 'Rank', center: 'Exam Centre', dob: 'Date of Birth', gender: 'Gender',
    institution: 'School / College / University', classLevel: 'Class / Level',
    group: 'Group', emergency: 'Emergency Contact', admissionDate: 'Admission Date',
    declaration: 'I declare that the information given above is correct. I agree to follow the rules and regulations of the institute.',
    inWords: 'In words', billed: 'Total Billed', collected: 'Total Collected',
    outstanding: 'Total Outstanding', advance: 'Advance / Credit',
    earnings: 'Earnings', deductions: 'Deductions', base: 'Base Salary',
    bonus: 'Bonus / Allowance', deduction: 'Deduction', netPayable: 'Net Payable',
    designation: 'Designation', department: 'Department', branch: 'Branch',
    printedOn: 'Printed on', pageFooter: 'MERQO Coaching Management Suite',
    confidential: 'CONFIDENTIAL', protectedTitle: 'Protected Document',
    protectedBody: 'The answer key is a protected document. It can only be printed by a user with the answer-key permission. No answers are included in this printout.',
    answer: 'Answer', explanation: 'Explanation', correctOption: 'Correct Option',
    thisIsToCertify: 'This is to certify that', hasCompleted: 'has successfully completed',
    issuedOn: 'Issued on', seal: 'Seal', noRecords: 'No records.',
    classes: 'Classes / Hours / Students', salaryModel: 'Salary Model',
    previousDue: 'Previous Due', balanceDue: 'Balance Due',
    optionLetters: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
    days: { Saturday: 'Saturday', Sunday: 'Sunday', Monday: 'Monday', Tuesday: 'Tuesday', Wednesday: 'Wednesday', Thursday: 'Thursday', Friday: 'Friday' } as Record<string, string>,
  },
  bn: {
    'admission-form': 'ভর্তি ফরম', 'admission-receipt': 'ভর্তির রসিদ',
    'payment-receipt': 'পেমেন্ট রসিদ', 'fee-invoice': 'ফি ইনভয়েস',
    'due-statement': 'বকেয়া বিবরণী', 'attendance-sheet': 'উপস্থিতি শিট',
    'class-routine': 'ক্লাস রুটিন', 'exam-routine': 'পরীক্ষার রুটিন',
    'question-paper': 'প্রশ্নপত্র', 'answer-sheet': 'উত্তরপত্র',
    'answer-key': 'উত্তরমালা', 'admit-card': 'প্রবেশপত্র',
    marksheet: 'মার্কশিট', 'merit-list': 'মেধা তালিকা',
    'salary-slip': 'বেতনের স্লিপ', certificate: 'সার্টিফিকেট',
    student: 'শিক্ষার্থী', guardian: 'অভিভাবক', teacher: 'শিক্ষক', staff: 'স্টাফ',
    name: 'নাম', roll: 'রোল', phone: 'মোবাইল', email: 'ইমেইল', address: 'ঠিকানা',
    course: 'কোর্স', batch: 'ব্যাচ', session: 'সেশন', subject: 'বিষয়',
    date: 'তারিখ', receiptNo: 'রসিদ নং', invoiceNo: 'ইনভয়েস নং',
    admissionId: 'ভর্তি আইডি', certNo: 'সার্টিফিকেট নং', period: 'মাস',
    amount: 'পরিমাণ', paid: 'পরিশোধিত', due: 'বকেয়া', discount: 'ছাড় / মওকুফ',
    fine: 'বিলম্ব জরিমানা', total: 'মোট', subtotal: 'সাবটোটাল', method: 'পেমেন্ট মাধ্যম',
    reference: 'রেফারেন্স', receivedBy: 'গ্রহণকারী', authorizedBy: 'অনুমোদিত স্বাক্ষর',
    guardianSign: 'অভিভাবকের স্বাক্ষর', studentSign: 'শিক্ষার্থীর স্বাক্ষর',
    invigilator: 'পরিদর্শকের স্বাক্ষর', principal: 'অধ্যক্ষ / পরিচালক',
    description: 'বিবরণ', category: 'ক্যাটাগরি', dueDate: 'শেষ তারিখ',
    status: 'অবস্থা', remarks: 'মন্তব্য', present: 'উ', absent: 'অ', late: 'দে',
    signature: 'স্বাক্ষর', day: 'বার', time: 'সময়', room: 'রুম', exam: 'পরীক্ষা',
    fullMarks: 'পূর্ণমান', passMarks: 'পাস নম্বর', duration: 'সময়',
    minutes: 'মিনিট', instructions: 'নির্দেশনা', question: 'প্রশ্ন',
    marks: 'নম্বর', written: 'লিখিত', mcq: 'এমসিকিউ', practical: 'ব্যবহারিক',
    viva: 'মৌখিক', obtained: 'প্রাপ্ত নম্বর', grade: 'গ্রেড', gpa: 'জিপিএ', result: 'ফলাফল',
    rank: 'মেধাক্রম', center: 'পরীক্ষা কেন্দ্র', dob: 'জন্মতারিখ', gender: 'লিঙ্গ',
    institution: 'স্কুল / কলেজ / বিশ্ববিদ্যালয়', classLevel: 'শ্রেণি / লেভেল',
    group: 'গ্রুপ', emergency: 'জরুরি যোগাযোগ', admissionDate: 'ভর্তির তারিখ',
    declaration: 'আমি ঘোষণা করছি যে উপরে দেওয়া তথ্য সঠিক। আমি প্রতিষ্ঠানের নিয়ম-কানুন মেনে চলতে সম্মত আছি।',
    inWords: 'কথায়', billed: 'মোট বিল', collected: 'মোট আদায়',
    outstanding: 'মোট বকেয়া', advance: 'অগ্রিম / ক্রেডিট',
    earnings: 'আয়', deductions: 'কর্তন', base: 'মূল বেতন',
    bonus: 'বোনাস / ভাতা', deduction: 'কর্তন', netPayable: 'নিট প্রদেয়',
    designation: 'পদবি', department: 'বিভাগ', branch: 'শাখা',
    printedOn: 'ছাপার তারিখ', pageFooter: 'MERQO Coaching Management Suite',
    confidential: 'গোপনীয়', protectedTitle: 'সংরক্ষিত ডকুমেন্ট',
    protectedBody: 'উত্তরমালা একটি সংরক্ষিত ডকুমেন্ট। শুধু উত্তরমালার অনুমতিপ্রাপ্ত ব্যবহারকারী এটি ছাপতে পারবেন। এই ছাপায় কোনো উত্তর নেই।',
    answer: 'উত্তর', explanation: 'ব্যাখ্যা', correctOption: 'সঠিক অপশন',
    thisIsToCertify: 'প্রত্যয়ন করা যাচ্ছে যে', hasCompleted: 'সফলভাবে সম্পন্ন করেছেন',
    issuedOn: 'প্রদানের তারিখ', seal: 'সিল', noRecords: 'কোনো রেকর্ড নেই।',
    classes: 'ক্লাস / ঘণ্টা / শিক্ষার্থী', salaryModel: 'বেতন মডেল',
    previousDue: 'পূর্বের বকেয়া', balanceDue: 'অবশিষ্ট বকেয়া',
    optionLetters: ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ'],
    days: { Saturday: 'শনিবার', Sunday: 'রবিবার', Monday: 'সোমবার', Tuesday: 'মঙ্গলবার', Wednesday: 'বুধবার', Thursday: 'বৃহস্পতিবার', Friday: 'শুক্রবার' } as Record<string, string>,
  },
} as const;
type Labels = (typeof L)['en'];

// ------------------------------------------------------------ data access

const str = (d: PrintData, ...keys: string[]): string => {
  for (const k of keys) {
    const v = d[k];
    if (v !== null && v !== undefined && String(v).trim() !== '') return String(v);
  }
  return '';
};
const num = (d: PrintData, key: string): number => {
  const v = Number(d[key]);
  return Number.isFinite(v) ? v : 0;
};
const rows = (d: PrintData, ...keys: string[]): PrintData[] => {
  for (const k of keys) {
    if (Array.isArray(d[k])) return d[k] as PrintData[];
  }
  return [];
};

// ------------------------------------------------------------------- shell

const NAVY = '#064E3B'; // deep emerald (brand primary)
const AMBER = '#C9A227'; // gold accent
const TEAL = '#0E9F8A';

const LANDSCAPE_KINDS: PrintKind[] = [
  'attendance-sheet', 'class-routine', 'merit-list', 'certificate',
];

function css(orientation: 'portrait' | 'landscape'): string {
  const page = orientation === 'landscape'
    ? 'size:297mm 210mm;margin:10mm 10mm 12mm 10mm'
    : 'size:210mm 297mm;margin:14mm 12mm 16mm 12mm';
  return `
*{box-sizing:border-box}
@page{${page}}
html,body{margin:0;padding:0}
body{font-family:'Hind Siliguri','Nirmala UI','Noto Sans Bengali','Segoe UI',Arial,sans-serif;
 color:#12271f;font-size:11pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,h3{font-family:'Hind Siliguri','Nirmala UI',Georgia,serif;margin:0}
.wrap{width:100%;max-width:100%}
header.inst{display:flex;align-items:center;gap:14px;border-bottom:3px solid ${NAVY};
 padding-bottom:10px;margin-bottom:14px}
header.inst .logo{flex:0 0 auto;line-height:0}
header.inst .logo img{width:58px;height:58px;object-fit:contain}
header.inst .who{flex:1 1 auto;min-width:0}
header.inst .iname{font-size:20pt;font-weight:700;color:${NAVY};overflow-wrap:anywhere}
header.inst .imeta{font-size:9.5pt;color:#3d5a4d;overflow-wrap:anywhere}
header.inst .branch{font-size:9.5pt;font-weight:700;color:${TEAL}}
.doctitle{text-align:center;margin:4px 0 14px}
.doctitle h1{display:inline-block;font-size:16pt;color:#fff;background:${NAVY};
 padding:5px 26px;border-radius:4px;border-bottom:3px solid ${AMBER}}
.meta{display:flex;flex-wrap:wrap;gap:6px 28px;margin-bottom:12px;font-size:10.5pt}
.meta b{color:${NAVY}}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 28px;margin-bottom:12px}
.grid .f{border-bottom:1px dotted #8fb3a4;padding-bottom:3px;min-height:22px;overflow-wrap:anywhere}
.grid .f b{color:${NAVY}}
.grid .wide{grid-column:1/-1}
table{width:100%;border-collapse:collapse;margin:10px 0 14px;font-size:10.5pt}
th,td{border:1px solid #b7d3c8;padding:6px 8px;vertical-align:top;overflow-wrap:anywhere}
th{background:${NAVY};color:#fff;text-align:left;font-weight:700}
td.num,th.num{text-align:right;white-space:nowrap}
td.ctr,th.ctr{text-align:center}
tr{break-inside:avoid}
thead{display:table-header-group}
tfoot td{font-weight:700;background:#eaf4ef}
.totals{margin-left:auto;width:46%;min-width:240px}
.totals td{border:none;border-bottom:1px solid #cfe3d9;padding:5px 8px}
.totals tr.grand td{border-top:2px solid ${NAVY};border-bottom:3px double ${NAVY};
 font-size:12pt;font-weight:700;color:${NAVY}}
.words{font-style:italic;margin:8px 0}
.note{font-size:9.5pt;color:#3d5a4d;overflow-wrap:anywhere}
.sigs{display:flex;justify-content:space-between;gap:24px;margin-top:52px;break-inside:avoid}
.sig{flex:1;text-align:center;font-size:10pt}
.sig .line{border-top:1px solid #12271f;margin:0 8px;padding-top:5px}
footer.doc{margin-top:26px;border-top:1px solid #b7d3c8;padding-top:6px;
 display:flex;justify-content:space-between;gap:16px;font-size:8.5pt;color:#5f7a6d}
.q{margin:0 0 14px;break-inside:avoid}
.q .qt{font-weight:600;overflow-wrap:anywhere}
.q .opts{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin:5px 0 0 22px}
.q .opts div{overflow-wrap:anywhere}
.q .qm{float:right;font-weight:700;color:${NAVY}}
.bubbles{display:grid;grid-template-columns:repeat(5,1fr);gap:7px 14px;margin:12px 0}
.bubbles .b{border:1px solid #b7d3c8;border-radius:4px;padding:5px 7px;font-size:10pt}
.bubbles .o{display:inline-block;width:15px;height:15px;border:1.4px solid ${NAVY};
 border-radius:50%;text-align:center;line-height:14px;font-size:8pt;margin-left:4px}
.watermark{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
 pointer-events:none;z-index:0}
.watermark span{transform:rotate(-32deg);font-size:64pt;font-weight:800;
 color:rgba(6,78,59,.10);letter-spacing:6px;white-space:nowrap}
.content{position:relative;z-index:1}
.banner{border:2px solid #b3261e;color:#b3261e;border-radius:6px;padding:14px 18px;
 text-align:center;margin:28px 0}
.banner h2{color:#b3261e;margin-bottom:8px}
.cert{border:4px double ${NAVY};outline:2px solid ${AMBER};outline-offset:6px;
 padding:30px 44px;text-align:center;margin:8px}
.cert .cname{font-size:24pt;font-weight:700;color:${NAVY};margin:10px 0;overflow-wrap:anywhere}
.cert p{font-size:12pt;margin:8px 0;overflow-wrap:anywhere}
.seal{width:92px;height:92px;border:2px dashed ${TEAL};border-radius:50%;margin:0 auto;
 display:flex;align-items:center;justify-content:center;color:${TEAL};font-size:9pt}
.admit{border:2.5px solid ${NAVY};border-radius:8px;padding:18px 22px}
.answerlines div{border-bottom:1px solid #c2dacd;height:30px}
@media print{body{font-size:11pt}}`;
}

interface Ctx { lang: PrintLang; t: Labels; opt: PrintOptions; inst: InstituteInfo }

function header(ctx: Ctx): string {
  const { inst, t } = ctx;
  const logo = isValidLogoDataUrl(inst.logo)
    ? `<img src="${escapeHtml(inst.logo)}" alt="">`
    : merqoMarkSvg(58);
  const meta = [inst.address, inst.phone, inst.email, inst.website]
    .filter((v) => v && String(v).trim()).map((v) => escapeHtml(v)).join(' &nbsp;|&nbsp; ');
  return `<header class="inst"><div class="logo">${logo}</div><div class="who">`
    + `<div class="iname">${escapeHtml(inst.name || 'MERQO Coaching Management Suite')}</div>`
    + (inst.branch ? `<div class="branch">${escapeHtml(t.branch)}: ${escapeHtml(inst.branch)}</div>` : '')
    + (meta ? `<div class="imeta">${meta}</div>` : '')
    + `</div></header>`;
}

function footer(ctx: Ctx): string {
  const when = ctx.opt.printedAt || new Date().toISOString();
  const datePart = formatPrintDate(when.slice(0, 10), ctx.lang);
  return `<footer class="doc"><span>${escapeHtml(ctx.t.pageFooter)}`
    + (ctx.opt.footerNote ? ` — ${escapeHtml(ctx.opt.footerNote)}` : '')
    + `</span><span>${escapeHtml(ctx.t.printedOn)}: ${escapeHtml(datePart)}</span></footer>`;
}

function signatures(ctx: Ctx, defaults: string[]): string {
  const labels = ctx.opt.signatories?.length ? ctx.opt.signatories : defaults;
  if (!labels.length) return '';
  return `<div class="sigs">${labels.map((s) =>
    `<div class="sig"><div class="line">${escapeHtml(s)}</div></div>`).join('')}</div>`;
}

function metaLine(pairs: [string, string][]): string {
  const shown = pairs.filter(([, v]) => v !== '');
  if (!shown.length) return '';
  return `<div class="meta">${shown.map(([k, v]) =>
    `<span><b>${escapeHtml(k)}:</b> ${escapeHtml(v)}</span>`).join('')}</div>`;
}

function fieldGrid(pairs: [string, string, boolean?][]): string {
  return `<div class="grid">${pairs.map(([k, v, wide]) =>
    `<div class="f${wide ? ' wide' : ''}"><b>${escapeHtml(k)}:</b> ${escapeHtml(v)}</div>`).join('')}</div>`;
}

function table(head: string[], body: string[][], foot?: string[][],
  numCols: number[] = [], ctrCols: number[] = []): string {
  const cls = (i: number) => numCols.includes(i) ? ' class="num"'
    : ctrCols.includes(i) ? ' class="ctr"' : '';
  const thead = `<thead><tr>${head.map((h, i) => `<th${cls(i)}>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
  const tbody = body.length
    ? body.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${head.length}" class="ctr">—</td></tr>`;
  const tfoot = foot?.length
    ? `<tfoot>${foot.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join('')}</tr>`).join('')}</tfoot>`
    : '';
  return `<table>${thead}<tbody>${tbody}</tbody>${tfoot}</table>`;
}
const esc = escapeHtml;

// --------------------------------------------------------------- documents

function admissionForm(d: PrintData, ctx: Ctx): string {
  const t = ctx.t;
  return metaLine([[t.admissionId, str(d, 'admission_id')], [t.date, formatPrintDate(str(d, 'admission_date', 'enrolled_on'), ctx.lang)]])
    + fieldGrid([
      [t.name, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
      [t.dob, formatPrintDate(str(d, 'dob'), ctx.lang)], [t.gender, str(d, 'gender')],
      [t.phone, str(d, 'phone')], [t.email, str(d, 'email')],
      [t.guardian, str(d, 'guardian_name')], [t.phone, str(d, 'guardian_phone')],
      [t.institution, str(d, 'institution')], [t.classLevel, str(d, 'class_level')],
      [t.group, str(d, 'group_name')], [t.course, str(d, 'course_name', 'course')],
      [t.batch, str(d, 'batch_name', 'batch')], [t.session, str(d, 'session_name', 'session')],
      [t.emergency, str(d, 'emergency_contact')],
      [t.address, str(d, 'present_address', 'address'), true],
      [t.address, str(d, 'permanent_address'), true],
    ])
    + `<p class="note">${esc(t.declaration)}</p>`
    + signatures(ctx, [t.studentSign, t.guardianSign, t.authorizedBy]);
}

function moneyDoc(d: PrintData, ctx: Ctx, kind: PrintKind): string {
  const t = ctx.t; const lang = ctx.lang;
  const items = rows(d, 'items', 'rows', 'lines');
  const itemRows = items.length
    ? items.map((r, i) => [
        formatNumber(i + 1, lang),
        esc(str(r, 'description', 'title', 'category', 'name')),
        esc(formatPeriod(str(r, 'period'), lang)),
        esc(formatMoneyPaisa(r.amount ?? r.total, lang)),
      ])
    : [[formatNumber(1, lang),
        esc(str(d, 'description', 'category', 'title') || t[kind]),
        esc(formatPeriod(str(d, 'period'), lang)),
        esc(formatMoneyPaisa(d.amount, lang))]];
  const amount = num(d, 'amount') || items.reduce((s, r) => s + num(r, 'amount'), 0);
  const discount = num(d, 'discount'); const fine = num(d, 'fine');
  const paid = d.paid !== undefined ? num(d, 'paid') : (kind === 'fee-invoice' ? 0 : amount);
  const payable = amount - discount + fine;
  const due = d.due !== undefined ? num(d, 'due') : Math.max(0, payable - paid);
  const totalRows: [string, number, boolean?][] = [
    [t.subtotal, amount],
    ...(discount ? [[t.discount, -discount] as [string, number]] : []),
    ...(fine ? [[t.fine, fine] as [string, number]] : []),
    [t.total, payable, true],
    [t.paid, paid],
    [t.balanceDue, due, true],
  ];
  return metaLine([
      [t.receiptNo, str(d, 'receipt_no')], [t.invoiceNo, str(d, 'invoice_no')],
      [t.date, formatPrintDate(str(d, 'date', 'issued_on'), lang)],
      [t.dueDate, formatPrintDate(str(d, 'due_date'), lang)],
      [t.period, formatPeriod(str(d, 'period'), lang)],
      [t.status, str(d, 'status')],
    ])
    + fieldGrid([
      [t.student, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
      [t.admissionId, str(d, 'admission_id')], [t.phone, str(d, 'phone', 'guardian_phone')],
      [t.course, str(d, 'course_name', 'course')], [t.batch, str(d, 'batch_name', 'batch')],
    ])
    + table(['#', t.description, t.period, t.amount], itemRows, undefined, [3], [0])
    + `<table class="totals">${totalRows.map(([k, v, grand]) =>
        `<tr${grand ? ' class="grand"' : ''}><td>${esc(k)}</td>`
        + `<td class="num">${esc(formatMoneyPaisa(v, lang))}</td></tr>`).join('')}</table>`
    + (kind !== 'fee-invoice' && paid > 0
        ? `<p class="words">${esc(t.inWords)}: ${esc(amountInWords(paid))}</p>` : '')
    + metaLine([[t.method, str(d, 'method')], [t.reference, str(d, 'reference')],
        [t.receivedBy, str(d, 'received_by')]])
    + (str(d, 'notes') ? `<p class="note">${esc(str(d, 'notes'))}</p>` : '')
    + signatures(ctx, [t.receivedBy, t.authorizedBy]);
}

function dueStatement(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const inv = rows(d, 'rows', 'invoices', 'items');
  let billed = 0; let collected = 0; let outstanding = 0;
  const body = inv.map((r, i) => {
    const amt = num(r, 'amount') - num(r, 'discount') + num(r, 'fine');
    const paid = num(r, 'paid');
    const due = r.due !== undefined ? num(r, 'due') : Math.max(0, amt - paid);
    billed += amt; collected += paid; outstanding += due;
    return [formatNumber(i + 1, lang), esc(str(r, 'invoice_no')),
      esc(str(r, 'category', 'description')), esc(formatPeriod(str(r, 'period'), lang)),
      esc(formatPrintDate(str(r, 'due_date'), lang)),
      esc(formatMoneyPaisa(amt, lang)), esc(formatMoneyPaisa(paid, lang)),
      esc(formatMoneyPaisa(due, lang)), esc(str(r, 'status'))];
  });
  if (d.billed !== undefined) billed = num(d, 'billed');
  if (d.collected !== undefined) collected = num(d, 'collected');
  if (d.outstanding !== undefined) outstanding = num(d, 'outstanding');
  const advance = num(d, 'advance');
  return metaLine([[t.date, formatPrintDate(str(d, 'date'), lang)],
      [t.period, formatPeriod(str(d, 'period'), lang)]])
    + fieldGrid([[t.student, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
        [t.admissionId, str(d, 'admission_id')], [t.phone, str(d, 'phone', 'guardian_phone')],
        [t.course, str(d, 'course_name', 'course')], [t.batch, str(d, 'batch_name', 'batch')]])
    + table(['#', t.invoiceNo, t.category, t.period, t.dueDate, t.amount, t.paid, t.due, t.status],
        body,
        [['', '', '', '', esc(t.total), esc(formatMoneyPaisa(billed, lang)),
          esc(formatMoneyPaisa(collected, lang)), esc(formatMoneyPaisa(outstanding, lang)), '']],
        [5, 6, 7], [0])
    + metaLine([[t.billed, formatMoneyPaisa(billed, lang)],
        [t.collected, formatMoneyPaisa(collected, lang)],
        [t.outstanding, formatMoneyPaisa(outstanding, lang)],
        ...(advance ? [[t.advance, formatMoneyPaisa(advance, lang)] as [string, string]] : [])])
    + signatures(ctx, [t.authorizedBy]);
}

function attendanceSheet(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const students = rows(d, 'rows', 'students');
  const dates = Array.isArray(d.dates) ? (d.dates as unknown[]).map(String) : [];
  const head = ['#', t.roll, t.name,
    ...(dates.length ? dates.map((x) => formatPrintDate(x, lang))
      : [t.present, t.absent, t.late, t.signature])];
  const body = students.map((r, i) => {
    const marks = (r.marks && typeof r.marks === 'object')
      ? r.marks as Record<string, unknown> : {};
    const cells = dates.length
      ? dates.map((dt) => esc(String(marks[dt] ?? '')))
      : [esc(str(r, 'status') === 'Present' ? '✓' : ''),
         esc(str(r, 'status') === 'Absent' ? '✓' : ''),
         esc(str(r, 'status') === 'Late' ? '✓' : ''), ''];
    return [formatNumber(i + 1, lang), esc(str(r, 'roll')),
      esc(str(r, 'student_name', 'name')), ...cells];
  });
  return metaLine([[t.batch, str(d, 'batch_name', 'batch')],
      [t.course, str(d, 'course_name', 'course')],
      [t.subject, str(d, 'subject_name', 'subject')],
      [t.teacher, str(d, 'teacher_name', 'teacher')],
      [t.date, formatPrintDate(str(d, 'date'), lang)],
      [t.period, formatPeriod(str(d, 'period'), lang)]])
    + table(head, body, undefined, [], head.map((_, i) => i).filter((i) => i !== 2))
    + `<p class="note">${esc(t.present)} = ${lang === 'bn' ? 'উপস্থিত' : 'Present'}, `
    + `${esc(t.absent)} = ${lang === 'bn' ? 'অনুপস্থিত' : 'Absent'}, `
    + `${esc(t.late)} = ${lang === 'bn' ? 'দেরি' : 'Late'}</p>`
    + signatures(ctx, [t.teacher, t.authorizedBy]);
}

function classRoutine(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const entries = rows(d, 'rows', 'entries');
  const order = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const sorted = [...entries].sort((a, b) =>
    order.indexOf(str(a, 'day')) - order.indexOf(str(b, 'day'))
    || str(a, 'start_time').localeCompare(str(b, 'start_time')));
  const body = sorted.map((r) => [
    esc(t.days[str(r, 'day')] || str(r, 'day')),
    esc(digits(`${str(r, 'start_time')} – ${str(r, 'end_time')}`, lang)),
    esc(str(r, 'batch_name', 'batch')), esc(str(r, 'subject_name', 'subject')),
    esc(str(r, 'teacher_name', 'teacher')), esc(str(r, 'room_name', 'room')),
    esc(str(r, 'kind')), esc(str(r, 'status')),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name', 'batch')],
      [t.course, str(d, 'course_name', 'course')],
      [t.session, str(d, 'session_name', 'session')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table([t.day, t.time, t.batch, t.subject, t.teacher, t.room, t.category, t.status], body)
    + signatures(ctx, [t.authorizedBy]);
}

function examRoutine(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const exams = rows(d, 'rows', 'exams');
  const body = exams.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(formatPrintDate(str(r, 'date'), lang)),
    esc(digits(str(r, 'start_time'), lang)),
    esc(str(r, 'name', 'exam_name')), esc(str(r, 'subject_name', 'subject')),
    esc(str(r, 'batch_name', 'batch')),
    esc(formatNumber(r.duration_min, lang)),
    esc(formatNumber(r.full_marks, lang)),
    esc(str(r, 'room_name', 'room')), esc(str(r, 'invigilator')),
  ]);
  return metaLine([[t.course, str(d, 'course_name', 'course')],
      [t.batch, str(d, 'batch_name', 'batch')],
      [t.session, str(d, 'session_name', 'session')]])
    + table(['#', t.date, t.time, t.exam, t.subject, t.batch, t.duration, t.fullMarks, t.room, t.invigilator.replace(/ Signature| স্বাক্ষর/, '')],
        body, undefined, [6, 7], [0])
    + (str(d, 'instructions') ? `<p class="note"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
    + signatures(ctx, [t.authorizedBy]);
}

function questionOptions(q: PrintData): string[] {
  if (Array.isArray(q.options)) return (q.options as unknown[]).map(String);
  return str(q, 'options').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

function questionPaper(d: PrintData, ctx: Ctx, withAnswers: boolean): string {
  const t = ctx.t; const lang = ctx.lang;
  const questions = rows(d, 'questions', 'rows');
  const total = d.total_marks !== undefined ? num(d, 'total_marks')
    : questions.reduce((s, q) => s + num(q, 'marks'), 0);
  const qs = questions.map((q, i) => {
    const opts = questionOptions(q);
    const optsHtml = opts.length
      ? `<div class="opts">${opts.map((o, j) =>
          `<div>${esc(t.optionLetters[j] || String(j + 1))}. ${esc(o)}</div>`).join('')}</div>`
      : '';
    const answerHtml = withAnswers
      ? `<p class="note"><b>${esc(t.answer)}:</b> ${esc(str(q, 'answer'))}`
        + (str(q, 'explanation') ? `<br><b>${esc(t.explanation)}:</b> ${esc(str(q, 'explanation'))}` : '')
        + `</p>`
      : '';
    return `<div class="q"><span class="qm">${esc(formatNumber(q.marks, lang))}</span>`
      + `<div class="qt">${esc(formatNumber(i + 1, lang))}. ${esc(str(q, 'question'))}</div>`
      + optsHtml + answerHtml + `</div>`;
  }).join('');
  return metaLine([[t.exam, str(d, 'exam_name', 'name', 'title')],
      [t.subject, str(d, 'subject_name', 'subject')],
      [t.course, str(d, 'course_name', 'course')],
      [t.batch, str(d, 'batch_name', 'batch')],
      [t.date, formatPrintDate(str(d, 'date'), lang)],
      [t.fullMarks, formatNumber(total, lang)],
      [t.duration, d.duration_min !== undefined
        ? `${formatNumber(d.duration_min, lang)} ${t.minutes}` : '']])
    + (str(d, 'instructions')
        ? `<p class="note"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
    + (questions.length ? qs : `<p class="note">${esc(t.noRecords)}</p>`)
    + signatures(ctx, [t.authorizedBy]);
}

function answerSheet(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const count = Math.max(1, Math.min(200, num(d, 'question_count')
    || rows(d, 'questions').length || 50));
  const optCount = Math.max(2, Math.min(8, num(d, 'option_count') || 4));
  const bubbles = Array.from({ length: count }, (_, i) =>
    `<div class="b"><b>${esc(formatNumber(i + 1, lang))}.</b>`
    + Array.from({ length: optCount }, (_, j) =>
        `<span class="o">${esc(t.optionLetters[j])}</span>`).join('')
    + `</div>`).join('');
  return metaLine([[t.exam, str(d, 'exam_name', 'name')],
      [t.subject, str(d, 'subject_name', 'subject')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + fieldGrid([[t.name, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
        [t.batch, str(d, 'batch_name', 'batch')], [t.admissionId, str(d, 'admission_id')]])
    + `<div class="bubbles">${bubbles}</div>`
    + `<div class="answerlines">${'<div></div>'.repeat(6)}</div>`
    + signatures(ctx, [t.studentSign, t.invigilator]);
}

function admitCard(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  return `<div class="admit">`
    + fieldGrid([
        [t.name, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
        [t.admissionId, str(d, 'admission_id')], [t.course, str(d, 'course_name', 'course')],
        [t.batch, str(d, 'batch_name', 'batch')], [t.session, str(d, 'session_name', 'session')],
        [t.exam, str(d, 'exam_name', 'exam')], [t.subject, str(d, 'subject_name', 'subject')],
        [t.date, formatPrintDate(str(d, 'date'), lang)],
        [t.time, digits(str(d, 'start_time'), lang)],
        [t.center, str(d, 'center', 'room_name', 'room')], [t.phone, str(d, 'phone')],
      ])
    + (str(d, 'instructions')
        ? `<p class="note"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
    + signatures(ctx, [t.studentSign, t.authorizedBy])
    + `</div>`;
}

function marksheet(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const subjects = rows(d, 'rows', 'subjects');
  let full = 0; let obtained = 0;
  const body = subjects.map((r, i) => {
    const total = r.total !== undefined ? num(r, 'total')
      : num(r, 'written') + num(r, 'mcq') + num(r, 'practical') + num(r, 'viva') + num(r, 'grace');
    full += num(r, 'full_marks'); obtained += total;
    return [formatNumber(i + 1, lang), esc(str(r, 'subject_name', 'subject', 'name')),
      esc(formatNumber(r.full_marks, lang)), esc(formatNumber(r.written, lang)),
      esc(formatNumber(r.mcq, lang)), esc(formatNumber(r.practical, lang)),
      esc(formatNumber(r.viva, lang)),
      esc(r.absent ? (lang === 'bn' ? 'অনুপস্থিত' : 'Absent') : formatNumber(total, lang)),
      esc(str(r, 'grade')), esc(formatNumber(r.gpa, lang))];
  });
  if (d.full_marks !== undefined) full = num(d, 'full_marks');
  if (d.obtained !== undefined) obtained = num(d, 'obtained');
  return metaLine([[t.exam, str(d, 'exam_name', 'exam')],
      [t.session, str(d, 'session_name', 'session')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + fieldGrid([[t.name, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
        [t.course, str(d, 'course_name', 'course')], [t.batch, str(d, 'batch_name', 'batch')]])
    + table(['#', t.subject, t.fullMarks, t.written, t.mcq, t.practical, t.viva,
        t.obtained, t.grade, t.gpa], body,
        [['', esc(t.total), esc(formatNumber(full, lang)), '', '', '', '',
          esc(formatNumber(obtained, lang)), esc(str(d, 'grade')),
          esc(formatNumber(d.gpa, lang))]],
        [2, 3, 4, 5, 6, 7, 9], [0])
    + metaLine([[t.result, str(d, 'result')], [t.rank, d.rank !== undefined ? formatNumber(d.rank, lang) : ''],
        [t.remarks, str(d, 'remarks')]])
    + signatures(ctx, [t.guardianSign, t.principal]);
}

function meritList(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const list = rows(d, 'rows', 'students');
  const body = list.map((r, i) => [
    esc(formatNumber(r.rank ?? i + 1, lang)), esc(str(r, 'roll')),
    esc(str(r, 'student_name', 'name')), esc(str(r, 'batch_name', 'batch')),
    esc(formatNumber(r.obtained ?? r.total ?? r.score, lang)),
    esc(formatNumber(r.full_marks, lang)), esc(str(r, 'grade')),
    esc(formatNumber(r.gpa, lang)),
  ]);
  return metaLine([[t.exam, str(d, 'exam_name', 'exam')],
      [t.course, str(d, 'course_name', 'course')],
      [t.batch, str(d, 'batch_name', 'batch')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table([t.rank, t.roll, t.name, t.batch, t.obtained, t.fullMarks, t.grade, t.gpa],
        body, undefined, [4, 5, 7], [0, 1])
    + signatures(ctx, [t.authorizedBy]);
}

function salarySlip(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const base = num(d, 'base'); const bonus = num(d, 'bonus');
  const deduction = num(d, 'deduction'); const advance = num(d, 'advance');
  const net = d.net !== undefined ? num(d, 'net') : base + bonus - deduction - advance;
  const paid = num(d, 'paid');
  const earn: [string, number][] = [[t.base, base]];
  if (bonus) earn.push([t.bonus, bonus]);
  const ded: [string, number][] = [];
  if (deduction) ded.push([t.deduction, deduction]);
  if (advance) ded.push([t.advance, advance]);
  const half = (title: string, items: [string, number][], totalLabel: string, total: number) =>
    `<table><thead><tr><th>${esc(title)}</th><th class="num">${esc(t.amount)}</th></tr></thead>`
    + `<tbody>${items.map(([k, v]) => `<tr><td>${esc(k)}</td>`
        + `<td class="num">${esc(formatMoneyPaisa(v, lang))}</td></tr>`).join('')
      || `<tr><td colspan="2" class="ctr">—</td></tr>`}</tbody>`
    + `<tfoot><tr><td>${esc(totalLabel)}</td>`
    + `<td class="num">${esc(formatMoneyPaisa(total, lang))}</td></tr></tfoot></table>`;
  return metaLine([[t.period, formatPeriod(str(d, 'period'), lang)],
      [t.date, formatPrintDate(str(d, 'date'), lang)], [t.status, str(d, 'status')]])
    + fieldGrid([
        [t.name, str(d, 'person_name', 'name')],
        [str(d, 'person_type') === 'Teacher' ? t.teacher : t.staff, str(d, 'person_id')],
        [t.designation, str(d, 'designation', 'specialization')],
        [t.department, str(d, 'department')],
        [t.salaryModel, str(d, 'salary_model')],
        [t.classes, d.classes !== undefined ? formatNumber(d.classes, lang) : ''],
        [t.method, str(d, 'method')], [t.reference, str(d, 'reference')],
      ])
    + `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">`
    + half(t.earnings, earn, t.total, base + bonus)
    + half(t.deductions, ded, t.total, deduction + advance)
    + `</div>`
    + `<table class="totals"><tr class="grand"><td>${esc(t.netPayable)}</td>`
    + `<td class="num">${esc(formatMoneyPaisa(net, lang))}</td></tr>`
    + `<tr><td>${esc(t.paid)}</td><td class="num">${esc(formatMoneyPaisa(paid, lang))}</td></tr>`
    + `<tr><td>${esc(t.due)}</td><td class="num">${esc(formatMoneyPaisa(Math.max(0, net - paid), lang))}</td></tr></table>`
    + `<p class="words">${esc(t.inWords)}: ${esc(amountInWords(net))}</p>`
    + signatures(ctx, [t.signature, t.authorizedBy]);
}

function certificate(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const kind = str(d, 'kind') || t.certificate;
  const body = str(d, 'body')
    || `${t.thisIsToCertify} ${str(d, 'student_name', 'name')} ${t.hasCompleted} `
      + `${str(d, 'course_name', 'course')}.`;
  return `<div class="cert">`
    + `<h1 style="color:${NAVY};font-size:22pt">${esc(kind)}</h1>`
    + `<p>${esc(t.thisIsToCertify)}</p>`
    + `<div class="cname">${esc(str(d, 'student_name', 'name'))}</div>`
    + `<p>${esc(body)}</p>`
    + metaLine([[t.course, str(d, 'course_name', 'course')],
        [t.session, str(d, 'session_name', 'session')],
        [t.roll, str(d, 'roll')], [t.result, str(d, 'result', 'grade')]])
    + `<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin-top:26px">`
    + `<div style="text-align:left;font-size:10pt">`
    + `<div><b>${esc(t.certNo)}:</b> ${esc(str(d, 'cert_no'))}</div>`
    + `<div><b>${esc(t.issuedOn)}:</b> ${esc(formatPrintDate(str(d, 'issued_on', 'date'), lang))}</div></div>`
    + `<div class="seal">${esc(t.seal)}</div>`
    + `<div class="sig" style="flex:0 0 220px"><div class="line">`
    + `${esc(str(d, 'signatory') || t.principal)}</div></div></div>`
    + `</div>`;
}

// -------------------------------------------------------------------- main

export function renderPrintDocument(
  kind: PrintKind, data: PrintData = {}, options: PrintOptions = {},
): string {
  if (!PRINT_KINDS.includes(kind)) throw new Error(`Unknown print kind: ${kind}`);
  const lang: PrintLang = options.lang === 'bn' ? 'bn' : 'en';
  const ctx: Ctx = {
    lang, t: L[lang] as Labels, opt: options,
    inst: options.institute || (data.institute as InstituteInfo) || {},
  };
  const orientation = options.orientation
    || (LANDSCAPE_KINDS.includes(kind) ? 'landscape' : 'portrait');

  let body: string;
  let watermark = options.watermark || '';
  switch (kind) {
    case 'admission-form': body = admissionForm(data, ctx); break;
    case 'admission-receipt':
    case 'payment-receipt':
    case 'fee-invoice': body = moneyDoc(data, ctx, kind); break;
    case 'due-statement': body = dueStatement(data, ctx); break;
    case 'attendance-sheet': body = attendanceSheet(data, ctx); break;
    case 'class-routine': body = classRoutine(data, ctx); break;
    case 'exam-routine': body = examRoutine(data, ctx); break;
    case 'question-paper': body = questionPaper(data, ctx, false); break;
    case 'answer-sheet': body = answerSheet(data, ctx); break;
    case 'answer-key':
      if (options.authorized !== true) {
        body = `<div class="banner"><h2>${esc(ctx.t.protectedTitle)}</h2>`
          + `<p>${esc(ctx.t.protectedBody)}</p></div>`;
      } else {
        watermark = watermark || ctx.t.confidential;
        body = questionPaper(data, ctx, true);
      }
      break;
    case 'admit-card': body = admitCard(data, ctx); break;
    case 'marksheet': body = marksheet(data, ctx); break;
    case 'merit-list': body = meritList(data, ctx); break;
    case 'salary-slip': body = salarySlip(data, ctx); break;
    case 'certificate': body = certificate(data, ctx); break;
    default: throw new Error(`Unknown print kind: ${kind}`);
  }

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">`
    + `<title>${esc(ctx.t[kind])} — ${esc(ctx.inst.name || 'MERQO Coaching Management Suite')}</title>`
    + `<style>${css(orientation)}</style></head><body>`
    + (watermark ? `<div class="watermark"><span>${esc(watermark)}</span></div>` : '')
    + `<div class="wrap content">${header(ctx)}`
    + `<div class="doctitle"><h1>${esc(ctx.t[kind])}</h1></div>`
    + body + footer(ctx) + `</div></body></html>`;
}
