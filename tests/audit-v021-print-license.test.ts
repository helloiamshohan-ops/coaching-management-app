// v0.2.1 audit part 3 — PRINT / LICENSE / DEMO / GENERATOR / VALUE.
// Locks in the defects fixed in this pass so they cannot regress:
//  - print fallback logo = EXE icon colours (indigo is accent, not logo)
//  - বাংলা print: Bengali amount-in-words + enum labels, no English leaks
//  - licence end-to-end with a test keypair (file upload shapes, tamper,
//    expiry, fingerprint fuzzy/weak rules, envelope bounds)
//  - builder configs + README value claims stay accurate
//  - demo is view-only server-side and opens on rich today data
import { describe, it, expect, afterEach, vi } from 'vitest';
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  PRINT_KINDS, renderPrintDocument, amountInWords, formatMoneyPaisa,
  merqoMarkSvg,
} from '../src/main/print';
import {
  generateKeyPair, generateLicense, verifyLicense, extractLicenseKey,
  parseLicenseFileContent, encryptPrivateKey, decryptPrivateKey,
  isEncryptedPrivateKeyEnvelope, deviceMatches, LICENSE_PREFIX,
} from '../src/main/licensing';
import { encodeDeviceId, parseDeviceId } from '../src/main/fingerprint';
import { MerqoCmService } from '../src/main/service';

const ROOT = path.resolve(__dirname, '..');
const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const COMPONENTS = {
  systemUuid: hex('uuid-1'), motherboardSerial: hex('mb-1'),
  biosSerial: hex('bios-1'), machineId: hex('mid-1'),
};
const FINGERPRINT = hex('device-1');
const device = () => ({ fingerprint: FINGERPRINT, components: { ...COMPONENTS } });
const keys = generateKeyPair();
const issue = (over: Record<string, unknown> = {}) => generateLicense({
  instituteId: 'inst-audit', instituteName: 'Audit Coaching',
  ownerName: 'Owner One', deviceFingerprint: FINGERPRINT,
  deviceComponents: { ...COMPONENTS }, type: 'lifetime', ...over,
} as any, keys.privateKeyPem);
const verify = (key: string, dev: any = device(), now?: Date) =>
  verifyLicense(key, dev, { publicKeyPem: keys.publicKeyPem, now });

describe('print: logo identity, indigo accent, A4-only', () => {
  it('fallback mark uses EXE-icon colours, never the indigo accent', () => {
    const svg = merqoMarkSvg();
    expect(svg).toContain('#064E3B'); // icon tile (build/icon.svg)
    expect(svg).toContain('#032E22');
    expect(svg).not.toContain('#232a63');
    expect(svg).not.toContain('#4653c7');
    const iconSvg = fs.readFileSync(path.join(ROOT, 'build/icon.svg'), 'utf8');
    expect(iconSvg).toContain('#064E3B');
    const makeIcon = fs.readFileSync(path.join(ROOT, 'scripts/make-icon.mjs'), 'utf8');
    expect(makeIcon).toContain("'#0E9F8A'"); // ramp stop shared with print mark
  });

  it('all 32 docs: indigo accent, signature space, footer, no thermal/ID-card', () => {
    expect(PRINT_KINDS).toHaveLength(32);
    for (const kind of PRINT_KINDS) {
      const html = renderPrintDocument(kind, {}, { authorized: true })
        .replace(/@font-face\{[^}]*\}/g, ''); // base64 can contain '58mm' by chance
      expect(html, kind).toContain('#232a63'); // indigo accent
      expect(html, kind).toContain('padding-top:20mm'); // signature space rule
      expect(html, kind).toContain('A Product Of MERQO Online');
      expect(html, kind).not.toMatch(/58mm|80mm|thermal/i);
      expect(html, kind).toMatch(/@page\{size:(210mm 297mm|297mm 210mm);margin:/);
    }
    expect(() => renderPrintDocument('id-card' as any, {})).toThrow();
    expect(() => renderPrintDocument('thermal-receipt' as any, {})).toThrow();
  });

  it('builder configs all ship the same EXE icon', () => {
    // icon.ico is generated (binary, not committed); dist scripts run `npm run icon` first.
    if (!fs.existsSync(path.join(ROOT, 'build/icon.ico'))) execSync('node scripts/make-icon.mjs', { cwd: ROOT });
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'electron-builder.demo.json'), 'utf8'));
    const lic = JSON.parse(fs.readFileSync(path.join(ROOT, 'electron-builder.license.json'), 'utf8'));
    for (const cfg of [pkg.build, demo, lic]) {
      expect(cfg.win.icon).toBe('build/icon.ico');
      expect(fs.existsSync(path.join(ROOT, cfg.win.icon))).toBe(true);
    }
    expect(pkg.build.nsis.installerIcon).toBe('build/icon.ico');
    expect(demo.extraMetadata.merqoCmDemo).toBe(true);
    expect(lic.extraMetadata.main).toBe('dist-electron/main/license-index.js');
    expect(demo.portable.artifactName).toBe('MERQO-CM-Demo-${version}.exe');
    expect(lic.portable.artifactName).toBe('MERQO-CM-License-Generator-${version}.exe');
    expect(pkg.build.portable.artifactName).toBe('MERQO-CM-Portable-${version}.exe');
    // ICO carries the full Windows size ladder incl. 256.
    const ico = fs.readFileSync(path.join(ROOT, 'build/icon.ico'));
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(7);
  });
});

