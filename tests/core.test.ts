// MERQO CM core audit tests: service dispatch (setup/login/RBAC fail-closed),
// CRUD tenant+branch isolation, demo read-only, licensing MERQCM1 + fuzzy
// fingerprint, LAN host/client idempotency, backup/restore, global search,
// dashboard aggregates vs seed, i18n EN/BN parity + BN digits, payment order,
// no ID cards, A4-only (no thermal), light-only.
// Requirement sources: docs/CONTRACT.md, docs/REQUIREMENTS_CHECKLIST.md,
// docs/MERQO-ES-REQUIREMENTS-BASELINE.md (CM inheritance + CM exceptions:
// A4-only printing, no ID cards, light-only, MERQCM1/MCMDEV1).
// A failing test here is a defect against those requirements, not a test bug
// to relax: see docs/AUDIT_CM.md defect register.
import { describe, it, expect, afterEach, vi } from 'vitest';
// scrypt (N=32768) password hashing dominates these integration tests.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { MerqoCmService } from '../src/main/service';
import {
  generateKeyPair, generateLicense, verifyLicense, parseLicense,
  extractLicenseKey, parseLicenseFileContent, deviceMatches,
  encryptPrivateKey, decryptPrivateKey, canonicalJson, LICENSE_PREFIX,
} from '../src/main/licensing';
import {
  sanitiseIdentifier, encodeDeviceId, parseDeviceId, formatDeviceId,
  DEVICE_TOKEN_PREFIX,
} from '../src/main/fingerprint';
import { lanRpc, LAN_BLOCKED } from '../src/main/lan';
import { hashPassword } from '../src/main/db';
import { ensureRoles, DEMO_INSTITUTE_NAME } from '../src/main/seed';
import { ENTITIES, PAYMENT_METHODS } from '../src/shared/entities';
import { PAYMENT_METHODS as FINANCE_PAYMENT_METHODS } from '../src/main/finance';
import { PRINT_KINDS, renderPrintDocument } from '../src/main/print';
import { DICTS, fmtNum, fmtMoney, fmtDate, fmtTime, optionLabel } from '../src/renderer/i18n/index';
import { DICTS as LICENSE_DICTS } from '../src/license/i18n';

const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const COMPONENTS = {
  systemUuid: hex('uuid-1'), motherboardSerial: hex('mb-1'),
  biosSerial: hex('bios-1'), machineId: hex('mid-1'),
};
const FINGERPRINT = hex('device-1');
const device = () => ({ fingerprint: FINGERPRINT, components: { ...COMPONENTS }, sources: {}, weak: false });

const keys = generateKeyPair();
const licenseFor = (over: Record<string, unknown> = {}) => generateLicense({
  instituteId: 'inst-main', instituteName: 'Audit Coaching', ownerName: 'Owner One',
  deviceFingerprint: FINGERPRINT, deviceComponents: { ...COMPONENTS },
  type: 'lifetime', ...over,
} as any, keys.privateKeyPem);

const services: MerqoCmService[] = [];
const dirs: string[] = [];
function makeService(opts: Record<string, unknown> = {}): MerqoCmService {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-core-'));
  dirs.push(dir);
  const svc = new MerqoCmService({
    dbPath: path.join(dir, 'cm.db'), dataDir: dir,
    verifyLicense: ((key: string, dev: any) =>
      verifyLicense(key, dev, { publicKeyPem: keys.publicKeyPem })) as any,
    getFingerprint: async () => device(),
    ...opts,
  } as any);
  services.push(svc);
  return svc;
}
afterEach(() => {
  while (services.length) { try { services.pop()?.close(); } catch { /* closed */ } }
  while (dirs.length) { try { fs.rmSync(dirs.pop() as string, { recursive: true, force: true }); } catch { /* tmp */ } }
});

const OWNER_PW = 'OwnerPass123';
async function licensedOwner(svc: MerqoCmService): Promise<{ token: string; instituteId: string; branchId: string }> {
  await svc.dispatch('system.activate', { licenseKey: licenseFor() });
  const setup: any = await svc.dispatch('system.setup', {
    instituteName: 'Audit Coaching', ownerName: 'Owner One',
    username: 'owner', password: OWNER_PW,
  });
  const login: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
  return { token: login.token, instituteId: setup.instituteId, branchId: setup.branchId };
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'OK'; } catch (e: any) { return String(e?.code ?? e?.message ?? e); }
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------
describe('setup, activation gate and login', () => {
  it('starts unlicensed/needs-setup; setup adopts licensed institute id; second setup rejected', async () => {
    const svc = makeService();
    const st: any = await svc.dispatch('system.status');
    expect(st.needsSetup).toBe(true);
    expect(st.licensed).toBe(false);
    expect(st.demo).toBe(false);
    expect(st.deviceId.startsWith(`${DEVICE_TOKEN_PREFIX}.`)).toBe(true);
    expect(st.about.productOf).toBe('A Product Of MERQO Online');
    expect(await code(svc.dispatch('system.setup', { instituteName: '', ownerName: 'X', password: OWNER_PW }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('system.setup', { instituteName: 'A', ownerName: 'X', password: 'short' }))).toBe('VALIDATION');
    const { instituteId } = await licensedOwner(svc);
    expect(instituteId).toBe('inst-main'); // licensed identity adopted
    const st2: any = await svc.dispatch('system.status');
    expect(st2.licensed).toBe(true);
    expect(st2.needsSetup).toBe(false);
    expect(st2.license.instituteName).toBe('Audit Coaching');
    expect(await code(svc.dispatch('system.setup', {
      instituteName: 'Again', ownerName: 'Y', username: 'owner2', password: OWNER_PW,
    }))).toBe('ALREADY_SETUP');
  });

  it('unlicensed device cannot use business methods even after setup+login (licence gate first)', async () => {
    const svc = makeService();
    await svc.dispatch('system.setup', {
      instituteName: 'No Licence Coaching', ownerName: 'Owner One', username: 'owner', password: OWNER_PW,
    });
    const login: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    expect(login.token).toBeTruthy();
    expect(await code(svc.dispatch('students.list', { _token: login.token }))).toBe('UNLICENSED');
    expect(await code(svc.dispatch('dashboard.summary', { _token: login.token }))).toBe('UNLICENSED');
    // activation afterwards (file content form) unlocks the same session
    const act: any = await svc.dispatch('system.activate', {
      content: `MERQO CM license\nLicense Key: ${licenseFor({ instituteId: 'whatever' })}\n`,
    });
    expect(act.activated).toBe(true);
    const list: any = await svc.dispatch('students.list', { _token: login.token });
    expect(list.total).toBe(0);
  });

  it('login rejects bad credentials generically, throttles, logout/expiry/deactivation invalidate', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    expect(await code(svc.dispatch('auth.login', { username: 'owner', password: 'WrongPass123' }))).toBe('UNAUTHORIZED');
    expect(await code(svc.dispatch('auth.login', { username: 'ghost', password: 'WrongPass123' }))).toBe('UNAUTHORIZED');
    expect(await code(svc.dispatch('auth.me', { _token: 'forged-token' }))).toBe('UNAUTHORIZED');
    expect(await code(svc.dispatch('students.list', {}))).toBe('UNAUTHORIZED');
    const me: any = await svc.dispatch('auth.me', { _token: token });
    expect(me.user.username).toBe('owner');
    expect(me.user.roleName).toBe('Owner');
    // expired session
    const l2: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    svc.db.prepare("UPDATE auth_sessions SET expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(me.user.id);
    expect(await code(svc.dispatch('auth.me', { _token: l2.token }))).toBe('UNAUTHORIZED');
    // logout invalidates
    const l3: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    await svc.dispatch('auth.logout', { _token: l3.token });
    expect(await code(svc.dispatch('auth.me', { _token: l3.token }))).toBe('UNAUTHORIZED');
    // throttling: 10 failures lock the username
    for (let i = 0; i < 10; i++) {
      await code(svc.dispatch('auth.login', { username: 'owner', password: 'WrongPass123' }));
    }
    expect(await code(svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW }))).toBe('LOCKED');
  });

  it('password change invalidates other sessions (baseline §2.12)', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const other: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    await svc.dispatch('auth.changePassword', {
      _token: token, currentPassword: OWNER_PW, newPassword: 'NewOwnerPass123',
    });
    expect(await code(svc.dispatch('auth.me', { _token: other.token }))).toBe('UNAUTHORIZED');
  });
});

