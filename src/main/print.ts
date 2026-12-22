// MERQO Coaching Management Suite (Merqo CM) — A4 print documents.
//
// Pure HTML-string builders: no Electron or DB dependency (the only fs use
// is reading the bundled @fontsource woff2 files to embed @font-face, like
// Merqo ES, so Bengali prints identically on PCs without Bengali fonts), so
// the service layer can call renderPrintDocument() and hand the result to a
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
//  - Classic premium design system (brand value on paper): deep indigo
//    #101736/#232a63 + amber/gold rules, Playfair Display / Source Serif 4
//    headings (Hind Siliguri for Bengali), double-rule institute header,
//    ruled serif document title, zebra tables with indigo headers, summary
//    bands on marksheet/progress, ornate framed certificate, framed admit
//    card. Every document carries the institute header (logo or MERQO
//    ribbon fallback mark, name, address, phone, email), a footer with the
//    MERQO CM identity + document reference, and signature space where the
//    document is signed. The logo mark itself stays emerald/teal/gold.
//  - NO student/teacher ID cards exist in this module, by product rule.
//  - The answer key is protected: unless options.authorized === true the
//    renderer emits a refusal page containing no answers at all. The
//    service layer must check the caller's RBAC permission before setting
//    authorized; this module fails closed on its own as a second line.

import * as fs from 'node:fs';
import * as path from 'node:path';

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
  | 'certificate'
  | 'defaulter-list'
  | 'progress-card'
  | 'batch-progress'
  | 'seat-plan'
  | 'duty-chart'
  | 'waitlist'
  | 'class-diary'
  | 'scholarship-letter'
  | 'meeting-schedule'
  | 'meeting-slip'
  | 'online-class-sheet'
  | 'item-analysis'
  | 'alumni-list'
  | 'omr-sheet'
  | 'hostel-occupancy'
  | 'transport-route';