describe('print: বাংলা completeness', () => {
  it('amount in words is Bengali in BN mode, English otherwise', () => {
    expect(amountInWords(250050, 'bn')).toBe('দুই হাজার পাঁচ শত টাকা ও পঞ্চাশ পয়সা মাত্র');
    expect(amountInWords(10000000, 'bn')).toBe('এক লক্ষ টাকা মাত্র');
    expect(amountInWords(0, 'bn')).toBe('শূন্য টাকা মাত্র');
    expect(amountInWords(250050)).toContain('Two Thousand');
    const html = renderPrintDocument('payment-receipt',
      { receipt_no: 'RCPT-1', amount: 250050, paid: 250050, method: 'Cash', date: '2026-12-21' },
      { lang: 'bn' });
    expect(html).toContain('দুই হাজার পাঁচ শত টাকা');
    expect(html).not.toContain('Two Thousand');
    expect(html).toContain('নগদ'); // Cash
    expect(formatMoneyPaisa('৳500', 'bn')).toBe('৳৫০০');
  });

  it('canonical enum values print in Bengali (status/stage/marks/letters)', () => {
    const defaulter = renderPrintDocument('defaulter-list', {
      asOf: '2026-12-21', total_due: 450000,
      students: [{ roll: '101', student_name: 'আয়েশা', invoices: 2, due: 450000,
        stage: 'Guardian Call', aging: { '31-60': 450000 } }],
    }, { lang: 'bn' });
    expect(defaulter).toContain('অভিভাবককে কল');
    expect(defaulter).not.toContain('Guardian Call');
    // Due column is wide enough for money (was 6% and clipped).
    expect(defaulter).toContain('<col style="width:9%"/>');

    const due = renderPrintDocument('due-statement', {
      rows: [{ invoice_no: 'INV-1', amount: 100000, paid: 0, status: 'Unpaid' }],
    }, { lang: 'bn' });
    expect(due).toContain('অপরিশোধিত');
    expect(due).not.toContain('>Unpaid<');

    const att = renderPrintDocument('attendance-sheet', {
      period: '2026-12', dates: ['2026-12-01', '2026-12-02'],
      rows: [{ roll: '101', student_name: 'আয়েশা',
        marks: { '2026-12-01': 'P', '2026-12-02': 'A' } }],
    }, { lang: 'bn' });
    expect(att).toContain('>উ<');
    expect(att).toContain('>অ<');

    const item = renderPrintDocument('item-analysis', {
      questions: [{ position: 1, question: 'Q?', correct: 1, wrong: 1,
        unanswered: 0, correctPct: 50,
        mostChosenWrong: { letter: 'B', option: 'ভুল', count: 1 } }],
    }, { lang: 'bn' });
    expect(item).toContain('খ ভুল');
  });
});