// ---------------------------------------------------------------------------
describe('RBAC fail-closed', () => {
  async function roleUser(svc: MerqoCmService, ownerToken: string, name: string, permissions: any) {
    const role: any = await svc.dispatch('roles.create', { _token: ownerToken, name, permissions });
    await svc.dispatch('users.create', {
      _token: ownerToken, username: name.toLowerCase().replace(/\s+/g, ''), password: 'StaffPass123',
      name, role_id: role.id,
    });
    const login: any = await svc.dispatch('auth.login', {
      username: name.toLowerCase().replace(/\s+/g, ''), password: 'StaffPass123',
    });
    return { role, token: login.token as string };
  }

  it('unknown methods and missing permissions are rejected; view-only cannot mutate', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const viewer = await roleUser(svc, token, 'Viewer', { dashboard: ['view'], people: ['view'] });
    const list: any = await svc.dispatch('students.list', { _token: viewer.token });
    expect(list.total).toBe(0);
    expect(await code(svc.dispatch('students.create', { _token: viewer.token, name: 'X' }))).toBe('FORBIDDEN');
    expect(await code(svc.dispatch('students.remove', { _token: viewer.token, id: 'x' }))).toBe('FORBIDDEN');
    expect(await code(svc.dispatch('payments.list', { _token: viewer.token }))).toBe('FORBIDDEN');
    expect(await code(svc.dispatch('users.list', { _token: viewer.token }))).toBe('FORBIDDEN');
    expect(await code(svc.dispatch('settings.update', { _token: viewer.token, language: 'bn' }))).toBe('FORBIDDEN');
    expect(await code(svc.dispatch('backup.create', { _token: viewer.token }))).toBe('FORBIDDEN');
    // fail-closed on anything unmapped, however plausible it looks
    for (const m of ['frobnicate.list', 'students.frobnicate', 'system.frobnicate',
      'admin.everything', 'finance.frobnicate', 'academic.frobnicate', '']) {
      const c = await code(svc.dispatch(m, { _token: token }));
      expect(['UNKNOWN_METHOD', 'FORBIDDEN', 'NOT_IMPLEMENTED'], m).toContain(c);
    }
    // owner unknown method must not silently succeed either
    expect(await code(svc.dispatch('students.frobnicate', { _token: token }))).toBe('UNKNOWN_METHOD');
    // global search respects module permissions (viewer has no finance view)
    const stu: any = await svc.dispatch('students.create', { _token: token, name: 'Searchable Kid', phone: '01710000020' });
    await svc.dispatch('invoices.create', {
      _token: token, student_id: stu.id, invoice_no: 'INV-SECRET-1', amount: 100000, status: 'Unpaid',
    });
    const search: any = await svc.dispatch('search.global', { _token: viewer.token, q: 'INV-SECRET' });
    expect(search.total).toBe(0);
  });

  it('academic/finance/print delegates are reachable through dispatch', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const printed: any = await svc.dispatch('print.render', { _token: token, kind: 'payment-receipt', data: {} });
    expect(printed.html).toContain('@page{size:210mm 297mm');
    const fin: any = await svc.dispatch('finance.financeSummary', { _token: token });
    expect(fin).toBeTruthy();
    const att: any = await svc.dispatch('academic.attendanceAnalytics', { _token: token, from: today(), to: today() });
    expect(att).toBeTruthy();
  });

  it('mutating delegate methods require more than view (attendance bulk)', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const student: any = await svc.dispatch('students.create', {
      _token: token, name: 'Bulk Target', phone: '01710000001', status: 'Active',
    });
    const viewer = await roleUser(svc, token, 'AttViewer', { dashboard: ['view'], academic: ['view'], people: ['view'] });
    expect(await code(svc.dispatch('academic.attendanceBulk', {
      _token: viewer.token, date: today(), personType: 'Student',
      entries: [{ personId: student.id, status: 'Present' }],
    }))).toBe('FORBIDDEN');
    const att: any = await svc.dispatch('attendance.list', { _token: token });
    expect(att.total).toBe(0);
  });

  it('role/permission changes and deactivation apply immediately to live tokens', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const u = await roleUser(svc, token, 'Mutable', { dashboard: ['view'], people: ['view', 'create'] });
    const created: any = await svc.dispatch('students.create', { _token: u.token, name: 'By Mutable', phone: '01710000002' });
    expect(created.id).toBeTruthy();
    await svc.dispatch('roles.update', { _token: token, id: u.role.id, permissions: { dashboard: ['view'] } });
    expect(await code(svc.dispatch('students.list', { _token: u.token }))).toBe('FORBIDDEN');
    const users: any = await svc.dispatch('users.list', { _token: token });
    const target = users.rows.find((r: any) => r.username === 'mutable');
    expect(JSON.stringify(users)).not.toContain('password_hash');
    expect(JSON.stringify(users)).not.toContain('scrypt:');
    await svc.dispatch('users.update', { _token: token, id: target.id, active: false });
    expect(await code(svc.dispatch('auth.me', { _token: u.token }))).toBe('UNAUTHORIZED');
  });

  it('non-Owner cannot mint Owner, reset Owner password, or grant beyond own permissions (§2.12)', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    await svc.dispatch('users.create', {
      _token: token, username: 'admin1', password: 'AdminPass123', name: 'Admin One', role: 'Admin',
    });
    const admin: any = await svc.dispatch('auth.login', { username: 'admin1', password: 'AdminPass123' });
    expect.soft(await code(svc.dispatch('users.create', {
      _token: admin.token, username: 'evilowner', password: 'EvilPass123', name: 'Evil', role: 'Owner',
    }))).toBe('FORBIDDEN');
    const users: any = await svc.dispatch('users.list', { _token: token });
    const ownerRow = users.rows.find((r: any) => r.username === 'owner');
    expect.soft(await code(svc.dispatch('users.resetPassword', {
      _token: admin.token, id: ownerRow.id, password: 'PwnedPass123',
    }))).toBe('FORBIDDEN');
    // settings.get / users.list never disclose licence key or password hashes
    const settings: any = await svc.dispatch('settings.get', { _token: token });
    expect(JSON.stringify(settings)).not.toContain(LICENSE_PREFIX);
  });

  it('seed roles exist and Owner has every module/action', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const roles: any = await svc.dispatch('roles.list', { _token: token });
    const names = roles.rows.map((r: any) => r.name);
    for (const n of ['Owner', 'Admin', 'Branch Manager', 'Teacher', 'Accountant', 'Receptionist']) {
      expect(names).toContain(n);
    }
    const owner = roles.rows.find((r: any) => r.name === 'Owner');
    for (const m of roles.modules) expect(owner.permissions[m]).toContain('manage');
    // custom role sanitisation drops unknown modules/actions
    const custom: any = await svc.dispatch('roles.create', {
      _token: token, name: 'Sanitised', permissions: { people: ['view', 'fly'], nope: ['view'] },
    });
    expect(custom.permissions).toEqual({ people: ['view'] });
  });
});

