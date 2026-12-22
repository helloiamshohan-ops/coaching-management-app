// MERQO CM UI click-through audit guards (part 2): BN/EN completeness,
// Bengali-digit rendering + input, every entity reachable from the UI,
// and no dead placeholder controls (TODO/alert/console) in the renderer.
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DICTS, fmtNum, fmtMoney, fmtDate, fmtTime, optionLabel,
  parseNumInput, toPaisa, toLatinDigits,
} from '../src/renderer/i18n/index';
import { ENTITIES, PAYMENT_METHODS } from '../src/shared/entities';

const RENDERER = path.join(__dirname, '..', 'src', 'renderer');
function rendererFiles(dir = RENDERER): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return rendererFiles(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}
const BENGALI = /[ঀ-৿]/;
const LATIN_DIGIT = /[0-9]/;

describe('i18n dictionary parity', () => {
  it('en and bn have identical, non-empty keys', () => {
    expect(Object.keys(DICTS.bn).sort()).toEqual(Object.keys(DICTS.en).sort());
    for (const [k, v] of Object.entries(DICTS.en)) expect(v.trim(), k).not.toBe('');
    for (const [k, v] of Object.entries(DICTS.bn)) expect(v.trim(), k).not.toBe('');
  });

  it('bn strings are actually Bengali (except fixed brand/punctuation)', () => {
    const allowedLatin = new Set(['of', 'productOf']);
    for (const [k, v] of Object.entries(DICTS.bn)) {
      if (allowedLatin.has(k)) continue;
      expect(BENGALI.test(v), `${k}: ${v}`).toBe(true);
    }
  });

  it('every t() key used in the renderer exists in both dictionaries', () => {
    const used = new Set<string>();
    for (const f of rendererFiles()) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bt\('([A-Za-z0-9_]+)'\)/g)) used.add(m[1]);
      for (const m of src.matchAll(/labelKey:\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(150);
    for (const k of used) {
      expect(DICTS.en, k).toHaveProperty(k);
      expect(DICTS.bn, k).toHaveProperty(k);
    }
  });
});

describe('option labels and entity fields', () => {
  it('every stored select option + payment method has a Bengali label', () => {
    const options = new Set<string>(PAYMENT_METHODS);
    for (const e of ENTITIES) {
      for (const f of e.fields) for (const o of f.options ?? []) options.add(o);
    }
    expect(options.size).toBeGreaterThan(250);
    for (const o of options) {
      const label = optionLabel(o, 'bn');
      expect(label, o).not.toBe(o);
      expect(BENGALI.test(label), `${o} -> ${label}`).toBe(true);
    }
    // Payment order is a product rule, exact sequence.
    expect(PAYMENT_METHODS).toEqual(
      ['Cash', 'Bank', 'Card', 'bKash', 'Nagad', 'Rocket', 'Upay', 'Other MFS']);
  });

  it('server-computed status/stage values shown in the UI have Bengali labels', () => {
    for (const v of ['Final Notice', 'Owner Review', 'Guardian Call', 'Follow-up',
      'Reminder', 'Subject Match', 'Current', 'True', 'False', 'Expired',
      'Expiring Soon', 'Weak', 'Strong', 'Average', 'OK']) {
      expect(optionLabel(v, 'bn'), v).not.toBe(v);
    }
  });

  it('every entity and field has distinct en/bn labels and valid refs', () => {
    const keys = new Set(ENTITIES.map((e) => e.key));
    for (const e of ENTITIES) {
      expect(e.en.trim(), e.key).not.toBe('');
      expect(BENGALI.test(e.bn), e.key).toBe(true);
      const seen = new Set<string>();
      for (const f of e.fields) {
        expect(f.en.trim(), `${e.key}.${f.key}`).not.toBe('');
        expect(f.bn.trim(), `${e.key}.${f.key}`).not.toBe('');
        expect(f.bn, `${e.key}.${f.key}`).not.toBe(f.en);
        expect(seen.has(f.key), `dup ${e.key}.${f.key}`).toBe(false);
        seen.add(f.key);
        if (f.ref) expect(keys.has(f.ref), `${e.key}.${f.key} -> ${f.ref}`).toBe(true);
      }
    }
  });

  it('every entity is reachable from nav or a hub CRUD tab', () => {
    const app = fs.readFileSync(path.join(RENDERER, 'App.tsx'), 'utf8');
    const gap = fs.readFileSync(path.join(RENDERER, 'pages', 'GapPages.tsx'), 'utf8');
    const reachable = new Set<string>([
      ...[...app.matchAll(/ent\('(\w+)'/g)].map((m) => m[1]),
      ...[...gap.matchAll(/entityKey="(\w+)"/g)].map((m) => m[1]),
    ]);
    const unreachable = ENTITIES.map((e) => e.key).filter((k) => !reachable.has(k));
    expect(unreachable).toEqual([]);
  });
});

describe('Bengali digits: display and input', () => {
  it('bn formatting contains no Latin digits; en contains no Bengali digits', () => {
    for (const out of [fmtNum(1234567, 'bn'), fmtNum(12.5, 'bn', 2),
      fmtMoney(123456, 'bn'), fmtMoney(-5000, 'bn'),
      fmtDate('2026-12-21', 'bn'), fmtTime('16:30', 'bn')]) {
      expect(LATIN_DIGIT.test(out), out).toBe(false);
      expect(BENGALI.test(out), out).toBe(true);
    }
    for (const out of [fmtNum(1234567, 'en'), fmtMoney(123456, 'en'),
      fmtDate('2026-12-21', 'en'), fmtTime('16:30', 'en')]) {
      // ৳ (taka sign) is in the Bengali block but is correct in EN mode too.
      expect(/[০-৯]/.test(out), out).toBe(false);
    }
    expect(fmtMoney(150000, 'en')).toBe('৳1,500');
  });

  it('Bengali-digit input parses in either UI language', () => {
    expect(parseNumInput('৫০০')).toBe(500);
    expect(parseNumInput('১,২৫০.৫০')).toBe(1250.5);
    expect(parseNumInput('500')).toBe(500);
    expect(Number.isNaN(parseNumInput('abc'))).toBe(true);
    expect(toPaisa('৫০০')).toBe(50000);
    expect(toPaisa('12.34')).toBe(1234);
    expect(toLatinDigits('০১৭১২')).toBe('01712');
  });
});

describe('no dead placeholder controls in the renderer', () => {
  it('no TODO/FIXME/alert/console/noop handlers', () => {
    for (const f of rendererFiles()) {
      const src = fs.readFileSync(f, 'utf8');
      const rel = path.relative(RENDERER, f);
      expect(/TODO|FIXME/.test(src), rel).toBe(false);
      expect(/\balert\s*\(/.test(src), rel).toBe(false);
      expect(/console\.(log|warn|error|debug)\s*\(/.test(src), rel).toBe(false);
      expect(/onClick=\{\(\)\s*=>\s*\{\s*\}\}/.test(src), rel).toBe(false);
      expect(/href="#"/.test(src), rel).toBe(false);
    }
  });
});