describe('licence end-to-end (test keypair)', () => {
  it('issue -> file-upload shapes -> activate-verify on the bound device', () => {
    const key = issue();
    expect(key.startsWith(`${LICENSE_PREFIX}.`)).toBe(true);
    const shapes = [
      key,
      `\uFEFFLicense Key: ${key}\nInstitute: Audit Coaching\n`,
      JSON.stringify({ licenseKey: key }),
      key.replace(/(.{40})/g, '$1\n'), // wrapped across lines
    ];
    for (const shape of shapes) {
      const extracted = extractLicenseKey(shape);
      expect(extracted).toBe(key);
      expect(verify(extracted!).valid).toBe(true);
      expect(parseLicenseFileContent(shape)?.prefix).toBe('MERQCM1');
    }
    // Service activation path uses the same extraction; wrong keypair fails.
    const other = generateKeyPair();
    expect(verifyLicense(key, device(), { publicKeyPem: other.publicKeyPem }).valid)
      .toBe(false);
  });

  it('tampering with payload or signature is rejected', () => {
    const key = issue();
    const [prefix, payload, sig] = key.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({
      ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
      instituteName: 'Forged Institute', type: 'lifetime', expiresAt: null,
    })).toString('base64url');
    expect(verify(`${prefix}.${forgedPayload}.${sig}`).valid).toBe(false);
    const badSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    expect(verify(`${prefix}.${payload}.${badSig}`).valid).toBe(false);
    expect(verify(key.replace('MERQCM1', 'MERQCM2')).valid).toBe(false);
  });

  it('term expiry is enforced against the clock; lifetime never expires', () => {
    const term = issue({ type: 'term', expiresAt: '2027-06-30T23:59:59.000Z' });
    expect(verify(term, device(), new Date('2027-06-30T00:00:00Z')).valid).toBe(true);
    const expired = verify(term, device(), new Date('2027-07-01T00:00:00Z'));
    expect(expired.valid).toBe(false);
    expect(expired.reason).toMatch(/expired/i);
    expect(verify(issue(), device(), new Date('2099-01-01T00:00:00Z')).valid).toBe(true);
    expect(() => issue({ type: 'term', expiresAt: '2020-01-01T00:00:00Z' })).toThrow();
    expect(() => issue({ type: 'bogus' })).toThrow();
    expect(() => issue({ branches: 0 })).toThrow();
    expect(() => issue({ users: 2.5 })).toThrow();
  });

  it('fingerprint: exact, fuzzy >=2 strong components, weak never counts', () => {
    const key = issue();
    expect(verify(key).valid).toBe(true);
    // One component changed (BIOS update): fuzzy match on the rest.
    const drifted = { fingerprint: hex('drifted'),
      components: { ...COMPONENTS, biosSerial: hex('bios-2') } };
    expect(verify(key, drifted).valid).toBe(true);
    // Different PC: no match.
    expect(verify(key, { fingerprint: hex('other'),
      components: { systemUuid: hex('x'), motherboardSerial: hex('y') } }).valid)
      .toBe(false);
    // A single matching component is never enough.
    expect(deviceMatches(
      { deviceFingerprint: hex('a'), deviceComponents: { systemUuid: COMPONENTS.systemUuid } } as any,
      { fingerprint: hex('b'), components: { ...COMPONENTS } })).toBe(false);
    // Weak components (hostname fallback / CPU id) never count.
    expect(deviceMatches(
      { deviceFingerprint: hex('a'),
        deviceComponents: { hostFallback: hex('h'), processorId: hex('cpu') } } as any,
      { fingerprint: hex('b'),
        components: { hostFallback: hex('h'), processorId: hex('cpu') } })).toBe(false);
    // Device token round-trip.
    const token = encodeDeviceId(device());
    expect(token.startsWith('MCMDEV1.')).toBe(true);
    expect(parseDeviceId(token)).toEqual(
      { fingerprint: FINGERPRINT, components: COMPONENTS });
  });

  it('encrypted keystore: round-trip, wrong passphrase, hostile params bounded', () => {
    const enc = encryptPrivateKey(keys.privateKeyPem, 'correct horse battery');
    expect(isEncryptedPrivateKeyEnvelope(enc)).toBe(true);
    expect(decryptPrivateKey(enc, 'correct horse battery')).toBe(keys.privateKeyPem);
    expect(() => decryptPrivateKey(enc, 'wrong passphrase')).toThrow();
    // Crafted import file with absurd scrypt cost is rejected pre-KDF.
    const hostile = { ...enc, N: 2 ** 30 };
    expect(isEncryptedPrivateKeyEnvelope(hostile)).toBe(false);
    expect(() => decryptPrivateKey(hostile as any, 'correct horse battery')).toThrow();
    expect(isEncryptedPrivateKeyEnvelope({ format: 'x' })).toBe(false);
    expect(isEncryptedPrivateKeyEnvelope(null)).toBe(false);
  });
});

