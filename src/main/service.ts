// MERQO Coaching Management Suite — core service layer (Electron-free).
// dispatch(method, params, ctx): params._token carries the session token.
// RBAC is fail-closed: every method maps to [module, action] (explicit table
// + generic entity/delegate rules); unknown methods are rejected.
// Demo build: no login, view-only — enforced here server-side, not in UI.
// Delegates: ./academic, ./finance, ./print are static imports (D-01) so
// dispatch behaves identically in the packaged CJS bundle, Vitest/ESM and
// typecheck; explicit mappings below adapt dispatch params to their shapes.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import {
  openDatabase, tx, verifyDatabaseFile, nextCounter, ApiError, id as uuid, nowIso, today,
  hashPassword, verifyPassword, verifyPasswordDummy, assertPasswordPolicy, newToken, sha256,
  pub, pubAll, toCsv, parseCsv, SCHEMA_VERSION, type Db, type Row,
} from './db';
import { ENTITIES, ENTITY_MAP, MODULES as ENTITY_MODULES, type Entity } from '../shared/entities';
import { hasPermission, sanitizePermissions, allPermissions, ACTIONS } from '../shared/permissions';
import { ABOUT, APP_NAME, APP_VERSION, LAN_PORT, type SessionUser } from '../shared/types';
import { parseAmountToPaisa } from '../shared/money';
import { verifyLicense as verifyLicenseKey, extractLicenseKey, parseLicenseFileContent, isUsingDevelopmentPublicKey } from './licensing';
import { getDeviceFingerprint, encodeDeviceId, formatDeviceId, type DeviceFingerprint } from './fingerprint';
import { LanHost, lanHealth, lanRpc, LAN_WARNING, LAN_BLOCKED } from './lan';
import { DatabaseSync } from 'node:sqlite';
import * as academicModule from './academic';
import * as financeModule from './finance';
import * as printModule from './print';
import { uploadLogo, removeLogo, readLogoDataUrl, readLogoInfo, type BrandingDeps } from './branding';
import { ensureRoles, seedDemoData, seedSampleData } from './seed';

export type Params = Record<string, any>;
export interface DispatchContext { viaLan?: boolean; remoteAddress?: string }
export interface ServiceOptions {
  dbPath: string; dataDir: string; version?: string; demo?: boolean;
  verifyLicense?: typeof verifyLicenseKey;
  getFingerprint?: () => Promise<DeviceFingerprint>;
}
const PUBLIC_METHODS = new Set(['system.status', 'system.about', 'system.activate',
  'system.setup', 'system.setupInstitute', 'system.institutes', 'auth.institutes',
  'license.parseFile', 'license.status', 'auth.login', 'auth.demoLogin']);
const SELF_METHODS = new Set(['auth.logout', 'auth.me', 'auth.changePassword', 'auth.switchInstitute']);
// Local LAN control: usable on a fresh client PC before any local institute,
// user or session exists (D-08). Never reachable over LAN (LAN_BLOCKED) and
// never in demo (demo gate runs first; connect/disconnect/test are not reads).
const LOCAL_LAN_METHODS = new Set(['lan.connect', 'lan.disconnect', 'lan.status', 'lan.test']);
// Demo tightening (D-24): admin/backup reads are not part of the demo surface.
const DEMO_BLOCKED_READS = new Set(['users.list', 'users.get', 'roles.list',
  'backup.list', 'backup.verify', 'audit.list', 'license.status', 'system.dataHealth']);
// Explicit delegate permissions (D-02): every academic/finance/print method
// is named here with its exact [module, action]; anything unlisted fails
// closed as UNKNOWN_METHOD. No prefix/regex classification — a mutating
// method can never fall into "view" because its name starts with a read word.
export const DELEGATE_PERMISSIONS: Record<string, [string, string]> = {
  // academic — reads
  'academic.attendanceForDate': ['academic', 'view'],
  'academic.attendanceAnalytics': ['academic', 'view'],
  'academic.checkRoutineConflicts': ['academic', 'view'],
  'academic.routineConflicts': ['academic', 'view'],
  'academic.allRoutineConflicts': ['academic', 'view'],
  'academic.findDuplicateStudents': ['people', 'view'],
  'academic.findDuplicates': ['people', 'view'],
  'academic.duplicateCheck': ['people', 'view'],
  'academic.duplicates': ['people', 'view'],
  'academic.duplicateGroups': ['people', 'view'],
  'academic.studentPerformance': ['academic', 'view'],
  'academic.performance': ['academic', 'view'],
  'academic.cohortPerformance': ['academic', 'view'],
  'academic.teacherWorkload': ['academic', 'view'],
  'academic.examResults': ['exam', 'view'],
  'academic.results': ['exam', 'view'],
  'academic.examMeritList': ['exam', 'view'],
  'academic.meritList': ['exam', 'view'],
  'academic.merit': ['exam', 'view'],
  'academic.mcqRanking': ['exam', 'view'],
  'academic.mcqRank': ['exam', 'view'],
  'academic.mcqTestAnalysis': ['exam', 'view'],
  'academic.mcqAnalysis': ['exam', 'view'],
  'academic.verifyCertificate': ['exam', 'view'],
  // academic — mutations
  'academic.attendanceBulk': ['academic', 'create'],
  'academic.bulkMarkAttendance': ['academic', 'create'],
  'academic.bulkAttendance': ['academic', 'create'],
  'academic.markBatchPresent': ['academic', 'create'],
  'academic.markAllPresent': ['academic', 'create'],
  'academic.recordMarks': ['exam', 'create'],
  'academic.buildQuestionPaper': ['exam', 'create'],
  'academic.buildPaper': ['exam', 'create'],
  'academic.paperBuild': ['exam', 'create'],
  'academic.startMcqAttempt': ['exam', 'create'],
  'academic.mcqStart': ['exam', 'create'],
  'academic.submitMcqAttempt': ['exam', 'create'],
  'academic.mcqSubmit': ['exam', 'create'],
  'academic.issueCertificate': ['exam', 'create'],
  'academic.certificateIssue': ['exam', 'create'],
  'academic.transitionStudent': ['people', 'edit'],
  'academic.transition': ['people', 'edit'],
  'academic.lifecycle': ['people', 'edit'],
  'academic.transferStudent': ['people', 'edit'],
  'academic.mergeBatches': ['academic', 'edit'],
  'academic.splitBatch': ['academic', 'edit'],
  'academic.revokeCertificate': ['exam', 'delete'],
  'academic.certificateRevoke': ['exam', 'delete'],
  // finance — reads
  'finance.dueList': ['finance', 'view'],
  'finance.dues': ['finance', 'view'],
  'finance.due': ['finance', 'view'],
  'finance.openInvoices': ['finance', 'view'],
  'finance.studentAdvance': ['finance', 'view'],
  'finance.accountBalances': ['finance', 'view'],
  'finance.balances': ['finance', 'view'],
  'finance.payrollList': ['finance', 'view'],
  'finance.payroll': ['finance', 'view'],
  'finance.profitAndLoss': ['finance', 'view'],
  'finance.trialBalance': ['finance', 'view'],
  'finance.balanceSheet': ['finance', 'view'],
  'finance.cashflow': ['finance', 'view'],
  'finance.payableReport': ['finance', 'view'],
  'finance.collectionEfficiency': ['finance', 'view'],
  'finance.courseProfitability': ['finance', 'view'],
  'finance.financeSummary': ['finance', 'view'],
  'finance.summary': ['finance', 'view'],
  'finance.reconcile': ['finance', 'view'],
  'finance.receivableReport': ['finance', 'view'],
  // finance — mutations (create-type methods require create, never just edit)
  'finance.createInvoice': ['finance', 'create'],
  'finance.generateMonthlyInvoices': ['finance', 'create'],
  'finance.generateInvoices': ['finance', 'create'],
  'finance.monthlyInvoices': ['finance', 'create'],
  'finance.collectPayment': ['finance', 'create'],
  'finance.collect': ['finance', 'create'],
  'finance.payment': ['finance', 'create'],
  'finance.allocate': ['finance', 'create'],
  'finance.recordExpense': ['finance', 'create'],
  'finance.expense': ['finance', 'create'],
  'finance.recordIncome': ['finance', 'create'],
  'finance.income': ['finance', 'create'],
  'finance.generatePayroll': ['finance', 'create'],
  'finance.paySalaryAdvance': ['finance', 'create'],
  'finance.ensureAccounts': ['finance', 'create'],
  'finance.applyAdvanceToInvoice': ['finance', 'edit'],
  'finance.applyWaiver': ['finance', 'edit'],
  'finance.waiver': ['finance', 'edit'],
  'finance.applyDiscount': ['finance', 'edit'],
  'finance.discount': ['finance', 'edit'],
  'finance.applyFine': ['finance', 'edit'],
  'finance.fine': ['finance', 'edit'],
  'finance.applyAdjustment': ['finance', 'edit'],
  'finance.payPayroll': ['finance', 'edit'],
  'finance.transferBetweenAccounts': ['finance', 'edit'],
  'finance.transfer': ['finance', 'edit'],
  'finance.reconcileAdjustment': ['finance', 'edit'],
  'finance.dailyClosing': ['finance', 'approve'],
  'finance.closing': ['finance', 'approve'],
  'finance.refundPayment': ['finance', 'delete'],
  'finance.refund': ['finance', 'delete'],
  'finance.reversePayment': ['finance', 'delete'],
  'finance.reverse': ['finance', 'delete'],
  'finance.cancelInvoice': ['finance', 'delete'],
  'finance.reverseExpense': ['finance', 'delete'],
  // competitor-gap waves 1-3 — academic reads
  'academic.progressReport': ['academic', 'view'],
  'academic.batchProgress': ['academic', 'view'],
  'academic.dutyChart': ['exam', 'view'],
  'academic.capacityDashboard': ['admission', 'view'],
  'academic.classDiaryWeek': ['academic', 'view'],
  'academic.syllabusCoverage': ['academic', 'view'],
  'academic.absenceStreaks': ['academic', 'view'],
  'academic.substitutionCandidates': ['academic', 'view'],
  'academic.substitutionsForDate': ['academic', 'view'],
  'academic.meetingSummary': ['admin', 'view'],
  'academic.onlineClassSheet': ['academic', 'view'],
  'academic.itemAnalysis': ['exam', 'view'],
  'academic.alumniList': ['people', 'view'],
  'academic.enquiryFunnel': ['admission', 'view'],
  'academic.assetSummary': ['admin', 'view'],
  'academic.stockBalances': ['admin', 'view'],
  'academic.transportCapacity': ['admin', 'view'],
  'academic.hostelOccupancy': ['admin', 'view'],
  'academic.overdueComplaints': ['admin', 'view'],
  'academic.documentCompleteness': ['people', 'view'],
  'academic.omrSheetData': ['exam', 'view'],
  'academic.dataHealth': ['admin', 'manage'],
  // competitor-gap waves 1-3 — academic mutations
  'academic.ensureMessageTemplates': ['admin', 'create'],
  'academic.saveReportRemark': ['academic', 'create'],
  'academic.generateSeatPlan': ['exam', 'create'],
  'academic.assignExamDuty': ['exam', 'create'],
  'academic.scanAdmitEntry': ['exam', 'create'],
  'academic.joinWaitlist': ['admission', 'create'],
  'academic.promoteWaitlist': ['admission', 'edit'],
  'academic.expireWaitlistOffers': ['admission', 'edit'],
  'academic.upsertClassDiary': ['academic', 'create'],
  'academic.assignSubstitution': ['academic', 'create'],
  'academic.generateMeetingSlots': ['admin', 'create'],
  'academic.convertToAlumni': ['people', 'edit'],
  'academic.recordStockMove': ['admin', 'create'],
  'academic.assignTransport': ['admin', 'create'],
  'academic.allocateHostelBed': ['admin', 'create'],
  'academic.ensureDocumentChecklist': ['people', 'create'],
  'academic.registerModelTestStudent': ['exam', 'create'],
  'academic.convertModelTestRegistration': ['admission', 'edit'],
  'academic.submitOmrEntries': ['exam', 'create'],
  'academic.mergeDuplicateStudents': ['admin', 'manage'],
  // competitor-gap waves 1-2 — finance
  'finance.defaulterList': ['finance', 'view'],
  'finance.installmentPlanProgress': ['finance', 'view'],
  'finance.scholarshipRenewals': ['finance', 'view'],
  'finance.logFeeFollowup': ['finance', 'create'],
  'finance.createInstallmentPlan': ['finance', 'create'],
  'finance.awardScholarship': ['finance', 'create'],
  'finance.chargeStudentFee': ['finance', 'create'],
  'finance.expireScholarshipAwards': ['finance', 'edit'],
  'finance.cancelInstallmentPlan': ['finance', 'delete'],
  // print
  'print.render': ['dashboard', 'print'],
};
const DELEGATE_READ_METHODS = new Set(Object.entries(DELEGATE_PERMISSIONS)
  .filter(([, [, action]]) => action === 'view' || action === 'print').map(([m]) => m));
const READ_METHODS = new Set(['system.status', 'system.about', 'system.health',
  'system.institutes', 'auth.institutes', 'auth.login', 'auth.demoLogin', 'auth.me', 'auth.logout',
  'dashboard.summary', 'search.global', 'global.search', 'settings.get',
  'settings.modules', 'print.render', 'reports.run', 'reports.exportCsv', 'backup.list', 'backup.verify',
  'lan.status', 'audit.list', 'users.list', 'users.get', 'roles.list', ...DELEGATE_READ_METHODS]);
const ENTITY_READ_SUFFIX = /\.(list|get|search|count|exportCsv)$/;
export const isReadMethod = (m: string): boolean =>
  READ_METHODS.has(m) || ENTITY_READ_SUFFIX.test(m);

// Explicit method -> [module, action]. null = public/self-service.
export const METHOD_PERMISSIONS: Record<string, [string, string] | null> = {
  'dashboard.summary': ['dashboard', 'view'],
  'search.global': ['dashboard', 'view'], 'global.search': ['dashboard', 'view'],
  'users.list': ['admin', 'view'], 'users.get': ['admin', 'view'], 'users.create': ['admin', 'create'],
  'users.update': ['admin', 'edit'], 'users.remove': ['admin', 'delete'], 'users.delete': ['admin', 'delete'],
  'users.resetPassword': ['admin', 'manage'],
  'roles.list': ['admin', 'view'], 'roles.create': ['admin', 'create'],
  'roles.update': ['admin', 'edit'], 'roles.remove': ['admin', 'delete'], 'roles.delete': ['admin', 'delete'],
  'audit.list': ['admin', 'manage'], 'system.health': ['settings', 'view'],
  'settings.get': ['settings', 'view'], 'settings.update': ['settings', 'manage'],
  'settings.modules': ['settings', 'view'], 'settings.setModule': ['settings', 'manage'],
  'settings.uploadLogo': ['settings', 'manage'], 'settings.removeLogo': ['settings', 'manage'],
  'backup.create': ['settings', 'manage'], 'backup.list': ['settings', 'view'],
  'backup.verify': ['settings', 'view'], 'backup.restore': ['settings', 'manage'],
  'backup.delete': ['settings', 'manage'], 'backup.export': ['settings', 'export'],
  'branch.export': ['settings', 'export'], 'branch.import': ['settings', 'manage'],
  'branches.export': ['settings', 'export'], 'branches.import': ['settings', 'manage'],
  'lan.startHost': ['settings', 'manage'], 'lan.stopHost': ['settings', 'manage'],
  'lan.connect': ['settings', 'manage'], 'lan.disconnect': ['settings', 'manage'],
  'lan.status': ['settings', 'view'], 'lan.test': ['settings', 'view'],
  'reports.run': ['reports', 'view'], 'reports.exportCsv': ['reports', 'export'],
  'system.dataHealth': ['admin', 'manage'],
  'print.render': ['dashboard', 'print'],
};
for (const m of [...PUBLIC_METHODS, ...SELF_METHODS]) METHOD_PERMISSIONS[m] = null;
const ENTITY_BY_KEY = ENTITY_MAP as unknown as Record<string, Entity>;
for (const e of ENTITIES) {
  METHOD_PERMISSIONS[`${e.key}.list`] = [e.module, 'view'];
  METHOD_PERMISSIONS[`${e.key}.get`] = [e.module, 'view'];
  METHOD_PERMISSIONS[`${e.key}.search`] = [e.module, 'view'];
  METHOD_PERMISSIONS[`${e.key}.count`] = [e.module, 'view'];
  METHOD_PERMISSIONS[`${e.key}.create`] = [e.module, 'create'];
  METHOD_PERMISSIONS[`${e.key}.update`] = [e.module, 'edit'];
  METHOD_PERMISSIONS[`${e.key}.remove`] = [e.module, 'delete'];
  METHOD_PERMISSIONS[`${e.key}.delete`] = [e.module, 'delete'];
  METHOD_PERMISSIONS[`${e.key}.restore`] = [e.module, 'edit'];
  METHOD_PERMISSIONS[`${e.key}.exportCsv`] = [e.module, 'export'];
  METHOD_PERMISSIONS[`${e.key}.importCsv`] = [e.module, 'create'];
}
function requiredPermission(method: string): [string, string] | null | undefined {
  if (Object.prototype.hasOwnProperty.call(METHOD_PERMISSIONS, method)) return METHOD_PERMISSIONS[method];
  if (Object.prototype.hasOwnProperty.call(DELEGATE_PERMISSIONS, method)) return DELEGATE_PERMISSIONS[method];
  return undefined; // fail closed: unlisted delegate/unknown methods never run
}

const DEFAULT_SETTINGS: Record<string, unknown> = {
  language: 'en', theme: 'light', currency: 'BDT', dateFormat: 'DD/MM/YYYY',
  instituteName: '', receiptPrefix: 'RCPT', invoicePrefix: 'INV', certificatePrefix: 'CERT',
  admissionPrefix: 'ADM', printFooter: '', printHeaderNote: '', autoBackup: true,
  modules: Object.fromEntries(ENTITY_MODULES.map((m) => [m, true])),
};
const SESSION_ABSOLUTE_MS = 24 * 3600_000, SESSION_IDLE_MS = 12 * 3600_000;

const stableStringify = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object).sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Row)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};