export const PRINT_KINDS: PrintKind[] = [
  'admission-form', 'admission-receipt', 'payment-receipt', 'fee-invoice',
  'due-statement', 'attendance-sheet', 'class-routine', 'exam-routine',
  'question-paper', 'answer-sheet', 'answer-key', 'admit-card',
  'marksheet', 'merit-list', 'salary-slip', 'certificate',
  'defaulter-list', 'progress-card', 'batch-progress', 'seat-plan',
  'duty-chart', 'waitlist', 'class-diary', 'scholarship-letter',
  'meeting-schedule', 'meeting-slip', 'online-class-sheet',
  'item-analysis', 'alumni-list', 'omr-sheet', 'hostel-occupancy',
  'transport-route',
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
  if (typeof value === 'string') return digits(value, lang);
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
export function amountInWords(paisaValue: unknown, lang: PrintLang = 'en'): string {
  if (lang === 'bn') return amountInWordsBn(paisaValue);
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


const BN_ONES = ['শূন্য','এক','দুই','তিন','চার','পাঁচ','ছয়','সাত','আট','নয়','দশ',
  'এগারো','বারো','তেরো','চৌদ্দ','পনেরো','ষোলো','সতেরো','আঠারো','ঊনিশ','বিশ',
  'একুশ','বাইশ','তেইশ','চব্বিশ','পঁচিশ','ছাব্বিশ','সাতাশ','আটাশ','ঊনত্রিশ','ত্রিশ',
  'একত্রিশ','বত্রিশ','তেত্রিশ','চৌত্রিশ','পঁয়ত্রিশ','ছত্রিশ','সাঁইত্রিশ','আটত্রিশ','ঊনচল্লিশ','চল্লিশ',
  'একচল্লিশ','বিয়াল্লিশ','তেতাল্লিশ','চুয়াল্লিশ','পঁয়তাল্লিশ','ছেচল্লিশ','সাতচল্লিশ','আটচল্লিশ','ঊনপঞ্চাশ','পঞ্চাশ',
  'একান্ন','বাহান্ন','তিপ্পান্ন','চুয়ান্ন','পঞ্চান্ন','ছাপ্পান্ন','সাতান্ন','আটান্ন','ঊনষাট','ষাট',
  'একষট্টি','বাষট্টি','তেষট্টি','চৌষট্টি','পঁয়ষট্টি','ছেষট্টি','সাতষট্টি','আটষট্টি','ঊনসত্তর','সত্তর',
  'একাত্তর','বাহাত্তর','তিয়াত্তর','চুয়াত্তর','পঁচাত্তর','ছিয়াত্তর','সাতাত্তর','আটাত্তর','ঊনআশি','আশি',
  'একাশি','বিরাশি','তিরাশি','চুরাশি','পঁচাশি','ছিয়াশি','সাতাশি','আটাশি','ঊননব্বই','নব্বই',
  'একানব্বই','বিরানব্বই','তিরানব্বই','চুরানব্বই','পঁচানব্বই','ছিয়ানব্বই','সাতানব্বই','আটানব্বই','নিরানব্বই'];
function bnWordsUnder1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${BN_ONES[Math.floor(n / 100)]} শত`); n %= 100; }
  if (n > 0) parts.push(BN_ONES[n]);
  return parts.join(' ');
}
function amountInWordsBn(paisaValue: unknown): string {
  const paisa = Math.round(Math.abs(Number(paisaValue) || 0));
  let taka = Math.floor(paisa / 100);
  const poisha = paisa % 100;
  if (taka === 0 && poisha === 0) return 'শূন্য টাকা মাত্র';
  const parts: string[] = [];
  const crore = Math.floor(taka / 10000000); taka %= 10000000;
  const lakh = Math.floor(taka / 100000); taka %= 100000;
  const thousand = Math.floor(taka / 1000); taka %= 1000;
  if (crore) parts.push(`${bnWordsUnder1000(crore)} কোটি`);
  if (lakh) parts.push(`${BN_ONES[lakh]} লক্ষ`);
  if (thousand) parts.push(`${BN_ONES[thousand]} হাজার`);
  if (taka) parts.push(bnWordsUnder1000(taka));
  let text = parts.length ? `${parts.join(' ')} টাকা` : '';
  if (poisha) text += `${text ? ' ও ' : ''}${BN_ONES[poisha]} পয়সা`;
  return `${text} মাত্র`;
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

// ------------------------------------------------------- embedded fonts
// Print HTML is standalone (iframe srcDoc / print window), so renderer
// @font-face rules do not apply. Embed Hind Siliguri 400/700 (Bengali +
// Latin) and Source Serif 4 (headings) as base64 from the Vite build output
// (dist/assets, shipped via electron-builder "dist/**"), mirroring Merqo ES.
// Missing assets (tests before a renderer build) fall back to the installed
// font stack, Hind Siliguri first. Cached after first read.
const PRINT_FONT_SUBSETS: { family: string; file: RegExp; weight: number; range: string }[] = [
  { family: 'Hind Siliguri', file: /^hind-siliguri-bengali-400-normal-.*\.woff2$/, weight: 400,
    range: 'U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1' },
  { family: 'Hind Siliguri', file: /^hind-siliguri-bengali-700-normal-.*\.woff2$/, weight: 700,
    range: 'U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1' },
  { family: 'Hind Siliguri', file: /^hind-siliguri-latin-400-normal-.*\.woff2$/, weight: 400,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Hind Siliguri', file: /^hind-siliguri-latin-700-normal-.*\.woff2$/, weight: 700,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Source Serif 4', file: /^source-serif-4-latin-400-normal-.*\.woff2$/, weight: 400,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Source Serif 4', file: /^source-serif-4-latin-600-normal-.*\.woff2$/, weight: 600,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Source Serif 4', file: /^source-serif-4-latin-700-normal-.*\.woff2$/, weight: 700,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Playfair Display', file: /^playfair-display-latin-700-normal-.*\.woff2$/, weight: 700,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { family: 'Playfair Display', file: /^playfair-display-latin-800-normal-.*\.woff2$/, weight: 800,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
];
let printFontCssCache: string | null = null;
function printFontCss(): string {
  if (printFontCssCache !== null) return printFontCssCache;
  printFontCssCache = '';
  try {
    // dist-electron/main/print.js and src/main/print.ts both sit two levels
    // below the project root; cwd fallback covers other launch layouts.
    const candidates = [
      path.join(__dirname, '..', '..', 'dist', 'assets'),
      path.join(process.cwd(), 'dist', 'assets'),
    ];
    for (const dir of candidates) {
      let names: string[];
      try { names = fs.readdirSync(dir); } catch { continue; }
      const rules: string[] = [];
      for (const subset of PRINT_FONT_SUBSETS) {
        const name = names.find((n) => subset.file.test(n));
        if (!name) continue;
        const b64 = fs.readFileSync(path.join(dir, name)).toString('base64');
        rules.push(`@font-face{font-family:'${subset.family}';font-style:normal;`
          + `font-weight:${subset.weight};font-display:swap;`
          + `src:url(data:font/woff2;base64,${b64}) format('woff2');`
          + `unicode-range:${subset.range}}`);
      }
      if (rules.length) { printFontCssCache = rules.join('\n'); break; }
    }
  } catch { printFontCssCache = ''; }
  return printFontCssCache;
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
    'defaulter-list': 'Fee Defaulter List', 'progress-card': 'Progress Card',
    'batch-progress': 'Batch Progress Report', 'seat-plan': 'Exam Seat Plan',
    'duty-chart': 'Invigilation Duty Chart', waitlist: 'Batch Waitlist',
    'class-diary': 'Class Diary', 'scholarship-letter': 'Scholarship Letter',
    'meeting-schedule': 'Guardian Meeting Schedule',
    'meeting-slip': 'Guardian Meeting Slip',
    'online-class-sheet': 'Online Class Sheet',
    'item-analysis': 'Question Item Analysis',
    'alumni-list': 'Alumni List', 'omr-sheet': 'OMR Bubble Sheet',
    'hostel-occupancy': 'Hostel Occupancy',
    'transport-route': 'Transport Route List',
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
    printedOn: 'Printed on', pageFooter: 'MERQO Coaching Management Suite — A Product Of MERQO Online',
    confidential: 'CONFIDENTIAL', protectedTitle: 'Protected Document',
    protectedBody: 'The answer key is a protected document. It can only be printed by a user with the answer-key permission. No answers are included in this printout.',
    answer: 'Answer', explanation: 'Explanation', correctOption: 'Correct Option',
    thisIsToCertify: 'This is to certify that', hasCompleted: 'has successfully completed',
    issuedOn: 'Issued on', seal: 'Seal', noRecords: 'No records.',
    classes: 'Classes / Hours / Students', salaryModel: 'Salary Model',
    previousDue: 'Previous Due', balanceDue: 'Balance Due',
    guardianPhone: 'Guardian Phone', ageing: 'Ageing (days)', stage: 'Follow-up Stage',
    promiseDate: 'Promise Date', invoices: 'Invoices', asOf: 'As of',
    attendancePct: 'Attendance', overallPct: 'Overall', weakSubject: 'Weakest Subject',
    presentFull: 'Present', absentFull: 'Absent', lateFull: 'Late',
    leaveFull: 'Leave', excusedFull: 'Excused', seat: 'Seat', duty: 'Duty',
    position: 'Position', joinedOn: 'Joined On', offerExpires: 'Offer Expires',
    topic: 'Topic Taught', homework: 'Homework', homeworkDue: 'Homework Due',
    nextTopic: 'Next Topic', chapter: 'Chapter', scheme: 'Scholarship Scheme',
    awardValue: 'Award Value', validFrom: 'Valid From', validTo: 'Valid To',
    approvedBy: 'Approved By', venue: 'Venue', agenda: 'Agenda',
    slotTime: 'Slot Time', platform: 'Platform', link: 'Class Link',
    correct: 'Correct', wrong: 'Wrong', unanswered: 'Blank',
    correctPct: 'Correct %', mostChosenWrong: 'Most Chosen Wrong',
    completionYear: 'Completion Year', institutionNow: 'Institution / Company Now',
    designationNow: 'Designation / Course', consent: 'Publish Consent',
    yes: 'Yes', no: 'No', beds: 'Beds', occupied: 'Occupied', freeBeds: 'Free Beds',
    building: 'Building', bed: 'Bed', route: 'Route', vehicle: 'Vehicle',
    driver: 'Driver', pickup: 'Pickup Point', capacity: 'Capacity',
    assigned: 'Assigned', seatsFree: 'Seats Free', stops: 'Stops',
    barcodeId: 'Admission ID (barcode)', omrNote: 'Fill one circle per question fully with a dark pen. This sheet is entered by keyboard in MERQO CM; it is not machine-read.',
    scholarshipBody: 'has been awarded the scholarship below. The award is applied to the fee invoices for the validity period shown, subject to the institute rules.',
    meetingInvite: 'You are invited to meet the teachers about your child at the time below. Please bring this slip.',
    weakChapters: 'Weak chapters (below 50% accuracy)', accuracy: 'Accuracy',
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
    'defaulter-list': 'বকেয়া আদায় তালিকা', 'progress-card': 'অগ্রগতি কার্ড',
    'batch-progress': 'ব্যাচ অগ্রগতি প্রতিবেদন', 'seat-plan': 'পরীক্ষার আসন পরিকল্পনা',
    'duty-chart': 'পরিদর্শক দায়িত্ব তালিকা', waitlist: 'ব্যাচের অপেক্ষমাণ তালিকা',
    'class-diary': 'ক্লাস ডায়েরি', 'scholarship-letter': 'বৃত্তির চিঠি',
    'meeting-schedule': 'অভিভাবক সভার সময়সূচি',
    'meeting-slip': 'অভিভাবক সভার স্লিপ',
    'online-class-sheet': 'অনলাইন ক্লাসের তালিকা',
    'item-analysis': 'প্রশ্ন বিশ্লেষণ',
    'alumni-list': 'প্রাক্তন শিক্ষার্থী তালিকা', 'omr-sheet': 'ওএমআর বাবল শিট',
    'hostel-occupancy': 'হোস্টেল আসন অবস্থা',
    'transport-route': 'পরিবহন রুট তালিকা',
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
    printedOn: 'ছাপার তারিখ', pageFooter: 'MERQO Coaching Management Suite — A Product Of MERQO Online',
    confidential: 'গোপনীয়', protectedTitle: 'সংরক্ষিত ডকুমেন্ট',
    protectedBody: 'উত্তরমালা একটি সংরক্ষিত ডকুমেন্ট। শুধু উত্তরমালার অনুমতিপ্রাপ্ত ব্যবহারকারী এটি ছাপতে পারবেন। এই ছাপায় কোনো উত্তর নেই।',
    answer: 'উত্তর', explanation: 'ব্যাখ্যা', correctOption: 'সঠিক অপশন',
    thisIsToCertify: 'প্রত্যয়ন করা যাচ্ছে যে', hasCompleted: 'সফলভাবে সম্পন্ন করেছেন',
    issuedOn: 'প্রদানের তারিখ', seal: 'সিল', noRecords: 'কোনো রেকর্ড নেই।',
    classes: 'ক্লাস / ঘণ্টা / শিক্ষার্থী', salaryModel: 'বেতন মডেল',
    previousDue: 'পূর্বের বকেয়া', balanceDue: 'অবশিষ্ট বকেয়া',
    guardianPhone: 'অভিভাবকের মোবাইল', ageing: 'বকেয়ার বয়স (দিন)', stage: 'ফলো-আপ ধাপ',
    promiseDate: 'প্রতিশ্রুতির তারিখ', invoices: 'বিল সংখ্যা', asOf: 'তারিখ পর্যন্ত',
    attendancePct: 'উপস্থিতি', overallPct: 'সামগ্রিক', weakSubject: 'দুর্বলতম বিষয়',
    presentFull: 'উপস্থিত', absentFull: 'অনুপস্থিত', lateFull: 'দেরি',
    leaveFull: 'ছুটি', excusedFull: 'মাফ', seat: 'আসন', duty: 'দায়িত্ব',
    position: 'ক্রম', joinedOn: 'যোগ দেওয়ার তারিখ', offerExpires: 'অফারের শেষ তারিখ',
    topic: 'পড়ানো বিষয়', homework: 'বাড়ির কাজ', homeworkDue: 'বাড়ির কাজ জমা',
    nextTopic: 'পরের বিষয়', chapter: 'অধ্যায়', scheme: 'বৃত্তির প্রকল্প',
    awardValue: 'বৃত্তির পরিমাণ', validFrom: 'কার্যকর শুরু', validTo: 'কার্যকর শেষ',
    approvedBy: 'অনুমোদনকারী', venue: 'স্থান', agenda: 'আলোচ্যসূচি',
    slotTime: 'নির্ধারিত সময়', platform: 'প্ল্যাটফর্ম', link: 'ক্লাসের লিংক',
    correct: 'সঠিক', wrong: 'ভুল', unanswered: 'খালি',
    correctPct: 'সঠিক %', mostChosenWrong: 'সবচেয়ে বেশি বাছাই করা ভুল',
    completionYear: 'সমাপ্তির বছর', institutionNow: 'বর্তমান প্রতিষ্ঠান',
    designationNow: 'পদবি / কোর্স', consent: 'প্রকাশের সম্মতি',
    yes: 'হ্যাঁ', no: 'না', beds: 'শয্যা', occupied: 'ভর্তি', freeBeds: 'খালি শয্যা',
    building: 'ভবন', bed: 'শয্যা', route: 'রুট', vehicle: 'যানবাহন',
    driver: 'চালক', pickup: 'ওঠার স্থান', capacity: 'আসন সংখ্যা',
    assigned: 'বরাদ্দ', seatsFree: 'খালি আসন', stops: 'স্টপসমূহ',
    barcodeId: 'ভর্তি আইডি (বারকোড)', omrNote: 'প্রতিটি প্রশ্নে গাঢ় কলমে একটি বৃত্ত পুরোপুরি ভরাট করুন। এই শিট MERQO CM-এ কীবোর্ডে তোলা হয়; মেশিনে পড়া হয় না।',
    scholarshipBody: 'নিচের বৃত্তি পেয়েছেন। প্রতিষ্ঠানের নিয়ম অনুযায়ী উল্লেখিত মেয়াদে ফি বিলে এই বৃত্তি প্রয়োগ হবে।',
    meetingInvite: 'নিচের সময়ে আপনার সন্তানের বিষয়ে শিক্ষকদের সঙ্গে দেখা করার জন্য আমন্ত্রণ জানানো হচ্ছে। অনুগ্রহ করে এই স্লিপটি সঙ্গে আনুন।',
    weakChapters: 'দুর্বল অধ্যায় (৫০%-এর নিচে নির্ভুলতা)', accuracy: 'নির্ভুলতা',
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

const NAVY = '#232a63'; // indigo primary (CM print/UI accent; logo mark stays emerald/teal/gold)
const DEEP = '#101736'; // deep navy (headings, table-header gradient foot)
const AMBER = '#C9A227'; // gold accent (rules, diamonds, seal)
const GOLD_DEEP = '#8a6d1a'; // gold for small text on white
const INDIGO = '#4653c7'; // bright indigo accent
const INK = '#171d33';
const MUTED = '#5a6580';
const BORDER = '#d9dfee';
const BORDER_STRONG = '#b9c2dc';
const IVORY = '#f6f8fc'; // panel tint
const ZEBRA = '#f2f4fb';
const GOLD_SOFT = '#fbf0d3';

const LANDSCAPE_KINDS: PrintKind[] = [
  'attendance-sheet', 'class-routine', 'exam-routine', 'merit-list', 'certificate',
  'defaulter-list', 'batch-progress', 'seat-plan', 'class-diary',
  'online-class-sheet', 'item-analysis', 'alumni-list', 'hostel-occupancy',
  'transport-route',
];

// Classic premium print system: serif display headings, double navy/gold
// rules, ivory meta panels, indigo zebra tables, gold-soft totals. Latin
// display faces carry latin-only unicode-ranges, so Bengali glyphs fall
// through to Hind Siliguri automatically; letter-spacing/small-caps are
// disabled in BN mode (they would break Bengali shaping).
function css(orientation: 'portrait' | 'landscape'): string {
  const landscape = orientation === 'landscape';
  const page = landscape
    ? 'size:297mm 210mm;margin:10mm 10mm 12mm 10mm'
    : 'size:210mm 297mm;margin:14mm 12mm 16mm 12mm';
  // Screen preview (Print Studio iframe) must show the same paper geometry
  // as print: exact page width, exact margins as padding (Merqo ES rule).
  const screen = landscape
    ? 'max-width:297mm;padding:10mm 10mm 12mm'
    : 'max-width:210mm;padding:14mm 12mm 16mm';
  const display = `'Playfair Display','Source Serif 4','Hind Siliguri','Nirmala UI',Georgia,serif`;
  const serif = `'Source Serif 4','Hind Siliguri','Nirmala UI',Georgia,serif`;
  return `
${printFontCss()}
*{box-sizing:border-box}
@page{${page}}
html,body{margin:0;padding:0}
body{font-family:'Hind Siliguri','Nirmala UI','Noto Sans Bengali','Segoe UI',Arial,sans-serif;
 color:${INK};font-size:11pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body.lang-en{font-family:${serif}}
@media screen{html{background:#dfe3f0}
 body{${screen};margin:0 auto;background:#fff;box-shadow:0 2px 18px rgba(16,23,54,.28)}}
h1,h2,h3{font-family:${display};margin:0}
.wrap{width:100%;max-width:100%}
/* Institute header: framed logo, Playfair name, gold branch eyebrow,
   double rule (navy over gold) closing the masthead. */
header.inst{position:relative;display:flex;align-items:center;gap:15px;
 border-bottom:2.6px solid ${NAVY};padding-bottom:9px;margin-bottom:15px;break-inside:avoid}
header.inst::after{content:"";position:absolute;left:0;right:0;bottom:-5.5px;
 border-bottom:1px solid ${AMBER}}
header.inst .logo{flex:0 0 auto;line-height:0;border:1.5px solid ${AMBER};
 border-radius:11px;padding:2px;background:#fff}
header.inst .logo svg{display:block;border-radius:8px}
header.inst .logo img{max-width:24mm;max-height:16mm;width:auto;height:auto;object-fit:contain;display:block}
header.inst .who{flex:1 1 auto;min-width:0}
header.inst .iname{font-family:${display};font-size:20pt;font-weight:800;
 line-height:1.22;color:${DEEP};overflow-wrap:break-word}
header.inst .branch{font-size:8.5pt;font-weight:700;color:${GOLD_DEEP};
 text-transform:uppercase;letter-spacing:2.2px;margin-top:1px}
body.lang-bn header.inst .branch{text-transform:none;letter-spacing:0;font-size:9.5pt}
header.inst .imeta{font-size:9pt;color:${MUTED};overflow-wrap:anywhere;margin-top:1px}
/* Document title: centred serif capitals between hairlines + gold diamonds. */
.doctitle{display:flex;align-items:center;gap:13px;margin:0 0 12px;
 break-inside:avoid;break-after:avoid}
.doctitle::before,.doctitle::after{content:"";flex:1 1 auto;
 border-top:1px solid ${BORDER_STRONG}}
.doctitle .dia{flex:0 0 auto;width:7px;height:7px;background:${AMBER};
 transform:rotate(45deg)}
.doctitle h1{flex:0 1 auto;text-align:center;font-size:16.5pt;font-weight:800;
 line-height:1.3;color:${NAVY};text-transform:uppercase;letter-spacing:3px;
 overflow-wrap:break-word}
body.lang-bn .doctitle h1{text-transform:none;letter-spacing:0;font-size:16pt}
/* Meta strip: ivory panel, gold spine, small-cap labels. */
.meta{display:flex;flex-wrap:wrap;gap:4px 26px;margin-bottom:11px;font-size:10.5pt;
 background:${IVORY};border:1px solid ${BORDER};border-left:3px solid ${AMBER};
 padding:7px 13px;break-inside:avoid}
.meta span{min-width:0;overflow-wrap:break-word}
.meta b{color:${NAVY};font-size:8.5pt;text-transform:uppercase;letter-spacing:.9px}
body.lang-bn .meta b{text-transform:none;letter-spacing:0;font-size:9.5pt}
.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:9px 30px;margin-bottom:13px}
.grid .f{border-bottom:1px dotted #a9b4d8;padding-bottom:4px;min-height:23px;
 overflow-wrap:break-word;break-inside:avoid}
.grid .f b{color:${NAVY};font-size:9pt;text-transform:uppercase;letter-spacing:.8px}
body.lang-bn .grid .f b{text-transform:none;letter-spacing:0;font-size:10pt}
.grid .wide{grid-column:1/-1}
/* Fixed layout + explicit colgroup widths (Merqo ES rule): auto layout with
   anywhere-wrapping crushed narrow columns to one character per line. */
table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0 11px;
 font-size:10pt;line-height:1.35;border:1.6px solid ${NAVY}}
table.dense{font-size:9pt}
table.dense th,table.dense td{padding:2.5px 5px}
table.xdense{font-size:8.5pt}
table.xdense th,table.xdense td{padding:2px 4px}
th,td{border:1px solid ${BORDER};padding:5.5px 7px;vertical-align:top;overflow-wrap:anywhere}
th{background:linear-gradient(180deg,#2b3480,${DEEP});color:#fff;text-align:left;
 font-weight:700;border-color:#2b3480;border-bottom:2.4px solid ${AMBER};
 font-size:9.5pt;letter-spacing:.2px}
body.lang-bn th{letter-spacing:0}
tbody tr:nth-child(even){background:${ZEBRA}}
td.num,th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
td.ctr,th.ctr{text-align:center}
tr{break-inside:avoid}
thead{display:table-header-group}
tfoot{display:table-row-group}
tfoot td{font-weight:700;background:${GOLD_SOFT};color:${DEEP};
 border-top:2px solid ${AMBER}}
.totals{margin-left:auto;width:48%;min-width:245px;break-inside:avoid;
 border:1px solid ${BORDER_STRONG}}
.totals tbody tr{background:${IVORY}}
.totals td{border:none;border-bottom:1px solid #e3e8f5;padding:6px 11px}
.totals tr.grand td{background:${NAVY};color:#fff;font-family:${serif};
 font-size:12pt;font-weight:700;border-bottom:2.4px solid ${AMBER}}
.totals tr.grand td.num{color:#f6d365}
.words{font-family:${serif};font-style:italic;font-size:10.5pt;margin:9px 0;
 background:#fdf9ec;border-left:3px solid ${AMBER};padding:7px 12px;break-inside:avoid}
.note{font-size:9.5pt;color:#3d4763;overflow-wrap:break-word}
.instruct{font-size:10pt;color:${INK};background:${IVORY};
 border:1px solid ${BORDER};border-left:3px solid ${NAVY};
 padding:8px 13px;margin:9px 0;overflow-wrap:break-word;break-inside:avoid}
.instruct b{color:${NAVY}}
/* Summary band (marksheet / progress): navy stat cards, gold values. */
.summary{display:flex;gap:11px;margin:11px 0;break-inside:avoid}
.summary .stat{flex:1 1 0;min-width:0;text-align:center;color:#fff;
 background:linear-gradient(180deg,#2b3480,${DEEP});
 border-bottom:3px solid ${AMBER};padding:9px 8px 8px}
.summary .stat .k{font-size:7.5pt;text-transform:uppercase;letter-spacing:1.1px;color:#c7cdf0}
body.lang-bn .summary .stat .k{text-transform:none;letter-spacing:0;font-size:9pt}
.summary .stat .v{font-family:${display};font-size:14.5pt;font-weight:800;white-space:nowrap;
 line-height:1.25;color:#f6d365;overflow-wrap:break-word}
/* 20mm clear signing space above the line (owner rule, Merqo ES). */
.sigs{display:flex;justify-content:space-between;gap:24px;margin-top:5mm;break-inside:avoid;break-before:avoid}
.sig{flex:1 1 0;min-width:0;max-width:70mm;padding-top:20mm;text-align:center;font-size:10pt}
.sig:only-child{margin-left:auto}
.sig .line{border-top:1.4px solid ${NAVY};margin:0 8px;padding-top:5px;
 color:${NAVY};overflow-wrap:break-word}
/* Footer: double rule (gold over navy), MERQO CM brand, doc reference. */
footer.doc{position:relative;margin-top:15px;border-top:2.2px solid ${NAVY};
 padding-top:7px;break-inside:avoid;break-before:avoid;
 display:flex;flex-wrap:wrap;justify-content:space-between;gap:3px 18px;
 font-size:7.8pt;color:${MUTED}}
footer.doc span{white-space:nowrap}
footer.doc::before{content:"";position:absolute;left:0;right:0;top:-5.5px;
 border-top:1px solid ${AMBER}}
footer.doc .fbrand b{color:${NAVY};letter-spacing:1.2px}
footer.doc .fref{color:${GOLD_DEEP};font-weight:700}
/* Exam-formal question paper. */
.q{margin:0;padding:8px 0 7px;border-bottom:1px solid #e3e8f5;break-inside:avoid}
.q .qt{font-weight:600;overflow-wrap:break-word}
.q .opts{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 26px;margin:6px 0 0 24px}
.q .opts div{overflow-wrap:break-word}
.q .opts .ol{font-weight:700;color:${GOLD_DEEP}}
.q .qm{float:right;font-weight:700;color:${NAVY};background:${GOLD_SOFT};
 border:1px solid ${AMBER};border-radius:999px;padding:0 9px;font-size:9.5pt;
 line-height:1.55;margin-left:12px}
.answerbox{background:#fdf9ec;border:1px solid #ecd28a;border-left:3px solid ${AMBER};
 padding:7px 12px;margin:7px 0 2px 24px;font-size:10pt;overflow-wrap:break-word}
.answerbox b{color:${NAVY}}
.bubbles{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px 14px;margin:11px 0}
.bubbles .b{border:1px solid ${BORDER_STRONG};background:${IVORY};border-radius:4px;
 padding:4px 7px;font-size:10pt;break-inside:avoid}
.bubbles .o{display:inline-block;width:15px;height:15px;border:1.4px solid ${NAVY};
 background:#fff;border-radius:50%;text-align:center;line-height:14px;font-size:8pt;margin-left:4px}
.watermark{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
 pointer-events:none;z-index:0}
.watermark span{transform:rotate(-32deg);font-family:${display};font-size:64pt;
 font-weight:800;color:rgba(16,23,54,.09);letter-spacing:6px;white-space:nowrap}
.content{position:relative;z-index:1}
.banner{border:3px double #b3261e;color:#b3261e;padding:16px 20px;
 text-align:center;margin:28px 0;break-inside:avoid;background:#fdf3f2}
.banner h2{color:#b3261e;margin-bottom:8px}
/* Certificate: the most ornate document — triple frame, corner diamonds,
   gold flourish, double-ring seal. */
.cert{position:relative;border:3px solid ${NAVY};outline:1.5px solid ${AMBER};
 outline-offset:5px;box-shadow:inset 0 0 0 7px #fff,inset 0 0 0 8.5px ${BORDER};
 background:linear-gradient(180deg,#fdfcf7,#fff 34%,#f8f9fd);
 padding:30px 50px 24px;text-align:center;margin:7px;break-inside:avoid}
.cert .corner{position:absolute;width:11px;height:11px;background:${AMBER};
 border:1.5px solid ${NAVY};transform:rotate(45deg)}
.cert .corner.tl{top:11px;left:11px}.cert .corner.tr{top:11px;right:11px}
.cert .corner.bl{bottom:11px;left:11px}.cert .corner.br{bottom:11px;right:11px}
.cert .ornament{color:${AMBER};letter-spacing:9px;font-size:10pt;margin-bottom:7px}
.cert h1{color:${DEEP};font-size:24pt;font-weight:800;line-height:1.25;
 text-transform:uppercase;letter-spacing:2.5px;overflow-wrap:break-word}
body.lang-bn .cert h1{text-transform:none;letter-spacing:0}
.cert .flourish{display:flex;align-items:center;gap:11px;margin:11px auto 4px;max-width:62%}
.cert .flourish::before,.cert .flourish::after{content:"";flex:1 1 auto;
 border-top:1px solid ${AMBER}}
.cert .flourish .dia{width:7px;height:7px;background:${NAVY};transform:rotate(45deg)}
.cert p{font-family:${serif};font-size:12pt;margin:8px 0;overflow-wrap:break-word}
.cert .cname{display:inline-block;min-width:56%;font-family:${display};
 font-size:29pt;font-weight:800;line-height:1.3;color:${NAVY};
 border-bottom:1.5px solid ${AMBER};padding:2px 26px 7px;margin:7px 0 5px;
 overflow-wrap:break-word}
.cert .meta{justify-content:center;background:transparent;border:none;margin-top:9px}
.cert-foot{display:flex;justify-content:space-between;align-items:flex-end;
 gap:24px;margin-top:14px}
.cert-foot .cert-meta{text-align:left;font-size:10pt;min-width:0}
.cert-foot .cert-meta b{color:${NAVY}}
.cert-foot .sig{flex:0 0 55mm}
.seal{width:94px;height:94px;flex:0 0 auto;border:2px solid ${GOLD_DEEP};
 outline:1px solid ${NAVY};outline-offset:3px;border-radius:50%;margin:0 auto;
 background:radial-gradient(circle,#fdf9ec,${GOLD_SOFT});
 display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
 color:${NAVY};font-family:${display};font-size:10pt;font-weight:800;
 text-transform:uppercase;letter-spacing:2px}
body.lang-bn .seal{text-transform:none;letter-spacing:0;font-family:'Hind Siliguri',sans-serif}
.seal .dia{width:8px;height:8px;background:${AMBER};transform:rotate(45deg)}
/* Admit card: framed card, plain-text ID large above its label. */
.admit{border:2.6px solid ${NAVY};outline:1px solid ${AMBER};outline-offset:4px;
 border-radius:6px;padding:20px 24px 14px;margin:6px;break-inside:avoid;
 background:linear-gradient(180deg,${IVORY},#fff 42%)}
.answerlines div{border-bottom:1px solid ${BORDER_STRONG};height:27px}
.barcode{text-align:center;margin:11px auto 2px;break-inside:avoid}
.barcode svg{width:68mm;max-width:100%;height:15mm;display:block;margin:0 auto}
.barcode .bc-id{font-family:${serif};font-size:13.5pt;font-weight:700;
 letter-spacing:3px;color:${DEEP};margin-top:3px}
.barcode .bc-lbl{font-size:8.5pt;text-transform:uppercase;letter-spacing:1.6px;color:${MUTED}}
body.lang-bn .barcode .bc-lbl{text-transform:none;letter-spacing:0;font-size:9.5pt}
.letter{font-family:${serif};font-size:11.5pt;line-height:1.7}
.letter p{margin:9px 0;overflow-wrap:break-word}
${landscape ? `header.inst{padding-bottom:7px;margin-bottom:13px}
header.inst .logo svg{width:44px;height:44px}
header.inst .iname{font-size:17pt}
.doctitle{margin:0 0 10px}.doctitle h1{font-size:14.5pt}
body.lang-bn .doctitle h1{font-size:14pt}` : ''}
@media print{body{font-size:11pt}}`;
}

interface Ctx { lang: PrintLang; t: Labels; opt: PrintOptions; inst: InstituteInfo;
  kind: PrintKind; ref: string }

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
  const ref = ctx.ref || ctx.t[ctx.kind];
  return `<footer class="doc"><span class="fbrand"><b>MERQO CM</b> · `
    + `${escapeHtml(ctx.t.pageFooter)}`
    + (ctx.opt.footerNote ? ` — ${escapeHtml(ctx.opt.footerNote)}` : '')
    + `</span><span class="fref">${escapeHtml(ref)}</span>`
    + `<span>${escapeHtml(ctx.t.printedOn)}: ${escapeHtml(datePart)}</span></footer>`;
}

/** Navy summary stat band (marksheet / progress brand showcase). */
function statBand(pairs: [string, string][]): string {
  const shown = pairs.filter(([, v]) => v !== '' && v !== '—');
  if (!shown.length) return '';
  return `<div class="summary">${shown.map(([k, v]) =>
    `<div class="stat"><div class="k">${escapeHtml(k)}</div>`
    + `<div class="v">${escapeHtml(v)}</div></div>`).join('')}</div>`;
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
  numCols: number[] = [], ctrCols: number[] = [], colWidths?: number[]): string {
  const cls = (i: number) => numCols.includes(i) ? ' class="num"'
    : ctrCols.includes(i) ? ' class="ctr"' : '';
  const colgroup = colWidths?.length === head.length
    ? `<colgroup>${colWidths.map((w) => `<col style="width:${w}%"/>`).join('')}</colgroup>`
    : '';
  const dense = head.length >= 9 ? ' class="xdense"'
    : head.length >= 8 ? ' class="dense"' : '';
  const thead = `<thead><tr>${head.map((h, i) => `<th${cls(i)}>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
  const tbody = body.length
    ? body.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${head.length}" class="ctr">—</td></tr>`;
  const tfoot = foot?.length
    ? `<tfoot>${foot.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join('')}</tr>`).join('')}</tfoot>`
    : '';
  return `<table${dense}>${colgroup}${thead}<tbody>${tbody}</tbody>${tfoot}</table>`;
}
const esc = escapeHtml;

/** Payment method as entered -> display label. BN mode translates the
 *  generic methods; MFS brands (bKash/Nagad/Rocket/Upay) stay Latin. */
const METHOD_BN: Record<string, string> = {
  cash: 'নগদ', bank: 'ব্যাংক', card: 'কার্ড', bkash: 'bKash', nagad: 'Nagad',
  rocket: 'Rocket', upay: 'Upay', 'other mfs': 'অন্যান্য MFS', other_mfs: 'অন্যান্য MFS',
};
const methodLabel = (value: string, lang: PrintLang): string =>
  lang === 'bn' ? (METHOD_BN[value.trim().toLowerCase()] ?? value) : value;

/** Canonical enum values (status/stage/role/…) printed in Bengali in BN
 *  mode; unknown values are user data and pass through untouched. */
const ENUM_BN: Record<string, string> = {
  paid: 'পরিশোধিত', unpaid: 'অপরিশোধিত', partial: 'আংশিক', overdue: 'মেয়াদোত্তীর্ণ',
  due: 'বকেয়া', completed: 'সম্পন্ন', pending: 'অপেক্ষমাণ', active: 'সক্রিয়',
  inactive: 'নিষ্ক্রিয়', cancelled: 'বাতিল', refunded: 'ফেরত দেওয়া',
  reminder: 'রিমাইন্ডার', 'follow-up': 'ফলো-আপ', 'guardian call': 'অভিভাবককে কল',
  'owner review': 'মালিকের পর্যালোচনা', promised: 'প্রতিশ্রুত', escalated: 'ঊর্ধ্বতন পর্যালোচনা',
  assigned: 'বরাদ্দকৃত', waiting: 'অপেক্ষমাণ', offered: 'অফার দেওয়া', accepted: 'গৃহীত',
  declined: 'প্রত্যাখ্যাত', expired: 'মেয়াদ শেষ', scheduled: 'নির্ধারিত',
  ongoing: 'চলমান', present: 'উপস্থিত', absent: 'অনুপস্থিত', late: 'দেরি',
  leave: 'ছুটি', excused: 'মাফ', passed: 'উত্তীর্ণ', failed: 'অকৃতকার্য',
  male: 'ছেলে', female: 'মেয়ে', other: 'অন্যান্য', science: 'বিজ্ঞান',
  humanities: 'মানবিক', business: 'ব্যবসায় শিক্ষা', regular: 'নিয়মিত',
  'chief invigilator': 'প্রধান পরিদর্শক', invigilator: 'পরিদর্শক', reliever: 'বদলি পরিদর্শক',
  merit: 'মেধা', need: 'অর্থনৈতিক', available: 'খালি আছে', full: 'পূর্ণ',
  invited: 'আমন্ত্রিত', confirmed: 'নিশ্চিত', attended: 'উপস্থিত হয়েছেন',
  'monthly fixed': 'মাসিক নির্দিষ্ট', 'per class': 'প্রতি ক্লাস', 'per hour': 'প্রতি ঘণ্টা',
  'per student': 'প্রতি শিক্ষার্থী', commission: 'কমিশন',
};
const enumLabel = (value: string, lang: PrintLang): string =>
  lang === 'bn' ? (ENUM_BN[value.trim().toLowerCase()] ?? value) : value;

// --------------------------------------------------------------- documents

function admissionForm(d: PrintData, ctx: Ctx): string {
  const t = ctx.t;
  return metaLine([[t.admissionId, str(d, 'admission_id')], [t.date, formatPrintDate(str(d, 'admission_date', 'enrolled_on'), ctx.lang)]])
    + fieldGrid([
      [t.name, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
      [t.dob, formatPrintDate(str(d, 'dob'), ctx.lang)], [t.gender, enumLabel(str(d, 'gender'), ctx.lang)],
      [t.phone, str(d, 'phone')], [t.email, str(d, 'email')],
      [t.guardian, str(d, 'guardian_name')], [t.phone, str(d, 'guardian_phone')],
      [t.institution, str(d, 'institution')], [t.classLevel, str(d, 'class_level')],
      [t.group, enumLabel(str(d, 'group_name'), ctx.lang)], [t.course, str(d, 'course_name', 'course')],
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
      [t.status, enumLabel(str(d, 'status'), lang)],
    ])
    + fieldGrid([
      [t.student, str(d, 'student_name', 'name')], [t.roll, str(d, 'roll')],
      [t.admissionId, str(d, 'admission_id')], [t.phone, str(d, 'phone', 'guardian_phone')],
      [t.course, str(d, 'course_name', 'course')], [t.batch, str(d, 'batch_name', 'batch')],
    ])
    + table(['#', t.description, t.period, t.amount], itemRows, undefined, [3], [0], [6, 52, 20, 22])
    + `<table class="totals">${totalRows.map(([k, v, grand]) =>
        `<tr${grand ? ' class="grand"' : ''}><td>${esc(k)}</td>`
        + `<td class="num">${esc(formatMoneyPaisa(v, lang))}</td></tr>`).join('')}</table>`
    + (kind !== 'fee-invoice' && paid > 0
        ? `<p class="words">${esc(t.inWords)}: ${esc(amountInWords(paid, lang))}</p>` : '')
    + metaLine([[t.method, methodLabel(str(d, 'method'), lang)], [t.reference, str(d, 'reference')],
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
      esc(formatMoneyPaisa(due, lang)), esc(enumLabel(str(r, 'status'), lang))];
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
        [5, 6, 7], [0], [4, 14, 14, 9, 11, 13, 13, 13, 9])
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
  // Monthly grid: day-of-month headers only (the period is in the meta
  // line); full dates crushed every column to one character per line.
  const head = ['#', t.roll, t.name,
    ...(dates.length
      ? dates.map((x) => digits(String(Number(x.slice(8, 10)) || x), lang))
      : [t.present, t.absent, t.late, t.signature])];
  const body = students.map((r, i) => {
    const marks = (r.marks && typeof r.marks === 'object')
      ? r.marks as Record<string, unknown> : {};
    const cells = dates.length
      ? dates.map((dt) => esc(lang === 'bn'
          ? ({ P: t.present, A: t.absent, L: t.late } as Record<string, string>)[String(marks[dt] ?? '')] ?? String(marks[dt] ?? '')
          : String(marks[dt] ?? '')))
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
    + table(head, body, undefined, [],
        head.map((_, i) => i).filter((i) => i !== 2),
        dates.length
          ? [3, 6, 19, ...dates.map(() => 72 / dates.length)]
          : [5, 10, 45, 10, 10, 10, 10])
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
    esc(enumLabel(str(r, 'kind'), lang)), esc(enumLabel(str(r, 'status'), lang)),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name', 'batch')],
      [t.course, str(d, 'course_name', 'course')],
      [t.session, str(d, 'session_name', 'session')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table([t.day, t.time, t.batch, t.subject, t.teacher, t.room, t.category, t.status], body,
        undefined, [], [], [12, 15, 15, 15, 18, 9, 8, 8])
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
        body, undefined, [6, 7], [0], [4, 10, 7, 17, 14, 12, 8, 8, 6, 14])
    + (str(d, 'instructions') ? `<p class="instruct"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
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
          `<div><span class="ol">${esc(t.optionLetters[j] || String(j + 1))}.</span> ${esc(o)}</div>`).join('')}</div>`
      : '';
    const answerHtml = withAnswers
      ? `<div class="answerbox"><b>${esc(t.answer)}:</b> ${esc(str(q, 'answer'))}`
        + (str(q, 'explanation') ? `<br><b>${esc(t.explanation)}:</b> ${esc(str(q, 'explanation'))}` : '')
        + `</div>`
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
        ? `<p class="instruct"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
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
        ? `<p class="instruct"><b>${esc(t.instructions)}:</b> ${esc(str(d, 'instructions'))}</p>` : '')
    + barcodeBlock(d, ctx)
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
        [2, 3, 4, 5, 6, 7, 9], [0], [4, 24, 10, 10, 8, 11, 8, 11, 7, 7])
    + statBand([[t.obtained, `${formatNumber(obtained, lang)} / ${formatNumber(full, lang)}`],
        [t.grade, str(d, 'grade')], [t.gpa, formatNumber(d.gpa, lang)],
        [t.rank, d.rank !== undefined ? formatNumber(d.rank, lang) : ''],
        [t.result, enumLabel(str(d, 'result'), lang)]])
    + (str(d, 'remarks')
        ? `<p class="note"><b>${esc(t.remarks)}:</b> ${esc(str(d, 'remarks'))}</p>` : '')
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
        body, undefined, [4, 5, 7], [0, 1], [8, 10, 28, 16, 12, 12, 7, 7])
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
    `<table><colgroup><col style="width:62%"/><col style="width:38%"/></colgroup>`
    + `<thead><tr><th>${esc(title)}</th><th class="num">${esc(t.amount)}</th></tr></thead>`
    + `<tbody>${items.map(([k, v]) => `<tr><td>${esc(k)}</td>`
        + `<td class="num">${esc(formatMoneyPaisa(v, lang))}</td></tr>`).join('')
      || `<tr><td colspan="2" class="ctr">—</td></tr>`}</tbody>`
    + `<tfoot><tr><td>${esc(totalLabel)}</td>`
    + `<td class="num">${esc(formatMoneyPaisa(total, lang))}</td></tr></tfoot></table>`;
  return metaLine([[t.period, formatPeriod(str(d, 'period'), lang)],
      [t.date, formatPrintDate(str(d, 'date'), lang)], [t.status, enumLabel(str(d, 'status'), lang)]])
    + fieldGrid([
        [t.name, str(d, 'person_name', 'name')],
        [str(d, 'person_type') === 'Teacher' ? t.teacher : t.staff, str(d, 'person_id')],
        [t.designation, str(d, 'designation', 'specialization')],
        [t.department, str(d, 'department')],
        [t.salaryModel, enumLabel(str(d, 'salary_model'), lang)],
        [t.classes, d.classes !== undefined ? formatNumber(d.classes, lang) : ''],
        [t.method, methodLabel(str(d, 'method'), lang)], [t.reference, str(d, 'reference')],
      ])
    + `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px">`
    + half(t.earnings, earn, t.total, base + bonus)
    + half(t.deductions, ded, t.total, deduction + advance)
    + `</div>`
    + `<table class="totals"><tr class="grand"><td>${esc(t.netPayable)}</td>`
    + `<td class="num">${esc(formatMoneyPaisa(net, lang))}</td></tr>`
    + `<tr><td>${esc(t.paid)}</td><td class="num">${esc(formatMoneyPaisa(paid, lang))}</td></tr>`
    + `<tr><td>${esc(t.due)}</td><td class="num">${esc(formatMoneyPaisa(Math.max(0, net - paid), lang))}</td></tr></table>`
    + `<p class="words">${esc(t.inWords)}: ${esc(amountInWords(net, lang))}</p>`
    + signatures(ctx, [t.signature, t.authorizedBy]);
}

function certificate(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const kind = str(d, 'kind') || t.certificate;
  const body = str(d, 'body')
    || `${t.hasCompleted} ${str(d, 'course_name', 'course')}.`;
  return `<div class="cert">`
    + `<span class="corner tl"></span><span class="corner tr"></span>`
    + `<span class="corner bl"></span><span class="corner br"></span>`
    + `<div class="ornament">◆ ◆ ◆</div>`
    + `<h1>${esc(kind)}</h1>`
    + `<div class="flourish"><span class="dia"></span></div>`
    + `<p>${esc(t.thisIsToCertify)}</p>`
    + `<div class="cname">${esc(str(d, 'student_name', 'name'))}</div>`
    + `<p>${esc(body)}</p>`
    + metaLine([[t.course, str(d, 'course_name', 'course')],
        [t.session, str(d, 'session_name', 'session')],
        [t.roll, str(d, 'roll')], [t.result, str(d, 'result', 'grade')]])
    + `<div class="cert-foot">`
    + `<div class="cert-meta">`
    + `<div><b>${esc(t.certNo)}:</b> ${esc(str(d, 'cert_no'))}</div>`
    + `<div><b>${esc(t.issuedOn)}:</b> ${esc(formatPrintDate(str(d, 'issued_on', 'date'), lang))}</div></div>`
    + `<div class="seal"><span class="dia"></span><span>${esc(t.seal)}</span></div>`
    + `<div class="sig"><div class="line">`
    + `${esc(str(d, 'signatory') || t.principal)}</div></div></div>`
    + `</div>`;
}


// ------------------------------------------------- competitor-gap documents
// Data shapes mirror the academic/finance delegates (progressReport,
// batchProgress, defaulterList, dutyChart, classDiaryWeek,
// onlineClassSheet, itemAnalysis, alumniList, hostelOccupancy,
// transportCapacity, omrSheetData) with flat aliases accepted so the
// service layer and Print Studio can pass rows through unchanged.

const obj = (d: PrintData, key: string): PrintData =>
  (d[key] && typeof d[key] === 'object' && !Array.isArray(d[key]))
    ? d[key] as PrintData : {};
const pctText = (v: unknown, lang: PrintLang): string =>
  v === null || v === undefined || v === '' ? '—' : `${formatNumber(v, lang)}%`;
const yesNo = (v: unknown, ctx: Ctx): string =>
  (v === true || v === 1 || v === '1') ? ctx.t.yes : ctx.t.no;

/** Code 39 barcode (mod-43 checksum, same encoding as academic.ts
 *  code39Encode / scanAdmitEntry) as inline SVG bars. The plain-text ID
 *  is always printed under the bars, so entry still works by keyboard
 *  when no scanner is available. Characters outside the Code 39 set are
 *  shown as '-' in the bars; the printed text stays exactly as entered. */
const CODE39_PATTERNS: Record<string, string> = {
  '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000',
  '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
  '8': '100100100', '9': '001100100', A: '100001001', B: '001001001',
  C: '101001000', D: '000011001', E: '100011000', F: '001011000',
  G: '000001101', H: '100001100', I: '001001100', J: '000011100',
  K: '100000011', L: '001000011', M: '101000010', N: '000010011',
  O: '100010010', P: '001010010', Q: '000001011', R: '100001010',
  S: '001001010', T: '000011010', U: '110000001', V: '011000001',
  W: '111000000', X: '010010001', Y: '110010000', Z: '011010000',
  '-': '010000101', '.': '110000100', ' ': '011000100', $: '010101000',
  '/': '010100010', '+': '010001010', '%': '000101010', '*': '010010100',
};
const CODE39_VALUES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
export function code39Modules(payloadRaw: unknown): { payload: string; modules: string } {
  const payload = String(payloadRaw ?? '').trim().toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '-');
  if (!payload) return { payload: '', modules: '' };
  const checksum = CODE39_VALUES[[...payload]
    .reduce((s, ch) => s + CODE39_VALUES.indexOf(ch), 0) % 43];
  const modules = ['*', ...payload, checksum, '*'].map((ch) =>
    [...CODE39_PATTERNS[ch]].map((wide, i) =>
      (i % 2 === 0 ? '1' : '0').repeat(wide === '1' ? 3 : 1)).join(''),
  ).join('0');
  return { payload, modules };
}
export function barcodeSvg(payloadRaw: unknown): string {
  const { payload, modules } = code39Modules(payloadRaw);
  if (!modules) return '';
  const quiet = 10;
  const rects: string[] = [];
  let x = quiet;
  for (const bit of modules) {
    if (bit === '1') rects.push(`<rect x="${x}" y="0" width="1" height="40" fill="#101736"/>`);
    x += 1;
  }
  return `<svg viewBox="0 0 ${modules.length + quiet * 2} 40" preserveAspectRatio="none"`
    + ` role="img" aria-label="Code 39 barcode ${esc(payload)}">${rects.join('')}</svg>`;
}
function barcodeBlock(d: PrintData, ctx: Ctx): string {
  const id = str(d, 'barcode_code', 'admission_id', 'roll');
  if (!id) return '';
  return `<div class="barcode">${barcodeSvg(id)}`
    + `<div class="bc-id">${esc(id)}</div>`
    + `<div class="bc-lbl">${esc(ctx.t.barcodeId)}</div></div>`;
}

function defaulterListDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const list = rows(d, 'rows', 'students', 'defaulters');
  let totalDue = 0;
  const body = list.map((r, i) => {
    totalDue += num(r, 'due');
    const ageing = obj(r, 'aging');
    const ageingText = ['Current', '1-30', '31-60', '61-90', '90+']
      .filter((k) => num(ageing, k) > 0)
      .map((k) => `${digits(k, lang)}: ${formatMoneyPaisa(ageing[k], lang)}`)
      .join(' · ');
    return [formatNumber(i + 1, lang), esc(str(r, 'roll', 'student_roll')),
      esc(str(r, 'student_name', 'name')), esc(str(r, 'batch_name', 'batch')),
      esc(str(r, 'guardian_phone', 'student_phone', 'phone')),
      esc(formatNumber(r.invoices, lang)),
      esc(formatPrintDate(str(r, 'oldest_due_date', 'due_date'), lang)),
      esc(ageingText), esc(enumLabel(str(r, 'stage'), lang)),
      esc(formatPrintDate(str(r, 'promise_date'), lang)),
      esc(formatMoneyPaisa(r.due, lang))];
  });
  if (d.total_due !== undefined) totalDue = num(d, 'total_due');
  return metaLine([[t.asOf, formatPrintDate(str(d, 'asOf', 'as_of', 'date'), lang)],
      [t.batch, str(d, 'batch_name', 'batch')],
      [t.total, formatMoneyPaisa(totalDue, lang)]])
    + table(['#', t.roll, t.name, t.batch, t.guardianPhone, t.invoices,
        t.dueDate, t.ageing, t.stage, t.promiseDate, t.due], body,
        [['', '', '', '', '', '', '', '', '', esc(t.total),
          esc(formatMoneyPaisa(totalDue, lang))]],
        [10], [0, 5], [3, 6, 14, 10, 11, 6, 9, 14, 9, 9, 9])
    + signatures(ctx, [t.authorizedBy]);
}

function progressCard(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const student = obj(d, 'student');
  const batches = rows(d, 'batches');
  const att = obj(d, 'attendance');
  const exams = rows(d, 'exams');
  const subjects = rows(d, 'subjects');
  const fees = obj(d, 'fees');
  const remark = obj(d, 'remark');
  const attRows = att && Object.keys(att).length
    ? [[esc(t.presentFull), esc(formatNumber(att.Present, lang))],
       [esc(t.absentFull), esc(formatNumber(att.Absent, lang))],
       [esc(t.lateFull), esc(formatNumber(att.Late, lang))],
       [esc(t.leaveFull), esc(formatNumber(att.Leave, lang))],
       [esc(t.excusedFull), esc(formatNumber(att.Excused, lang))],
       [esc(t.total), esc(formatNumber(att.total, lang))],
       [esc(t.attendancePct), esc(pctText(att.presentPct, lang))]]
    : [];
  return metaLine([[t.date, formatPrintDate(str(d, 'to', 'date'), lang)],
      [t.period, [formatPrintDate(str(d, 'from'), lang),
        formatPrintDate(str(d, 'to'), lang)].filter(Boolean).join(' – ')]])
    + fieldGrid([
        [t.name, str(d, 'student_name') || str(student, 'name')],
        [t.roll, str(d, 'roll') || str(student, 'roll')
          || (batches[0] ? str(batches[0], 'roll') : '')],
        [t.admissionId, str(d, 'admission_id')
          || (batches[0] ? str(batches[0], 'admissionId', 'admission_id') : '')],
        [t.batch, batches.map((b) => str(b, 'batchName', 'batch_name')).filter(Boolean).join(', ')
          || str(d, 'batch_name', 'batch')],
        [t.course, str(d, 'course_name', 'course')],
        [t.phone, str(d, 'phone') || str(student, 'phone')],
      ])
    + statBand([[t.overallPct, pctText(d.overallPct ?? d.overall_pct, lang)],
        [t.attendancePct, pctText(att.presentPct, lang)],
        ...(Object.keys(fees).length
          ? [[t.billed, formatMoneyPaisa(fees.billed, lang)],
             [t.collected, formatMoneyPaisa(fees.paid, lang)],
             [t.outstanding, formatMoneyPaisa(fees.due, lang)]] as [string, string][]
          : [])])
    + (attRows.length
        ? table([t.attendancePct, t.total], attRows, undefined, [1], [],
            [60, 40])
        : '')
    + (exams.length
        ? table([t.exam, t.date, t.obtained, t.fullMarks, t.correctPct, t.grade, t.rank],
            exams.map((r) => [esc(str(r, 'examName', 'exam_name', 'name')),
              esc(formatPrintDate(str(r, 'date'), lang)),
              esc(r.absent ? t.absentFull : formatNumber(r.obtained, lang)),
              esc(formatNumber(r.fullMarks ?? r.full_marks, lang)),
              esc(pctText(r.pct, lang)), esc(str(r, 'grade')),
              esc(r.merit !== undefined && r.merit !== null
                ? formatNumber(r.merit, lang) : '—')]),
            undefined, [2, 3, 4], [6], [27, 16, 14, 14, 12, 8.5, 8.5])
        : '')
    + (subjects.length
        ? table([t.subject, t.exam, t.overallPct],
            subjects.map((r) => [esc(str(r, 'subjectName', 'subject_name', 'name')),
              esc(formatNumber(r.exams, lang)), esc(pctText(r.avgPct, lang))]),
            undefined, [1, 2], [], [56, 20, 24])
        : '')
    + (str(remark, 'remark') || str(d, 'remark_text')
        ? `<p class="note"><b>${esc(t.remarks)}:</b> `
          + `${esc(str(remark, 'remark') || str(d, 'remark_text'))}</p>` : '')
    + signatures(ctx, [t.guardianSign, t.principal]);
}

function batchProgressDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const batch = obj(d, 'batch');
  const summary = obj(d, 'summary');
  const list = rows(d, 'rows', 'students');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang), esc(str(r, 'roll')),
    esc(str(r, 'studentName', 'student_name', 'name')),
    esc(pctText(r.attendancePct ?? r.attendance_pct, lang)),
    esc(pctText(r.overallPct ?? r.overall_pct, lang)),
    esc(formatNumber(r.examsTaken ?? r.exams_taken, lang)),
    esc(str(r, 'weakestSubject', 'weakest_subject')),
    esc(formatMoneyPaisa(r.feeDue ?? r.fee_due ?? r.due, lang)),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name') || str(batch, 'name')],
      [t.course, str(d, 'course_name', 'course')],
      [t.period, [formatPrintDate(str(d, 'from'), lang),
        formatPrintDate(str(d, 'to'), lang)].filter(Boolean).join(' – ')],
      [t.student, summary.students !== undefined
        ? formatNumber(summary.students, lang) : ''],
      [t.attendancePct, pctText(summary.avgAttendancePct, lang)],
      [t.overallPct, pctText(summary.avgOverallPct, lang)],
      [t.outstanding, summary.totalFeeDue !== undefined
        ? formatMoneyPaisa(summary.totalFeeDue, lang) : '']])
    + table(['#', t.roll, t.name, t.attendancePct, t.overallPct, t.exam,
        t.weakSubject, t.due], body, undefined, [7], [0, 3, 4, 5],
        [4, 8, 26, 12, 12, 8, 16, 14])
    + signatures(ctx, [t.authorizedBy]);
}

function seatPlanDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const exam = obj(d, 'exam');
  const list = rows(d, 'rows', 'allocations', 'seats');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(str(r, 'room_name', 'room')),
    esc(str(r, 'seat_label', 'seat')),
    esc(str(r, 'roll')),
    esc(str(r, 'student_name', 'name')),
    esc(str(r, 'batch_name', 'batch')),
    esc(str(r, 'admission_id')),
    '',
  ]);
  return metaLine([[t.exam, str(d, 'exam_name') || str(exam, 'name')],
      [t.date, formatPrintDate(str(d, 'date') || str(exam, 'date'), lang)],
      [t.time, digits(str(d, 'start_time') || str(exam, 'start_time'), lang)],
      [t.student, d.seated !== undefined ? formatNumber(d.seated, lang)
        : formatNumber(list.length, lang)],
      [t.capacity, d.capacity !== undefined ? formatNumber(d.capacity, lang) : '']])
    + table(['#', t.room, t.seat, t.roll, t.name, t.batch, t.admissionId,
        t.signature], body, undefined, [], [0, 2, 3],
        [4, 14, 9, 9, 27, 14, 13, 10])
    + signatures(ctx, [t.invigilator, t.authorizedBy]);
}

function dutyChartDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const exam = obj(d, 'exam');
  const list = rows(d, 'rows', 'duties');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(str(r, 'teacher_name', 'name')),
    esc(str(r, 'room_label', 'room_name', 'room')),
    esc(enumLabel(str(r, 'role', 'duty'), lang)),
    esc(enumLabel(str(r, 'status'), lang)),
    '',
  ]);
  return metaLine([[t.exam, str(d, 'exam_name') || str(exam, 'name')],
      [t.date, formatPrintDate(str(d, 'date') || str(exam, 'date'), lang)],
      [t.time, digits(str(d, 'start_time') || str(exam, 'start_time'), lang)],
      [t.center, str(d, 'center')]])
    + table(['#', t.teacher, t.room, t.duty, t.status, t.signature], body,
        undefined, [], [0], [6, 34, 18, 18, 12, 12])
    + signatures(ctx, [t.authorizedBy]);
}

function waitlistDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const list = rows(d, 'rows', 'waitlist', 'entries');
  const body = list.map((r, i) => [
    esc(formatNumber(r.position ?? i + 1, lang)),
    esc(str(r, 'student_name', 'name')),
    esc(str(r, 'phone')),
    esc(str(r, 'batch_name', 'batch')),
    esc(formatPrintDate(str(r, 'joined_on', 'joinedOn'), lang)),
    esc(enumLabel(str(r, 'status'), lang)),
    esc(formatPrintDate(str(r, 'offer_expires_on', 'offerExpires'), lang)),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name', 'batch')],
      [t.course, str(d, 'course_name', 'course')],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table([t.position, t.name, t.phone, t.batch, t.joinedOn, t.status,
        t.offerExpires], body, undefined, [], [0],
        [11, 22, 15, 15, 12, 12, 13])
    + signatures(ctx, [t.authorizedBy]);
}

function classDiaryDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const batch = obj(d, 'batch');
  const list = rows(d, 'rows', 'entries');
  const body = list.map((r) => [
    esc(formatPrintDate(str(r, 'date'), lang)),
    esc(str(r, 'subject_name', 'subject')),
    esc(str(r, 'chapter_name', 'chapter')),
    esc(str(r, 'topic_taught', 'topic')),
    esc(str(r, 'homework')),
    esc(formatPrintDate(str(r, 'homework_due'), lang)),
    esc(str(r, 'next_topic')),
    esc(str(r, 'teacher_name', 'teacher')),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name') || str(batch, 'name')],
      [t.course, str(d, 'course_name', 'course')],
      [t.period, [formatPrintDate(str(d, 'from'), lang),
        formatPrintDate(str(d, 'to'), lang)].filter(Boolean).join(' – ')]])
    + table([t.date, t.subject, t.chapter, t.topic, t.homework,
        t.homeworkDue, t.nextTopic, t.teacher], body, undefined, [], [],
        [10, 11, 12, 19, 17, 10, 11, 10])
    + signatures(ctx, [t.teacher, t.authorizedBy]);
}

function scholarshipLetter(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const student = obj(d, 'student');
  const scheme = obj(d, 'scheme');
  const name = str(d, 'student_name') || str(student, 'name');
  const schemeName = str(d, 'scheme_name') || str(scheme, 'name');
  const value = d.value_amount !== undefined
    ? formatMoneyPaisa(d.value_amount, lang)
    : d.value_pct !== undefined && num(d, 'value_pct')
      ? `${formatNumber(d.value_pct, lang)}%`
      : str(d, 'award_value');
  return `<div class="letter">`
    + metaLine([[t.date, formatPrintDate(str(d, 'date', 'issued_on'), lang)],
        [t.reference, str(d, 'reference', 'award_id')]])
    + `<p>${esc(t.thisIsToCertify)} <b>${esc(name)}</b>`
    + (str(d, 'roll') || str(student, 'roll')
        ? ` (${esc(t.roll)}: ${esc(str(d, 'roll') || str(student, 'roll'))})` : '')
    + ` ${esc(t.scholarshipBody)}</p>`
    + fieldGrid([
        [t.scheme, schemeName],
        [t.category, enumLabel(str(d, 'kind') || str(scheme, 'kind'), lang)],
        [t.awardValue, value],
        [t.course, str(d, 'course_name', 'course')],
        [t.batch, str(d, 'batch_name', 'batch')],
        [t.validFrom, formatPrintDate(str(d, 'valid_from', 'from_date', 'start_date'), lang)],
        [t.validTo, formatPrintDate(str(d, 'valid_to', 'to_date', 'end_date', 'expires_on'), lang)],
        [t.approvedBy, str(d, 'approved_by')],
        [t.remarks, str(d, 'notes', 'conditions'), true],
      ])
    + `</div>`
    + signatures(ctx, [t.guardianSign, t.principal]);
}

function meetingScheduleDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const meeting = obj(d, 'meeting');
  const list = rows(d, 'rows', 'slots');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(digits(str(r, 'slot_time', 'slotTime'), lang)),
    esc(str(r, 'student_name', 'name')),
    esc(str(r, 'roll')),
    esc(str(r, 'guardian_name', 'guardian')),
    esc(str(r, 'guardian_phone', 'phone')),
    esc(enumLabel(str(r, 'status'), lang)),
  ]);
  return metaLine([
      [t.exam.replace(t.exam, lang === 'bn' ? 'সভা' : 'Meeting'),
        str(meeting, 'name') || str(d, 'meeting_name')],
      [t.date, formatPrintDate(str(d, 'date') || str(meeting, 'date'), lang)],
      [t.venue, str(d, 'venue') || str(meeting, 'venue')],
      [t.batch, str(d, 'batch_name') || str(meeting, 'batch_name')],
      [t.agenda, str(d, 'agenda') || str(meeting, 'agenda')]])
    + table(['#', t.slotTime, t.student, t.roll, t.guardian,
        t.guardianPhone, t.status], body, undefined, [], [0, 1, 3],
        [5, 11, 24, 8, 24, 16, 12])
    + signatures(ctx, [t.authorizedBy]);
}

function meetingSlipDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const meeting = obj(d, 'meeting');
  const slot = obj(d, 'slot');
  return `<div class="letter"><p>${esc(t.meetingInvite)}</p></div>`
    + fieldGrid([
        [t.student, str(d, 'student_name') || str(slot, 'student_name')],
        [t.roll, str(d, 'roll')],
        [t.guardian, str(d, 'guardian_name') || str(slot, 'guardian_name')],
        [t.guardianPhone, str(d, 'guardian_phone') || str(slot, 'guardian_phone')],
        [lang === 'bn' ? 'সভা' : 'Meeting',
          str(meeting, 'name') || str(d, 'meeting_name')],
        [t.date, formatPrintDate(str(d, 'date') || str(meeting, 'date'), lang)],
        [t.slotTime, digits(str(d, 'slot_time') || str(slot, 'slot_time'), lang)],
        [t.venue, str(d, 'venue') || str(meeting, 'venue')],
        [t.batch, str(d, 'batch_name', 'batch')],
        [t.agenda, str(d, 'agenda') || str(meeting, 'agenda'), true],
      ])
    + signatures(ctx, [t.guardianSign, t.authorizedBy]);
}

function onlineClassSheetDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const list = rows(d, 'rows', 'classes');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(formatPrintDate(str(r, 'scheduled_date', 'date'), lang)),
    esc(digits(str(r, 'scheduled_time', 'start_time', 'time'), lang)),
    esc(str(r, 'name', 'title')),
    esc(str(r, 'batch_name', 'batch')),
    esc(str(r, 'subject_name', 'subject')),
    esc(str(r, 'teacher_name', 'teacher')),
    esc(str(r, 'platform')),
    esc(str(r, 'link')),
    esc(enumLabel(str(r, 'status'), lang)),
  ]);
  return metaLine([[t.batch, str(d, 'batch_name', 'batch')],
      [t.asOf, formatPrintDate(str(d, 'from', 'date'), lang)]])
    + table(['#', t.date, t.time, t.name, t.batch, t.subject, t.teacher,
        t.platform, t.link, t.status], body, undefined, [], [0, 2],
        [3, 9, 7, 16, 11, 11, 12, 9, 16, 6])
    + `<p class="note">${lang === 'bn'
        ? 'লিংক রেকর্ড মাত্র — ক্লাস প্রতিটি রেকর্ডে উল্লেখিত প্ল্যাটফর্মে হয়।'
        : 'Link records only — classes run on the platform named in each record.'}</p>`
    + signatures(ctx, [t.authorizedBy]);
}

function itemAnalysisDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const test = obj(d, 'test');
  const list = rows(d, 'rows', 'questions');
  const chapters = rows(d, 'chapters');
  const body = list.map((r, i) => {
    const wrong = obj(r, 'mostChosenWrong');
    const wrongText = Object.keys(wrong).length
      ? `${lang === 'bn' ? (t.optionLetters['ABCDEFGH'.indexOf(str(wrong, 'letter').toUpperCase())] ?? str(wrong, 'letter')) : str(wrong, 'letter')} ${str(wrong, 'option')} (${formatNumber(wrong.count, lang)})`
      : '—';
    return [esc(formatNumber(r.position ?? i + 1, lang)),
      esc(str(r, 'question')),
      esc(str(r, 'chapterName', 'chapter_name', 'chapter')),
      esc(formatNumber(r.correct, lang)),
      esc(formatNumber(r.wrong, lang)),
      esc(formatNumber(r.unanswered, lang)),
      esc(pctText(r.correctPct ?? r.correct_pct, lang)),
      esc(wrongText)];
  });
  return metaLine([[t.exam, str(test, 'name', 'title') || str(d, 'test_name')],
      [t.subject, str(d, 'subject_name', 'subject')],
      [t.student, d.attempts !== undefined ? formatNumber(d.attempts, lang) : ''],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table(['#', t.question, t.chapter, t.correct, t.wrong, t.unanswered,
        t.correctPct, t.mostChosenWrong], body, undefined,
        [3, 4, 5, 6], [0], [4, 34, 14, 8, 8, 8, 9, 15])
    + (chapters.length
        ? `<p class="note"><b>${esc(t.weakChapters)}:</b> `
          + `${esc(chapters
              .filter((c) => c.accuracyPct !== null && c.accuracyPct !== undefined
                && Number(c.accuracyPct) < 50)
              .map((c) => `${str(c, 'chapterName', 'chapter_name')} `
                + `(${pctText(c.accuracyPct, lang)})`)
              .join(' · ') || '—')}</p>`
        : '')
    + signatures(ctx, [t.teacher, t.authorizedBy]);
}

function alumniListDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const list = rows(d, 'rows', 'alumni');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(str(r, 'student_name', 'name')),
    esc(formatNumber(r.completion_year, lang)),
    esc(str(r, 'result_achieved', 'result')),
    esc(str(r, 'institution_now')),
    esc(str(r, 'designation')),
    esc(str(r, 'phone')),
    esc(yesNo(r.consent_publish, ctx)),
    esc(enumLabel(str(r, 'status'), lang)),
  ]);
  return metaLine([[t.date, formatPrintDate(str(d, 'date'), lang)],
      [t.total, d.count !== undefined ? formatNumber(d.count, lang)
        : formatNumber(list.length, lang)]])
    + table(['#', t.name, t.completionYear, t.result, t.institutionNow,
        t.designationNow, t.phone, t.consent, t.status], body,
        undefined, [], [0, 2, 7], [4, 19, 9, 9, 17, 12, 13, 9, 8])
    + signatures(ctx, [t.authorizedBy]);
}

function omrSheetDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const test = obj(d, 'test');
  const questions = rows(d, 'questions');
  const count = Math.max(1, Math.min(200,
    num(d, 'questionCount') || num(d, 'question_count') || questions.length || 50));
  const bubbles = Array.from({ length: count }, (_, i) => {
    const q = questions[i] || {};
    const optCount = Math.max(2, Math.min(8,
      num(q, 'options') || num(d, 'option_count') || 4));
    return `<div class="b"><b>${esc(formatNumber(i + 1, lang))}.</b>`
      + Array.from({ length: optCount }, (_, j) =>
          `<span class="o">${esc(t.optionLetters[j])}</span>`).join('')
      + `</div>`;
  }).join('');
  return metaLine([[t.exam, str(test, 'name', 'title')
        || str(d, 'test_name', 'exam_name')],
      [t.subject, str(d, 'subject_name', 'subject')],
      [t.date, formatPrintDate(str(d, 'date'), lang)],
      [t.question, formatNumber(count, lang)]])
    + fieldGrid([[t.name, str(d, 'student_name', 'name')],
        [t.roll, str(d, 'roll')],
        [t.batch, str(d, 'batch_name', 'batch')],
        [t.admissionId, str(d, 'admission_id')]])
    + `<p class="instruct">${esc(t.omrNote)}</p>`
    + `<div class="bubbles">${bubbles}</div>`
    + barcodeBlock(d, ctx)
    + signatures(ctx, [t.studentSign, t.invigilator]);
}

function hostelOccupancyDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const rooms = rows(d, 'rows', 'rooms');
  const body: string[][] = [];
  for (const room of rooms) {
    const allocations = rows(room, 'allocations');
    const roomLabel = [str(room, 'building'), str(room, 'name', 'room_name')]
      .filter(Boolean).join(' · ');
    if (!allocations.length) {
      body.push([esc(roomLabel), esc(formatNumber(room.beds, lang)),
        esc(formatNumber(room.occupied ?? 0, lang)),
        esc(formatNumber(room.freeBeds ?? room.free_beds, lang)),
        '—', '', '', esc(enumLabel(str(room, 'status'), lang))]);
    }
    allocations.forEach((a, i) => {
      body.push([esc(i === 0 ? roomLabel : ''),
        esc(i === 0 ? formatNumber(room.beds, lang) : ''),
        esc(i === 0 ? formatNumber(room.occupied ?? allocations.length, lang) : ''),
        esc(i === 0 ? formatNumber(room.freeBeds ?? room.free_beds, lang) : ''),
        esc(str(a, 'student_name', 'name')),
        esc(str(a, 'bed_label', 'bed')),
        esc([formatPrintDate(str(a, 'from_date'), lang),
          formatPrintDate(str(a, 'to_date'), lang)].filter(Boolean).join(' – ')),
        esc(enumLabel(str(a, 'status'), lang))]);
    });
  }
  return metaLine([[t.beds, d.totalBeds !== undefined
        ? formatNumber(d.totalBeds, lang) : ''],
      [t.occupied, d.occupied !== undefined ? formatNumber(d.occupied, lang) : ''],
      [t.date, formatPrintDate(str(d, 'date'), lang)]])
    + table([`${t.building} · ${t.room}`, t.beds, t.occupied, t.freeBeds,
        t.student, t.bed, t.period, t.status], body, undefined, [],
        [1, 2, 3, 5], [18, 7, 9, 9, 26, 8, 15, 8])
    + signatures(ctx, [t.authorizedBy]);
}