describe('README / docs value accuracy', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  it('artifact names, 32 docs and pay-once value story are present and honest', () => {
    for (const name of ['MERQO-CM-Portable-<version>.exe',
      'MERQO-CM-License-Generator-<version>.exe', 'MERQO-CM-Demo-<version>.exe']) {
      expect(readme).toContain(name);
    }
    expect(readme).not.toContain('`MERQO-Portable-');
    expect(readme).toContain('32 documents');
    expect(readme).toContain('৳500–৳4,000 per month');
    expect(readme).toMatch(/pay once/i);
    // No false claims: the honest-limits paragraph must stay.
    expect(readme).toMatch(/does \*\*not\*\* send SMS/);
    expect(readme).toMatch(/no online payment\s+gateway/);
    expect(readme).toMatch(/not machine-read/);
    expect(readme).toMatch(/A4 only — no thermal/);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(readme).toContain(`v${pkg.version} owner-test build`);
  });
  it('PRINT.md / LICENSE.md match the shipped behaviour', () => {
    const print = fs.readFileSync(path.join(ROOT, 'docs/PRINT.md'), 'utf8');
    expect(print).toContain('Documents (32)');
    expect(print).toMatch(/no thermal/i);
    const lic = fs.readFileSync(path.join(ROOT, 'docs/LICENSE.md'), 'utf8');
    expect(lic).toContain('MERQO-CM-License-Generator-<version>.exe');
    expect(lic).toMatch(/view-only/i);
  });
});

describe('demo: view-only + rich today (service level)', () => {
  const dirs: string[] = [];
  const services: MerqoCmService[] = [];
  afterEach(() => {
    while (services.length) { try { services.pop()?.close(); } catch { /* closed */ } }
    while (dirs.length) { try { fs.rmSync(dirs.pop()!, { recursive: true, force: true }); } catch { /* tmp */ } }
  });
  it('mutations and admin reads are refused; dashboard today is rich', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-audit-demo-'));
    dirs.push(dir);
    const svc = new MerqoCmService({
      dbPath: path.join(dir, 'demo.db'), dataDir: dir, demo: true,
    } as any);
    services.push(svc);
    const status: any = await svc.dispatch('system.status', {});
    expect(status.demo).toBe(true);
    expect(status.readOnly).toBe(true);
    expect(status.licensed).toBe(true);
    for (const method of ['students.create', 'finance.collectPayment',
      'settings.update', 'backup.create', 'system.activate']) {
      await expect(svc.dispatch(method, {}), method)
        .rejects.toMatchObject({ code: 'DEMO_READ_ONLY' });
    }
    for (const method of ['users.list', 'audit.list', 'backup.list']) {
      await expect(svc.dispatch(method, {}), method)
        .rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    // Answer key cannot be printed from the demo (no approve permission).
    await expect(svc.dispatch('print.render', { kind: 'answer-key', data: {} }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    const dash: any = await svc.dispatch('dashboard.summary', { range: 'today' });
    expect(JSON.stringify(dash)).not.toContain('NaN');
    const students: any = await svc.dispatch('students.list', {});
    expect(students.total ?? students.rows?.length).toBeGreaterThan(0);
  });
});