const FINANCE_GUARDED = new Set(['invoices', 'payments', 'expenses', 'payroll']);
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** Bengali-digit input is accepted everywhere and normalised to Latin (D-16). */
export const toLatinDigits = (v: unknown): string =>
  String(v ?? '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
const escapeLike = (q: string): string => q.replace(/[\\%_]/g, (c) => `\\${c}`); // D-12
/** Deep-normalise purely-numeric Bengali-digit strings in delegate params. */
const latiniseNumeric = (v: unknown): unknown => {
  if (typeof v === 'string') {
    return /^[০-৯][০-৯.,\s/-]*$/.test(v.trim()) ? toLatinDigits(v) : v;
  }
  if (Array.isArray(v)) return v.map(latiniseNumeric);
  if (v && typeof v === 'object') {
    const o: Row = {};
    for (const [k, val] of Object.entries(v as Row)) o[k] = latiniseNumeric(val);
    return o;
  }
  return v;
};

export class MerqoCmService {
  db: Db;
  readonly demo: boolean;
  mode: 'standalone' | 'host' | 'client' = 'standalone';
  hostUrl: string | null = null;
  private lanHost: LanHost | null = null;
  private lanClient: { host: string; port: number } | null = null;
  private lanState = { connected: false, latencyMs: null as number | null, lastError: null as string | null, lastCheckedAt: null as string | null };
  private deviceCache: DeviceFingerprint | null = null;
  private autoBackupTimer: ReturnType<typeof setInterval> | null = null;
  constructor(private opts: ServiceOptions) {
    this.demo = opts.demo === true;
    fs.mkdirSync(opts.dataDir, { recursive: true });
    this.db = openDatabase(opts.dbPath);
    if (this.demo) seedDemoData(this.db);
  }
  close(): void {
    if (this.autoBackupTimer) clearInterval(this.autoBackupTimer);
    if (this.lanHost) void this.lanHost.stop();
    try { this.db.close(); } catch { /* already closed */ }
  }
  // ---- low-level helpers (also the delegate context surface) ----
  one(sql: string, ...args: unknown[]): Row | undefined {
    return this.db.prepare(sql).get(...(args as never[])) as Row | undefined;
  }
  all(sql: string, ...args: unknown[]): Row[] {
    return this.db.prepare(sql).all(...(args as never[])) as Row[];
  }
  run(sql: string, ...args: unknown[]): void { this.db.prepare(sql).run(...(args as never[])); }
  audit(user: SessionUser | null, action: string, entity?: string, entityId?: string, details?: unknown, remote?: string): void {
    try {
      this.run(`INSERT INTO audit_log(id,institute_id,user_id,action,entity,entity_id,details,remote_address,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`, uuid(), user?.instituteId ?? this.institute()?.id ?? '',
        user?.id ?? null, action, entity ?? null, entityId ?? null,
        details === undefined ? null : JSON.stringify(details).slice(0, 2000), remote ?? null, nowIso());
    } catch { /* audit never breaks the operation */ }
  }
  institute(): Row | null { return this.one('SELECT * FROM institutes ORDER BY created_at LIMIT 1') ?? null; }
  instituteById(id: string): Row | null {
    return this.one('SELECT * FROM institutes WHERE id=? AND deleted_at IS NULL', id) ?? null;
  }
  institutesList(): Row[] {
    return this.all('SELECT id, name FROM institutes WHERE deleted_at IS NULL ORDER BY created_at')
      .map((r) => ({ id: r.id, name: r.name }));
  }
  private setting(instituteId: string, key: string): string | null {
    const r = this.one('SELECT value FROM settings WHERE institute_id=? AND key=?', instituteId, key);
    return r ? String(r.value) : null;
  }
  private setSetting(instituteId: string, key: string, value: string | null): void {
    if (value === null) { this.run('DELETE FROM settings WHERE institute_id=? AND key=?', instituteId, key); return; }
    this.run(`INSERT INTO settings(institute_id,key,value,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(institute_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
      instituteId, key, value, nowIso());
  }
  private brandingDeps(instituteId: string): BrandingDeps {
    return { dataDir: this.opts.dataDir,
      getSetting: (k) => this.setting(instituteId, k),
      setSetting: (k, v) => this.setSetting(instituteId, k, v) };
  }
  private delegate(name: string): any {
    // Static imports (D-01): delegates are always present and reachable.
    if (name === 'academic') return academicModule;
    if (name === 'finance') return financeModule;
    return printModule;
  }
  private async device(): Promise<DeviceFingerprint> {
    if (!this.deviceCache) {
      this.deviceCache = this.opts.getFingerprint ? await this.opts.getFingerprint() : await getDeviceFingerprint();
    }
    return this.deviceCache;
  }
  private async licenseState(): Promise<{ licensed: boolean; payload: any | null; reason?: string }> {
    if (this.demo) return { licensed: true, payload: null };
    const row = this.one('SELECT * FROM license_binding WHERE id=1');
    if (!row) return { licensed: false, payload: null, reason: 'No license activated on this device' };
    const dev = await this.device();
    const verify = this.opts.verifyLicense ?? verifyLicenseKey;
    const res = verify(String(row.license_key), dev);
    return { licensed: res.valid, payload: res.payload ?? null, reason: res.reason };
  }
  private demoUser(): SessionUser {
    const inst = this.institute();
    const perms: Record<string, string[]> = {};
    for (const m of ENTITY_MODULES) perms[m] = ['view', 'print', 'export'];
    return { id: 'demo-viewer', username: 'demo', name: 'Demo Viewer', roleId: 'demo',
      roleName: 'Demo (view-only)', instituteId: String(inst?.id ?? ''), branchId: null,
      permissions: perms, active: true };
  }
  private authenticate(token: unknown): SessionUser | null {
    if (this.demo) return this.demoUser(); // no-login demo; read-only enforced in dispatch
    if (typeof token !== 'string' || !token) return null;
    const hash = sha256(token);
    const s = this.one('SELECT * FROM auth_sessions WHERE token_hash=?', hash);
    if (!s) return null;
    const now = Date.now();
    if (Date.parse(String(s.expires_at)) < now ||
        (s.last_seen_at && now - Date.parse(String(s.last_seen_at)) > SESSION_IDLE_MS)) {
      this.run('DELETE FROM auth_sessions WHERE token_hash=?', hash);
      return null;
    }
    const u = this.one(`SELECT u.*, r.name AS role_name, r.permissions FROM users u
      JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.active=1 AND u.deleted_at IS NULL`, s.user_id);
    if (!u) return null;
    this.run('UPDATE auth_sessions SET last_seen_at=? WHERE token_hash=?', nowIso(), hash);
    let permissions: Record<string, string[]> = {};
    try { permissions = JSON.parse(String(u.permissions ?? '{}')); } catch { /* fail closed */ }
    if (String(u.role_name) === 'Owner') permissions = allPermissions() as Record<string, string[]>;
    return { id: String(u.id), username: String(u.username), name: String(u.name ?? ''),
      roleId: String(u.role_id), roleName: String(u.role_name), instituteId: String(u.institute_id),
      branchId: u.branch_id ? String(u.branch_id) : null, permissions, active: true };
  }
  private requireUser(user: SessionUser | null): SessionUser {
    if (!user) throw new ApiError('Please log in first.', 'UNAUTHORIZED');
    return user;
  }
  private checkPermission(user: SessionUser, method: string): void {
    if (method === 'print.render') {
      const canPrint = ENTITY_MODULES.some((m) => hasPermission(user.permissions, m, 'print'));
      if (!canPrint) throw new ApiError('You do not have print permission.', 'FORBIDDEN');
      return;
    }
    const req = requiredPermission(method);
    if (req === undefined) throw new ApiError(`Unknown method: ${method}`, 'UNKNOWN_METHOD');
    if (req === null) return;
    if (!hasPermission(user.permissions, req[0], req[1])) {
      throw new ApiError(`You do not have permission (${req[0]}:${req[1]}) for ${method}.`, 'FORBIDDEN');
    }
  }

  async dispatch(method: string, params: Params = {}, ctx: DispatchContext = {}): Promise<unknown> {
    const p: Params = { ...(params ?? {}) };
    // LAN client mode: forward everything except local LAN/status control.
    if (this.mode === 'client' && this.lanClient && !ctx.viaLan &&
        !method.startsWith('lan.') && method !== 'system.status' && method !== 'system.about' &&
        method !== 'system.activate' && method !== 'license.parseFile' && method !== 'license.status') {
      try {
        const started = Date.now();
        const data = await lanRpc(this.lanClient.host, this.lanClient.port, method, p);
        this.lanState = { connected: true, latencyMs: Date.now() - started, lastError: null, lastCheckedAt: nowIso() };
        return data;
      } catch (err: any) {
        this.lanState.connected = false;
        this.lanState.lastError = err?.message ?? 'LAN request failed';
        this.lanState.lastCheckedAt = nowIso();
        throw err;
      }
    }
    if (this.demo && !isReadMethod(method)) {
      throw new ApiError('Demo is view-only. Install the full MERQO CM to add or change data.', 'DEMO_READ_ONLY');
    }
    if (this.demo && DEMO_BLOCKED_READS.has(method)) {
      throw new ApiError('Not available in Demo.', 'FORBIDDEN');
    }
    // Host-only methods are refused here too, not only in the LAN transport,
    // so aliases (branches.*) can never slip through either path (D-06).
    if (ctx.viaLan && LAN_BLOCKED(method)) {
      throw new ApiError('This method is only available on the host PC itself.', 'HOST_ONLY');
    }
    // Fresh client PC (D-08): local LAN control needs no local institute,
    // user, session or licence — the host enforces licence + login. Local
    // IPC only; over LAN these are HOST_ONLY above, in demo DEMO_READ_ONLY.
    if (LOCAL_LAN_METHODS.has(method) && !ctx.viaLan) {
      return this.route(method, p, this.authenticate(p._token), ctx);
    }
    const lic = await this.licenseState();
    if (!lic.licensed && !PUBLIC_METHODS.has(method) && method !== 'auth.logout') {
      throw new ApiError('This device is not licensed. Activate a license first.', 'UNLICENSED');
    }
    const user = PUBLIC_METHODS.has(method) ? this.authenticate(p._token) : this.requireUser(this.authenticate(p._token));
    if (user && !PUBLIC_METHODS.has(method)) this.checkPermission(user, method);
    if (user && !['Owner', 'Admin'].includes(user.roleName)
        && method !== 'finance.dailyClosing' && method !== 'finance.closing') {
      // Guard-bypass flags are a privilege, not a client option: a Teacher
      // must not force an invalid lifecycle transition or a full batch.
      for (const flag of ['force', 'allowDuplicate', 'allowRetake', 'allowDraft',
        'allowShortfall', 'forceNew']) delete p[flag];
    }
    if (!user && !PUBLIC_METHODS.has(method)) throw new ApiError('Please log in first.', 'UNAUTHORIZED');
    // Idempotency for mutating calls carrying _idem/_idempotencyKey (LAN retries).
    const idemKey = typeof p._idem === 'string' ? p._idem
      : typeof p._idempotencyKey === 'string' ? p._idempotencyKey : null;
    const cacheable = idemKey && user && !isReadMethod(method) && method !== 'auth.changePassword';
    let requestHash = '';
    let claimed = false;
    if (cacheable && user && idemKey) {
      const { _token, _idem, _idempotencyKey, ...rest } = p; void _token; void _idem; void _idempotencyKey;
      requestHash = sha256(stableStringify(rest));
      // Claim the key BEFORE executing: two concurrent retries (LAN double
      // submit) must not both run the mutation. The loser waits for the
      // winner's stored response instead of executing a second time.
      for (let attempt = 0; attempt < 200 && !claimed; attempt++) {
        const hit = this.one('SELECT * FROM idempotency WHERE key=? AND user_id=? AND method=?',
          idemKey, user.id, method);
        if (hit && Date.parse(String(hit.expires_at)) > Date.now()) {
          if (String(hit.request_hash) !== requestHash) {
            throw new ApiError('Idempotency key was already used with different data.', 'IDEMPOTENCY_CONFLICT');
          }
          if (String(hit.response_json) !== '__PENDING__') {
            return JSON.parse(String(hit.response_json));
          }
          await new Promise((r) => setTimeout(r, 25)); // winner still running
          continue;
        }
        if (hit) this.run('DELETE FROM idempotency WHERE key=? AND user_id=? AND method=?',
          idemKey, user.id, method); // expired
        try {
          this.run(`INSERT INTO idempotency(key,user_id,method,request_hash,response_json,created_at,expires_at)
            VALUES(?,?,?,?,?,?,?)`, idemKey, user.id, method, requestHash, '__PENDING__',
            nowIso(), new Date(Date.now() + 7 * 86400_000).toISOString());
          claimed = true;
        } catch { /* lost the claim race; loop and wait for the winner */ }
      }
      if (!claimed) throw new ApiError('A request with this idempotency key is still running.', 'IDEMPOTENCY_IN_PROGRESS');
    }
    try {
      const result = await this.route(method, p, user, ctx);
      if (claimed && user && idemKey) {
        try {
          this.run(`UPDATE idempotency SET response_json=? WHERE key=? AND user_id=? AND method=?`,
            JSON.stringify(result ?? null), idemKey, user.id, method);
        } catch { /* non-fatal */ }
      }
      return result;
    } catch (err) {
      if (claimed && user && idemKey) {
        // Failed mutations release the key so a corrected retry can run.
        try {
          this.run('DELETE FROM idempotency WHERE key=? AND user_id=? AND method=?',
            idemKey, user.id, method);
        } catch { /* noop */ }
      }
      throw err;
    }
  }
  /** LAN host entry: same dispatch, marked viaLan (host-only methods blocked in lan.ts). */
  dispatchFromLan(method: string, params: Params, remoteAddress?: string): Promise<unknown> {
    return this.dispatch(method, params, { viaLan: true, remoteAddress });
  }

  private async route(method: string, p: Params, user: SessionUser | null, ctx: DispatchContext): Promise<unknown> {
    const [prefix, action = ''] = method.split('.', 2);
    // Generic entity CRUD: <entity>.list/get/create/update/remove/search/exportCsv/importCsv
    if (ENTITY_BY_KEY[prefix] && ['list', 'get', 'create', 'update', 'remove', 'delete', 'restore', 'search', 'count', 'exportCsv', 'importCsv'].includes(action)) {
      return this.entityOp(ENTITY_BY_KEY[prefix], action, p, this.requireUser(user), ctx);
    }
    switch (method) {
      case 'system.status': return this.systemStatus(ctx.viaLan === true && !user);
      case 'system.about': return { ...ABOUT, appName: APP_NAME, version: this.opts.version ?? APP_VERSION };
      case 'system.health': return { ok: true, version: this.opts.version ?? APP_VERSION, demo: this.demo,
        schema: this.one('PRAGMA user_version')?.user_version, tables: this.all("SELECT name FROM sqlite_master WHERE type='table'").length };
      case 'system.setup': return this.setup(p);
      case 'system.setupInstitute': return this.setupInstitute(p, user);
      case 'system.institutes': case 'auth.institutes': return { rows: this.institutesList(), total: this.institutesList().length };
      case 'system.activate': return this.activate(p, user);
      case 'license.status': {
        if (ctx.viaLan && !user) { const lic = await this.licenseState(); return { licensed: lic.licensed }; }
        const s = await this.systemStatus(); return { licensed: s.licensed, license: s.license, reason: s.licenseReason, deviceId: s.deviceId };
      }
      case 'license.parseFile': return this.parseLicenseFile(p);
      case 'auth.login': case 'auth.demoLogin': return this.login(p, ctx);
      case 'auth.logout': {
        if (!this.demo && typeof p._token === 'string') this.run('DELETE FROM auth_sessions WHERE token_hash=?', sha256(p._token));
        return { loggedOut: true };
      }
      case 'auth.me': return this.me(this.requireUser(user));
      case 'auth.changePassword': return this.changePassword(p, this.requireUser(user));
      case 'auth.switchInstitute': return this.switchInstitute(p, this.requireUser(user), ctx);
      case 'dashboard.summary': return this.dashboard(p, this.requireUser(user));
      case 'system.dataHealth': {
        const u = this.requireUser(user);
        return academicModule.dataHealth(this.db, { instituteId: u.instituteId, asOf: p.asOf ?? p.as_of });
      }
      case 'search.global': case 'global.search': return this.globalSearch(p, this.requireUser(user));
      case 'settings.get': return this.settingsGet(this.requireUser(user));
      case 'settings.update': return this.settingsUpdate(p, this.requireUser(user));
      case 'settings.modules': return { modules: this.modules(this.requireUser(user).instituteId) };
      case 'settings.setModule': return this.setModule(p, this.requireUser(user));
      case 'settings.uploadLogo': {
        const u = this.requireUser(user);
        const info = uploadLogo(this.brandingDeps(u.instituteId), p.dataUrl ?? p.logo ?? p.content);
        this.audit(u, 'settings.uploadLogo', 'settings', undefined, { kind: info.kind }, ctx.remoteAddress);
        return info;
      }
      case 'settings.removeLogo': {
        const u = this.requireUser(user);
        const r = removeLogo(this.brandingDeps(u.instituteId));
        this.audit(u, 'settings.removeLogo', 'settings', undefined, undefined, ctx.remoteAddress);
        return r;
      }
      case 'users.list': case 'users.get': case 'users.create': case 'users.update':
      case 'users.remove': case 'users.delete': case 'users.resetPassword':
        return this.usersOp(action, p, this.requireUser(user), ctx);
      case 'roles.list': case 'roles.create': case 'roles.update': case 'roles.remove': case 'roles.delete':
        return this.rolesOp(action, p, this.requireUser(user), ctx);
      case 'audit.list': {
        const u = this.requireUser(user);
        const limit = Math.min(500, Math.max(1, Number(p.limit ?? p.pageSize ?? 100)));
        const rows = this.all(`SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
          WHERE a.institute_id=? ORDER BY a.created_at DESC LIMIT ?`, u.instituteId, limit);
        return { rows: pubAll(rows), total: rows.length };
      }
      case 'backup.create': return this.backupCreate(p, this.requireUser(user), ctx);
      case 'backup.list': {
        const u = this.requireUser(user);
        const rows = this.all('SELECT * FROM backups WHERE institute_id=? ORDER BY created_at DESC', u.instituteId);
        return { rows: pubAll(rows), total: rows.length };
      }
      case 'backup.verify': return this.backupVerify(p, this.requireUser(user));
      case 'backup.restore': return this.backupRestore(p, this.requireUser(user), ctx);
      case 'backup.delete': return this.backupDelete(p, this.requireUser(user), ctx);
      case 'backup.export': return this.backupExport(p, this.requireUser(user));
      case 'branch.export': case 'branches.export': return this.branchExport(p, this.requireUser(user), ctx);
      case 'branch.import': case 'branches.import': return this.branchImport(p, this.requireUser(user), ctx);
      case 'lan.startHost': return this.lanStart(p, this.requireUser(user));
      case 'lan.stopHost': return this.lanStop();
      case 'lan.connect': return this.lanConnect(p);
      case 'lan.disconnect': this.mode = this.lanHost?.hosting ? 'host' : 'standalone'; this.lanClient = null; this.hostUrl = null;
        this.lanState.connected = false; return this.lanStatus();
      case 'lan.status': return this.lanStatus();
      case 'lan.test': {
        const host = String(p.host ?? '').trim(); const port = Number(p.port ?? LAN_PORT);
        if (!host) throw new ApiError('host is required', 'VALIDATION');
        const started = Date.now(); const health = await lanHealth(host, port);
        return { ...health, latencyMs: Date.now() - started };
      }
      case 'reports.run': return this.reportRun(p, this.requireUser(user), false);
      case 'reports.exportCsv': return this.reportRun(p, this.requireUser(user), true);
      default: break;
    }
    if (prefix === 'academic' || prefix === 'finance' || prefix === 'print') {
      return this.delegateOp(prefix, action, method, p, this.requireUser(user), ctx);
    }
    throw new ApiError(`Unknown method: ${method}`, 'UNKNOWN_METHOD');
  }

  // ---- system / setup / license / auth ----
  async systemStatus(minimal = false): Promise<Row> {
    if (minimal) {
      // Unauthenticated LAN status (D-07): no device token, licence payload
      // or institute identity leaves the host.
      const lic = await this.licenseState();
      const users = Number(this.one('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL')?.c ?? 0);
      return { app: APP_NAME, appName: APP_NAME, shortName: 'MERQO CM',
        version: this.opts.version ?? APP_VERSION, licensed: lic.licensed,
        demo: this.demo, readOnly: this.demo, needsSetup: !this.demo && users === 0,
        mode: this.mode, about: ABOUT };
    }
    const lic = await this.licenseState();
    const dev = await this.device();
    const inst = this.institute();
    const users = Number(this.one('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL')?.c ?? 0);
    const institute = inst ? { ...pub(inst), logoDataUrl: readLogoDataUrl(this.brandingDeps(String(inst.id))) } : null;
    return {
      app: APP_NAME, appName: APP_NAME, shortName: 'MERQO CM', version: this.opts.version ?? APP_VERSION,
      licensed: lic.licensed, license: lic.payload, licenseReason: lic.reason ?? null,
      demo: this.demo, readOnly: this.demo, needsSetup: !this.demo && users === 0,
      deviceId: encodeDeviceId(dev), deviceDisplayId: formatDeviceId(dev.fingerprint),
      deviceFingerprint: dev.fingerprint, weakFingerprint: dev.weak,
      developmentKeyWarning: isUsingDevelopmentPublicKey(),
      mode: this.mode, hostUrl: this.hostUrl,
      institute, business: institute, institutes: this.institutesList(), about: ABOUT,
      modules: inst ? this.modules(String(inst.id)) : DEFAULT_SETTINGS.modules,
    };
  }
  private modules(instituteId: string): Record<string, boolean> {
    const raw = this.setting(instituteId, 'modules');
    const base = { ...(DEFAULT_SETTINGS.modules as Record<string, boolean>) };
    if (raw) { try { Object.assign(base, JSON.parse(raw)); } catch { /* defaults */ } }
    base.dashboard = true; base.settings = true;
    return base;
  }
  private createInstituteWithOwner(p: Params, instituteId: string): Row {
    const instituteName = String(p.instituteName ?? p.name ?? '').trim();
    const ownerName = String(p.ownerName ?? p.owner ?? '').trim();
    const username = toLatinDigits(String(p.username ?? 'owner').trim().toLowerCase());
    const password = String(p.password ?? '');
    if (!instituteName) throw new ApiError('Institute name is required', 'VALIDATION');
    if (!ownerName) throw new ApiError('Owner name is required', 'VALIDATION');
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new ApiError('Username must be 3-40 letters/numbers', 'VALIDATION');
    assertPasswordPolicy(password);
    const now = nowIso();
    const branchId = uuid();
    const phone = p.phone ? toLatinDigits(String(p.phone)) : null;
    tx(this.db, () => {
      this.run(`INSERT INTO institutes(id,name,category,address,phone,email,website,owner_name,established,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`, instituteId, instituteName, p.category ?? 'Academic Coaching',
        p.address ?? null, phone, p.email ?? null, p.website ?? null, ownerName,
        p.established ? toLatinDigits(String(p.established)).slice(0, 10) : null, now, now);
      this.run(`INSERT INTO branches(id,institute_id,name,address,phone,manager,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,'Active',?,?)`, branchId, instituteId, p.branchName ?? 'Main Branch',
        p.address ?? null, phone, ownerName, now, now);
      const roles = ensureRoles(this.db, instituteId);
      this.run(`INSERT INTO users(id,institute_id,branch_id,username,password_hash,name,email,phone,role_id,active,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,1,?,?)`, uuid(), instituteId, branchId, username, hashPassword(password),
        ownerName, p.email ?? null, phone, roles.Owner, now, now);
      this.setSetting(instituteId, 'language', JSON.stringify(p.language === 'bn' ? 'bn' : 'en'));
      this.setSetting(instituteId, 'modules', JSON.stringify(DEFAULT_SETTINGS.modules));
    });
    try { academicModule.ensureMessageTemplates(this.db, instituteId); } catch { /* table arrives with schema */ }
    let seeded = false;
    if (p.seedDemo === true || p.sampleData === true || p.loadSampleData === true) {
      seeded = seedSampleData(this.db, instituteId, branchId).seeded;
    }
    return { ok: true, instituteId, branchId, username, seeded,
      institute: pub(this.instituteById(instituteId)) };
  }
  private setup(p: Params): Row {
    if (this.demo) throw new ApiError('Demo is view-only.', 'DEMO_READ_ONLY');
    const existing = Number(this.one('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL')?.c ?? 0);
    if (existing > 0) throw new ApiError('Setup is already complete. Please log in.', 'ALREADY_SETUP');
    // If activated first, adopt the licensed institute id.
    const binding = this.one('SELECT payload FROM license_binding WHERE id=1');
    let licensedId = '';
    if (binding) { try { licensedId = String(JSON.parse(String(binding.payload)).instituteId ?? ''); } catch { /* ignore */ } }
    const out = this.createInstituteWithOwner(p, licensedId || uuid());
    this.audit(null, 'system.setup', 'institutes', String(out.instituteId),
      { instituteName: (out.institute as Row)?.name, seeded: out.seeded });
    return out;
  }
  /** Additional institute on the same device (D-19): an authenticated Owner
   *  creates it with its own owner account; usernames are scoped per
   *  institute, so the same username may exist in several institutes and
   *  login disambiguates by institute selection. First-run (no users yet)
   *  behaves exactly like system.setup. */
  private setupInstitute(p: Params, user: SessionUser | null): Row {
    if (this.demo) throw new ApiError('Demo is view-only.', 'DEMO_READ_ONLY');
    const existing = Number(this.one('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL')?.c ?? 0);
    if (existing === 0) return this.setup(p);
    if (!user) throw new ApiError('Please log in first.', 'UNAUTHORIZED');
    if (user.roleName !== 'Owner') {
      throw new ApiError('Only an Owner can add another institute.', 'FORBIDDEN');
    }
    const out = this.createInstituteWithOwner(p, uuid());
    this.audit(user, 'system.setupInstitute', 'institutes', String(out.instituteId),
      { instituteName: (out.institute as Row)?.name, seeded: out.seeded });
    return out;
  }
  private async activate(p: Params, user: SessionUser | null): Promise<Row> {
    if (this.demo) throw new ApiError('Demo does not need activation.', 'DEMO_READ_ONLY');
    const raw = String(p.licenseKey ?? p.key ?? p.content ?? '').trim();
    const key = extractLicenseKey(raw) ?? raw;
    if (!key) throw new ApiError('License key is required', 'VALIDATION');
    const dev = await this.device();
    const verify = this.opts.verifyLicense ?? verifyLicenseKey;
    const res = verify(key, dev);
    if (!res.valid || !res.payload) throw new ApiError(res.reason ?? 'Invalid license key', 'INVALID_LICENSE');
    const payload: any = res.payload;
    const inst = this.institute();
    tx(this.db, () => {
      this.run(`INSERT INTO license_binding(id,license_key,payload,device_fingerprint,activated_at,activated_by)
        VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET license_key=excluded.license_key,
        payload=excluded.payload, device_fingerprint=excluded.device_fingerprint,
        activated_at=excluded.activated_at, activated_by=excluded.activated_by`,
        key, JSON.stringify(payload), dev.fingerprint, nowIso(), user?.id ?? null);
      // Re-key a pre-activation institute to the licensed id — only when it
      // is the sole institute; with several, never hijack one of them (D-19).
      const instCount = Number(this.one('SELECT COUNT(*) c FROM institutes WHERE deleted_at IS NULL')?.c ?? 0);
      if (inst && instCount === 1 && payload.instituteId && String(inst.id) !== String(payload.instituteId)
          && !this.instituteById(String(payload.instituteId))) {
        this.rekeyInstitute(String(inst.id), String(payload.instituteId));
      }
    });
    this.audit(user, 'system.activate', 'license', payload.licenseId, { institute: payload.instituteName });
    return { activated: true, licensed: true, license: payload };
  }
  private rekeyInstitute(oldId: string, newId: string): void {
    const tables = this.all("SELECT name FROM sqlite_master WHERE type='table'").map((r) => String(r.name));
    for (const t of tables) {
      const cols = this.all(`PRAGMA table_info(${t})`).map((r) => String(r.name));
      if (cols.includes('institute_id')) this.run(`UPDATE ${t} SET institute_id=? WHERE institute_id=?`, newId, oldId);
    }
    this.run('UPDATE institutes SET id=? WHERE id=?', newId, oldId);
  }
  private parseLicenseFile(p: Params): Row {
    const parsed = parseLicenseFileContent(p.content ?? p.licenseKey ?? p.key ?? '');
    if (!parsed) throw new ApiError('No MERQCM1 license key found in that file', 'INVALID_LICENSE');
    const verify = this.opts.verifyLicense ?? verifyLicenseKey;
    const res = verify(parsed.licenseKey, null);
    return { ...parsed, valid: res.valid, reason: res.reason ?? null,
      license: res.payload ? { instituteName: res.payload.instituteName, businessName: res.payload.businessName,
        ownerName: res.payload.ownerName, type: res.payload.type, expiresAt: res.payload.expiresAt } : null };
  }
  private login(p: Params, ctx: DispatchContext): Row {
    if (this.demo) {
      const u = this.demoUser();
      return { token: 'demo', user: u, institute: pub(this.institute()), demo: true, readOnly: true };
    }
    const username = toLatinDigits(String(p.username ?? '').trim().toLowerCase());
    const password = String(p.password ?? '');
    if (!username || !password) throw new ApiError('Username and password are required', 'VALIDATION');
    const since = new Date(Date.now() - 15 * 60_000).toISOString();
    const fails = Number(this.one(`SELECT COUNT(*) c FROM login_attempts
      WHERE username=? AND success=0 AND created_at>?`, username, since)?.c ?? 0);
    if (fails >= 10) throw new ApiError('Too many failed logins. Try again in 15 minutes.', 'LOCKED');
    // Usernames are scoped per institute (D-19): the same username may exist
    // in several institutes. An explicit instituteId selects one; otherwise
    // the password must match exactly one account.
    const wantedInstitute = String(p.instituteId ?? p.institute_id ?? '').trim();
    const candidates = this.all(`SELECT u.*, r.name AS role_name, r.permissions FROM users u
      JOIN roles r ON r.id=u.role_id WHERE lower(u.username)=? AND u.deleted_at IS NULL
      ${wantedInstitute ? 'AND u.institute_id=?' : ''}`,
      ...(wantedInstitute ? [username, wantedInstitute] : [username]));
    const matches = candidates.filter((u) =>
      Number(u.active) === 1 && verifyPassword(password, String(u.password_hash)));
    if (!candidates.length) verifyPasswordDummy(password);
    const ok = matches.length === 1;
    this.run('INSERT INTO login_attempts(id,username,remote_address,success,created_at) VALUES(?,?,?,?,?)',
      uuid(), username, ctx.remoteAddress ?? null, ok ? 1 : 0, nowIso());
    if (matches.length > 1) {
      const institutes = matches.map((u) => {
        const inst = this.instituteById(String(u.institute_id));
        return { id: String(u.institute_id), name: inst?.name ?? '' };
      });
      throw new ApiError('This username exists in more than one institute. Choose your institute to log in.',
        'INSTITUTE_REQUIRED', institutes);
    }
    if (!ok) throw new ApiError('Invalid username or password', 'UNAUTHORIZED');
    const u = matches[0];
    const token = newToken();
    const now = nowIso();
    this.run(`INSERT INTO auth_sessions(token_hash,user_id,institute_id,created_at,expires_at,last_seen_at,remote_address)
      VALUES(?,?,?,?,?,?,?)`, sha256(token), u.id, u.institute_id, now,
      new Date(Date.now() + SESSION_ABSOLUTE_MS).toISOString(), now, ctx.remoteAddress ?? null);
    this.run('UPDATE users SET last_login_at=? WHERE id=?', now, u.id);
    const user = this.authenticate(token) as SessionUser;
    this.audit(user, 'auth.login', 'users', user.id, undefined, ctx.remoteAddress);
    return { token, user, institute: pub(this.instituteById(user.instituteId)),
      institutes: this.institutesList(),
      mustChangePassword: Number(u.must_change_password ?? 0) === 1 };
  }
  /** Switch to another institute on this device (D-19). Requires the target
   *  account's password — a session in one institute never grants access to
   *  another institute's account. The old session is invalidated. */
  private switchInstitute(p: Params, user: SessionUser, ctx: DispatchContext): Row {
    if (this.demo) throw new ApiError('Demo is view-only.', 'DEMO_READ_ONLY');
    const instituteId = String(p.instituteId ?? p.institute_id ?? '').trim();
    if (!instituteId) throw new ApiError('instituteId is required', 'VALIDATION');
    if (instituteId === user.instituteId) {
      return { token: p._token, user, institute: pub(this.instituteById(instituteId)),
        institutes: this.institutesList() };
    }
    const out = this.login({ username: p.username ?? user.username, password: p.password,
      instituteId }, ctx);
    if (typeof p._token === 'string' && p._token) {
      this.run('DELETE FROM auth_sessions WHERE token_hash=?', sha256(p._token));
    }
    this.audit(user, 'auth.switchInstitute', 'institutes', instituteId, undefined, ctx.remoteAddress);
    return out;
  }
  private me(user: SessionUser): Row {
    const inst = this.instituteById(user.instituteId);
    return { user, institute: inst ? { ...pub(inst), logoDataUrl: readLogoDataUrl(this.brandingDeps(user.instituteId)) } : null,
      modules: this.modules(user.instituteId), demo: this.demo, readOnly: this.demo };
  }
  private changePassword(p: Params, user: SessionUser): Row {
    if (this.demo) throw new ApiError('Demo is view-only.', 'DEMO_READ_ONLY');
    const current = String(p.currentPassword ?? p.oldPassword ?? '');
    const next = String(p.newPassword ?? p.password ?? '');
    assertPasswordPolicy(next, 'New password');
    const u = this.one('SELECT * FROM users WHERE id=?', user.id);
    if (!u || !verifyPassword(current, String(u.password_hash))) {
      throw new ApiError('Current password is incorrect', 'UNAUTHORIZED');
    }
    this.run('UPDATE users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=?',
      hashPassword(next), nowIso(), user.id);
    // Every other session for this user dies with the old password (D-04);
    // the session that proved the current password stays signed in.
    if (typeof p._token === 'string' && p._token) {
      this.run('DELETE FROM auth_sessions WHERE user_id=? AND token_hash<>?', user.id, sha256(p._token));
    } else {
      this.run('DELETE FROM auth_sessions WHERE user_id=?', user.id);
    }
    this.audit(user, 'auth.changePassword', 'users', user.id);
    return { changed: true };
  }
  private settingsGet(user: SessionUser): Row {
    const out: Row = { ...DEFAULT_SETTINGS };
    for (const r of this.all('SELECT key,value FROM settings WHERE institute_id=?', user.instituteId)) {
      if (String(r.key) === 'logoPath') continue;
      try { out[String(r.key)] = JSON.parse(String(r.value)); } catch { out[String(r.key)] = r.value; }
    }
    out.theme = 'light'; // light-mode only, even for legacy stored values
    out.modules = this.modules(user.instituteId);
    const inst = this.instituteById(user.instituteId);
    out.institute = inst ? pub(inst) : null;
    out.logoDataUrl = readLogoDataUrl(this.brandingDeps(user.instituteId));
    out.logoInfo = readLogoInfo(this.brandingDeps(user.instituteId));
    out.about = ABOUT;
    return out;
  }
  private settingsUpdate(p: Params, user: SessionUser): Row {
    const data: Row = (p.settings && typeof p.settings === 'object') ? p.settings : p;
    const allowed = new Set([...Object.keys(DEFAULT_SETTINGS), 'academicYear', 'timezone',
      'smsSenderId', 'emailFrom', 'invoiceDueDays', 'lateFinePaisa', 'graceMarks']);
    tx(this.db, () => {
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith('_') || k === 'settings') continue;
        if (!allowed.has(k)) continue; // fail closed on unknown keys
        if (k === 'theme') {
          // Light-mode only: a dark request is coerced to light, never stored.
          this.setSetting(user.instituteId, 'theme', JSON.stringify('light'));
          continue;
        }
        if (k === 'modules' && v && typeof v === 'object') {
          const mods = this.modules(user.instituteId);
          for (const m of ENTITY_MODULES) if (m in (v as Row)) mods[m] = Boolean((v as Row)[m]);
          this.setSetting(user.instituteId, 'modules', JSON.stringify(mods));
        } else {
          this.setSetting(user.instituteId, k, JSON.stringify(v));
        }
      }
    });
    this.audit(user, 'settings.update', 'settings');
    return this.settingsGet(user);
  }
  private setModule(p: Params, user: SessionUser): Row {
    const mod = String(p.module ?? '');
    if (!(ENTITY_MODULES as readonly string[]).includes(mod)) throw new ApiError(`Unknown module: ${mod}`, 'VALIDATION');
    const mods = this.modules(user.instituteId);
    mods[mod] = p.enabled !== false && p.value !== false;
    this.setSetting(user.instituteId, 'modules', JSON.stringify(mods));
    this.audit(user, 'settings.setModule', 'settings', mod, { enabled: mods[mod] });
    return { modules: this.modules(user.instituteId) };
  }

  // ---- users & roles (custom roles supported) ----
  private publicUser(u: Row): Row {
    const { password_hash, ...rest } = u; void password_hash;
    let permissions: unknown = {};
    try { permissions = JSON.parse(String(u.permissions ?? '{}')); } catch { /* keep {} */ }
    return { ...pub(rest), permissions };
  }
  /** Permissions of a role row as a map (Owner = everything). */
  private rolePermissions(role: Row): Record<string, string[]> {
    if (String(role.name) === 'Owner') return allPermissions() as Record<string, string[]>;
    try { return JSON.parse(String(role.permissions ?? '{}')); } catch { return {}; }
  }
  /** D-03: a non-Owner may never grant a role whose permissions exceed
   *  their own, and may never mint/assign the Owner role at all. */
  private assertCanGrantRole(actor: SessionUser, role: Row): void {
    if (actor.roleName === 'Owner') return;
    if (String(role.name) === 'Owner') {
      throw new ApiError('Only an Owner can create or assign an Owner account.', 'FORBIDDEN');
    }
    for (const [mod, actions] of Object.entries(this.rolePermissions(role))) {
      for (const action of actions ?? []) {
        if (!hasPermission(actor.permissions, mod, action)) {
          throw new ApiError(
            `You cannot grant ${mod}:${action} — it is beyond your own permissions.`, 'FORBIDDEN');
        }
      }
    }
  }
  private assertCanGrantPermissions(actor: SessionUser, perms: Record<string, string[]>): void {
    if (actor.roleName === 'Owner') return;
    for (const [mod, actions] of Object.entries(perms)) {
      for (const action of actions ?? []) {
        if (!hasPermission(actor.permissions, mod, action)) {
          throw new ApiError(
            `You cannot grant ${mod}:${action} — it is beyond your own permissions.`, 'FORBIDDEN');
        }
      }
    }
  }
  /** D-03: a non-Owner may not edit, reset or remove an Owner account. */
  private assertCanTouchUser(actor: SessionUser, target: Row): void {
    if (actor.roleName === 'Owner' || String(target.id) === actor.id) return;
    const role = this.one('SELECT name FROM roles WHERE id=?', target.role_id);
    if (role?.name === 'Owner') {
      throw new ApiError('Only an Owner can modify an Owner account.', 'FORBIDDEN');
    }
  }
  private usersOp(action: string, p: Params, user: SessionUser, ctx: DispatchContext): unknown {
    const inst = user.instituteId;
    const userScope = this.branchScope(user);
    if (action === 'list') {
      const rows = this.all(`SELECT u.*, r.name AS role_name, r.permissions FROM users u
        JOIN roles r ON r.id=u.role_id WHERE u.institute_id=? AND u.deleted_at IS NULL
        ${userScope ? 'AND (u.branch_id=? OR u.branch_id IS NULL)' : ''}
        ORDER BY u.created_at`, inst, ...(userScope ? [userScope] : []));
      return { rows: rows.map((r) => this.publicUser(r)), total: rows.length };
    }
    if (action === 'get') {
      const u = this.one(`SELECT u.*, r.name AS role_name, r.permissions FROM users u
        JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.institute_id=? AND u.deleted_at IS NULL
        ${userScope ? 'AND (u.branch_id=? OR u.branch_id IS NULL)' : ''}`,
        p.id, inst, ...(userScope ? [userScope] : []));
      if (!u) throw new ApiError('User not found', 'NOT_FOUND');
      return this.publicUser(u);
    }
    if (action === 'create') {
      const username = String(p.username ?? '').trim().toLowerCase();
      const password = String(p.password ?? '');
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new ApiError('Username must be 3-40 letters/numbers', 'VALIDATION');
      assertPasswordPolicy(password);
      const role = this.resolveRole(p, inst);
      this.assertCanGrantRole(user, role);
      const scope = this.branchScope(user);
      const branchId = p.branch_id ?? p.branchId ?? scope ?? null;
      if (scope && branchId !== scope) {
        throw new ApiError('You can only create users for your own branch', 'FORBIDDEN');
      }
      if (this.one('SELECT id FROM users WHERE institute_id=? AND lower(username)=? AND deleted_at IS NULL', inst, username)) {
        throw new ApiError('That username is already taken', 'VALIDATION');
      }
      const uid = uuid(); const now = nowIso();
      this.run(`INSERT INTO users(id,institute_id,branch_id,username,password_hash,name,email,phone,role_id,teacher_id,staff_id,active,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, uid, inst, branchId, username,
        hashPassword(password), p.name ?? username, p.email ?? null,
        p.phone ? toLatinDigits(String(p.phone)) : null, role.id,
        p.teacher_id ?? p.teacherId ?? null, p.staff_id ?? p.staffId ?? null,
        p.active === false ? 0 : 1, now, now);
      this.audit(user, 'users.create', 'users', uid, { username }, ctx.remoteAddress);
      return this.usersOp('get', { id: uid }, user, ctx);
    }
    const target = this.one('SELECT * FROM users WHERE id=? AND institute_id=? AND deleted_at IS NULL', p.id, inst);
    if (!target) throw new ApiError('User not found', 'NOT_FOUND');
    if (userScope && String(target.branch_id ?? '') !== userScope && String(target.id) !== user.id) {
      // A branch-restricted admin must not reset/edit/delete another
      // branch's (or an institute-wide) account.
      throw new ApiError('You can only manage users of your own branch', 'FORBIDDEN');
    }
    this.assertCanTouchUser(user, target);
    if (action === 'resetPassword') {
      const password = String(p.password ?? p.newPassword ?? '');
      assertPasswordPolicy(password);
      this.run('UPDATE users SET password_hash=?, must_change_password=1, updated_at=? WHERE id=?',
        hashPassword(password), nowIso(), target.id);
      this.run('DELETE FROM auth_sessions WHERE user_id=?', target.id);
      this.audit(user, 'users.resetPassword', 'users', String(target.id), undefined, ctx.remoteAddress);
      return { reset: true };
    }
    if (action === 'remove' || action === 'delete') {
      if (String(target.id) === user.id) throw new ApiError('You cannot delete your own account', 'VALIDATION');
      this.assertNotLastOwner(target, inst);
      this.run('UPDATE users SET deleted_at=?, active=0, updated_at=? WHERE id=?', nowIso(), nowIso(), target.id);
      this.run('DELETE FROM auth_sessions WHERE user_id=?', target.id);
      this.audit(user, 'users.delete', 'users', String(target.id), undefined, ctx.remoteAddress);
      return { deleted: true, id: target.id };
    }
    // update
    if (p.phone) p.phone = toLatinDigits(String(p.phone));
    const sets: string[] = [], args: unknown[] = [];
    const map: Record<string, string> = { name: 'name', email: 'email', phone: 'phone',
      branch_id: 'branch_id', branchId: 'branch_id', teacher_id: 'teacher_id', staff_id: 'staff_id' };
    for (const [k, col] of Object.entries(map)) if (k in p) { sets.push(`${col}=?`); args.push(p[k] ?? null); }
    if ('active' in p) {
      if (String(target.id) === user.id && p.active === false) throw new ApiError('You cannot deactivate yourself', 'VALIDATION');
      if (p.active === false) this.assertNotLastOwner(target, inst);
      sets.push('active=?'); args.push(p.active ? 1 : 0);
    }
    if (p.role_id || p.roleId || p.role || p.roleName) {
      const newRole = this.resolveRole(p, inst);
      this.assertCanGrantRole(user, newRole);
      if (String(newRole.id) !== String(target.role_id)) this.assertNotLastOwner(target, inst);
      sets.push('role_id=?'); args.push(newRole.id);
    }
    const scope = this.branchScope(user);
    if (scope && ('branch_id' in p || 'branchId' in p)
        && (p.branch_id ?? p.branchId ?? null) !== scope) {
      throw new ApiError('You can only assign users to your own branch', 'FORBIDDEN');
    }
    if (p.password) { assertPasswordPolicy(String(p.password)); sets.push('password_hash=?'); args.push(hashPassword(String(p.password))); }
    if (!sets.length) return this.usersOp('get', { id: target.id }, user, ctx);
    sets.push('updated_at=?'); args.push(nowIso(), target.id);
    this.run(`UPDATE users SET ${sets.join(',')} WHERE id=?`, ...args);
    if (p.password || p.active === false) {
      this.run('DELETE FROM auth_sessions WHERE user_id=?', target.id);
    }
    this.audit(user, 'users.update', 'users', String(target.id), undefined, ctx.remoteAddress);
    return this.usersOp('get', { id: target.id }, user, ctx);
  }
  private resolveRole(p: Params, inst: string): Row {
    const roleId = p.role_id ?? p.roleId;
    if (roleId) {
      const r = this.one('SELECT * FROM roles WHERE id=? AND institute_id=? AND deleted_at IS NULL', roleId, inst);
      if (!r) throw new ApiError('Role not found', 'VALIDATION');
      return r;
    }
    const name = String(p.role ?? p.roleName ?? 'Receptionist');
    ensureRoles(this.db, inst);
    const r = this.one('SELECT * FROM roles WHERE institute_id=? AND name=? AND deleted_at IS NULL', inst, name);
    if (!r) throw new ApiError(`Role not found: ${name}`, 'VALIDATION');
    return r;
  }
  private assertNotLastOwner(target: Row, inst: string): void {
    const role = this.one('SELECT name FROM roles WHERE id=?', target.role_id);
    if (role?.name !== 'Owner') return;
    const owners = Number(this.one(`SELECT COUNT(*) c FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.institute_id=? AND r.name='Owner' AND u.active=1 AND u.deleted_at IS NULL`, inst)?.c ?? 0);
    if (owners <= 1) throw new ApiError('Cannot remove the last Owner account', 'VALIDATION');
  }
  private rolesOp(action: string, p: Params, user: SessionUser, ctx: DispatchContext): unknown {
    const inst = user.instituteId;
    ensureRoles(this.db, inst);
    const pubRole = (r: Row): Row => {
      let permissions: unknown = {};
      try { permissions = JSON.parse(String(r.permissions ?? '{}')); } catch { /* {} */ }
      if (r.name === 'Owner') permissions = allPermissions();
      const users = Number(this.one('SELECT COUNT(*) c FROM users WHERE role_id=? AND deleted_at IS NULL', r.id)?.c ?? 0);
      return { ...pub(r), permissions, userCount: users, isSystem: Number(r.is_system) === 1 };
    };
    if (action === 'list') {
      const rows = this.all('SELECT * FROM roles WHERE institute_id=? AND deleted_at IS NULL ORDER BY is_system DESC, created_at', inst);
      return { rows: rows.map(pubRole), total: rows.length, modules: ENTITY_MODULES, actions: ACTIONS };
    }
    if (action === 'create') {
      const name = String(p.name ?? '').trim();
      if (!name) throw new ApiError('Role name is required', 'VALIDATION');
      if (this.one('SELECT id FROM roles WHERE institute_id=? AND lower(name)=? AND deleted_at IS NULL', inst, name.toLowerCase())) {
        throw new ApiError('A role with that name already exists', 'VALIDATION');
      }
      if (name.toLowerCase() === 'owner') {
        throw new ApiError('The Owner role already exists and cannot be recreated.', 'FORBIDDEN');
      }
      this.assertCanGrantPermissions(user, sanitizePermissions(p.permissions) as Record<string, string[]>);
      const rid = uuid(); const now = nowIso();
      this.run(`INSERT INTO roles(id,institute_id,name,permissions,is_system,created_at,updated_at)
        VALUES(?,?,?,?,0,?,?)`, rid, inst, name, JSON.stringify(sanitizePermissions(p.permissions)), now, now);
      this.audit(user, 'roles.create', 'roles', rid, { name }, ctx.remoteAddress);
      return pubRole(this.one('SELECT * FROM roles WHERE id=?', rid) as Row);
    }
    const role = this.one('SELECT * FROM roles WHERE id=? AND institute_id=? AND deleted_at IS NULL', p.id, inst);
    if (!role) throw new ApiError('Role not found', 'NOT_FOUND');
    if (action === 'remove' || action === 'delete') {
      if (Number(role.is_system) === 1) throw new ApiError('System roles cannot be deleted', 'VALIDATION');
      const inUse = Number(this.one('SELECT COUNT(*) c FROM users WHERE role_id=? AND deleted_at IS NULL', role.id)?.c ?? 0);
      if (inUse > 0) throw new ApiError(`Role is assigned to ${inUse} user(s)`, 'VALIDATION');
      this.run('UPDATE roles SET deleted_at=?, updated_at=? WHERE id=?', nowIso(), nowIso(), role.id);
      this.audit(user, 'roles.delete', 'roles', String(role.id), undefined, ctx.remoteAddress);
      return { deleted: true, id: role.id };
    }
    if (role.name === 'Owner' && p.permissions) throw new ApiError('Owner always has full permissions', 'VALIDATION');
    if (role.name === 'Owner' && user.roleName !== 'Owner') {
      throw new ApiError('Only an Owner can modify the Owner role.', 'FORBIDDEN');
    }
    if (p.name && String(p.name).trim().toLowerCase() === 'owner' && role.name !== 'Owner') {
      throw new ApiError('A role cannot be renamed to Owner.', 'FORBIDDEN');
    }
    if (p.permissions) {
      this.assertCanGrantPermissions(user, sanitizePermissions(p.permissions) as Record<string, string[]>);
    }
    const sets: string[] = [], args: unknown[] = [];
    if (p.name && Number(role.is_system) !== 1) { sets.push('name=?'); args.push(String(p.name).trim()); }
    if (p.permissions) { sets.push('permissions=?'); args.push(JSON.stringify(sanitizePermissions(p.permissions))); }
    if (sets.length) {
      sets.push('updated_at=?'); args.push(nowIso(), role.id);
      this.run(`UPDATE roles SET ${sets.join(',')} WHERE id=?`, ...args);
    }
    this.audit(user, 'roles.update', 'roles', String(role.id), undefined, ctx.remoteAddress);
    return pubRole(this.one('SELECT * FROM roles WHERE id=?', role.id) as Row);
  }

  // ---- generic entity CRUD ----
  private branchScope(user: SessionUser): string | null {
    // Branch-restricted users (branch set, not Owner/Admin) see own branch + unassigned.
    if (!user.branchId || ['Owner', 'Admin'].includes(user.roleName)) return null;
    return user.branchId;
  }
  private validateValue(entity: Entity, field: Entity['fields'][number], value: unknown, user: SessionUser): unknown {
    if (value === undefined || value === '') value = null;
    if (value === null) {
      if (field.required) throw new ApiError(`${field.en} is required`, 'VALIDATION');
      return field.type === 'money' || field.type === 'number' || field.type === 'bool' ? 0 : null;
    }
    // Bengali-digit input normalised for every typed field (D-16).
    const latin = (v: unknown): string => toLatinDigits(String(v).trim());
    switch (field.type) {
      case 'money': {
        const n = typeof value === 'string'
          ? Number(latin(value).replace(/[৳,\s]/g, '').replace(/^Tk\.?/i, '')) : value;
        if (typeof n !== 'number' || !Number.isInteger(n)) {
          throw new ApiError(`${field.en} must be integer paisa`, 'VALIDATION');
        }
        if (n < 0) throw new ApiError(`${field.en} cannot be negative`, 'VALIDATION');
        return n;
      }
      case 'number': {
        const n = typeof value === 'string' ? Number(latin(value).replace(/[,\s]/g, '')) : value;
        if (typeof n !== 'number' || !Number.isFinite(n)) throw new ApiError(`${field.en} must be a number`, 'VALIDATION');
        const nonNegative = ['capacity', 'duration_months', 'duration_min', 'full_marks', 'pass_marks',
          'total_marks', 'total_copies', 'available', 'classes', 'sort', 'due_day', 'discount_pct',
          'value_pct', 'written', 'mcq', 'practical', 'viva', 'correct', 'wrong', 'unanswered',
          'grace', 'negative_mark', 'marks', 'negative', 'position', 'beds',
          'low_stock_level', 'completion_year', 'installment_count', 'interval_months'];
        if (nonNegative.includes(field.key) && n < 0) {
          throw new ApiError(`${field.en} cannot be negative`, 'VALIDATION');
        }
        if (['discount_pct', 'value_pct'].includes(field.key) && n > 100) {
          throw new ApiError(`${field.en} cannot exceed 100%`, 'VALIDATION');
        }
        if (field.key === 'due_day' && n !== 0 && (n < 1 || n > 31)) {
          throw new ApiError(`${field.en} must be between 1 and 31`, 'VALIDATION');
        }
        const integerFields = ['capacity', 'total_copies', 'available', 'due_day', 'beds',
          'installment_count', 'interval_months', 'position', 'duration_min'];
        if (integerFields.includes(field.key) && !Number.isInteger(n)) {
          throw new ApiError(`${field.en} must be a whole number`, 'VALIDATION');
        }
        return n;
      }
      case 'bool': {
        const v = typeof value === 'string' ? latin(value).toLowerCase() : value;
        return v === true || v === 1 || v === '1' || v === 'true' || v === 'yes' || v === 'হ্যাঁ' ? 1 : 0;
      }
      case 'select': {
        const s = String(value);
        if (field.options && !field.options.includes(s)) {
          throw new ApiError(`${field.en} must be one of: ${field.options.join(', ')}`, 'VALIDATION');
        }
        return s;
      }
      case 'date': {
        const s = latin(value).slice(0, 10);
        // Real calendar dates only (D-17): Date.parse rolls 2026-02-31 over
        // to March, so round-trip the components instead.
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        const real = m && (() => {
          const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
          return dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1
            && dt.getUTCDate() === Number(m[3]);
        })();
        if (!real) throw new ApiError(`${field.en} must be a valid date`, 'VALIDATION');
        return s;
      }
      case 'time': {
        const s = latin(value).slice(0, 5);
        const m = /^(\d{2}):(\d{2})$/.exec(s);
        if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
          throw new ApiError(`${field.en} must be HH:MM`, 'VALIDATION');
        }
        return s;
      }
      case 'email': {
        const s = latin(value);
        if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new ApiError(`${field.en} is not a valid email`, 'VALIDATION');
        return s || null;
      }
      case 'phone': {
        const s = latin(value);
        if (s && !/^[+\d][\d\s-]{5,18}$/.test(s)) throw new ApiError(`${field.en} is not a valid phone number`, 'VALIDATION');
        return s || null;
      }
      case 'ref': {
        const s = String(value);
        const refEntity = field.ref ? ENTITY_BY_KEY[field.ref] : undefined;
        if (refEntity) {
          const where = refEntity.tenant === false ? 'id=?' : 'id=? AND institute_id=?';
          const args = refEntity.tenant === false ? [s] : [s, user.instituteId];
          const found = this.one(`SELECT id FROM ${refEntity.table} WHERE ${where} AND deleted_at IS NULL`, ...args);
          if (!found) throw new ApiError(`${field.en} does not exist`, 'VALIDATION');
        }
        return s;
      }
      default: {
        // Identifiers stay Latin even when typed with Bengali digits.
        const identifierKeys = ['roll', 'code', 'invoice_no', 'receipt_no', 'cert_no',
          'admission_id', 'isbn', 'period', 'reference'];
        return identifierKeys.includes(field.key) ? latin(value) : String(value);
      }
    }
  }
  private entityData(entity: Entity, p: Params): Row {
    const src: Row = (p.data && typeof p.data === 'object') ? p.data : p;
    const out: Row = {};
    for (const f of entity.fields) {
      if (f.key in src) out[f.key] = src[f.key];
      else {
        const camel = f.key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
        if (camel in src) out[f.key] = src[camel];
      }
    }
    return out;
  }
  private entityWhere(entity: Entity, p: Params, user: SessionUser, allowDeleted = false): { sql: string; args: unknown[] } {
    const where: string[] = [], args: unknown[] = [];
    if (entity.tenant !== false) { where.push('institute_id=?'); args.push(user.instituteId); }
    else { where.push('id=?'); args.push(user.instituteId); } // institutes: own only
    if (!allowDeleted) where.push('deleted_at IS NULL'); // client includeDeleted is never honoured
    const scope = this.branchScope(user);
    if (scope && entity.fields.some((f) => f.key === 'branch_id')) {
      where.push('(branch_id=? OR branch_id IS NULL)'); args.push(scope);
    }
    const filters: Row = { ...(p.filters && typeof p.filters === 'object' ? p.filters : {}) };
    for (const f of entity.fields) if (f.key in p && !['page', 'pageSize'].includes(f.key)) filters[f.key] = p[f.key];
    for (const [k, v] of Object.entries(filters)) {
      if (!entity.fields.some((f) => f.key === k) || v === undefined || v === '' || v === null) continue;
      where.push(`${k}=?`); args.push(v);
    }
    const q = toLatinDigits(String(p.search ?? p.q ?? '').trim());
    if (q) {
      const cols = entity.fields.filter((f) => f.search || ['name', 'title', 'phone', 'question'].includes(f.key)).map((f) => f.key);
      if (cols.length) {
        // %/_/\ in the query are literal characters, never wildcards (D-12).
        where.push(`(${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
        for (let i = 0; i < cols.length; i++) args.push(`%${escapeLike(q)}%`);
      }
    }
    return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
  }
  // Generic CRUD on finance entities is routed through the finance delegate
  // (ledger posting + allocation + invariants) or refused — never a raw
  // insert/update that bypasses billed/collected/advance rules (D-17).
  private financeCreate(entity: Entity, p: Params, user: SessionUser, ctx: DispatchContext): unknown {
    const data = this.entityData(entity, p);
    const row: Row = {};
    for (const f of entity.fields) row[f.key] = this.validateValue(entity, f, data[f.key], user);
    const scope = this.branchScope(user);
    if (scope && 'branch_id' in row && row.branch_id && row.branch_id !== scope) {
      throw new ApiError('You can only create records for your own branch', 'FORBIDDEN');
    }
    if (scope && 'branch_id' in row && !row.branch_id) row.branch_id = scope;
    if (scope && row.student_id) {
      const stu = this.one('SELECT branch_id FROM students WHERE id=? AND institute_id=?',
        row.student_id, user.instituteId);
      if (stu?.branch_id && String(stu.branch_id) !== scope) {
        throw new ApiError('That student belongs to another branch', 'FORBIDDEN');
      }
    }
    const fin = financeModule.createFinance(this.db);
    const wrap = (fn: () => unknown): unknown => {
      try { return fn(); } catch (err: any) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(err?.message ?? 'Finance validation failed', 'VALIDATION');
      }
    };
    let result: unknown;
    if (entity.key === 'invoices') {
      const net = Number(row.amount ?? 0) - Number(row.discount ?? 0) + Number(row.fine ?? 0);
      if (Number(row.amount ?? 0) <= 0) throw new ApiError('Invoice amount must be more than zero', 'VALIDATION');
      if (net < 0) throw new ApiError('Discount cannot exceed amount + fine', 'VALIDATION');
      if (Number(row.paid ?? 0) > net) {
        throw new ApiError('Paid cannot exceed the billed amount — record any excess as an advance payment.', 'VALIDATION');
      }
      if (row.status === 'Waived' || row.status === 'Cancelled') {
        throw new ApiError('Create the invoice first, then waive or cancel it through finance actions.', 'VALIDATION');
      }
      const inv: any = wrap(() => fin.createInvoice({
        institute_id: user.instituteId, student_id: row.student_id,
        enrollment_id: row.enrollment_id ?? null, category: row.category || 'Monthly Tuition',
        period: row.period ?? null, amount: row.amount, discount: row.discount ?? 0,
        fine: row.fine ?? 0, due_date: row.due_date ?? null, branch_id: row.branch_id ?? null,
        notes: row.notes ?? undefined, invoice_no: row.invoice_no || undefined,
      }));
      // A paid amount supplied at creation is collected properly (payment +
      // allocation + ledger), not written onto the invoice row.
      const alreadyPaid = Number(inv.paid ?? 0);
      if (Number(row.paid ?? 0) > alreadyPaid) {
        wrap(() => fin.collectPayment({
          institute_id: user.instituteId, student_id: row.student_id,
          amount: Number(row.paid) - alreadyPaid, method: 'Cash',
          invoice_id: inv.id, allocation: 'target-only',
        }));
      }
      result = pub(this.one('SELECT * FROM invoices WHERE id=?', inv.id));
    } else if (entity.key === 'payments') {
      if (Number(row.amount ?? 0) <= 0) throw new ApiError('Payment amount must be more than zero', 'VALIDATION');
      if (!row.student_id) throw new ApiError('Student is required for a payment', 'VALIDATION');
      if (row.status && row.status !== 'Completed') {
        throw new ApiError('A new payment is Completed; use refund/reverse for corrections.', 'VALIDATION');
      }
      const res: any = wrap(() => fin.collectPayment({
        institute_id: user.instituteId, student_id: row.student_id, amount: row.amount,
        method: row.method || 'Cash', account_id: row.account_id ?? null,
        date: row.date ?? undefined, reference: row.reference ?? undefined,
        receipt_no: row.receipt_no || undefined, notes: row.notes ?? undefined,
        invoice_id: row.invoice_id ?? null,
      }));
      result = { ...pub(res.payment), allocations: res.allocations, advance: res.advance };
    } else if (entity.key === 'expenses') {
      if (Number(row.amount ?? 0) <= 0) throw new ApiError('Amount must be more than zero', 'VALIDATION');
      const input = { institute_id: user.instituteId, title: row.title,
        category: row.category || 'Other', amount: row.amount, method: row.method || 'Cash',
        account_id: row.account_id ?? null, branch_id: row.branch_id ?? null,
        date: row.date ?? undefined, notes: row.notes ?? undefined };
      result = pub(wrap(() => (row.kind === 'Other Income'
        ? fin.recordIncome(input) : fin.recordExpense(input))) as Row);
    } else { // payroll
      throw new ApiError(
        'Payroll is generated through finance.generatePayroll so salary, advance and ledger stay consistent.',
        'VALIDATION');
    }
    this.audit(user, `${entity.key}.create`, entity.key,
      String((result as Row)?.id ?? ''), undefined, ctx.remoteAddress);
    return result;
  }
  private financeUpdate(entity: Entity, existing: Row, data: Row, p: Params,
      user: SessionUser, ctx: DispatchContext): unknown {
    const validated: Row = {};
    for (const f of entity.fields) {
      if (f.key in data) validated[f.key] = this.validateValue(entity, f, data[f.key], user);
    }
    const changed = (k: string): boolean =>
      k in validated && String(validated[k] ?? '') !== String(existing[k] ?? '');
    const fin = financeModule.createFinance(this.db);
    const wrap = (fn: () => unknown): unknown => {
      try { return fn(); } catch (err: any) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(err?.message ?? 'Finance validation failed', 'VALIDATION');
      }
    };
    if (entity.key === 'invoices') {
      // Discount/fine increases route through finance adjustments; every
      // other financial change must use collect/waiver/cancel actions.
      if (changed('discount') && Number(validated.discount) > Number(existing.discount ?? 0)) {
        wrap(() => fin.applyDiscount(String(existing.id),
          Number(validated.discount) - Number(existing.discount ?? 0), {}));
        delete validated.discount;
      }
      if (changed('fine') && Number(validated.fine) > Number(existing.fine ?? 0)) {
        wrap(() => fin.applyFine(String(existing.id),
          Number(validated.fine) - Number(existing.fine ?? 0), {}));
        delete validated.fine;
      }
      for (const k of ['amount', 'discount', 'fine', 'paid', 'status', 'student_id']) {
        if (changed(k)) {
          throw new ApiError(
            `Invoice ${k} cannot be edited directly — use collect payment, waiver/discount/fine or cancel actions.`,
            'VALIDATION');
        }
      }
    } else if (entity.key === 'payments') {
      for (const k of ['amount', 'method', 'date', 'account_id', 'student_id', 'invoice_id', 'status']) {
        if (changed(k)) {
          throw new ApiError(
            `Payment ${k} cannot be edited directly — refund or reverse the payment instead.`, 'VALIDATION');
        }
      }
    } else if (entity.key === 'expenses') {
      for (const k of ['amount', 'kind', 'method', 'account_id', 'date', 'category']) {
        if (changed(k)) {
          throw new ApiError(
            `Expense ${k} cannot be edited directly — reverse it and record a corrected entry.`, 'VALIDATION');
        }
      }
    } else { // payroll
      for (const k of ['person_type', 'person_id', 'period', 'base', 'bonus', 'deduction',
        'advance', 'net', 'paid', 'status']) {
        if (changed(k)) {
          throw new ApiError(
            `Payroll ${k} cannot be edited directly — use generate/pay payroll actions.`, 'VALIDATION');
        }
      }
    }
    const sets: string[] = [], vals: unknown[] = [];
    for (const [k, v] of Object.entries(validated)) {
      if (String(v ?? '') === String(existing[k] ?? '')) continue;
      sets.push(`${k}=?`); vals.push(v);
    }
    if (sets.length) {
      sets.push('updated_at=?', 'updated_by=?'); vals.push(nowIso(), user.id, existing.id);
      this.run(`UPDATE ${entity.table} SET ${sets.join(',')} WHERE id=?`, ...vals);
      this.audit(user, `${entity.key}.update`, entity.key, String(existing.id), undefined, ctx.remoteAddress);
    }
    void p;
    return pub(this.one(`SELECT * FROM ${entity.table} WHERE id=?`, existing.id));
  }
  private entityOp(entity: Entity, action: string, p: Params, user: SessionUser, ctx: DispatchContext): unknown {
    const table = entity.table;
    if (action === 'list' || action === 'search' || action === 'count') {
      const { sql, args } = this.entityWhere(entity, p, user);
      const total = Number(this.one(`SELECT COUNT(*) c FROM ${table} ${sql}`, ...args)?.c ?? 0);
      if (action === 'count') return { total, count: total };
      const pageSize = Math.min(500, Math.max(1, Number(p.pageSize ?? p.limit ?? 50)));
      const page = Math.max(1, Number(p.page ?? 1));
      const offset = p.offset !== undefined ? Math.max(0, Number(p.offset)) : (page - 1) * pageSize;
      const sortCol = entity.fields.some((f) => f.key === p.sort) ? String(p.sort) : 'created_at';
      const dir = String(p.order ?? p.direction ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
      const rows = this.all(`SELECT * FROM ${table} ${sql} ORDER BY ${sortCol} ${dir} LIMIT ? OFFSET ?`,
        ...args, pageSize, offset);
      return { rows: pubAll(rows), total, page, pageSize };
    }
    if (action === 'exportCsv') {
      const { sql, args } = this.entityWhere(entity, { ...p, pageSize: 100000 }, user);
      const rows = this.all(`SELECT * FROM ${table} ${sql} ORDER BY created_at DESC LIMIT 100000`, ...args);
      // Human headers, never internal UUID fields (D-21): no id column, and
      // ref columns export the referenced record's label, not its UUID.
      // Import resolves those labels back to ids (entityImportCsv).
      const refLabels = new Map<string, Map<string, string>>();
      for (const f of entity.fields) {
        if (f.type !== 'ref' || !f.ref) continue;
        const refEntity = ENTITY_BY_KEY[f.ref];
        if (!refEntity) continue;
        const labelCol = ['name', 'title', 'invoice_no', 'receipt_no', 'cert_no']
          .find((c) => refEntity.fields.some((x) => x.key === c)) ?? 'name';
        const map = new Map<string, string>();
        const refRows = refEntity.tenant === false
          ? this.all(`SELECT id, ${labelCol} AS label FROM ${refEntity.table} WHERE deleted_at IS NULL`)
          : this.all(`SELECT id, ${labelCol} AS label FROM ${refEntity.table}
              WHERE institute_id=? AND deleted_at IS NULL`, user.instituteId);
        for (const r of refRows) map.set(String(r.id), String(r.label ?? ''));
        refLabels.set(f.key, map);
      }
      const cols = entity.fields.map((f) => f.en);
      const mapped = rows.map((r) => {
        const o: Row = {};
        for (const f of entity.fields) {
          o[f.en] = f.type === 'money' ? Number(r[f.key] ?? 0) / 100
            : f.type === 'ref' && r[f.key] ? (refLabels.get(f.key)?.get(String(r[f.key])) ?? '')
            : r[f.key];
        }
        return o;
      });
      const csv = toCsv(cols, mapped).replace(/^\uFEFF/, ''); // renderer adds BOM
      return { csv, content: csv, filename: `${entity.key}.csv`, rows: rows.length };
    }
    if (action === 'importCsv') return this.entityImportCsv(entity, p, user, ctx);
    if (action === 'create') {
      if (entity.key === 'institutes') {
        // No orphan institutes (D-19): a new institute needs its own owner
        // account, created through system.setupInstitute by an Owner.
        if (p.username && p.password && (p.ownerName || p.owner_name)) {
          return this.setupInstitute({ ...p, instituteName: p.instituteName ?? p.name,
            ownerName: p.ownerName ?? p.owner_name }, user);
        }
        throw new ApiError(
          'Use Add Institute (system.setupInstitute) with owner name, username and password to create another institute.',
          'VALIDATION');
      }
      if (FINANCE_GUARDED.has(entity.key)) return this.financeCreate(entity, p, user, ctx);
      const data = this.entityData(entity, p);
      const row: Row = { id: typeof p.id === 'string' && p.id ? p.id : uuid() };
      if (this.one(`SELECT id FROM ${table} WHERE id=?`, row.id)) {
        throw new ApiError('A record with that id already exists', 'VALIDATION');
      }
      if (entity.tenant !== false) row.institute_id = user.instituteId;
      for (const f of entity.fields) row[f.key] = this.validateValue(entity, f, data[f.key], user);
      const scope = this.branchScope(user);
      if (scope && 'branch_id' in row && row.branch_id && row.branch_id !== scope) {
        throw new ApiError('You can only create records for your own branch', 'FORBIDDEN');
      }
      if (scope && 'branch_id' in row && !row.branch_id) row.branch_id = scope;
      this.autoNumber(entity, row, user);
      this.validateCrossField(entity, row, user);
      this.preCreateHooks(entity, row, p, user);
      const now = nowIso();
      row.created_at = now; row.updated_at = now; row.created_by = user.id; row.updated_by = user.id;
      const keys = Object.keys(row);
      tx(this.db, () => {
        this.run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`,
          ...keys.map((k) => row[k]));
      });
      if (entity.key === 'bookIssues') this.syncBookAvailability(row.book_id, user);
      this.audit(user, `${entity.key}.create`, entity.key, String(row.id), undefined, ctx.remoteAddress);
      return pub(this.one(`SELECT * FROM ${table} WHERE id=?`, row.id));
    }
    // get / update / remove / restore need an id, tenant + branch scoped
    const targetId = String(p.id ?? p.data?.id ?? '');
    if (!targetId) throw new ApiError('id is required', 'VALIDATION');
    const { sql, args } = this.entityWhere(entity, {}, user, action === 'restore');
    const existing = this.one(`SELECT * FROM ${table} ${sql} AND id=?`, ...args, targetId);
    if (!existing) throw new ApiError(`${entity.en} record not found`, 'NOT_FOUND');
    if (action === 'get') return pub(existing);
    if (entity.key === 'institutes' && action !== 'update') {
      throw new ApiError('An institute cannot be deleted or restored from here.', 'VALIDATION');
    }
    if (FINANCE_GUARDED.has(entity.key) && action !== 'update') {
      throw new ApiError(
        `${entity.en} cannot be deleted directly — use the finance actions (cancel invoice, refund/reverse payment, reverse expense) so the ledger stays correct.`,
        'VALIDATION');
    }
    if (action === 'remove' || action === 'delete') {
      this.run(`UPDATE ${table} SET deleted_at=?, updated_at=?, updated_by=? WHERE id=?`,
        nowIso(), nowIso(), user.id, targetId);
      if (entity.key === 'bookIssues') this.syncBookAvailability(existing.book_id, user);
      this.audit(user, `${entity.key}.delete`, entity.key, targetId, undefined, ctx.remoteAddress);
      return { deleted: true, id: targetId };
    }
    if (action === 'restore') {
      if (entity.key === 'bookIssues') {
        this.validateCrossField(entity, existing, user, targetId);
      }
      this.run(`UPDATE ${table} SET deleted_at=NULL, updated_at=?, updated_by=? WHERE id=?`, nowIso(), user.id, targetId);
      if (entity.key === 'bookIssues') this.syncBookAvailability(existing.book_id, user);
      this.audit(user, `${entity.key}.restore`, entity.key, targetId, undefined, ctx.remoteAddress);
      return pub(this.one(`SELECT * FROM ${table} WHERE id=?`, targetId));
    }
    // update
    const data = this.entityData(entity, p);
    const scope = this.branchScope(user);
    if (scope && 'branch_id' in data && (data.branch_id ?? null) !== scope
        && (existing.branch_id ?? null) !== (data.branch_id ?? null)) {
      // Branch-restricted users cannot move a record out of their branch (D-05).
      throw new ApiError('You cannot move records to another branch', 'FORBIDDEN');
    }
    if (FINANCE_GUARDED.has(entity.key)) return this.financeUpdate(entity, existing, data, p, user, ctx);
    if (entity.key === 'accounts' && 'balance' in data
        && Number(data.balance) !== Number(existing.balance ?? 0)) {
      throw new ApiError('Account balance is maintained by finance transactions and cannot be edited directly.', 'VALIDATION');
    }
    if (entity.key === 'accounts' && 'opening_balance' in data
        && Number(data.opening_balance) !== Number(existing.opening_balance ?? 0)) {
      throw new ApiError('Opening balance cannot be changed after account creation — record a reconciliation adjustment instead.', 'VALIDATION');
    }
    const sets: string[] = [], vals: unknown[] = [];
    for (const f of entity.fields) {
      if (!(f.key in data)) continue;
      const v = this.validateValue(entity, f, data[f.key], user);
      sets.push(`${f.key}=?`); vals.push(v);
    }
    if (entity.key === 'routines' && p.force !== true) this.routineConflictCheck({ ...existing, ...data }, user, targetId);
    if (!sets.length) return pub(existing);
    // Same invariant guards as create, against the merged row: an update
    // must not move a student into a full batch, double-book a bed, drive
    // stock negative, etc. (previously only create was guarded).
    const merged: Row = { ...existing };
    for (const f of entity.fields) {
      if (f.key in data) merged[f.key] = this.validateValue(entity, f, data[f.key], user);
    }
    this.validateCrossField(entity, merged, user, targetId);
    this.preCreateHooks(entity, merged, p, user, targetId);
    sets.push('updated_at=?', 'updated_by=?'); vals.push(nowIso(), user.id, targetId);
    this.run(`UPDATE ${table} SET ${sets.join(',')} WHERE id=?`, ...vals);
    if (entity.key === 'bookIssues') {
      this.syncBookAvailability(existing.book_id, user);
      if (merged.book_id && String(merged.book_id) !== String(existing.book_id)) {
        this.syncBookAvailability(merged.book_id, user);
      }
    }
    this.audit(user, `${entity.key}.update`, entity.key, targetId, undefined, ctx.remoteAddress);
    return pub(this.one(`SELECT * FROM ${table} WHERE id=?`, targetId));
  }
  private autoNumber(entity: Entity, row: Row, user: SessionUser): void {
    const specs: Record<string, [string, string]> = {
      invoices: ['invoice_no', `INV-${today().slice(0, 7)}-`],
      payments: ['receipt_no', 'RCPT-'], certificates: ['cert_no', 'CERT-'],
      enrollments: ['admission_id', 'ADM-'],
    };
    const spec = specs[entity.key];
    if (spec && !row[spec[0]]) {
      row[spec[0]] = `${spec[1]}${String(nextCounter(this.db, user.instituteId, entity.key)).padStart(4, '0')}`;
    }
  }
  private preCreateHooks(entity: Entity, row: Row, p: Params, user: SessionUser, excludeId?: string): void {
    if (entity.key === 'students' && !excludeId && p.force !== true) {
      // Static delegate (D-01): the duplicate check always runs and its
      // failures are never silently swallowed.
      const matches = academicModule.findDuplicateStudents(this.db, {
        instituteId: user.instituteId,
        student: { name: row.name, phone: row.phone, guardian_phone: row.guardian_phone, dob: row.dob },
      });
      const strong = (matches ?? []).filter((m: Row) => Number(m.score ?? 0) >= 70);
      if (strong.length) {
        throw new ApiError('A very similar student already exists. Review duplicates or save with force.',
          'DUPLICATE', strong);
      }
    }
    if (entity.key === 'routines' && p.force !== true) this.routineConflictCheck(row, user);
    // Competitor-gap guards: capacity/bed/stock/transport/scholarship rules
    // hold even through generic CRUD, not only through the workflow screens.
    const guard = (fn: () => void) => {
      try { fn(); } catch (err: any) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(err?.message ?? 'Validation failed', err?.code ?? 'VALIDATION');
      }
    };
    if (entity.key === 'enrollments' && row.batch_id
        && String(row.status ?? 'Active') === 'Active' && p.force !== true) {
      const batch = this.one('SELECT * FROM batches WHERE id=? AND institute_id=?',
        row.batch_id, user.instituteId);
      const capacity = Number(batch?.capacity ?? 0);
      if (batch && capacity > 0) {
        const filled = Number(this.one(`SELECT COUNT(*) c FROM enrollments
          WHERE institute_id=? AND batch_id=? AND status='Active' AND deleted_at IS NULL
          AND id<>?`, user.instituteId, row.batch_id, excludeId ?? '')?.c ?? 0);
        if (filled >= capacity) {
          throw new ApiError(
            `Batch "${batch.name}" is full (${filled}/${capacity}). Add the student to the waitlist instead.`,
            'BATCH_FULL');
        }
      }
    }
    if (entity.key === 'waitlist' && !excludeId && !Number(row.position ?? 0)) {
      const max = Number(this.one(`SELECT COALESCE(MAX(position),0) m FROM waitlist
        WHERE institute_id=? AND batch_id=? AND status IN ('Waiting','Offered') AND deleted_at IS NULL`,
        user.instituteId, row.batch_id)?.m ?? 0);
      row.position = max + 1;
      if (!row.joined_on) row.joined_on = today();
      if (!row.status) row.status = 'Waiting';
    }
    if (entity.key === 'hostelAllocations' && String(row.status ?? 'Active') === 'Active') {
      guard(() => {
        const active = this.all(`SELECT * FROM hostel_allocations
          WHERE institute_id=? AND room_id=? AND status='Active' AND deleted_at IS NULL AND id<>?`,
          user.instituteId, row.room_id, excludeId ?? '');
        const elsewhere = this.one(`SELECT id FROM hostel_allocations
          WHERE institute_id=? AND student_id=? AND status='Active' AND deleted_at IS NULL AND id<>?`,
          user.instituteId, row.student_id, excludeId ?? '');
        if (elsewhere) throw new ApiError('Student already has an active hostel bed', 'BED_OCCUPIED');
        if (active.some((a: Row) => String(a.bed_label ?? '').trim().toLowerCase()
            === String(row.bed_label ?? '').trim().toLowerCase())) {
          throw new ApiError(`Bed ${row.bed_label} in this room is already allocated`, 'BED_OCCUPIED');
        }
        const room = this.one('SELECT beds FROM hostel_rooms WHERE id=? AND institute_id=?',
          row.room_id, user.instituteId);
        if (Number(room?.beds ?? 0) > 0 && active.length >= Number(room?.beds)) {
          throw new ApiError('All beds in this room are allocated', 'HOSTEL_FULL');
        }
      });
    }
    if (entity.key === 'stockMoves' && p.force !== true) {
      guard(() => {
        let balance = academicModule.stockBalances(this.db, { instituteId: user.instituteId })
          .items.find((i: Row) => String(i.id) === String(row.item_id))?.balance ?? 0;
        if (excludeId) { // editing a move: remove its old effect first
          const old = this.one('SELECT * FROM stock_moves WHERE id=? AND institute_id=?',
            excludeId, user.instituteId);
          if (old && String(old.item_id) === String(row.item_id)) {
            balance -= old.kind === 'Stock Out' ? -Number(old.quantity ?? 0) : Number(old.quantity ?? 0);
          }
        }
        const qty = Number(row.quantity ?? 0);
        if (!Number.isFinite(qty) || qty === 0 || (row.kind !== 'Adjustment' && qty < 0)) {
          throw new ApiError('Quantity must be positive (Adjustment may be negative)', 'VALIDATION');
        }
        const delta = row.kind === 'Stock Out' ? -qty : qty;
        if (balance + delta < 0) {
          throw new ApiError(`Only ${balance} in stock — cannot issue ${row.quantity}`, 'STOCK_NEGATIVE');
        }
      });
    }
    if (entity.key === 'transportAssignments' && String(row.status ?? 'Active') === 'Active'
        && p.force !== true) {
      guard(() => {
        const cap = academicModule.transportCapacity(this.db,
          { instituteId: user.instituteId, routeId: String(row.route_id) });
        const already = excludeId ? this.one(`SELECT id FROM transport_assignments
          WHERE id=? AND route_id=? AND status='Active'`, excludeId, row.route_id) : null;
        if (cap.full && !already) throw new ApiError('Vehicle is full on this route', 'TRANSPORT_FULL');
        const otherRoute = this.one(`SELECT id FROM transport_assignments
          WHERE institute_id=? AND student_id=? AND status='Active' AND deleted_at IS NULL AND id<>?`,
          user.instituteId, row.student_id, excludeId ?? '');
        if (otherRoute) throw new ApiError('Student already has an active transport assignment', 'VALIDATION');
      });
    }
    if (entity.key === 'scholarshipAwards' && String(row.status ?? 'Active') === 'Active') {
      guard(() => {
        const scheme = this.one('SELECT * FROM scholarships WHERE id=? AND institute_id=?',
          row.scholarship_id, user.instituteId);
        const max = Number(scheme?.max_recipients ?? 0);
        if (max > 0) {
          const active = Number(this.one(`SELECT COUNT(*) c FROM scholarship_awards
            WHERE institute_id=? AND scholarship_id=? AND status='Active' AND deleted_at IS NULL AND id<>?`,
            user.instituteId, row.scholarship_id, excludeId ?? '')?.c ?? 0);
          if (active >= max) throw new ApiError(`Scholarship cap reached (${max} recipients)`, 'SCHOLARSHIP_CAP');
        }
      });
    }
    if (entity.key === 'examDuties' && String(row.status ?? 'Assigned') !== 'Cancelled') {
      const dup = this.one(`SELECT id FROM exam_duties WHERE institute_id=? AND exam_id=?
        AND teacher_id=? AND status<>'Cancelled' AND deleted_at IS NULL AND id<>?`,
        user.instituteId, row.exam_id, row.teacher_id, excludeId ?? '');
      if (dup) throw new ApiError('Teacher already has a duty in this exam', 'DUTY_CONFLICT');
    }
  }

  /** Cross-field + uniqueness invariants for generic CRUD (create AND update).
   *  Without these, the CRUD screens could write records the workflow
   *  delegates would never accept (duplicate marks, over-full totals,
   *  issuing a book with no copies left, end before start...). */
  private validateCrossField(entity: Entity, row: Row, user: SessionUser, excludeId?: string): void {
    const inst = user.instituteId;
    const bad = (msg: string): never => { throw new ApiError(msg, 'VALIDATION'); };
    for (const [a, b] of [['start_date', 'end_date'], ['from_date', 'to_date'],
      ['valid_from', 'valid_to'], ['start_on', 'end_on']] as const) {
      if (row[a] && row[b] && String(row[a]).slice(0, 10) > String(row[b]).slice(0, 10)) {
        bad(`${entity.en}: ${a.replace(/_/g, ' ')} cannot be after ${b.replace(/_/g, ' ')}`);
      }
    }
    if (entity.key === 'exams' && Number(row.full_marks ?? 0) > 0
        && Number(row.pass_marks ?? 0) > Number(row.full_marks)) {
      bad('Pass marks cannot exceed full marks');
    }
    if (entity.key === 'books' && Number(row.available ?? 0) > Number(row.total_copies ?? 0)) {
      bad('Available copies cannot exceed total copies');
    }
    if (entity.key === 'marks' && row.exam_id && row.student_id) {
      const dup = this.one(`SELECT id FROM marks WHERE institute_id=? AND exam_id=?
        AND student_id=? AND deleted_at IS NULL AND id<>?`,
        inst, row.exam_id, row.student_id, excludeId ?? '');
      if (dup) bad('Marks already recorded for this student in this exam — edit that record');
      const exam = this.one('SELECT full_marks FROM exams WHERE id=? AND institute_id=?',
        row.exam_id, inst);
      const componentSum = ['written', 'mcq', 'practical', 'viva', 'grace']
        .reduce((n, k) => n + Number(row[k] ?? 0), 0);
      if (exam && Number(exam.full_marks) > 0 && componentSum > Number(exam.full_marks)) {
        bad(`Mark components (${componentSum}) exceed the exam full marks (${exam.full_marks})`);
      }
    }
    if (entity.key === 'attendance' && row.person_id && row.date) {
      const table = row.person_type === 'Teacher' ? 'teachers'
        : row.person_type === 'Staff' ? 'staff' : 'students';
      const person = this.one(`SELECT id FROM ${table} WHERE id=? AND institute_id=? AND deleted_at IS NULL`,
        String(row.person_id), inst);
      if (!person) bad(`${row.person_type ?? 'Student'} does not exist in this institute`);
      const dup = this.one(`SELECT id FROM attendance WHERE institute_id=? AND person_type=?
        AND person_id=? AND batch_id IS ? AND date=? AND deleted_at IS NULL AND id<>?`,
        inst, row.person_type ?? 'Student', String(row.person_id),
        row.batch_id ?? null, row.date, excludeId ?? '');
      if (dup) bad('Attendance already marked for this person on this date — edit that record');
    }
    if (entity.key === 'enrollments' && row.student_id && row.batch_id
        && String(row.status ?? 'Active') === 'Active') {
      const dup = this.one(`SELECT id FROM enrollments WHERE institute_id=? AND student_id=?
        AND batch_id=? AND status='Active' AND deleted_at IS NULL AND id<>?`,
        inst, row.student_id, row.batch_id, excludeId ?? '');
      if (dup) bad('Student is already actively enrolled in this batch');
      const batch = this.one('SELECT course_id FROM batches WHERE id=? AND institute_id=?',
        row.batch_id, inst);
      if (batch?.course_id && row.course_id && String(batch.course_id) !== String(row.course_id)) {
        bad('Enrollment course does not match the batch course');
      }
    }
    if (entity.key === 'routines') {
      try {
        academicModule.validateRoutineEntry(row as any);
      } catch (err: any) { bad(err?.message ?? 'Invalid routine entry'); }
    }
    if (entity.key === 'questions' && String(row.qtype ?? 'MCQ') === 'MCQ') {
      const options = academicModule.parseOptions(row.options);
      if (options.length < 2) bad('MCQ question needs at least two options');
      if (row.answer && academicModule.resolveAnswerIndex(row.answer, options) === null) {
        bad('Question answer does not match any option');
      }
    }
    if (entity.key === 'gradeScales' && row.rules) {
      try { academicModule.parseGradeScale(row.rules); }
      catch (err: any) { bad(err?.message ?? 'Invalid grade scale'); }
    }
    if ((entity.key === 'mcqTests' || entity.key === 'papers') && row.question_ids) {
      let ids: unknown[] = [];
      try { ids = JSON.parse(String(row.question_ids)); } catch { bad('Question list must be a JSON array'); }
      if (!Array.isArray(ids)) bad('Question list must be a JSON array');
      if (new Set(ids.map(String)).size !== ids.length) bad('Question list contains duplicates');
      for (const qid of ids) {
        const q = this.one('SELECT id FROM questions WHERE id=? AND institute_id=? AND deleted_at IS NULL',
          String(qid), inst);
        if (!q) bad(`Question ${qid} does not exist in this institute`);
      }
    }
    if (entity.key === 'bookIssues' && row.book_id
        && ['Issued', 'Overdue'].includes(String(row.status ?? 'Issued'))) {
      const book = this.one('SELECT total_copies FROM books WHERE id=? AND institute_id=?',
        row.book_id, inst);
      const out = Number(this.one(`SELECT COUNT(*) c FROM book_issues
        WHERE institute_id=? AND book_id=? AND status IN ('Issued','Overdue')
        AND deleted_at IS NULL AND id<>?`, inst, row.book_id, excludeId ?? '')?.c ?? 0);
      if (book && out >= Number(book.total_copies ?? 0)) {
        bad('No copies of this book are available to issue');
      }
    }
  }
  private syncBookAvailability(bookId: unknown, user: SessionUser): void {
    if (!bookId) return;
    const book = this.one('SELECT total_copies FROM books WHERE id=? AND institute_id=?',
      String(bookId), user.instituteId);
    if (!book) return;
    const out = Number(this.one(`SELECT COUNT(*) c FROM book_issues
      WHERE institute_id=? AND book_id=? AND status IN ('Issued','Overdue') AND deleted_at IS NULL`,
      user.instituteId, String(bookId))?.c ?? 0);
    this.run('UPDATE books SET available=?, updated_at=? WHERE id=?',
      Math.max(Number(book.total_copies ?? 0) - out, 0), nowIso(), String(bookId));
  }
  private routineConflictCheck(candidate: Row, user: SessionUser, excludeId?: string): void {
    const res = academicModule.checkRoutineConflicts(this.db, {
      instituteId: user.instituteId, excludeId,
      candidate: { batch_id: candidate.batch_id, teacher_id: candidate.teacher_id,
        room_id: candidate.room_id, day: candidate.day,
        start_time: candidate.start_time, end_time: candidate.end_time },
    });
    if (res && res.ok === false && res.conflicts?.length) {
      throw new ApiError('Routine conflict detected (teacher/room/batch overlap).', 'CONFLICT', res.conflicts);
    }
  }
  private entityImportCsv(entity: Entity, p: Params, user: SessionUser, ctx: DispatchContext): Row {
    const text = String(p.csv ?? p.content ?? p.text ?? '');
    if (!text.trim()) throw new ApiError('CSV content is required', 'VALIDATION');
    // Size/row caps (D-21): 5 MB / 10,000 rows, checked before any write.
    if (Buffer.byteLength(text, 'utf8') > 5 * 1024 * 1024) {
      throw new ApiError('CSV file is too large (maximum 5 MB).', 'VALIDATION');
    }
    const records = parseCsv(text);
    if (records.length > 10000) {
      throw new ApiError('CSV has too many rows (maximum 10,000).', 'VALIDATION');
    }
    let created = 0, updated = 0;
    const errors: { row: number; error: string }[] = [];
    records.forEach((rec, idx) => {
      try {
        const data: Row = {};
        for (const f of entity.fields) {
          const raw = rec[f.key] ?? rec[f.en] ?? rec[f.bn];
          if (raw === undefined || raw === '') continue;
          if (f.type === 'ref' && f.ref) {
            // Export writes human labels (D-21); resolve a label back to the
            // referenced id within this institute. A raw id still works.
            const refEntity = ENTITY_BY_KEY[f.ref];
            const byId = refEntity && this.one(
              `SELECT id FROM ${refEntity.table} WHERE id=? AND deleted_at IS NULL`, raw);
            if (byId) { data[f.key] = raw; continue; }
            const labelCol = refEntity && ['name', 'title', 'invoice_no', 'receipt_no', 'cert_no']
              .find((c) => refEntity.fields.some((x) => x.key === c));
            const byLabel = refEntity && labelCol && (refEntity.tenant === false
              ? this.one(`SELECT id FROM ${refEntity.table} WHERE ${labelCol}=? AND deleted_at IS NULL`, raw)
              : this.one(`SELECT id FROM ${refEntity.table}
                  WHERE ${labelCol}=? AND institute_id=? AND deleted_at IS NULL`, raw, user.instituteId));
            if (!byLabel) throw new ApiError(`${f.en} "${raw}" was not found`, 'VALIDATION');
            data[f.key] = String(byLabel.id);
            continue;
          }
          data[f.key] = f.type === 'money' ? parseAmountToPaisa(raw)
            : f.type === 'number' ? Number(toLatinDigits(raw).replace(/[,\s]/g, ''))
            : f.type === 'bool' ? ['1', 'true', 'yes', 'হ্যাঁ'].includes(toLatinDigits(raw).toLowerCase())
            : raw;
        }
        if (rec.id && entity.tenant !== false
            && this.one(`SELECT id FROM ${entity.table} WHERE id=? AND institute_id=?`, rec.id, user.instituteId)) {
          this.entityOp(entity, 'update', { id: rec.id, data }, user, ctx); updated++;
        } else {
          this.entityOp(entity, 'create', { data, force: true }, user, ctx); created++;
        }
      } catch (err: any) { errors.push({ row: idx + 2, error: err?.message ?? 'Import failed' }); }
    });
    this.audit(user, `${entity.key}.importCsv`, entity.key, undefined, { created, updated, errors: errors.length }, ctx.remoteAddress);
    return { created, updated, errors, total: records.length };
  }

  // ---- dashboard / search / reports ----
  private dashboard(p: Params, user: SessionUser): Row {
    const inst = user.instituteId;
    // Branch scope wins over any requested branch_id (D-05): a restricted
    // user can never dashboard another branch by overriding the parameter.
    const branch = this.branchScope(user) ?? p.branch_id ?? p.branchId ?? null;
    const bSql = branch ? ' AND branch_id=?' : '';
    const bArgs = branch ? [branch] : [];
    const count = (table: string, extra = '', args: unknown[] = []): number =>
      Number(this.one(`SELECT COUNT(*) c FROM ${table} WHERE institute_id=? AND deleted_at IS NULL ${extra}`,
        inst, ...args)?.c ?? 0);
    const sum = (sql: string, ...args: unknown[]): number => Number(this.one(sql, ...args)?.v ?? 0);
    const day = today(), month = day.slice(0, 7);
    const counts = {
      students: count('students', `AND status='Active'${bSql}`, bArgs),
      studentsTotal: count('students', bSql, bArgs),
      teachers: count('teachers', `AND status='Active'${bSql}`, bArgs),
      staff: count('staff', `AND status='Active'${bSql}`, bArgs),
      batches: count('batches', `AND status='Active'${bSql}`, bArgs),
      courses: count('courses', `AND status='Active'${bSql}`, bArgs),
      branches: branch ? 1 : count('branches'),
      enquiriesNew: count('enquiries', `AND status IN ('New','Contacted','Interested','Follow-up Required')`),
      upcomingExams: count('exams', `AND date>=? AND status IN ('Scheduled','Ongoing')`, [day]),
      notices: count('notices', `AND status='Published'${branch ? ' AND (branch_id=? OR branch_id IS NULL)' : ''}`, bArgs),
    };
    const billed = sum(`SELECT COALESCE(SUM(amount-discount+fine),0) v FROM invoices
      WHERE institute_id=? AND deleted_at IS NULL AND status<>'Cancelled' AND period=? ${bSql}`, inst, month, ...bArgs);
    // Payments carry no branch: scope collections through the student's branch.
    const payBranch = branch
      ? ` AND student_id IN (SELECT id FROM students WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL))` : '';
    const payArgs = branch ? [inst, branch] : [];
    const collectedMonth = sum(`SELECT COALESCE(SUM(amount),0) v FROM payments
      WHERE institute_id=? AND deleted_at IS NULL AND status='Completed' AND substr(date,1,7)=?${payBranch}`, inst, month, ...payArgs);
    const collectedToday = sum(`SELECT COALESCE(SUM(amount),0) v FROM payments
      WHERE institute_id=? AND deleted_at IS NULL AND status='Completed' AND date=?${payBranch}`, inst, day, ...payArgs);
    const due = sum(`SELECT COALESCE(SUM(MAX(amount-discount+fine-paid,0)),0) v FROM invoices
      WHERE institute_id=? AND deleted_at IS NULL AND status IN ('Unpaid','Partial') ${bSql}`, inst, ...bArgs);
    const expensesMonth = sum(`SELECT COALESCE(SUM(amount),0) v FROM expenses
      WHERE institute_id=? AND deleted_at IS NULL AND kind='Expense' AND substr(date,1,7)=? ${bSql}`, inst, month, ...bArgs);
    const payrollDue = branch ? sum(`SELECT COALESCE(SUM(MAX(net-paid,0)),0) v FROM payroll
      WHERE institute_id=? AND deleted_at IS NULL AND status IN ('Generated','Partial')
      AND ((person_type='Teacher' AND person_id IN (SELECT id FROM teachers WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL)))
        OR (person_type='Staff' AND person_id IN (SELECT id FROM staff WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL))))`,
      inst, inst, branch, inst, branch)
      : sum(`SELECT COALESCE(SUM(MAX(net-paid,0)),0) v FROM payroll
      WHERE institute_id=? AND deleted_at IS NULL AND status IN ('Generated','Partial')`, inst);
    const accountBalance = sum(`SELECT COALESCE(SUM(balance),0) v FROM accounts
      WHERE institute_id=? AND deleted_at IS NULL AND status='Active'
      ${branch ? 'AND (branch_id=? OR branch_id IS NULL)' : ''}`, inst, ...bArgs);
    const attRows = this.all(`SELECT status, COUNT(*) c FROM attendance
      WHERE institute_id=? AND deleted_at IS NULL AND date=? AND person_type='Student'
      ${branch ? 'AND (batch_id IN (SELECT id FROM batches WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL)) OR batch_id IS NULL)' : ''}
      GROUP BY status`, inst, day, ...(branch ? [inst, branch] : []));
    const attendanceToday: Record<string, number> = { Present: 0, Absent: 0, Late: 0, Leave: 0, Excused: 0, total: 0 };
    for (const r of attRows) { attendanceToday[String(r.status)] = Number(r.c); attendanceToday.total += Number(r.c); }
    const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
    const todayClasses = pubAll(this.all(`SELECT r.*, b.name AS batch_name, s.name AS subject_name,
        t.name AS teacher_name, rm.name AS room_name FROM routines r
      LEFT JOIN batches b ON b.id=r.batch_id LEFT JOIN subjects s ON s.id=r.subject_id
      LEFT JOIN teachers t ON t.id=r.teacher_id LEFT JOIN classrooms rm ON rm.id=r.room_id
      WHERE r.institute_id=? AND r.deleted_at IS NULL AND r.day=? AND r.status='Scheduled'
      ORDER BY r.start_time LIMIT 30`, inst, weekday));
    const monthlySeries = [];
    for (let back = 5; back >= 0; back--) {
      const dt = new Date(); dt.setMonth(dt.getMonth() - back);
      const m = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      monthlySeries.push({ month: m,
        billed: sum(`SELECT COALESCE(SUM(amount-discount+fine),0) v FROM invoices WHERE institute_id=? AND deleted_at IS NULL AND status<>'Cancelled' AND period=? ${bSql}`, inst, m, ...bArgs),
        collected: sum(`SELECT COALESCE(SUM(amount),0) v FROM payments WHERE institute_id=? AND deleted_at IS NULL AND status='Completed' AND substr(date,1,7)=?${payBranch}`, inst, m, ...payArgs),
        expenses: sum(`SELECT COALESCE(SUM(amount),0) v FROM expenses WHERE institute_id=? AND deleted_at IS NULL AND kind='Expense' AND substr(date,1,7)=? ${bSql}`, inst, m, ...bArgs) });
    }
    const attendanceSeries = [];
    for (let back = 6; back >= 0; back--) {
      const dt = new Date(); dt.setDate(dt.getDate() - back);
      const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const rows = this.all(`SELECT status, COUNT(*) c FROM attendance WHERE institute_id=? AND deleted_at IS NULL AND date=? GROUP BY status`, inst, ds);
      const rec: Row = { date: ds, present: 0, absent: 0, late: 0 };
      for (const r of rows) rec[String(r.status).toLowerCase()] = Number(r.c);
      attendanceSeries.push(rec);
    }
    const notifications: Row[] = [];
    // Competitor-gap daily signals (waitlist, promises, complaints, stock).
    const gap: Row = { waitlistWaiting: 0, promisesDueToday: 0, overdueComplaints: 0,
      lowStockItems: 0, substitutionsToday: 0, fullBatches: 0 };
    try {
      gap.waitlistWaiting = count('waitlist', `AND status='Waiting'`);
      gap.promisesDueToday = Number(this.one(`SELECT COUNT(*) c FROM fee_followups
        WHERE institute_id=? AND deleted_at IS NULL AND promise_date=?`, inst, day)?.c ?? 0);
      gap.overdueComplaints = academicModule.overdueComplaints(this.db, { instituteId: inst }).overdue;
      gap.lowStockItems = academicModule.stockBalances(this.db, { instituteId: inst }).lowStockCount;
      gap.substitutionsToday = count('substitutions', `AND date=? AND status IN ('Planned','Confirmed')`, [day]);
      gap.fullBatches = academicModule.capacityDashboard(this.db, { instituteId: inst }).fullBatches;
    } catch { /* gap tables arrive with schema v2; dashboard must never fail */ }
    if (gap.waitlistWaiting) notifications.push({ type: 'waitlist', message: 'Students on batch waitlists', count: gap.waitlistWaiting });
    if (gap.promisesDueToday) notifications.push({ type: 'promise', message: 'Fee payment promises due today', count: gap.promisesDueToday });
    if (gap.overdueComplaints) notifications.push({ type: 'complaint', message: 'Overdue complaints', count: gap.overdueComplaints });
    if (gap.lowStockItems) notifications.push({ type: 'stock', message: 'Low stock items', count: gap.lowStockItems });
    if (counts.enquiriesNew) notifications.push({ type: 'enquiry', message: 'Enquiries need follow-up', count: counts.enquiriesNew });
    if (due > 0 && hasPermission(user.permissions, 'finance', 'view')) notifications.push({ type: 'due', message: 'Outstanding fee dues', count: due });
    if (counts.upcomingExams) notifications.push({ type: 'exam', message: 'Upcoming examinations', count: counts.upcomingExams });
    const canFinance = hasPermission(user.permissions, 'finance', 'view');
    const fin = (n: number) => (canFinance ? n : 0);
    return {
      date: day, weekday, counts,
      finance: { billedThisMonth: fin(billed), collectedThisMonth: fin(collectedMonth),
        collectedToday: fin(collectedToday), dueTotal: fin(due),
        expensesThisMonth: fin(expensesMonth), payrollDue: fin(payrollDue),
        accountBalance: fin(accountBalance), netThisMonth: fin(collectedMonth - expensesMonth) },
      // flat aliases for renderer convenience
      totalStudents: counts.students, totalTeachers: counts.teachers, totalBatches: counts.batches,
      collectedToday: fin(collectedToday), collectedThisMonth: fin(collectedMonth), dueTotal: fin(due),
      attendanceToday, todayClasses,
      upcomingExams: pubAll(this.all(`SELECT * FROM exams WHERE institute_id=? AND deleted_at IS NULL
        AND date>=? ORDER BY date, start_time LIMIT 10`, inst, day)),
      recentPayments: canFinance ? pubAll(this.all(`SELECT p.*, s.name AS student_name FROM payments p
        LEFT JOIN students s ON s.id=p.student_id WHERE p.institute_id=? AND p.deleted_at IS NULL
        ${branch ? 'AND (s.branch_id=? OR s.branch_id IS NULL)' : ''}
        ORDER BY p.date DESC, p.created_at DESC LIMIT 10`, inst, ...bArgs)) : [],
      recentEnquiries: pubAll(this.all(`SELECT * FROM enquiries WHERE institute_id=? AND deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 10`, inst)),
      notices: pubAll(this.all(`SELECT * FROM notices WHERE institute_id=? AND deleted_at IS NULL
        AND status='Published' ORDER BY publish_on DESC LIMIT 5`, inst)),
      enrollmentByCourse: this.all(`SELECT c.name AS course, COUNT(e.id) AS students FROM courses c
        LEFT JOIN enrollments e ON e.course_id=c.id AND e.deleted_at IS NULL AND e.status='Active'
        WHERE c.institute_id=? AND c.deleted_at IS NULL GROUP BY c.id ORDER BY students DESC LIMIT 10`, inst),
      monthlySeries: canFinance ? monthlySeries : monthlySeries.map((m) => ({ ...m, billed: 0, collected: 0, expenses: 0 })),
      attendanceSeries, notifications, gap,
      institute: pub(this.instituteById(inst)),
    };
  }
  private globalSearch(p: Params, user: SessionUser): Row {
    const q = toLatinDigits(String(p.q ?? p.search ?? p.query ?? '').trim());
    if (!q) return { q, results: [], total: 0 };
    const limit = Math.min(20, Math.max(1, Number(p.limit ?? 8)));
    const results: Row[] = [];
    for (const e of ENTITIES) {
      if (!hasPermission(user.permissions, e.module, 'view')) continue;
      const cols = e.fields.filter((f) => f.search || f.key === 'name').map((f) => f.key);
      if (!cols.length) continue;
      const where = e.tenant === false ? 'id=?' : 'institute_id=?';
      // Branch scope (D-05) and literal LIKE wildcards (D-12) in search too.
      const scope = this.branchScope(user);
      const branchClause = scope && e.fields.some((f) => f.key === 'branch_id')
        ? ' AND (branch_id=? OR branch_id IS NULL)' : '';
      const rows = this.all(`SELECT * FROM ${e.table} WHERE ${where} AND deleted_at IS NULL${branchClause}
        AND (${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')}) LIMIT ?`,
        user.instituteId, ...(branchClause ? [scope] : []),
        ...cols.map(() => `%${escapeLike(q)}%`), limit);
      for (const r of rows) {
        results.push({ entity: e.key, module: e.module, id: r.id,
          title: r.name ?? r.title ?? r.invoice_no ?? r.receipt_no ?? r.cert_no ?? r.question ?? r.id,
          subtitle: e.en, row: pub(r) });
      }
    }
    return { q, results: results.slice(0, 100), total: results.length };
  }
  private reportRun(p: Params, user: SessionUser, csv: boolean): unknown {
    const name = String(p.name ?? p.report ?? 'due-list');
    // reports:view alone must not expose another module's data (a Teacher
    // with reports:view cannot pull the fee due list).
    const reportModule: Record<string, string> = {
      'due-list': 'finance', dues: 'finance', collection: 'finance',
      collections: 'finance', expenses: 'finance', 'defaulter-ageing': 'finance',
      students: 'people', 'attendance-summary': 'academic',
      'enquiry-funnel': 'admission', 'absence-streaks': 'academic',
      'syllabus-coverage': 'academic',
    };
    const needed = reportModule[name] ?? 'finance'; // delegate reports are finance
    if (!hasPermission(user.permissions, needed, 'view')) {
      throw new ApiError(`You do not have permission (${needed}:view) for report ${name}.`, 'FORBIDDEN');
    }
    const inst = user.instituteId;
    const from = toLatinDigits(String(p.from ?? `${today().slice(0, 7)}-01`)),
      to = toLatinDigits(String(p.to ?? today()));
    const scope = this.branchScope(user);
    const bClause = (col: string) => (scope ? ` AND (${col}=? OR ${col} IS NULL)` : '');
    const bArgs = scope ? [scope] : [];
    let columns: string[] = [], rows: Row[] = [];
    if (name === 'due-list' || name === 'dues') {
      rows = this.all(`SELECT s.name AS student, s.phone, i.invoice_no, i.period,
          (i.amount-i.discount+i.fine) AS billed, i.paid, MAX(i.amount-i.discount+i.fine-i.paid,0) AS due, i.due_date
        FROM invoices i JOIN students s ON s.id=i.student_id
        WHERE i.institute_id=? AND i.deleted_at IS NULL AND i.status IN ('Unpaid','Partial')${bClause('i.branch_id')}
        ORDER BY i.due_date`, inst, ...bArgs);
      columns = ['student', 'phone', 'invoice_no', 'period', 'billed', 'paid', 'due', 'due_date'];
    } else if (name === 'collection' || name === 'collections') {
      rows = this.all(`SELECT p.date, p.receipt_no, s.name AS student, p.method, p.amount, p.reference
        FROM payments p LEFT JOIN students s ON s.id=p.student_id
        WHERE p.institute_id=? AND p.deleted_at IS NULL AND p.status='Completed' AND p.date BETWEEN ? AND ?
        ${scope ? 'AND (s.branch_id=? OR s.branch_id IS NULL)' : ''}
        ORDER BY p.date`, inst, from, to, ...bArgs);
      columns = ['date', 'receipt_no', 'student', 'method', 'amount', 'reference'];
    } else if (name === 'attendance-summary') {
      rows = this.all(`SELECT date, status, COUNT(*) AS count FROM attendance
        WHERE institute_id=? AND deleted_at IS NULL AND date BETWEEN ? AND ?
        ${scope ? 'AND (batch_id IN (SELECT id FROM batches WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL)) OR batch_id IS NULL)' : ''}
        GROUP BY date, status ORDER BY date`, inst, from, to,
        ...(scope ? [inst, scope] : []));
      columns = ['date', 'status', 'count'];
    } else if (name === 'students') {
      rows = this.all(`SELECT name, roll, phone, guardian_phone, class_level, status FROM students
        WHERE institute_id=? AND deleted_at IS NULL${bClause('branch_id')} ORDER BY name`, inst, ...bArgs);
      columns = ['name', 'roll', 'phone', 'guardian_phone', 'class_level', 'status'];
    } else if (name === 'expenses') {
      rows = this.all(`SELECT date, title, kind, category, method, amount FROM expenses
        WHERE institute_id=? AND deleted_at IS NULL AND date BETWEEN ? AND ?${bClause('branch_id')} ORDER BY date`, inst, from, to, ...bArgs);
      columns = ['date', 'title', 'kind', 'category', 'method', 'amount'];
    } else if (name === 'enquiry-funnel' || name === 'defaulter-ageing'
        || name === 'absence-streaks' || name === 'syllabus-coverage') {
      const data = name === 'enquiry-funnel'
        ? academicModule.enquiryFunnel(this.db, { instituteId: inst, from, to })
        : name === 'defaulter-ageing'
          ? financeModule.defaulterList(this.db, inst, { asOf: to })
          : name === 'absence-streaks'
            ? academicModule.absenceStreaks(this.db, { instituteId: inst,
                batchId: p.batchId ?? p.batch_id, minStreak: Number(p.minStreak ?? 3) })
            : academicModule.syllabusCoverage(this.db, { instituteId: inst,
                batchId: String(p.batchId ?? p.batch_id ?? ''),
                subjectId: p.subjectId ?? p.subject_id });
      return csv ? { csv: toCsv(['report'], [{ report: JSON.stringify(data) }]).replace(/^\uFEFF/, ''), filename: `${name}.csv` }
        : { name, data };
    } else {
      if (scope) {
        throw new ApiError('Institute-wide finance reports are not available to branch-restricted users.', 'FORBIDDEN');
      }
      // Delegate finance reports by name (profitAndLoss, trialBalance, ...).
      const finance = financeModule;
      const fn = (finance.createFinance(this.db) as Row)[name] ?? (finance as Row)[name];
      if (typeof fn !== 'function') throw new ApiError(`Unknown report: ${name}`, 'UNKNOWN_METHOD');
      const data = fn(inst, from, to);
      return csv ? { csv: toCsv(['report'], [{ report: JSON.stringify(data) }]).replace(/^\uFEFF/, ''), filename: `${name}.csv` }
        : { name, data };
    }
    const moneyCols = new Set(['billed', 'paid', 'due', 'amount']);
    if (csv) {
      const mapped = rows.map((r) => {
        const o: Row = { ...r };
        for (const c of moneyCols) if (c in o) o[c] = Number(o[c] ?? 0) / 100;
        return o;
      });
      const text = toCsv(columns, mapped).replace(/^\uFEFF/, '');
      return { csv: text, content: text, filename: `${name}.csv`, rows: rows.length };
    }
    const totals: Record<string, number> = {};
    for (const c of moneyCols) if (columns.includes(c)) totals[c] = rows.reduce((s, r) => s + Number(r[c] ?? 0), 0);
    return { name, columns, rows, totals, from, to };
  }

  // ---- backup / restore / branch transfer ----
  private backupDir(): string {
    const dir = path.join(this.opts.dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  private snapshotTo(file: string): void {
    // Never overwrite an existing file (D-09): callers use unique names, and
    // a pre-restore safety snapshot can therefore never clobber its source.
    if (fs.existsSync(file)) throw new ApiError(`Backup file already exists: ${path.basename(file)}`, 'VALIDATION');
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    // Purge live security state from the copy (D-10): sessions, idempotency
    // keys, login attempts and the licence binding never travel in a backup.
    // VACUUM afterwards so deleted rows are not recoverable from free pages.
    const copy = new DatabaseSync(file);
    try {
      for (const t of ['auth_sessions', 'idempotency', 'login_attempts', 'license_binding']) {
        copy.exec(`DELETE FROM ${t}`);
      }
      copy.exec('VACUUM');
    } finally { copy.close(); }
  }
  private verifyBackupFile(file: string): ReturnType<typeof verifyDatabaseFile> {
    try {
      return verifyDatabaseFile(file);
    } catch (err: any) {
      // Garbage/corrupt files are INVALID_BACKUP, never a raw sqlite error (D-11).
      if (err instanceof ApiError && err.code === 'NOT_FOUND') throw err;
      return { ok: false, integrity: 'not a valid MERQO CM backup database',
        schemaVersion: 0, tables: [], counts: {} } as ReturnType<typeof verifyDatabaseFile>;
    }
  }
  private backupCreate(p: Params, user: SessionUser, ctx: DispatchContext, kind = 'manual'): Row {
    // Millisecond stamp + random suffix: two backups in the same second are
    // always distinct files (D-09).
    let filename = '';
    let file = '';
    do {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('Z', '');
      filename = `merqo-cm-backup-${stamp}-${randomBytes(3).toString('hex')}.db`;
      file = path.join(this.backupDir(), filename);
    } while (fs.existsSync(file));
    this.snapshotTo(file);
    const buf = fs.readFileSync(file);
    const digest = sha256(buf);
    fs.writeFileSync(`${file}.json`, JSON.stringify({ app: 'merqo-cm', version: this.opts.version ?? APP_VERSION,
      createdAt: nowIso(), sha256: digest, size: buf.length, kind }, null, 2));
    const bid = uuid();
    this.run(`INSERT INTO backups(id,institute_id,path,filename,size_bytes,sha256,kind,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, bid, user.instituteId, file, filename, buf.length, digest, kind, user.id, nowIso());
    this.audit(user, 'backup.create', 'backup', bid, { filename, kind }, ctx.remoteAddress);
    const out: Row = { id: bid, path: file, filename, sizeBytes: buf.length, sha256: digest, createdAt: nowIso() };
    if (p.includeContent === true) out.contentBase64 = buf.toString('base64');
    return out;
  }
  private resolveBackupFile(p: Params, user: SessionUser): string {
    if (p.id) {
      const row = this.one('SELECT * FROM backups WHERE id=? AND institute_id=?', p.id, user.instituteId);
      if (!row) throw new ApiError('Backup not found', 'NOT_FOUND');
      return String(row.path);
    }
    const name = path.basename(String(p.filename ?? p.path ?? ''));
    if (!name) throw new ApiError('Backup id or filename is required', 'VALIDATION');
    // A filename alone must not reach another institute's backup on this
    // device: it has to be a backup recorded for the caller's institute.
    const row = this.one('SELECT * FROM backups WHERE filename=? AND institute_id=?',
      name, user.instituteId);
    if (!row) throw new ApiError('Backup not found', 'NOT_FOUND');
    return String(row.path);
  }
  private backupVerify(p: Params, user: SessionUser): Row {
    let file: string;
    if (typeof p.contentBase64 === 'string') {
      file = path.join(this.backupDir(), `verify-${uuid()}.db`);
      fs.writeFileSync(file, Buffer.from(p.contentBase64, 'base64'));
      try { return { ...this.verifyBackupFile(file), filename: p.filename ?? 'uploaded.db' }; }
      finally { try { fs.unlinkSync(file); } catch { /* noop */ } }
    }
    file = this.resolveBackupFile(p, user);
    const result = this.verifyBackupFile(file);
    let shaOk: boolean | null = null;
    const manifest = `${file}.json`;
    if (fs.existsSync(manifest)) {
      try {
        const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        shaOk = m.sha256 === sha256(fs.readFileSync(file));
      } catch { shaOk = false; }
    }
    return { ...result, ok: result.ok && shaOk !== false, sha256Matches: shaOk, filename: path.basename(file) };
  }
  private backupRestore(p: Params, user: SessionUser, ctx: DispatchContext): Row {
    if (this.demo) throw new ApiError('Demo is view-only.', 'DEMO_READ_ONLY');
    let source: string;
    let tempFile: string | null = null;
    if (typeof p.contentBase64 === 'string') {
      tempFile = path.join(this.backupDir(), `restore-${uuid()}.db`);
      fs.writeFileSync(tempFile, Buffer.from(p.contentBase64, 'base64'));
      source = tempFile;
    } else source = this.resolveBackupFile(p, user);
    const cleanupTemp = (): void => {
      if (tempFile) try { fs.unlinkSync(tempFile); } catch { /* noop */ }
    };
    const verify = this.verifyBackupFile(source);
    if (!verify.ok) {
      cleanupTemp();
      throw new ApiError(`Backup verification failed: ${verify.integrity}`, 'INVALID_BACKUP');
    }
    if (verify.schemaVersion > SCHEMA_VERSION) {
      cleanupTemp();
      throw new ApiError(
        `Backup schema v${verify.schemaVersion} is newer than this app (v${SCHEMA_VERSION}). Update MERQO CM first.`,
        'INVALID_BACKUP');
    }
    // Backups carry no licence binding (D-10); this device's own activation
    // is preserved across a same-device restore, while a fresh install
    // restoring the backup stays unlicensed until it activates.
    const ownBinding = this.one('SELECT * FROM license_binding WHERE id=1');
    // Safety snapshot of current DB before replacing it (unique name, D-09).
    const safety = this.backupCreate({}, user, ctx, 'pre-restore');
    const dbPath = this.opts.dbPath;
    this.db.close();
    try {
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
      }
      fs.copyFileSync(source, dbPath);
    } finally {
      this.db = openDatabase(dbPath);
      cleanupTemp();
    }
    try {
      this.run('DELETE FROM license_binding');
      if (ownBinding) {
        this.run(`INSERT INTO license_binding(id,license_key,payload,device_fingerprint,activated_at,activated_by)
          VALUES(1,?,?,?,?,?)`, ownBinding.license_key, ownBinding.payload,
          ownBinding.device_fingerprint, ownBinding.activated_at, ownBinding.activated_by);
      }
      // Sessions/idempotency/login attempts from the backup never revive.
      this.run('DELETE FROM auth_sessions');
      this.run('DELETE FROM idempotency');
      this.run('DELETE FROM login_attempts');
    } catch { /* tables exist in every verified backup; never block restore */ }
    this.audit(user, 'backup.restore', 'backup', undefined, { safetyCopy: safety.filename }, ctx.remoteAddress);
    return { restored: true, safetyCopy: safety.filename, counts: verify.counts,
      message: 'Backup restored. Please log in again.' };
  }
  private backupDelete(p: Params, user: SessionUser, ctx: DispatchContext): Row {
    const file = this.resolveBackupFile(p, user);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (fs.existsSync(`${file}.json`)) fs.unlinkSync(`${file}.json`);
    if (p.id) this.run('DELETE FROM backups WHERE id=? AND institute_id=?', p.id, user.instituteId);
    this.audit(user, 'backup.delete', 'backup', p.id, { filename: path.basename(file) }, ctx.remoteAddress);
    return { deleted: true };
  }
  private backupExport(p: Params, user: SessionUser): Row {
    const file = this.resolveBackupFile(p, user);
    const buf = fs.readFileSync(file);
    return { filename: path.basename(file), sizeBytes: buf.length, sha256: sha256(buf),
      contentBase64: buf.toString('base64') };
  }
  startAutoBackup(): void {
    if (this.demo || this.autoBackupTimer) return;
    const runOnce = (): void => {
      try {
        const inst = this.institute();
        if (!inst) return;
        const owner = this.one(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
          WHERE u.institute_id=? AND r.name='Owner' AND u.deleted_at IS NULL LIMIT 1`, inst.id);
        if (!owner) return;
        const last = this.one(`SELECT created_at FROM backups WHERE institute_id=? AND kind='auto'
          ORDER BY created_at DESC LIMIT 1`, inst.id);
        if (last && Date.now() - Date.parse(String(last.created_at)) < 24 * 3600_000) return;
        const fakeUser = { id: String(owner.id), instituteId: String(inst.id) } as SessionUser;
        this.backupCreate({}, fakeUser, {}, 'auto');
        const olds = this.all(`SELECT * FROM backups WHERE institute_id=? AND kind='auto'
          ORDER BY created_at DESC LIMIT 100 OFFSET 14`, inst.id);
        for (const o of olds) {
          try { if (fs.existsSync(String(o.path))) fs.unlinkSync(String(o.path)); } catch { /* noop */ }
          this.run('DELETE FROM backups WHERE id=?', o.id);
        }
      } catch (err) { console.error('[backup] auto-backup failed:', err); }
    };
    runOnce();
    this.autoBackupTimer = setInterval(runOnce, 6 * 3600_000);
    this.autoBackupTimer.unref?.();
  }
  // Encrypted branch export/import (scrypt + AES-256-GCM). Finance delegate
  // hooks (exportBranch/importBranch) win when present.
  private branchPayload(user: SessionUser, branchId: string): Row {
    const tables: Record<string, Row[]> = {};
    for (const e of ENTITIES) {
      if (e.tenant === false) continue;
      const hasBranch = e.fields.some((f) => f.key === 'branch_id');
      tables[e.table] = hasBranch
        ? this.all(`SELECT * FROM ${e.table} WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL)`, user.instituteId, branchId)
        : this.all(`SELECT * FROM ${e.table} WHERE institute_id=?`, user.instituteId);
    }
    tables.ledger_entries = this.all('SELECT * FROM ledger_entries WHERE institute_id=? AND (branch_id=? OR branch_id IS NULL)',
      user.instituteId, branchId);
    tables.payment_allocations = this.all('SELECT * FROM payment_allocations WHERE institute_id=?', user.instituteId);
    return { format: 'merqo-cm-branch', v: 1, exportedAt: nowIso(),
      institute: pub(this.instituteById(user.instituteId)), branchId, tables };
  }
  private branchExport(p: Params, user: SessionUser, ctx: DispatchContext): Row {
    const branchId = String(this.branchScope(user) ?? p.branch_id ?? p.branchId ?? user.branchId ?? '');
    if (!branchId) throw new ApiError('branch_id is required', 'VALIDATION');
    const passphrase = String(p.passphrase ?? p.password ?? '');
    if (passphrase.length < 8) throw new ApiError('Export passphrase must be at least 8 characters', 'VALIDATION');
    const payload = this.branchPayload(user, branchId);
    const salt = randomBytes(16), iv = randomBytes(12);
    const key = scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    const envelope = { format: 'merqo-cm-branch-export', v: 1, branchId, exportedAt: payload.exportedAt,
      kdf: 'scrypt', N: 32768, r: 8, p: 1, salt: salt.toString('base64'),
      cipher: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64') };
    this.audit(user, 'branch.export', 'branches', branchId, undefined, ctx.remoteAddress);
    return { filename: `merqo-cm-branch-${branchId.slice(0, 8)}-${today()}.json`,
      content: JSON.stringify(envelope, null, 2), envelope };
  }
  private branchImport(p: Params, user: SessionUser, ctx: DispatchContext): Row {
    const passphrase = String(p.passphrase ?? p.password ?? '');
    let envelope: Row;
    try {
      envelope = typeof p.content === 'string' ? JSON.parse(p.content) : (p.envelope ?? p.data ?? p);
    } catch { throw new ApiError('Branch export file is not valid JSON', 'VALIDATION'); }
    if (envelope?.format !== 'merqo-cm-branch-export') throw new ApiError('Not a MERQO CM branch export file', 'VALIDATION');
    let payload: Row;
    try {
      const key = scryptSync(passphrase, Buffer.from(envelope.salt, 'base64'), 32,
        { N: envelope.N ?? 32768, r: envelope.r ?? 8, p: envelope.p ?? 1, maxmem: 128 * 1024 * 1024 });
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      payload = JSON.parse(Buffer.concat([
        decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString('utf8'));
    } catch { throw new ApiError('Incorrect passphrase or corrupted branch export file', 'VALIDATION'); }
    if (payload.format !== 'merqo-cm-branch') throw new ApiError('Branch payload is not recognised', 'VALIDATION');
    // Table allowlist (D-20): only entity tables plus ledger/allocations may
    // be imported — never users, roles, sessions, licence or settings, even
    // if a crafted payload names them. Unknown tables are refused outright.
    const allowedTables = new Set([
      ...ENTITIES.filter((e) => e.tenant !== false).map((e) => e.table),
      'ledger_entries', 'payment_allocations',
    ]);
    const payloadTables = (payload.tables ?? {}) as Record<string, Row[]>;
    for (const table of Object.keys(payloadTables)) {
      if (!allowedTables.has(table)) {
        throw new ApiError(`Branch import refused: table "${table}" is not allowed.`, 'VALIDATION');
      }
    }
    const totalRows = Object.values(payloadTables)
      .reduce((sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0), 0);
    if (totalRows > 100000) throw new ApiError('Branch import is too large.', 'VALIDATION');
    const counts: Record<string, number> = {};
    tx(this.db, () => {
      for (const [table, rows] of Object.entries(payloadTables)) {
        if (!Array.isArray(rows)) continue;
        const cols = new Set(this.all(`PRAGMA table_info(${table})`).map((r) => String(r.name)));
        if (!cols.size) continue;
        let n = 0;
        for (const raw of rows) {
          const row: Row = {};
          for (const [k, v] of Object.entries(raw)) if (cols.has(k)) row[k] = v;
          if (!row.id) continue;
          // A crafted payload must not smuggle negative money past the
          // finance invariants (expenses/allocations may be negative only
          // as reversal rows, which is their documented shape).
          const nonNegativeCols: Record<string, string[]> = {
            invoices: ['amount', 'discount', 'fine', 'paid'],
            payments: ['amount'],
            payroll: ['base', 'bonus', 'deduction', 'advance', 'net', 'paid'],
            accounts: ['opening_balance'],
            ledger_entries: ['debit', 'credit'],
          };
          for (const col of nonNegativeCols[table] ?? []) {
            if (row[col] !== undefined && row[col] !== null
                && (!Number.isInteger(Number(row[col])) || Number(row[col]) < 0)) {
              throw new ApiError(
                `Branch import refused: ${table}.${col} must be non-negative integer paisa.`,
                'VALIDATION');
            }
          }
          // Never hijack another institute's row by id collision.
          if (cols.has('institute_id')) {
            const existing = this.one(`SELECT institute_id FROM ${table} WHERE id=?`, row.id);
            if (existing && String(existing.institute_id) !== user.instituteId) continue;
            row.institute_id = user.instituteId; // tenant remap
          }
          const keys = Object.keys(row);
          const updates = keys.filter((k) => k !== 'id');
          this.run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})
            ON CONFLICT(id) DO UPDATE SET ${updates.map((k) => `${k}=excluded.${k}`).join(',')}`,
            ...keys.map((k) => row[k]));
          n++;
        }
        counts[table] = n;
      }
    });
    this.audit(user, 'branch.import', 'branches', String(payload.branchId ?? ''), { counts }, ctx.remoteAddress);
    return { imported: true, counts, branchId: payload.branchId };
  }

  // ---- LAN ----
  private async lanStart(p: Params, user: SessionUser): Promise<Row> {
    if (this.demo) throw new ApiError('LAN hosting is not available in Demo.', 'DEMO_READ_ONLY');
    void user;
    if (!this.lanHost) {
      this.lanHost = new LanHost((m, params, remote) => this.dispatchFromLan(m, params, remote),
        this.opts.version ?? APP_VERSION);
    }
    const port = await this.lanHost.start(Number(p.port ?? LAN_PORT));
    this.mode = 'host'; this.hostUrl = `http://0.0.0.0:${port}`;
    return this.lanStatus();
  }
  private async lanStop(): Promise<Row> {
    if (this.lanHost) await this.lanHost.stop();
    if (this.mode === 'host') { this.mode = 'standalone'; this.hostUrl = null; }
    return this.lanStatus();
  }
  private async lanConnect(p: Params): Promise<Row> {
    const host = String(p.host ?? '').trim().replace(/^https?:\/\//, '').split('/')[0];
    const [hostname, portStr] = host.split(':');
    const port = Number(p.port ?? portStr ?? LAN_PORT);
    if (!hostname) throw new ApiError('Host address is required', 'VALIDATION');
    const started = Date.now();
    const health = await lanHealth(hostname, port);
    this.lanClient = { host: hostname, port };
    this.mode = 'client'; this.hostUrl = `http://${hostname}:${port}`;
    this.lanState = { connected: true, latencyMs: Date.now() - started, lastError: null, lastCheckedAt: nowIso() };
    return { ...this.lanStatus(), hostInfo: health };
  }
  lanStatus(): Row {
    return { mode: this.mode, hosting: Boolean(this.lanHost?.hosting),
      connected: this.mode === 'client' ? this.lanState.connected : Boolean(this.lanHost?.hosting),
      host: this.hostUrl, hostUrl: this.hostUrl,
      hostPort: this.lanHost?.port ?? this.lanClient?.port ?? null, port: LAN_PORT,
      latencyMs: this.lanState.latencyMs, lastError: this.lanState.lastError,
      lastCheckedAt: this.lanState.lastCheckedAt, transport: 'http-plaintext',
      trustedNetworkWarning: true, warning: LAN_WARNING, demo: this.demo };
  }

  // ---- delegates: academic / finance / print ----
  private delegateOp(prefix: string, action: string, method: string, p: Params, user: SessionUser, ctx: DispatchContext): unknown {
    const mod = this.delegate(prefix);
    const inst = user.instituteId;
    // Branch scope overrides any requested branch; Bengali-digit numeric
    // input is normalised before delegates see it (D-05/D-16).
    const scope = this.branchScope(user);
    const opts: Row = { ...(latiniseNumeric(p) as Row), instituteId: inst, institute_id: inst,
      userId: user.id, actor: user.id,
      branchId: scope ?? p.branchId ?? p.branch_id ?? undefined,
      branch_id: scope ?? p.branch_id ?? p.branchId ?? undefined };
    delete opts._token; delete opts._idem; delete opts._idempotencyKey;
    if (scope) {
      // Branch-restricted users cannot act on another branch's student/batch
      // through delegate methods either (generic CRUD already enforces this).
      const studentId = p.studentId ?? p.student_id;
      if (studentId) {
        const stu = this.one('SELECT branch_id FROM students WHERE id=? AND institute_id=? AND deleted_at IS NULL',
          String(studentId), inst);
        if (stu?.branch_id && String(stu.branch_id) !== scope) {
          throw new ApiError('That student belongs to another branch', 'FORBIDDEN');
        }
      }
      const batchId = p.batchId ?? p.batch_id ?? p.toBatchId ?? p.targetBatchId;
      if (batchId) {
        const bat = this.one('SELECT branch_id FROM batches WHERE id=? AND institute_id=? AND deleted_at IS NULL',
          String(batchId), inst);
        if (bat?.branch_id && String(bat.branch_id) !== scope) {
          throw new ApiError('That batch belongs to another branch', 'FORBIDDEN');
        }
      }
    }
    let result: unknown;
    if (prefix === 'print') {
      result = this.printOp(mod, action, p, user);
    } else if (prefix === 'academic') {
      result = this.academicOp(mod, action, opts, p, user);
    } else {
      result = this.financeOp(mod, action, opts, p, user);
    }
    if (!isReadMethod(method)) this.audit(user, method, prefix, String(p.id ?? p.studentId ?? p.student_id ?? '') || undefined, undefined, ctx.remoteAddress);
    return result;
  }
  private academicOp(mod: any, action: string, opts: Row, p: Params, user: SessionUser): unknown {
    const db = this.db;
    const aliases: Record<string, string> = {
      duplicateCheck: 'findDuplicateStudents', duplicates: 'findDuplicateStudents',
      duplicateGroups: 'findDuplicateGroups', transition: 'transitionStudent',
      lifecycle: 'transitionStudent', attendanceBulk: 'bulkMarkAttendance',
      markAllPresent: 'markBatchPresent', routineConflicts: 'checkRoutineConflicts',
      merit: 'examMeritList', meritList: 'examMeritList', results: 'examResults',
      paperBuild: 'buildQuestionPaper', buildPaper: 'buildQuestionPaper',
      mcqStart: 'startMcqAttempt', mcqSubmit: 'submitMcqAttempt', mcqRank: 'mcqRanking',
      mcqAnalysis: 'mcqTestAnalysis', performance: 'studentPerformance',
      certificateIssue: 'issueCertificate', certificateRevoke: 'revokeCertificate',
    };
    const name = aliases[action] ?? action;
    if (typeof mod.handleAcademic === 'function') return mod.handleAcademic(db, action, opts, user);
    if (typeof mod.handle === 'function') return mod.handle(db, action, opts, user);
    const fn = mod[name] ?? mod[action];
    if (typeof fn !== 'function') throw new ApiError(`Unknown academic method: ${action}`, 'UNKNOWN_METHOD');
    // Normalise common param spellings to the academic opts shape.
    const o: Row = { ...opts,
      studentId: opts.studentId ?? opts.student_id ?? opts.id,
      examId: opts.examId ?? opts.exam_id, batchId: opts.batchId ?? opts.batch_id,
      testId: opts.testId ?? opts.test_id, attemptId: opts.attemptId ?? opts.attempt_id,
      routineId: opts.routineId ?? opts.routine_id, meetingId: opts.meetingId ?? opts.meeting_id,
      waitlistId: opts.waitlistId ?? opts.waitlist_id,
      registrationId: opts.registrationId ?? opts.registration_id,
      itemId: opts.itemId ?? opts.item_id, routeId: opts.routeId ?? opts.route_id,
      roomId: opts.roomId ?? opts.room_id, teacherId: opts.teacherId ?? opts.teacher_id,
      absentTeacherId: opts.absentTeacherId ?? opts.absent_teacher_id,
      substituteTeacherId: opts.substituteTeacherId ?? opts.substitute_teacher_id,
      subjectId: opts.subjectId ?? opts.subject_id, chapterId: opts.chapterId ?? opts.chapter_id,
      keepId: opts.keepId ?? opts.keep_id, mergeId: opts.mergeId ?? opts.merge_id,
      minStreak: opts.minStreak ?? opts.min_streak,
      to: opts.to ?? opts.status ?? opts.toStatus,
      student: opts.student ?? { name: opts.name, phone: opts.phone, guardian_phone: opts.guardian_phone, dob: opts.dob },
      candidate: opts.candidate ?? opts.data ?? opts,
      entries: opts.entries ?? opts.rows ?? opts.marks ?? opts.attendance,
      from: opts.from ?? opts.fromDate ?? today(),
      date: opts.date ?? today(), title: opts.title ?? opts.name ?? 'Question Paper',
    };
    void p;
    if (name === 'attendanceAnalytics') o.to = opts.toDate ?? opts.to ?? today();
    return fn(db, o);
  }
  private financeOp(mod: any, action: string, opts: Row, p: Params, user: SessionUser): unknown {
    const inst = user.instituteId;
    if (typeof mod.handleFinance === 'function') return mod.handleFinance(this.db, action, opts, user);
    if (typeof mod.handle === 'function') return mod.handle(this.db, action, opts, user);
    const fin = typeof mod.createFinance === 'function' ? mod.createFinance(this.db) : null;
    const aliases: Record<string, string> = {
      generateInvoices: 'generateMonthlyInvoices', monthlyInvoices: 'generateMonthlyInvoices',
      collect: 'collectPayment', payment: 'collectPayment', allocate: 'collectPayment',
      waiver: 'applyWaiver', discount: 'applyDiscount', fine: 'applyFine',
      refund: 'refundPayment', reverse: 'reversePayment', summary: 'financeSummary',
      balances: 'accountBalances', payroll: 'payrollList', expense: 'recordExpense',
      income: 'recordIncome', transfer: 'transferBetweenAccounts',
      closing: 'dailyClosing', due: 'dueList', dues: 'dueList',
    };
    const name = aliases[action] ?? action;
    const fn = fin?.[name] ?? mod[name];
    if (typeof fn !== 'function') throw new ApiError(`Unknown finance method: ${action}`, 'UNKNOWN_METHOD');
    // Id-based finance operations take a bare id in the delegate: verify the
    // target belongs to the caller's institute (and branch) here, or a user
    // of institute A could refund/cancel/waive institute B's records by id.
    const targetTable: Record<string, string> = {
      refundPayment: 'payments', reversePayment: 'payments',
      cancelInvoice: 'invoices', applyWaiver: 'invoices', applyDiscount: 'invoices',
      applyFine: 'invoices', applyAdjustment: 'invoices',
      reverseExpense: 'expenses', payPayroll: 'payroll',
    };
    if (targetTable[name]) {
      const targetId = String(opts.paymentId ?? opts.payment_id ?? opts.invoiceId
        ?? opts.invoice_id ?? opts.payrollId ?? opts.payroll_id ?? opts.id ?? '');
      const row = targetId ? this.one(
        `SELECT * FROM ${targetTable[name]} WHERE id=? AND institute_id=? AND deleted_at IS NULL`,
        targetId, inst) : null;
      if (!row) throw new ApiError('Record not found', 'NOT_FOUND');
      const scope = this.branchScope(user);
      if (scope) {
        let rowBranch = row.branch_id ?? null;
        if (!rowBranch && row.student_id) {
          rowBranch = this.one('SELECT branch_id FROM students WHERE id=? AND institute_id=?',
            String(row.student_id), inst)?.branch_id ?? null;
        }
        if (rowBranch && String(rowBranch) !== scope) {
          throw new ApiError('That record belongs to another branch', 'FORBIDDEN');
        }
      }
    }
    const input: Row = { ...opts, institute_id: inst,
      student_id: opts.student_id ?? opts.studentId, invoice_id: opts.invoice_id ?? opts.invoiceId,
      account_id: opts.account_id ?? opts.accountId, branch_id: this.branchScope(user) ?? opts.branch_id ?? opts.branchId,
      enrollment_id: opts.enrollment_id ?? opts.enrollmentId,
      scholarship_id: opts.scholarship_id ?? opts.scholarshipId,
      plan_id: opts.plan_id ?? opts.planId };
    // Facade arg shapes (see finance.ts createFinance).
    switch (name) {
      case 'createInvoice': case 'collectPayment': case 'recordExpense': case 'recordIncome':
        return fin ? fn(input) : fn(this.db, input);
      case 'generateMonthlyInvoices':
        return fin ? fn(inst, String(opts.period ?? today().slice(0, 7)), input)
          : fn(this.db, inst, String(opts.period ?? today().slice(0, 7)), input);
      case 'refundPayment': case 'reversePayment': case 'cancelInvoice': case 'reverseExpense':
        return fin ? fn(String(opts.paymentId ?? opts.payment_id ?? opts.invoiceId ?? opts.invoice_id ?? opts.id), input)
          : fn(this.db, String(opts.paymentId ?? opts.payment_id ?? opts.invoiceId ?? opts.invoice_id ?? opts.id), input);
      case 'applyWaiver': case 'applyDiscount': case 'applyFine':
        return fin ? fn(String(opts.invoiceId ?? opts.invoice_id ?? opts.id), Number(opts.amount ?? 0), input)
          : fn(this.db, String(opts.invoiceId ?? opts.invoice_id ?? opts.id), Number(opts.amount ?? 0), input);
      case 'applyAdjustment':
        return fin ? fn(String(opts.invoiceId ?? opts.invoice_id ?? opts.id), input)
          : fn(this.db, String(opts.invoiceId ?? opts.invoice_id ?? opts.id), input);
      case 'payPayroll':
        return fin ? fn(String(opts.payrollId ?? opts.payroll_id ?? opts.id), input)
          : fn(this.db, String(opts.payrollId ?? opts.payroll_id ?? opts.id), input);
      case 'generatePayroll':
        return fin ? fn(inst, String(opts.period ?? today().slice(0, 7)), input)
          : fn(this.db, inst, String(opts.period ?? today().slice(0, 7)), input);
      case 'paySalaryAdvance': case 'transferBetweenAccounts': case 'reconcileAdjustment':
        return fin ? fn(inst, input) : fn(this.db, inst, input);
      case 'profitAndLoss': case 'cashflow':
        return fin ? fn(inst, String(opts.from ?? `${today().slice(0, 7)}-01`), String(opts.to ?? today()))
          : fn(this.db, inst, String(opts.from ?? `${today().slice(0, 7)}-01`), String(opts.to ?? today()));
      case 'trialBalance': case 'balanceSheet':
        return fin ? fn(inst, opts.asOf ?? opts.to) : fn(this.db, inst, opts.asOf ?? opts.to);
      case 'dailyClosing':
        return fin ? fn(inst, String(opts.date ?? today()), input) : fn(this.db, inst, String(opts.date ?? today()), input);
      case 'openInvoices':
        return fin ? fn(inst, String(input.student_id)) : fn(this.db, inst, String(input.student_id));
      case 'studentAdvance':
        return fin ? fn(inst, input.student_id) : fn(this.db, inst, input.student_id);
      case 'collectionEfficiency': case 'courseProfitability':
        return fin ? fn(inst, String(opts.period ?? today().slice(0, 7)))
          : fn(this.db, inst, String(opts.period ?? today().slice(0, 7)));
      case 'payrollList':
        return fin ? fn(inst, opts.period) : fn(this.db, inst, opts.period);
      default:
        return fin ? fn(inst, input) : fn(this.db, inst, input);
    }
    void p;
  }
  private rowById(table: string, idv: unknown, user: SessionUser): Row | null {
    if (!idv) return null;
    const row = this.one(`SELECT * FROM ${table} WHERE id=? AND institute_id=? AND deleted_at IS NULL`,
      String(idv), user.instituteId) ?? null;
    const scope = this.branchScope(user);
    if (row && scope && row.branch_id && String(row.branch_id) !== scope) return null;
    return row;
  }
  private printOp(mod: any, action: string, p: Params, user: SessionUser): unknown {
    const render = mod.renderPrintDocument ?? mod.renderPrint ?? mod.default;
    if (typeof render !== 'function') throw new ApiError('Print module is not available', 'NOT_IMPLEMENTED');
    const kind = String(p.kind ?? (action === 'render' ? '' : action.replace(/([A-Z])/g, '-$1').toLowerCase()));
    if (!kind) throw new ApiError('Print kind is required', 'VALIDATION');
    if (kind === 'answer-key' && !hasPermission(user.permissions, 'exam', 'approve') &&
        !hasPermission(user.permissions, 'exam', 'manage')) {
      throw new ApiError('Answer key requires exam approve permission', 'FORBIDDEN');
    }
    const inst = this.instituteById(user.instituteId);
    const branch = p.branch_id ?? p.branchId ? this.rowById('branches', p.branch_id ?? p.branchId, user) : null;
    const institute = { name: inst?.name, address: inst?.address, phone: inst?.phone,
      email: inst?.email, website: inst?.website, owner_name: inst?.owner_name,
      branch: branch?.name, logo: readLogoDataUrl(this.brandingDeps(user.instituteId)) ?? inst?.logo ?? undefined };
    const data: Row = { ...(p.data && typeof p.data === 'object' ? p.data : {}) };
    const student = this.rowById('students', p.studentId ?? p.student_id ?? data.student_id, user);
    if (student) data.student = pub(student);
    const payment = this.rowById('payments', p.paymentId ?? p.payment_id ?? p.id, user);
    if (payment && kind.includes('receipt')) {
      data.payment = pub(payment);
      if (!data.student && payment.student_id) data.student = pub(this.rowById('students', payment.student_id, user));
      const inv = payment.invoice_id ? this.rowById('invoices', payment.invoice_id, user) : null;
      if (inv) data.invoice = pub(inv);
    }
    const invoice = this.rowById('invoices', p.invoiceId ?? p.invoice_id ?? (kind === 'fee-invoice' ? p.id : null), user);
    if (invoice) {
      data.invoice = pub(invoice);
      if (!data.student && invoice.student_id) data.student = pub(this.rowById('students', invoice.student_id, user));
    }
    if (kind === 'due-statement' && student) {
      data.invoices = pubAll(this.all(`SELECT * FROM invoices WHERE institute_id=? AND student_id=?
        AND deleted_at IS NULL ORDER BY period DESC`, user.instituteId, student.id));
      data.payments = pubAll(this.all(`SELECT * FROM payments WHERE institute_id=? AND student_id=?
        AND deleted_at IS NULL ORDER BY date DESC LIMIT 50`, user.instituteId, student.id));
    }
    const exam = this.rowById('exams', p.examId ?? p.exam_id, user);
    if (exam) data.exam = pub(exam);
    if ((kind === 'marksheet' || kind === 'admit-card') && student && exam) {
      const mark = this.one(`SELECT * FROM marks WHERE institute_id=? AND exam_id=? AND student_id=? AND deleted_at IS NULL`,
        user.instituteId, exam.id, student.id);
      if (mark) data.mark = pub(mark);
      const enr = this.one(`SELECT * FROM enrollments WHERE institute_id=? AND student_id=? AND deleted_at IS NULL ORDER BY created_at DESC`,
        user.instituteId, student.id);
      if (enr) data.enrollment = pub(enr);
    }
    if (kind === 'merit-list' && exam) {
      data.results = academicModule.examResults(this.db,
        { instituteId: user.instituteId, examId: String(exam.id) }).results;
    }
    if (kind === 'attendance-sheet') {
      const date = String(p.date ?? today());
      data.date = date;
      data.rows = pubAll(this.all(`SELECT a.*, s.name AS student_name, s.roll FROM attendance a
        LEFT JOIN students s ON s.id=a.person_id WHERE a.institute_id=? AND a.date=? AND a.deleted_at IS NULL
        ${p.batchId || p.batch_id ? 'AND a.batch_id=?' : ''} ORDER BY s.roll`,
        ...(p.batchId || p.batch_id ? [user.instituteId, date, p.batchId ?? p.batch_id] : [user.instituteId, date])));
      const batch = this.rowById('batches', p.batchId ?? p.batch_id, user);
      if (batch) data.batch = pub(batch);
    }
    if (kind === 'class-routine' || kind === 'exam-routine') {
      data.rows = pubAll(this.all(`SELECT r.*, b.name AS batch_name, s.name AS subject_name,
          t.name AS teacher_name, rm.name AS room_name FROM routines r
        LEFT JOIN batches b ON b.id=r.batch_id LEFT JOIN subjects s ON s.id=r.subject_id
        LEFT JOIN teachers t ON t.id=r.teacher_id LEFT JOIN classrooms rm ON rm.id=r.room_id
        WHERE r.institute_id=? AND r.deleted_at IS NULL
        ${p.batchId || p.batch_id ? 'AND r.batch_id=?' : ''} ORDER BY r.day, r.start_time`,
        ...(p.batchId || p.batch_id ? [user.instituteId, p.batchId ?? p.batch_id] : [user.instituteId])));
    }
    if (kind === 'question-paper' || kind === 'answer-sheet' || kind === 'answer-key') {
      const paper = this.rowById('papers', p.paperId ?? p.paper_id ?? p.id, user);
      if (paper) {
        data.paper = pub(paper);
        let qids: string[] = [];
        try { qids = JSON.parse(String(paper.question_ids ?? '[]')); } catch { qids = []; }
        data.questions = qids.map((qid) => pub(this.rowById('questions', qid, user))).filter(Boolean);
      } else if (Array.isArray(p.questionIds)) {
        data.questions = p.questionIds.map((qid: string) => pub(this.rowById('questions', qid, user))).filter(Boolean);
      }
    }
    if (kind === 'certificate') {
      const cert = this.rowById('certificates', p.certificateId ?? p.certificate_id ?? p.id, user);
      if (cert) {
        data.certificate = pub(cert);
        if (!data.student && cert.student_id) data.student = pub(this.rowById('students', cert.student_id, user));
        if (cert.course_id) data.course = pub(this.rowById('courses', cert.course_id, user));
      }
    }
    if (kind === 'salary-slip') {
      const payroll = this.rowById('payroll', p.payrollId ?? p.payroll_id ?? p.id, user);
      if (payroll) {
        data.payroll = pub(payroll);
        const table = payroll.person_type === 'Staff' ? 'staff' : 'teachers';
        data.person = pub(this.rowById(table, payroll.person_id, user));
      }
    }
    if ((kind === 'admission-form' || kind === 'admission-receipt') && student) {
      const enr = this.rowById('enrollments', p.enrollmentId ?? p.enrollment_id, user)
        ?? this.one(`SELECT * FROM enrollments WHERE institute_id=? AND student_id=? AND deleted_at IS NULL ORDER BY created_at DESC`,
          user.instituteId, student.id);
      if (enr) {
        data.enrollment = pub(enr);
        if (enr.course_id) data.course = pub(this.rowById('courses', enr.course_id, user));
        if (enr.batch_id) data.batch = pub(this.rowById('batches', enr.batch_id, user));
      }
      if (student.guardian_id) data.guardian = pub(this.rowById('guardians', student.guardian_id, user));
    }
    // ---- competitor-gap print kinds (v0.2.0): data from the same
    // academic/finance delegates the gap screens use, so printed lists
    // reconcile with the on-screen boards. A missing selector renders a
    // blank printable form; a wrong id surfaces the delegate's error.
    const instId = user.instituteId;
    const nameOf = (table: string, idv: unknown): string | undefined =>
      (idv ? this.rowById(table, idv, user)?.name : undefined) as string | undefined;
    if (kind === 'admit-card' && student && !data.enrollment) {
      const enr = this.one(`SELECT * FROM enrollments WHERE institute_id=? AND student_id=? AND deleted_at IS NULL ORDER BY created_at DESC`,
        instId, student.id);
      if (enr) data.enrollment = pub(enr);
    }
    if (kind === 'defaulter-list' && !data.rows && !data.students) {
      Object.assign(data, financeModule.defaulterList(this.db, instId,
        { asOf: p.asOf ?? p.as_of ?? p.date, branch_id: this.branchScope(user) ?? p.branch_id ?? p.branchId }));
    }
    if (kind === 'progress-card' && student && !data.exams) {
      Object.assign(data, academicModule.progressReport(this.db,
        { instituteId: instId, studentId: String(student.id), from: p.from, to: p.to ?? p.date }));
    }
    if (kind === 'batch-progress' && (p.batchId ?? p.batch_id) && !data.students) {
      Object.assign(data, academicModule.batchProgress(this.db,
        { instituteId: instId, batchId: String(p.batchId ?? p.batch_id), from: p.from, to: p.to ?? p.date }));
    }
    if (kind === 'seat-plan' && !data.allocations && !data.rows) {
      const plan = (p.planId ?? p.plan_id)
        ? this.rowById('seat_plans', p.planId ?? p.plan_id, user)
        : exam ? this.one(`SELECT * FROM seat_plans WHERE institute_id=? AND exam_id=? AND deleted_at IS NULL ORDER BY created_at DESC`,
            instId, exam.id) : null;
      if (plan) {
        data.allocations = pubAll(this.all(
          `SELECT a.*, s.name AS student_name, s.roll, b.name AS batch_name,
             e.admission_id FROM seat_allocations a
           LEFT JOIN students s ON s.id=a.student_id
           LEFT JOIN batches b ON b.id=a.batch_id
           LEFT JOIN enrollments e ON e.student_id=a.student_id AND e.status='Active'
           WHERE a.institute_id=? AND a.plan_id=? AND a.deleted_at IS NULL
           ORDER BY a.room_name, a.row_no, a.col_no`, instId, plan.id));
        data.seated = (data.allocations as Row[]).length;
        if (!data.exam && plan.exam_id) data.exam = pub(this.rowById('exams', plan.exam_id, user));
      }
    }
    if (kind === 'duty-chart' && exam && !data.duties) {
      Object.assign(data, academicModule.dutyChart(this.db,
        { instituteId: instId, examId: String(exam.id) }));
    }
    if (kind === 'waitlist' && !data.rows) {
      const batchId = p.batchId ?? p.batch_id;
      data.rows = pubAll(this.all(
        `SELECT w.*, COALESCE(s.name, w.name) AS student_name, b.name AS batch_name
         FROM waitlist w LEFT JOIN students s ON s.id=w.student_id
         LEFT JOIN batches b ON b.id=w.batch_id
         WHERE w.institute_id=? AND w.deleted_at IS NULL
         ${batchId ? 'AND w.batch_id=?' : ''}
         ORDER BY b.name, w.position, w.joined_on`,
        ...(batchId ? [instId, batchId] : [instId])));
      if (batchId) data.batch_name = nameOf('batches', batchId);
    }
    if (kind === 'class-diary' && !data.entries && !data.rows) {
      const batchId = p.batchId ?? p.batch_id;
      if (batchId) {
        const to = String(p.to ?? p.date ?? today());
        const from = String(p.from ?? new Date(Date.parse(to) - 6 * 86400000).toISOString().slice(0, 10));
        Object.assign(data, academicModule.classDiaryWeek(this.db,
          { instituteId: instId, batchId: String(batchId), from, to }));
      } else {
        data.rows = pubAll(this.all(
          `SELECT d.*, b.name AS batch_name, s.name AS subject_name,
             c.name AS chapter_name, t.name AS teacher_name
           FROM class_diary d LEFT JOIN batches b ON b.id=d.batch_id
           LEFT JOIN subjects s ON s.id=d.subject_id
           LEFT JOIN chapters c ON c.id=d.chapter_id
           LEFT JOIN teachers t ON t.id=d.teacher_id
           WHERE d.institute_id=? AND d.deleted_at IS NULL
           ORDER BY d.date DESC LIMIT 60`, instId));
      }
    }
    if (kind === 'scholarship-letter') {
      const award = this.rowById('scholarship_awards',
        p.awardId ?? p.award_id ?? p.id, user);
      if (award) {
        Object.assign(data, pub(award));
        if (!data.student && award.student_id) {
          data.student = pub(this.rowById('students', award.student_id, user));
        }
        const scheme = award.scholarship_id
          ? this.rowById('scholarships', award.scholarship_id, user) : null;
        if (scheme) { data.scheme = pub(scheme); data.scheme_name = scheme.name; data.kind = scheme.kind; }
        const enr = award.enrollment_id
          ? this.rowById('enrollments', award.enrollment_id, user) : null;
        if (enr) {
          data.course_name = nameOf('courses', enr.course_id);
          data.batch_name = nameOf('batches', enr.batch_id);
          if (!data.roll) data.roll = enr.roll;
        }
      }
    }
    if (kind === 'meeting-schedule' && !data.slots) {
      const meetingId = p.meetingId ?? p.meeting_id ?? p.id;
      if (meetingId) {
        Object.assign(data, academicModule.meetingSummary(this.db,
          { instituteId: instId, meetingId: String(meetingId) }));
        const meeting = data.meeting as Row | undefined;
        if (meeting?.batch_id) data.batch_name = nameOf('batches', meeting.batch_id);
      }
    }
    if (kind === 'meeting-slip') {
      const slot = this.rowById('meeting_slots', p.slotId ?? p.slot_id ?? p.id, user);
      if (slot) {
        data.slot = pub(slot);
        const meeting = slot.meeting_id
          ? this.rowById('meetings', slot.meeting_id, user) : null;
        if (meeting) {
          data.meeting = pub(meeting);
          if (meeting.batch_id) data.batch_name = nameOf('batches', meeting.batch_id);
        }
        if (!data.student && slot.student_id) {
          data.student = pub(this.rowById('students', slot.student_id, user));
        }
      } else if (p.meetingId ?? p.meeting_id) {
        const meeting = this.rowById('meetings', p.meetingId ?? p.meeting_id, user);
        if (meeting) data.meeting = pub(meeting);
      }
    }
    if (kind === 'online-class-sheet' && !data.classes && !data.rows) {
      Object.assign(data, academicModule.onlineClassSheet(this.db,
        { instituteId: instId, batchId: p.batchId ?? p.batch_id, from: p.from ?? p.date }));
      if (p.batchId ?? p.batch_id) data.batch_name = nameOf('batches', p.batchId ?? p.batch_id);
    }
    if (kind === 'item-analysis' && (p.testId ?? p.test_id) && !data.questions) {
      Object.assign(data, academicModule.itemAnalysis(this.db,
        { instituteId: instId, testId: String(p.testId ?? p.test_id) }));
    }
    if (kind === 'alumni-list' && !data.alumni && !data.rows) {
      Object.assign(data, academicModule.alumniList(this.db,
        { instituteId: instId, consentOnly: !!p.consentOnly }));
    }
    if (kind === 'omr-sheet' && (p.testId ?? p.test_id) && !data.questions) {
      Object.assign(data, academicModule.omrSheetData(this.db,
        { instituteId: instId, testId: String(p.testId ?? p.test_id) }));
    }
    if (kind === 'hostel-occupancy' && !data.rooms && !data.rows) {
      Object.assign(data, academicModule.hostelOccupancy(this.db, { instituteId: instId }));
    }
    if (kind === 'transport-route' && !data.rows) {
      let routeId = p.routeId ?? p.route_id ?? p.id;
      if (!routeId) {
        const first = this.one(`SELECT id FROM transport_routes WHERE institute_id=? AND deleted_at IS NULL ORDER BY name LIMIT 1`, instId);
        routeId = first?.id;
      }
      if (routeId) {
        Object.assign(data, academicModule.transportCapacity(this.db,
          { instituteId: instId, routeId: String(routeId) }));
        data.rows = pubAll(this.all(
          `SELECT a.*, s.name AS student_name, s.roll, s.guardian_phone,
             b.name AS batch_name FROM transport_assignments a
           LEFT JOIN students s ON s.id=a.student_id
           LEFT JOIN enrollments e ON e.student_id=a.student_id AND e.status='Active'
           LEFT JOIN batches b ON b.id=e.batch_id
           WHERE a.institute_id=? AND a.route_id=? AND a.status='Active'
             AND a.deleted_at IS NULL ORDER BY a.pickup_point, s.name`,
          instId, routeId));
      }
    }
    // Flatten nested entity rows into the flat fields print.ts reads
    // (explicit p.data values always win). Without this, Print Studio
    // documents rendered with blank student/payment/exam fields.
    const flat = (key: string, value: unknown) => {
      if (data[key] === undefined && value !== undefined && value !== null && value !== '') {
        data[key] = value;
      }
    };
    const st = data.student as Row | undefined;
    if (st) {
      flat('student_name', st.name); flat('roll', st.roll); flat('phone', st.phone);
      flat('email', st.email); flat('dob', st.dob); flat('gender', st.gender);
      flat('guardian_phone', st.guardian_phone); flat('institution', st.institution);
      flat('class_level', st.class_level ?? st.classLevel);
      flat('group_name', st.group_name ?? st.group);
      flat('present_address', st.present_address ?? st.address);
      flat('permanent_address', st.permanent_address);
      flat('emergency_contact', st.emergency_contact);
      flat('admission_id', st.admission_id);
    }
    const gd = data.guardian as Row | undefined;
    if (gd) { flat('guardian_name', gd.name); flat('guardian_phone', gd.phone); }
    const pay = data.payment as Row | undefined;
    if (pay) {
      flat('receipt_no', pay.receipt_no); flat('amount', pay.amount);
      flat('paid', pay.amount); flat('method', pay.method);
      flat('reference', pay.reference); flat('date', pay.date);
      flat('received_by', pay.received_by);
    }
    const inv2 = data.invoice as Row | undefined;
    if (inv2) {
      flat('invoice_no', inv2.invoice_no); flat('amount', inv2.amount);
      flat('discount', inv2.discount); flat('fine', inv2.fine);
      flat('paid', inv2.paid); flat('period', inv2.period);
      flat('due_date', inv2.due_date); flat('status', inv2.status);
      flat('category', inv2.category); flat('description', inv2.category);
    }
    if (Array.isArray(data.invoices) && kind === 'due-statement' && !data.rows) {
      data.rows = data.invoices;
    }
    if (Array.isArray(data.results) && kind === 'merit-list' && !data.rows) {
      data.rows = data.results;
    }
    const ex = data.exam as Row | undefined;
    if (ex) {
      flat('exam_name', ex.name); flat('date', ex.date);
      flat('start_time', ex.start_time); flat('duration_min', ex.duration_min);
      flat('full_marks', ex.full_marks);
      flat('subject_name', nameOf('subjects', ex.subject_id));
      flat('center', nameOf('classrooms', ex.room_id));
      flat('room_name', nameOf('classrooms', ex.room_id));
      flat('batch_name', nameOf('batches', ex.batch_id));
      flat('course_name', nameOf('courses', ex.course_id));
    }
    const enr2 = data.enrollment as Row | undefined;
    if (enr2) {
      flat('admission_id', enr2.admission_id); flat('roll', enr2.roll);
      flat('enrolled_on', enr2.enrolled_on);
      flat('course_name', nameOf('courses', enr2.course_id));
      flat('batch_name', nameOf('batches', enr2.batch_id));
      flat('session_name', nameOf('sessions', enr2.session_id));
    }
    const course = data.course as Row | undefined;
    if (course) flat('course_name', course.name);
    const batchRow = data.batch as Row | undefined;
    if (batchRow && !Array.isArray(data.batch)) flat('batch_name', batchRow.name);
    const cert = data.certificate as Row | undefined;
    if (cert) {
      flat('cert_no', cert.cert_no); flat('kind', cert.kind);
      flat('issued_on', cert.issued_on); flat('signatory', cert.signatory);
    }
    const payroll = data.payroll as Row | undefined;
    if (payroll) {
      flat('period', payroll.period); flat('base', payroll.base);
      flat('bonus', payroll.bonus); flat('deduction', payroll.deduction);
      flat('advance', payroll.advance); flat('net', payroll.net);
      flat('paid', payroll.paid); flat('method', payroll.method);
      flat('status', payroll.status); flat('classes', payroll.classes);
      flat('person_type', payroll.person_type); flat('person_id', payroll.person_id);
    }
    const person = data.person as Row | undefined;
    if (person) {
      flat('person_name', person.name);
      flat('designation', person.designation ?? person.specialization);
      flat('department', person.department);
    }
    const paper = data.paper as Row | undefined;
    if (paper) {
      flat('exam_name', paper.name); flat('total_marks', paper.total_marks);
      flat('duration_min', paper.duration_min);
      flat('instructions', paper.instructions);
    }
    const mark = data.mark as Row | undefined;
    if (mark && kind === 'marksheet' && !data.rows) {
      data.rows = [{ subject_name: data.subject_name ?? ex?.name ?? '',
        full_marks: ex?.full_marks, written: mark.written, mcq: mark.mcq,
        practical: mark.practical, viva: mark.viva, grace: mark.grace,
        absent: mark.absent }];
    }
    const settings = this.settingsGet(user);
    const html = render(kind, data, {
      lang: p.lang === 'bn' || settings.language === 'bn' ? (p.lang ?? settings.language) : 'en',
      institute, authorized: kind === 'answer-key',
      orientation: p.orientation, footerNote: p.footerNote ?? settings.printFooter ?? undefined,
      signatories: p.signatories, watermark: p.watermark,
    });
    return { html, kind, title: `${kind} — ${inst?.name ?? APP_NAME}` };
  }
}
export { MerqoCmService as CoachingService };
export { MerqoCmService as Service };
export type { SessionUser };
