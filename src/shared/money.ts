// Integer-paisa money helpers (adapted MERQO pattern). Never floats for stored money.
import type { Paisa } from './types';
export function takaToPaisa(taka: number): Paisa {
  if (!Number.isFinite(taka)) throw new Error('Invalid amount');
  return Math.round(taka * 100);
}
export function paisaToTaka(paisa: Paisa): number { return paisa / 100; }
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const toBengaliDigits = (s: string | number): string =>
  String(s).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
export function parseAmountToPaisa(input: string | number): Paisa {
  if (typeof input === 'number') return takaToPaisa(input);
  const latin = String(input).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  const cleaned = latin.replace(/[৳,\s]/g, '').replace(/^Tk\.?/i, '');
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === '' || cleaned === '-') {
    throw new Error(`Invalid amount: ${input}`);
  }
  const neg = cleaned.startsWith('-');
  const [whole, frac = ''] = cleaned.replace('-', '').split('.');
  const paisa = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  return neg ? -paisa : paisa;
}
/** BD/South-Asian grouping: 123456 -> "৳1,234.56"; bn:true -> Bengali digits. */
export function formatBDT(paisa: Paisa, opts: { decimals?: boolean; symbol?: boolean; bn?: boolean } = {}): string {
  const decimals = opts.decimals ?? true, symbol = opts.symbol ?? true;
  const sign = paisa < 0 ? '-' : '', abs = Math.abs(Math.round(paisa));
  const taka = Math.floor(abs / 100), rem = abs % 100, s = String(taka);
  let grouped = s;
  if (s.length > 3) {
    const tail = s.slice(-3); let head = s.slice(0, -3); const parts: string[] = [];
    while (head.length > 2) { parts.unshift(head.slice(-2)); head = head.slice(0, -2); }
    if (head) parts.unshift(head);
    grouped = [...parts, tail].join(',');
  }
  const out = `${sign}${symbol ? '৳' : ''}${grouped}${decimals ? '.' + String(rem).padStart(2, '0') : ''}`;
  return opts.bn ? toBengaliDigits(out) : out;
}
export function assertPaisa(value: unknown, field: string, opts: { min?: number } = {}): Paisa {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(`${field} must be an integer amount in paisa`);
  }
  if (opts.min !== undefined && n < opts.min) throw new Error(`${field} must be at least ${opts.min} paisa`);
  return n;
}