// ---------------------------------------------------------------------------
describe('generic CRUD, validation and tenant isolation', () => {
  it('CRUD round-trip with search, soft-delete/restore, CSV export/import', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const s: any = await svc.dispatch('students.create', {
      _token: token, name: 'আরিফুল ইসলাম', roll: '001', phone: '01712345678', status: 'Active',
    });
    expect(s.institute_id).toBe('inst-main');
    const got: any = await svc.dispatch('students.get', { _token: token, id: s.id });
    expect(got.name).toBe('আরিফুল ইসলাম');
    const upd: any = await svc.dispatch('students.update', { _token: token, id: s.id, roll: '002' });
    expect(upd.roll).toBe('002');
    const found: any = await svc.dispatch('students.search', { _token: token, q: 'আরিফুল' });
    expect(found.total).toBe(1);
    const csv: any = await svc.dispatch('students.exportCsv', { _token: token });
    expect(csv.csv).toContain('আরিফুল ইসলাম');
    const imp: any = await svc.dispatch('students.importCsv', {
      _token: token, csv: 'name,phone,status\nImported Student,01812345678,Active\n,,\n',
    });
    expect(imp.created).toBe(1);
    await svc.dispatch('students.remove', { _token: token, id: s.id });
    expect(await code(svc.dispatch('students.get', { _token: token, id: s.id }))).toBe('NOT_FOUND');
    const restored: any = await svc.dispatch('students.restore', { _token: token, id: s.id });
    expect(restored.id).toBe(s.id);
    // audit trail recorded the mutations
    const audit: any = await svc.dispatch('audit.list', { _token: token, limit: 100 });
    const actions = audit.rows.map((r: any) => r.action);
    expect(actions).toContain('students.create');
    expect(actions).toContain('auth.login');
    // strong duplicate blocked unless forced
    expect(await code(svc.dispatch('students.create', {
      _token: token, name: 'আরিফুল ইসলাম', phone: '01712345678', status: 'Active',
    }))).toBe('DUPLICATE');
  });

  it('validation: required, select options, integer paisa, refs, real calendar dates', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    expect(await code(svc.dispatch('students.create', { _token: token, phone: '0171' }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('students.create', { _token: token, name: 'X', status: 'Bogus' }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('courses.create', { _token: token, name: 'X', course_fee: 100.5 }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('enrollments.create', { _token: token, student_id: 'missing-id' }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('students.create', {
      _token: token, name: 'Bad Date', dob: '2026-02-31', status: 'Active',
    }))).toBe('VALIDATION');
  });

  it('negative money never enters through generic CRUD (finance invariants)', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const s: any = await svc.dispatch('students.create', { _token: token, name: 'Payer', phone: '01710000003' });
    expect(await code(svc.dispatch('payments.create', {
      _token: token, student_id: s.id, amount: -50000, method: 'Cash', date: today(), status: 'Completed',
    }))).toBe('VALIDATION');
    expect(await code(svc.dispatch('invoices.create', {
      _token: token, student_id: s.id, amount: 100000, paid: 200000, status: 'Paid',
    }))).toBe('VALIDATION');
  });

  it('Bengali-digit input is accepted and normalised (phone/money/number)', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const s: any = await svc.dispatch('students.create', {
      _token: token, name: 'বাংলা ইনপুট', phone: '০১৭১২৩৪৫৬৭৮', status: 'Active',
    });
    expect(String(s.phone).replace(/\D/g, '')).toContain('01712345678');
    const course: any = await svc.dispatch('courses.create', {
      _token: token, name: 'BN Digits Course', capacity: '৪০', monthly_fee: '২০০০০০',
    });
    expect(course.capacity).toBe(40);
    expect(course.monthly_fee).toBe(200000);
  });

  it('tenant isolation: second institute cannot read/write/search/export first institute data', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const mine: any = await svc.dispatch('students.create', {
      _token: token, name: 'TenantAlpha Unique', phone: '01710000004', status: 'Active',
    });
    // second tenant inserted directly (setup only ever creates one institute)
    const now = new Date().toISOString();
    svc.db.prepare(`INSERT INTO institutes(id,name,owner_name,created_at,updated_at) VALUES(?,?,?,?,?)`)
      .run('inst-other', 'Other Coaching', 'Other Owner', now, now);
    const roles = ensureRoles(svc.db, 'inst-other');
    svc.db.prepare(`INSERT INTO users(id,institute_id,username,password_hash,name,role_id,active,created_at,updated_at)
      VALUES(?,?,?,?,?,?,1,?,?)`).run('other-owner', 'inst-other', 'otherowner',
      hashPassword('OtherPass123'), 'Other Owner', roles.Owner, now, now);
    const other: any = await svc.dispatch('auth.login', { username: 'otherowner', password: 'OtherPass123' });
    const list: any = await svc.dispatch('students.list', { _token: other.token });
    expect(list.total).toBe(0);
    expect(await code(svc.dispatch('students.get', { _token: other.token, id: mine.id }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('students.update', { _token: other.token, id: mine.id, name: 'Hijack' }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('students.remove', { _token: other.token, id: mine.id }))).toBe('NOT_FOUND');
    const search: any = await svc.dispatch('search.global', { _token: other.token, q: 'TenantAlpha' });
    expect(search.total).toBe(0);
    const csv: any = await svc.dispatch('students.exportCsv', { _token: other.token });
    expect(csv.csv).not.toContain('TenantAlpha');
    const dash: any = await svc.dispatch('dashboard.summary', { _token: other.token });
    expect(dash.counts.studentsTotal).toBe(0);
    const insts: any = await svc.dispatch('institutes.list', { _token: other.token });
    expect(insts.rows.map((r: any) => r.id)).toEqual(['inst-other']);
    // cross-tenant reference rejected
    expect(await code(svc.dispatch('enrollments.create', { _token: other.token, student_id: mine.id }))).toBe('VALIDATION');
    // users/roles of other tenant invisible
    const users: any = await svc.dispatch('users.list', { _token: other.token });
    expect(users.rows.map((r: any) => r.username)).toEqual(['otherowner']);
  });

  it('branch scope: restricted user cannot see, move, search or dashboard other-branch data', async () => {
    const svc = makeService();
    const { token, branchId } = await licensedOwner(svc);
    const branch2: any = await svc.dispatch('branches.create', { _token: token, name: 'Branch Two', status: 'Active' });
    const inB2: any = await svc.dispatch('students.create', {
      _token: token, name: 'BranchTwoSecret', phone: '01710000005', branch_id: branch2.id, status: 'Active',
    });
    const inB1: any = await svc.dispatch('students.create', {
      _token: token, name: 'BranchOneKid', phone: '01710000006', branch_id: branchId, status: 'Active',
    });
    await svc.dispatch('students.create', {
      _token: token, name: 'BranchTwoSecond', phone: '01710000015', branch_id: branch2.id, status: 'Active',
    });
    await svc.dispatch('users.create', {
      _token: token, username: 'reception1', password: 'StaffPass123', name: 'Reception One',
      role: 'Receptionist', branch_id: branchId,
    });
    const rec: any = await svc.dispatch('auth.login', { username: 'reception1', password: 'StaffPass123' });
    const list: any = await svc.dispatch('students.list', { _token: rec.token });
    expect(list.rows.map((r: any) => r.id)).toContain(inB1.id);
    expect(list.rows.map((r: any) => r.id)).not.toContain(inB2.id);
    expect(await code(svc.dispatch('students.get', { _token: rec.token, id: inB2.id }))).toBe('NOT_FOUND');
    expect(await code(svc.dispatch('students.create', {
      _token: rec.token, name: 'Sneak', branch_id: branch2.id,
    }))).toBe('FORBIDDEN');
    // Branch Manager has people edit, so only branch scope can stop these:
    await svc.dispatch('users.create', {
      _token: token, username: 'manager1', password: 'StaffPass123', name: 'Manager One',
      role: 'Branch Manager', branch_id: branchId,
    });
    const mgr: any = await svc.dispatch('auth.login', { username: 'manager1', password: 'StaffPass123' });
    // global search must respect branch scope
    const search: any = await svc.dispatch('search.global', { _token: mgr.token, q: 'BranchTwoSecret' });
    expect.soft(search.total).toBe(0);
    // dashboard branch override must not escape scope (scoped total is 1, branch2 has 2)
    const dash: any = await svc.dispatch('dashboard.summary', { _token: mgr.token, branch_id: branch2.id });
    expect.soft(dash.counts.studentsTotal).toBe(1);
    // update must not move a record out of scope
    expect.soft(await code(svc.dispatch('students.update', {
      _token: mgr.token, id: inB1.id, branch_id: branch2.id,
    }))).toBe('FORBIDDEN');
  });
});

// ---------------------------------------------------------------------------
describe('demo mode is server-side view-only', () => {
  const MUTATING = [
    ...ENTITIES.flatMap((e) => [`${e.key}.create`, `${e.key}.update`, `${e.key}.remove`, `${e.key}.importCsv`]),
    'users.create', 'users.update', 'users.remove', 'users.resetPassword',
    'roles.create', 'roles.update', 'roles.remove',
    'settings.update', 'settings.setModule', 'settings.uploadLogo', 'settings.removeLogo',
    'backup.create', 'backup.restore', 'backup.delete', 'backup.export',
    'branch.export', 'branch.import', 'branches.export', 'branches.import',
    'lan.startHost', 'lan.stopHost', 'lan.connect', 'lan.disconnect', 'lan.test',
    'system.setup', 'system.setupInstitute', 'system.activate', 'auth.changePassword',
    'academic.transitionStudent', 'academic.attendanceBulk', 'academic.bulkMarkAttendance',
    'academic.markBatchPresent', 'academic.recordMarks', 'academic.buildQuestionPaper',
    'academic.startMcqAttempt', 'academic.submitMcqAttempt', 'academic.issueCertificate',
    'academic.revokeCertificate', 'academic.transferStudent', 'academic.mergeBatches',
    'academic.splitBatch',
    'finance.createInvoice', 'finance.generateMonthlyInvoices', 'finance.collectPayment',
    'finance.applyWaiver', 'finance.applyDiscount', 'finance.applyFine', 'finance.applyAdjustment',
    'finance.refundPayment', 'finance.reversePayment', 'finance.cancelInvoice',
    'finance.recordExpense', 'finance.recordIncome', 'finance.reverseExpense',
    'finance.generatePayroll', 'finance.payPayroll', 'finance.paySalaryAdvance',
    'finance.transferBetweenAccounts', 'finance.dailyClosing', 'finance.reconcileAdjustment',
    'finance.ensureAccounts',
  ];

  it('every mutating method returns DEMO_READ_ONLY and data/audit are unchanged', async () => {
    const svc = makeService({ demo: true });
    const count = (t: string) => Number((svc.db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c);
    const before = { students: count('students'), audit: count('audit_log'), sessions: count('auth_sessions') };
    expect(before.students).toBeGreaterThan(0);
    for (const m of MUTATING) {
      const c = await code(svc.dispatch(m, { _token: 'forged', id: 'x', name: 'X' }));
      expect(c, m).toBe('DEMO_READ_ONLY');
    }
    expect(count('students')).toBe(before.students);
    expect(count('audit_log')).toBe(before.audit);
    expect(count('auth_sessions')).toBe(before.sessions);
  });

  it('demo reads work without login: status, dashboard, list, search, print, export', async () => {
    const svc = makeService({ demo: true });
    const st: any = await svc.dispatch('system.status');
    expect(st.demo).toBe(true);
    expect(st.readOnly).toBe(true);
    expect(st.needsSetup).toBe(false);
    expect(st.institute.name).toBe(DEMO_INSTITUTE_NAME);
    const login: any = await svc.dispatch('auth.login', { username: 'anyone', password: 'anything' });
    expect(login.readOnly).toBe(true);
    const dash: any = await svc.dispatch('dashboard.summary');
    expect(dash.counts.students).toBeGreaterThan(0);
    const students: any = await svc.dispatch('students.list', { pageSize: 5 });
    expect(students.rows.length).toBe(5);
    const search: any = await svc.dispatch('search.global', { q: 'Ariful' });
    expect(search.total).toBeGreaterThan(0);
    const csv: any = await svc.dispatch('students.exportCsv');
    expect(csv.csv).toContain('Ariful');
    // answer key stays permission-gated even in demo
    expect(await code(svc.dispatch('print.render', { kind: 'answer-key', data: {} }))).toBe('FORBIDDEN');
    // unknown read-shaped method still fail-closed
    expect(await code(svc.dispatch('frobnicate.list'))).toBe('UNKNOWN_METHOD');
    const printed: any = await svc.dispatch('print.render', { kind: 'payment-receipt', data: {} });
    expect(printed.html).toContain('@page{size:210mm 297mm');
  });
});

// ---------------------------------------------------------------------------
describe('licensing MERQCM1 sign/verify/tamper/file parse', () => {
  it('round-trips, binds device, rejects tamper/wrong key/wrong prefix/expiry', () => {
    const key = licenseFor();
    expect(key.startsWith(`${LICENSE_PREFIX}.`)).toBe(true);
    const ok = verifyLicense(key, device(), { publicKeyPem: keys.publicKeyPem });
    expect(ok.valid).toBe(true);
    expect(ok.payload?.instituteId).toBe('inst-main');
    expect(ok.payload?.expiresAt).toBeNull();
    // tampered payload (re-encoded, original signature)
    const { payload, signature } = parseLicense(key);
    const forged = `${LICENSE_PREFIX}.${Buffer.from(canonicalJson({ ...payload, instituteName: 'Forged' })).toString('base64url')}.${signature.toString('base64url')}`;
    expect(verifyLicense(forged, device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    // tampered signature
    const parts = key.split('.');
    const badSig = `${parts[0]}.${parts[1]}.${Buffer.alloc(64, 7).toString('base64url')}`;
    expect(verifyLicense(badSig, device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    // other vendor keypair cannot mint
    const other = generateKeyPair();
    const alien = generateLicense({
      instituteId: 'inst-main', instituteName: 'Audit Coaching', ownerName: 'Owner One',
      deviceFingerprint: FINGERPRINT, type: 'lifetime',
    }, other.privateKeyPem);
    expect(verifyLicense(alien, device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    // wrong device, no fuzzy components
    expect(verifyLicense(key, { fingerprint: hex('other-pc') }, { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    // ES prefix is not a CM licence
    expect(verifyLicense(key.replace(LICENSE_PREFIX, 'MERQ1'), device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    expect(verifyLicense('not-a-key', device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    expect(verifyLicense('', device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(false);
    // term expiry
    const term = licenseFor({ type: 'term', expiresAt: new Date(Date.now() + 86400_000).toISOString() });
    expect(verifyLicense(term, device(), { publicKeyPem: keys.publicKeyPem }).valid).toBe(true);
    expect(verifyLicense(term, device(), {
      publicKeyPem: keys.publicKeyPem, now: new Date(Date.now() + 2 * 86400_000),
    }).valid).toBe(false);
    expect(() => licenseFor({ type: 'term', expiresAt: '2020-01-01T00:00:00.000Z' })).toThrow();
    // canonical JSON is key-order independent
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it('private key store encrypts/decrypts; wrong passphrase fails', () => {
    const enc = encryptPrivateKey(keys.privateKeyPem, 'correct horse battery');
    expect(JSON.stringify(enc)).not.toContain('PRIVATE KEY');
    expect(decryptPrivateKey(enc, 'correct horse battery')).toBe(keys.privateKeyPem);
    expect(() => decryptPrivateKey(enc, 'wrong passphrase')).toThrow();
    expect(() => encryptPrivateKey(keys.privateKeyPem, 'short')).toThrow();
  });

  it('license file parsing: plain, labelled, wrapped, JSON, BOM, absent', () => {
    const key = licenseFor();
    expect(extractLicenseKey(key)).toBe(key);
    expect(extractLicenseKey(`\uFEFFLicense Key: ${key}\nInstitute: Audit Coaching\n`)).toBe(key);
    const wrapped = key.replace(/(.{40})/g, '$1\n');
    expect(extractLicenseKey(wrapped)).toBe(key);
    expect(extractLicenseKey(JSON.stringify({ licenseKey: key }))).toBe(key);
    expect(extractLicenseKey(JSON.stringify({ nested: [{ note: `key is ${key}` }] }))).toBe(key);
    expect(extractLicenseKey('no licence here')).toBeNull();
    expect(extractLicenseKey('')).toBeNull();
    expect(extractLicenseKey(null)).toBeNull();
    expect(parseLicenseFileContent(key)).toMatchObject({ licenseKey: key, prefix: LICENSE_PREFIX, legacy: false });
  });

  it('service license.parseFile previews without activating; wrong-device activation rejected', async () => {
    const svc = makeService();
    const parsed: any = await svc.dispatch('license.parseFile', { content: `Key: ${licenseFor()}` });
    expect(parsed.valid).toBe(true);
    expect(parsed.license.instituteName).toBe('Audit Coaching');
    const st: any = await svc.dispatch('system.status');
    expect(st.licensed).toBe(false); // preview did not activate
    const wrongDevice = licenseFor({ deviceFingerprint: hex('someone-elses-pc'), deviceComponents: undefined });
    expect(await code(svc.dispatch('system.activate', { licenseKey: wrongDevice }))).toBe('INVALID_LICENSE');
    expect(await code(svc.dispatch('license.parseFile', { content: 'garbage' }))).toBe('INVALID_LICENSE');
  });
});

describe('fingerprint fuzzy matching', () => {
  const payload = (over: any = {}) => ({
    v: 1, licenseId: 'l1', instituteId: 'i1', instituteName: 'A', businessId: 'i1',
    businessName: 'A', ownerName: 'O', deviceFingerprint: FINGERPRINT,
    deviceComponents: { ...COMPONENTS }, type: 'lifetime',
    issuedAt: new Date().toISOString(), expiresAt: null, ...over,
  }) as any;

  it('exact match passes; two distinct strong components pass; anything less fails', () => {
    expect(deviceMatches(payload(), device())).toBe(true);
    // fingerprint changed (one identifier replaced) but 3 strong components remain
    expect(deviceMatches(payload(), {
      fingerprint: hex('changed'),
      components: { systemUuid: COMPONENTS.systemUuid, motherboardSerial: COMPONENTS.motherboardSerial, biosSerial: hex('new-bios') },
    })).toBe(true);
    // only one strong component
    expect(deviceMatches(payload(), {
      fingerprint: hex('changed'), components: { systemUuid: COMPONENTS.systemUuid },
    })).toBe(false);
    // same hash under two names counts once
    expect(deviceMatches(payload({ deviceComponents: { systemUuid: COMPONENTS.systemUuid, biosSerial: COMPONENTS.systemUuid } }), {
      fingerprint: hex('changed'),
      components: { systemUuid: COMPONENTS.systemUuid, biosSerial: COMPONENTS.systemUuid },
    })).toBe(false);
    // cross-name match does not count
    expect(deviceMatches(payload(), {
      fingerprint: hex('changed'),
      components: { biosSerial: COMPONENTS.systemUuid, motherboardSerial: COMPONENTS.biosSerial },
    })).toBe(false);
    // weak identifiers never count
    expect(deviceMatches(payload({
      deviceComponents: { processorId: hex('cpu'), hostFallback: hex('host'), systemUuid: COMPONENTS.systemUuid },
    }), {
      fingerprint: hex('changed'),
      components: { processorId: hex('cpu'), hostFallback: hex('host'), systemUuid: COMPONENTS.systemUuid },
    })).toBe(false);
    // placeholder-serial hashes are not evidence
    const placeholder = (name: string, v: string) =>
      createHash('sha256').update(`merqo-cm-component:${name}:${v}`).digest('hex');
    expect(deviceMatches(payload({
      deviceComponents: {
        systemUuid: placeholder('systemUuid', '00000000-0000-0000-0000-000000000000'),
        motherboardSerial: placeholder('motherboardSerial', 'to be filled by o.e.m.'),
      },
    }), {
      fingerprint: hex('changed'),
      components: {
        systemUuid: placeholder('systemUuid', '00000000-0000-0000-0000-000000000000'),
        motherboardSerial: placeholder('motherboardSerial', 'to be filled by o.e.m.'),
      },
    })).toBe(false);
    // legacy bare hash list needs two distinct strong hashes
    expect(deviceMatches(payload({ deviceComponents: [COMPONENTS.systemUuid, COMPONENTS.biosSerial] }), {
      fingerprint: hex('changed'), components: { ...COMPONENTS },
    })).toBe(true);
    expect(deviceMatches(payload({ deviceComponents: [COMPONENTS.systemUuid, COMPONENTS.systemUuid] }), {
      fingerprint: hex('changed'), components: { ...COMPONENTS },
    })).toBe(false);
  });

  it('identifier sanitisation and device token round-trip', () => {
    for (const junk of ['', 'To be filled by O.E.M.', 'Default string', '00000000-0000-0000-0000-000000000000',
      'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF', '0123456789', 'unknown', 'aaaa']) {
      expect(sanitiseIdentifier(junk), junk).toBeNull();
    }
    expect(sanitiseIdentifier('  ABC-123-XYZ ')).toBe('abc-123-xyz');
    const token = encodeDeviceId(device());
    expect(token.startsWith(`${DEVICE_TOKEN_PREFIX}.`)).toBe(true);
    expect(parseDeviceId(token)).toEqual({ fingerprint: FINGERPRINT, components: COMPONENTS });
    expect(parseDeviceId(FINGERPRINT)).toEqual({ fingerprint: FINGERPRINT, components: {} });
    // truncated display ID is not enough to bind a licence
    expect(parseDeviceId(formatDeviceId(FINGERPRINT))).toBeNull();
    expect(parseDeviceId('hello')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe('LAN host/client and idempotency', () => {
  it('client proxies to host; idempotent retry creates once; conflict rejected', async () => {
    const host = makeService();
    const { token } = await licensedOwner(host);
    const started: any = await host.dispatch('lan.startHost', { _token: token, port: 0 });
    expect(started.hosting).toBe(true);
    expect(started.trustedNetworkWarning).toBe(true);
    const port = started.hostPort as number;
    expect(port).toBeGreaterThan(0);

    const client = makeService();
    const clientOwner = await licensedOwner(client); // local setup+login currently required before connecting
    const connected: any = await client.dispatch('lan.connect', { _token: clientOwner.token, host: '127.0.0.1', port });
    expect(connected.mode).toBe('client');
    // login is proxied to the host (client DB has no users)
    const login: any = await client.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    const params = {
      _token: login.token, _idem: 'lan-retry-1', name: 'LAN Student', phone: '01710000007', status: 'Active',
    };
    const first: any = await client.dispatch('students.create', params);
    const retry: any = await client.dispatch('students.create', params);
    expect(retry.id).toBe(first.id);
    const onHost: any = await host.dispatch('students.list', { _token: token, q: 'LAN Student' });
    expect(onHost.total).toBe(1);
    expect(await code(client.dispatch('students.create', { ...params, name: 'Different Data' })))
      .toBe('IDEMPOTENCY_CONFLICT');
    await client.dispatch('lan.disconnect', { _token: clientOwner.token });
    await host.dispatch('lan.stopHost', { _token: token });
  });

  it('fresh client PC (activated, no local institute/user) can connect then log in on host', async () => {
    const host = makeService();
    const { token } = await licensedOwner(host);
    const started: any = await host.dispatch('lan.startHost', { _token: token, port: 0 });
    const client = makeService();
    await client.dispatch('system.activate', { licenseKey: licenseFor() });
    const connected: any = await client.dispatch('lan.connect', { host: '127.0.0.1', port: started.hostPort });
    expect(connected.mode).toBe('client');
    const login: any = await client.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    expect(login.token).toBeTruthy();
    await client.dispatch('lan.disconnect');
    await host.dispatch('lan.stopHost', { _token: token });
  });

  it('host-only methods are blocked over LAN, including aliases', async () => {
    const host = makeService();
    const { token } = await licensedOwner(host);
    const started: any = await host.dispatch('lan.startHost', { _token: token, port: 0 });
    const port = started.hostPort as number;
    for (const m of ['backup.create', 'backup.restore', 'lan.startHost', 'system.setup',
      'system.activate', 'branch.export', 'branch.import', 'branches.export', 'branches.import']) {
      expect(LAN_BLOCKED(m), m).toBe(true);
      expect(await code(lanRpc('127.0.0.1', port, m, { _token: token, passphrase: 'longenough1' })), m)
        .toBe('HOST_ONLY');
    }
    await host.dispatch('lan.stopHost', { _token: token });
  });

  it('unauthenticated LAN status is minimal (no device token / licence / institute dump)', async () => {
    const host = makeService();
    const { token } = await licensedOwner(host);
    const started: any = await host.dispatch('lan.startHost', { _token: token, port: 0 });
    const port = started.hostPort as number;
    const st: any = await lanRpc('127.0.0.1', port, 'system.status', {});
    expect(st.deviceId).toBeUndefined();
    expect(st.license).toBeFalsy();
    expect(st.institute).toBeFalsy();
    await host.dispatch('lan.stopHost', { _token: token });
  });

  it('local idempotency is scoped per user', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const p = { _token: token, _idem: 'same-key', name: 'Idem One', phone: '01710000008' };
    const a: any = await svc.dispatch('students.create', p);
    const b: any = await svc.dispatch('students.create', p);
    expect(b.id).toBe(a.id);
    await svc.dispatch('users.create', {
      _token: token, username: 'admin2', password: 'AdminPass123', name: 'Admin Two', role: 'Admin',
    });
    const admin: any = await svc.dispatch('auth.login', { username: 'admin2', password: 'AdminPass123' });
    const c: any = await svc.dispatch('students.create', {
      _token: admin.token, _idem: 'same-key', name: 'Idem Two', phone: '01710000009',
    });
    expect(c.id).not.toBe(a.id);
  });
});

// ---------------------------------------------------------------------------
describe('backup and restore', () => {
  it('create/verify/restore round-trip; tampered manifest and garbage rejected', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const keep: any = await svc.dispatch('students.create', { _token: token, name: 'Keep Me', phone: '01710000010' });
    const backup: any = await svc.dispatch('backup.create', { _token: token });
    expect(backup.filename).toMatch(/^merqo-cm-backup-.*\.db$/);
    expect(backup.sha256).toMatch(/^[0-9a-f]{64}$/);
    const verify: any = await svc.dispatch('backup.verify', { _token: token, id: backup.id });
    expect(verify.ok).toBe(true);
    expect(verify.sha256Matches).toBe(true);
    const list: any = await svc.dispatch('backup.list', { _token: token });
    expect(list.total).toBe(1);
    // mutate after backup, then restore (sleep avoids the same-second
    // filename collision proven by the next test)
    await new Promise((r) => setTimeout(r, 1100));
    await svc.dispatch('students.remove', { _token: token, id: keep.id });
    const extra: any = await svc.dispatch('students.create', { _token: token, name: 'After Backup', phone: '01710000011' });
    const restored: any = await svc.dispatch('backup.restore', { _token: token, id: backup.id });
    expect(restored.restored).toBe(true);
    expect(restored.safetyCopy).toBeTruthy();
    const relogin: any = await svc.dispatch('auth.login', { username: 'owner', password: OWNER_PW });
    const back: any = await svc.dispatch('students.get', { _token: relogin.token, id: keep.id });
    expect(back.name).toBe('Keep Me');
    expect(await code(svc.dispatch('students.get', { _token: relogin.token, id: extra.id }))).toBe('NOT_FOUND');
    // garbage restore rejected, current data intact
    expect(await code(svc.dispatch('backup.restore', {
      _token: relogin.token, contentBase64: Buffer.from('not a database').toString('base64'),
    }))).toBe('INVALID_BACKUP');
    // tampered backup file fails SHA verification
    const b2: any = await svc.dispatch('backup.create', { _token: relogin.token });
    fs.appendFileSync(b2.path, 'tamper');
    const v2: any = await svc.dispatch('backup.verify', { _token: relogin.token, id: b2.id });
    expect(v2.ok).toBe(false);
    expect(v2.sha256Matches).toBe(false);
  });

  it('two backups in the same second are distinct files; neither overwrites the other', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    await svc.dispatch('students.create', { _token: token, name: 'First State', phone: '01710000013' });
    const b1: any = await svc.dispatch('backup.create', { _token: token });
    await svc.dispatch('students.create', { _token: token, name: 'Second State', phone: '01710000014' });
    const b2: any = await svc.dispatch('backup.create', { _token: token });
    expect(b2.filename).not.toBe(b1.filename);
    expect(b2.path).not.toBe(b1.path);
    const v1: any = await svc.dispatch('backup.verify', { _token: token, id: b1.id });
    expect(v1.ok).toBe(true);
    expect(v1.sha256Matches).toBe(true);
  });

  it('backup copies carry no live sessions, idempotency, login attempts or licence binding', async () => {
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    await svc.dispatch('students.create', { _token: token, _idem: 'bk-1', name: 'Bk', phone: '01710000012' });
    const backup: any = await svc.dispatch('backup.create', { _token: token });
    const copy = new DatabaseSync(backup.path, { readOnly: true });
    try {
      for (const t of ['auth_sessions', 'idempotency', 'login_attempts', 'license_binding']) {
        const c = Number((copy.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c);
        expect(c, t).toBe(0);
      }
    } finally { copy.close(); }
  });
});

// ---------------------------------------------------------------------------
describe('global search and dashboard aggregates vs seed', () => {
  it('search finds across entities, respects RBAC modules, treats %/_ literally', async () => {
    const svc = makeService({ demo: true });
    const byName: any = await svc.dispatch('search.global', { q: 'Ariful' });
    expect(byName.results.some((r: any) => r.entity === 'students')).toBe(true);
    const byInvoice: any = await svc.dispatch('search.global', { q: 'INV-' });
    expect(byInvoice.results.some((r: any) => r.entity === 'invoices')).toBe(true);
    const empty: any = await svc.dispatch('search.global', { q: '   ' });
    expect(empty.total).toBe(0);
    // LIKE wildcards must not dump the database
    const wild: any = await svc.dispatch('search.global', { q: '%' });
    expect(wild.total).toBe(0);
    const wildList: any = await svc.dispatch('students.list', { q: '%' });
    expect(wildList.total).toBe(0);
  });

  it('dashboard aggregates equal independent recomputation from the seeded DB', async () => {
    const svc = makeService({ demo: true });
    const dash: any = await svc.dispatch('dashboard.summary');
    const one = (sql: string, ...a: any[]) => Number((svc.db.prepare(sql).get(...a) as any)?.v ?? 0);
    const month = today().slice(0, 7);
    // known seed shape (seed.ts): 24 students (23 Active), 6 teachers, 4 staff,
    // 4 batches, 5 courses, 2 branches, 2 published notices, 2 upcoming exams (today + model test)
    expect(dash.counts.students).toBe(23);
    expect(dash.counts.studentsTotal).toBe(24);
    expect(dash.counts.teachers).toBe(6);
    expect(dash.counts.staff).toBe(4);
    expect(dash.counts.batches).toBe(4);
    expect(dash.counts.courses).toBe(5);
    expect(dash.counts.branches).toBe(2);
    expect(dash.counts.notices).toBe(2);
    expect(dash.counts.upcomingExams).toBe(2);
    expect(dash.counts.enquiriesNew).toBe(5);
    expect(dash.finance.billedThisMonth).toBe(one(
      `SELECT COALESCE(SUM(amount-discount+fine),0) v FROM invoices WHERE deleted_at IS NULL AND period=?`, month));
    expect(dash.finance.collectedThisMonth).toBe(one(
      `SELECT COALESCE(SUM(amount),0) v FROM payments WHERE deleted_at IS NULL AND status='Completed' AND substr(date,1,7)=?`, month));
    expect(dash.finance.collectedToday).toBe(one(
      `SELECT COALESCE(SUM(amount),0) v FROM payments WHERE deleted_at IS NULL AND status='Completed' AND date=?`, today()));
    expect(dash.finance.dueTotal).toBe(one(
      `SELECT COALESCE(SUM(MAX(amount-discount+fine-paid,0)),0) v FROM invoices
       WHERE deleted_at IS NULL AND status IN ('Unpaid','Partial')`));
    expect(dash.finance.expensesThisMonth).toBe(one(
      `SELECT COALESCE(SUM(amount),0) v FROM expenses WHERE deleted_at IS NULL AND kind='Expense' AND substr(date,1,7)=?`, month));
    expect(dash.finance.netThisMonth).toBe(dash.finance.collectedThisMonth - dash.finance.expensesThisMonth);
    expect(dash.attendanceToday.total).toBe(one(
      `SELECT COUNT(*) v FROM attendance WHERE deleted_at IS NULL AND date=? AND person_type='Student'`, today()));
    expect(dash.monthlySeries).toHaveLength(6);
    expect(dash.attendanceSeries).toHaveLength(7);
    expect(dash.monthlySeries[5].month).toBe(month);
    expect(dash.enrollmentByCourse.reduce((s: number, r: any) => s + Number(r.students), 0)).toBe(24);
    // seed finance sanity: no invoice is paid beyond its net billed amount
    // (overpayment would be an unrecorded advance — billed≠collected≠advance)
    const overpaid = one(`SELECT COUNT(*) v FROM invoices WHERE deleted_at IS NULL
      AND paid > amount - discount + fine`);
    expect(overpaid).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('i18n parity, BN digits, payment order, print and theme rules', () => {
  const srcFiles = (): string[] => {
    const root = path.join(process.cwd(), 'src');
    const out: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|css)$/.test(e.name)) out.push(p);
      }
    };
    walk(root);
    return out;
  };
  const codeLines = (file: string): string[] =>
    fs.readFileSync(file, 'utf8').split('\n')
      .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l));

  it('EN/BN dictionaries have exact key parity and non-empty values (app + generator)', () => {
    for (const dicts of [DICTS, LICENSE_DICTS]) {
      expect(Object.keys(dicts.bn).sort()).toEqual(Object.keys(dicts.en).sort());
      for (const [k, v] of Object.entries(dicts.bn)) expect(String(v).trim(), k).not.toBe('');
      for (const [k, v] of Object.entries(dicts.en)) expect(String(v).trim(), k).not.toBe('');
    }
    // every entity + field label exists in both languages, BN in Bengali script
    for (const e of ENTITIES) {
      expect(e.en.trim(), e.key).not.toBe('');
      expect(e.bn, e.key).toMatch(/[\u0980-\u09FF]/);
      for (const f of e.fields) {
        expect(f.en.trim(), `${e.key}.${f.key}`).not.toBe('');
        expect(f.bn, `${e.key}.${f.key}`).toMatch(/[\u0980-\u09FF]/);
      }
    }
  });

  it('BN mode is fully Bengali digits; EN mode has no Bengali digits', () => {
    const bnWithLatinDigits = Object.entries(DICTS.bn)
      .filter(([, v]) => /[0-9]/.test(String(v))).map(([k]) => k);
    expect(bnWithLatinDigits).toEqual([]);
    expect(fmtNum(1234567, 'bn')).not.toMatch(/[0-9]/);
    expect(fmtNum(1234567, 'bn')).toMatch(/[\u09E6-\u09EF]/);
    expect(fmtMoney(123456789, 'bn')).not.toMatch(/[0-9]/);
    expect(fmtMoney(123456789, 'en')).toContain('৳');
    expect(fmtMoney(-50000, 'en')).toMatch(/^-৳/);
    expect(fmtDate('2026-12-21', 'bn')).not.toMatch(/[0-9]/);
    expect(fmtDate('2026-12-21', 'en')).not.toMatch(/[\u09E6-\u09EF]/);
    expect(fmtTime('16:30', 'bn')).not.toMatch(/[0-9]/);
  });

  it('every select option has a Bengali label (no English enum leakage in BN mode)', () => {
    const allowLatin = new Set(['SSC', 'HSC', 'IELTS', 'MCQ', 'bKash', 'Nagad', 'Rocket', 'Upay']);
    const missing = new Set<string>();
    for (const e of ENTITIES) for (const f of e.fields) {
      for (const o of f.options ?? []) {
        if (allowLatin.has(o)) continue;
        if (!/[\u0980-\u09FF]/.test(optionLabel(o, 'bn'))) missing.add(o);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });

  it('payment methods are in the exact contract order everywhere', () => {
    const order = ['Cash', 'Bank', 'Card', 'bKash', 'Nagad', 'Rocket', 'Upay', 'Other MFS'];
    expect([...PAYMENT_METHODS]).toEqual(order);
    expect([...FINANCE_PAYMENT_METHODS]).toEqual(order);
    for (const e of ENTITIES) for (const f of e.fields) {
      if (f.options && f.options.some((o) => order.includes(o)) && f.key !== 'category') {
        expect(f.options, `${e.key}.${f.key}`).toEqual(order);
      }
    }
  });

  it('no ID cards anywhere: no print kind, no UI/entity strings, render rejects', () => {
    expect(PRINT_KINDS.some((k) => /id[-_ ]?card/i.test(k))).toBe(false);
    expect(() => renderPrintDocument('id-card' as any, {}, {})).toThrow();
    expect(() => renderPrintDocument('student-id-card' as any, {}, {})).toThrow();
    const hits: string[] = [];
    for (const file of srcFiles()) {
      for (const line of codeLines(file)) {
        if (/id[-_ ]card/i.test(line)) hits.push(`${path.relative(process.cwd(), file)}: ${line.trim()}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('A4-only printing: every kind is 210x297 or 297x210, no thermal geometry in src', () => {
    expect(PRINT_KINDS).toHaveLength(32);
    for (const kind of PRINT_KINDS) {
      const html = renderPrintDocument(kind, {}, { authorized: true });
      expect(html, kind).toMatch(/@page\{size:(210mm 297mm|297mm 210mm);margin:/);
      expect(html, kind).not.toMatch(/58mm|80mm|48mm|72mm/);
    }
    const hits: string[] = [];
    for (const file of srcFiles()) {
      for (const line of codeLines(file)) {
        if (/thermal|58mm|80mm/i.test(line)) hits.push(`${path.relative(process.cwd(), file)}: ${line.trim()}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('light-only: no dark theme in renderer, settings reject dark', async () => {
    const hits: string[] = [];
    for (const file of srcFiles()) {
      for (const line of codeLines(file)) {
        if (/data-theme=["']dark["']|\[data-theme="dark"\]|'dark'|"dark"/.test(line)
          && /theme/i.test(line)) {
          hits.push(`${path.relative(process.cwd(), file)}: ${line.trim()}`);
        }
      }
    }
    expect(hits).toEqual([]);
    const svc = makeService();
    const { token } = await licensedOwner(svc);
    const after: any = await svc.dispatch('settings.update', { _token: token, theme: 'dark' });
    expect(after.theme).toBe('light');
  });
});