function transportRouteDoc(d: PrintData, ctx: Ctx): string {
  const t = ctx.t; const lang = ctx.lang;
  const route = obj(d, 'route');
  const vehicle = obj(d, 'vehicle');
  const list = rows(d, 'rows', 'assignments', 'students');
  const body = list.map((r, i) => [
    formatNumber(i + 1, lang),
    esc(str(r, 'student_name', 'name')),
    esc(str(r, 'roll')),
    esc(str(r, 'batch_name', 'batch')),
    esc(str(r, 'pickup_point', 'pickup')),
    esc(str(r, 'phone', 'guardian_phone')),
    esc(formatPrintDate(str(r, 'start_date'), lang)),
    esc(enumLabel(str(r, 'status'), lang)),
  ]);
  return metaLine([[t.route, str(d, 'route_name') || str(route, 'name')],
      [t.vehicle, str(d, 'vehicle_name') || str(vehicle, 'name')],
      [t.driver, str(d, 'driver_name') || str(vehicle, 'driver_name')],
      [t.phone, str(d, 'driver_phone') || str(vehicle, 'driver_phone')],
      [t.capacity, d.capacity !== undefined ? formatNumber(d.capacity, lang)
        : vehicle.capacity !== undefined ? formatNumber(vehicle.capacity, lang) : ''],
      [t.assigned, d.assigned !== undefined ? formatNumber(d.assigned, lang)
        : formatNumber(list.length, lang)],
      [t.seatsFree, d.seatsFree !== undefined && d.seatsFree !== null
        ? formatNumber(d.seatsFree, lang) : ''],
      [t.stops, str(d, 'stops') || str(route, 'stops')]])
    + table(['#', t.student, t.roll, t.batch, t.pickup, t.phone, t.date,
        t.status], body, undefined, [], [0],
        [4, 24, 8, 14, 22, 13, 9, 6])
    + signatures(ctx, [t.driver, t.authorizedBy]);
}

// -------------------------------------------------------------------- main

export function renderPrintDocument(
  kind: PrintKind, data: PrintData = {}, options: PrintOptions = {},
): string {
  if (!PRINT_KINDS.includes(kind)) throw new Error(`Unknown print kind: ${kind}`);
  const lang: PrintLang = options.lang === 'bn' ? 'bn' : 'en';
  const ctx: Ctx = {
    lang, t: L[lang] as Labels, opt: options, kind,
    inst: options.institute || (data.institute as InstituteInfo) || {},
    ref: str(data, 'receipt_no', 'invoice_no', 'cert_no', 'admission_id'),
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
    case 'defaulter-list': body = defaulterListDoc(data, ctx); break;
    case 'progress-card': body = progressCard(data, ctx); break;
    case 'batch-progress': body = batchProgressDoc(data, ctx); break;
    case 'seat-plan': body = seatPlanDoc(data, ctx); break;
    case 'duty-chart': body = dutyChartDoc(data, ctx); break;
    case 'waitlist': body = waitlistDoc(data, ctx); break;
    case 'class-diary': body = classDiaryDoc(data, ctx); break;
    case 'scholarship-letter': body = scholarshipLetter(data, ctx); break;
    case 'meeting-schedule': body = meetingScheduleDoc(data, ctx); break;
    case 'meeting-slip': body = meetingSlipDoc(data, ctx); break;
    case 'online-class-sheet': body = onlineClassSheetDoc(data, ctx); break;
    case 'item-analysis': body = itemAnalysisDoc(data, ctx); break;
    case 'alumni-list': body = alumniListDoc(data, ctx); break;
    case 'omr-sheet': body = omrSheetDoc(data, ctx); break;
    case 'hostel-occupancy': body = hostelOccupancyDoc(data, ctx); break;
    case 'transport-route': body = transportRouteDoc(data, ctx); break;
    default: throw new Error(`Unknown print kind: ${kind}`);
  }

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">`
    + `<title>${esc(ctx.t[kind])} — ${esc(ctx.inst.name || 'MERQO Coaching Management Suite')}</title>`
    + `<style>${css(orientation)}</style></head><body class="lang-${lang}">`
    + (watermark ? `<div class="watermark"><span>${esc(watermark)}</span></div>` : '')
    + `<div class="wrap content">${header(ctx)}`
    // The certificate carries its own ornate title inside the frame; a
    // second generic title above it would duplicate and cheapen it.
    + (kind === 'certificate' ? ''
        : `<div class="doctitle"><span class="dia"></span><h1>${esc(ctx.t[kind])}</h1>`
          + `<span class="dia"></span></div>`)
    + body + footer(ctx) + `</div></body></html>`;
}
