// MERQO CM SQLite layer (node:sqlite, WAL, FK, user_version migrations).
// Schema is generated from src/shared/entities.ts + special tables. Also home
// of small shared helpers (ApiError, password hashing, CSV) so delegate
// modules (academic/finance/print) can import one stable surface.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ENTITIES, type Entity } from '../shared/entities';

export type Db = DatabaseSync;
export type Row = Record<string, any>;
// v2: competitor-gap waves 1-3 entities (additive tables/columns only;
// ensureSchema creates them on open, so v1 databases upgrade in place).
export const SCHEMA_VERSION = 2;

export class ApiError extends Error {
  code?: string; matches?: unknown[];
  constructor(message: string, code?: string, matches?: unknown[]) {
    super(message); this.code = code; this.matches = matches;
  }
}
export const id = (): string => randomUUID();
export const nowIso = (): string => new Date().toISOString();
export const today = (): string => {
  const d = new Date(); // local date (Asia/Dhaka on customer PCs), not UTC
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const sha256 = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');
export const newToken = (): string => randomBytes(32).toString('hex');
export const snakeToCamel = (s: string): string => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
export const camelToSnake = (s: string): string =>
  s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase();
export function pub(row: Row | undefined | null): Row | null {
  if (!row) return null;
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    let value: unknown = v;
    if (typeof v === 'string' && ['permissions', 'details', 'payload', 'snapshot_json'].includes(k)) {
      try { value = JSON.parse(v); } catch { /* keep raw */ }
    }
    out[k] = value;
    const camel = snakeToCamel(k);
    if (camel !== k) out[camel] = value;
  }
  return out;
}
export const pubAll = (rows: Row[]): Row[] => rows.map((r) => pub(r) as Row);
export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export const reqString = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ApiError(`${field} is required`, 'VALIDATION');
  return v.trim();
};
export const optString = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

// --- passwords: scrypt, params stored in hash string (MERQO pattern) ---
export const MIN_PASSWORD_LENGTH = 8;
export function assertPasswordPolicy(password: string, label = 'Password'): void {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError(`${label} must be at least ${MIN_PASSWORD_LENGTH} characters.`, 'VALIDATION');
  }
}
const SCRYPT = { N: 32768, r: 8, p: 1, keyLen: 64 };
function scrypt(password: string, salt: Buffer, n: number, r: number, p: number): Buffer {
  return scryptSync(password, salt, SCRYPT.keyLen, { N: n, r, p, maxmem: 128 * n * r + 16 * 1024 * 1024 });
}
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt:${SCRYPT.N}:${SCRYPT.r}:${SCRYPT.p}:${salt.toString('hex')}:${scrypt(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p).toString('hex')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const parts = String(stored ?? '').split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (!Number.isInteger(n) || n < 1024 || n > 262144 || (n & (n - 1)) !== 0) return false;
  if (!Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) return false;
  if (!/^[0-9a-f]{32,128}$/i.test(parts[4]) || !/^[0-9a-f]{128}$/i.test(parts[5])) return false;
  const expected = Buffer.from(parts[5], 'hex');
  return timingSafeEqual(scrypt(password, Buffer.from(parts[4], 'hex'), n, r, p), expected);
}
let dummyHash: string | null = null;
export function verifyPasswordDummy(password: string): void {
  if (!dummyHash) dummyHash = hashPassword(randomBytes(24).toString('hex'));
  verifyPassword(password, dummyHash);
}

// --- CSV (BOM for Excel/Bengali; formula-injection neutralised) ---
export function toCsv(columns: string[], rows: Record<string, unknown>[], headers?: string[]): string {
  const esc = (v: unknown): string => {
    let s = v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && (/^[\t\r]/.test(s) || /^\s*[=+\-@]/.test(s))) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + [(headers ?? columns).map(esc).join(','),
    ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], field = '', inQuotes = false;
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"' && field === '') inQuotes = true;
    else if (ch === '"') field += ch; // quote inside unquoted field is literal
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c !== '')) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim());
  const seenHeaders = new Set<string>();
  for (const h of headers) {
    if (h && seenHeaders.has(h)) throw new ApiError(`CSV has a duplicate column header: ${h}`, 'VALIDATION');
    seenHeaders.add(h);
  }
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = (r[i] ?? '').trim(); });
    return obj;
  });
}

// ---------------------------------------------------------------- schema ---
const IDENT = /^[a-z][a-z0-9_]*$/;
function colType(type: string): string {
  return type === 'money' || type === 'bool' ? 'INTEGER' : type === 'number' ? 'REAL' : 'TEXT';
}
function entityTableSql(e: Entity): string {
  if (!IDENT.test(e.table)) throw new Error(`Bad table name ${e.table}`);
  const cols = ['id TEXT PRIMARY KEY'];
  if (e.tenant !== false) cols.push('institute_id TEXT NOT NULL DEFAULT \'\'');
  for (const f of e.fields) {
    if (!IDENT.test(f.key)) throw new Error(`Bad field ${e.key}`);
    let c = `${f.key} ${colType(f.type)}`;
    if (f.type === 'money' || f.type === 'number' || f.type === 'bool') c += ' NOT NULL DEFAULT 0';
    cols.push(c);
  }
  cols.push('created_at TEXT NOT NULL', 'updated_at TEXT NOT NULL', 'deleted_at TEXT',
    'created_by TEXT', 'updated_by TEXT');
  return `CREATE TABLE IF NOT EXISTS ${e.table} (${cols.join(', ')});`;
}
const SPECIAL_SQL = `
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '{}', is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(institute_id, name));
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', branch_id TEXT,
  username TEXT NOT NULL, password_hash TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  email TEXT, phone TEXT, role_id TEXT NOT NULL REFERENCES roles(id),
  teacher_id TEXT, staff_id TEXT, active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0, last_login_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(institute_id, username));
-- NB: academic "sessions" entity owns table 'sessions'; auth sessions differ.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  institute_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL, last_seen_at TEXT, remote_address TEXT);
CREATE TABLE IF NOT EXISTS login_attempts (
  id TEXT PRIMARY KEY, username TEXT NOT NULL, remote_address TEXT,
  success INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', user_id TEXT,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT, details TEXT,
  remote_address TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (
  institute_id TEXT NOT NULL DEFAULT '', key TEXT NOT NULL, value TEXT NOT NULL,
  updated_at TEXT NOT NULL, PRIMARY KEY(institute_id, key));
CREATE TABLE IF NOT EXISTS license_binding (
  id INTEGER PRIMARY KEY CHECK(id=1), license_key TEXT NOT NULL, payload TEXT NOT NULL,
  device_fingerprint TEXT, activated_at TEXT NOT NULL, activated_by TEXT);
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', method TEXT NOT NULL,
  request_hash TEXT NOT NULL, response_json TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  PRIMARY KEY(key, user_id, method));
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', branch_id TEXT,
  txn_id TEXT NOT NULL DEFAULT '', account_id TEXT, account_code TEXT, account_name TEXT,
  account_head TEXT,
  debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
  debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK(debit_paisa>=0),
  credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK(credit_paisa>=0),
  date TEXT NOT NULL, ref_type TEXT, ref_id TEXT, memo TEXT,
  reversal_of TEXT, created_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payment_allocations (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '',
  payment_id TEXT NOT NULL, invoice_id TEXT NOT NULL, student_id TEXT,
  amount INTEGER NOT NULL DEFAULT 0, date TEXT,
  amount_paisa INTEGER NOT NULL DEFAULT 0 CHECK(amount_paisa>=0),
  created_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mcq_answers (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '',
  attempt_id TEXT NOT NULL, question_id TEXT NOT NULL, selected TEXT,
  is_correct INTEGER, marks REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  UNIQUE(attempt_id, question_id));
CREATE TABLE IF NOT EXISTS counters (
  institute_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(institute_id, name));
CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', path TEXT NOT NULL,
  filename TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, sha256 TEXT,
  kind TEXT NOT NULL DEFAULT 'manual', created_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS day_closings (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', branch_id TEXT,
  date TEXT NOT NULL, snapshot_json TEXT NOT NULL DEFAULT '{}',
  counted_cash_paisa INTEGER NOT NULL DEFAULT 0, expected_cash_paisa INTEGER NOT NULL DEFAULT 0,
  variance_paisa INTEGER NOT NULL DEFAULT 0, note TEXT, closed_by TEXT,
  created_at TEXT NOT NULL, UNIQUE(institute_id, branch_id, date));
CREATE TABLE IF NOT EXISTS daily_closings (
  id TEXT PRIMARY KEY, institute_id TEXT NOT NULL DEFAULT '', date TEXT NOT NULL,
  collections INTEGER NOT NULL DEFAULT 0, refunds INTEGER NOT NULL DEFAULT 0,
  expenses INTEGER NOT NULL DEFAULT 0, payroll_paid INTEGER NOT NULL DEFAULT 0,
  net_movement INTEGER NOT NULL DEFAULT 0, cash_balance INTEGER NOT NULL DEFAULT 0,
  counted_cash INTEGER, variance INTEGER, notes TEXT, created_at TEXT NOT NULL,
  UNIQUE(institute_id, date));
CREATE INDEX IF NOT EXISTS idx_users_inst ON users(institute_id, username);
CREATE INDEX IF NOT EXISTS idx_audit_inst ON audit_log(institute_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ledger_inst ON ledger_entries(institute_id, date, txn_id);
CREATE INDEX IF NOT EXISTS idx_alloc_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_alloc_invoice ON payment_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS idx_mcq_attempt ON mcq_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_auth_user ON auth_sessions(user_id);
`;

const SPECIAL_COLUMNS: Record<string, [string, string][]> = {
  ledger_entries: [['account_head', 'TEXT'], ['debit', 'INTEGER NOT NULL DEFAULT 0'],
    ['credit', 'INTEGER NOT NULL DEFAULT 0'], ['branch_id', 'TEXT'], ['memo', 'TEXT'],
    ['reversal_of', 'TEXT'], ['created_by', 'TEXT']],
  payment_allocations: [['student_id', 'TEXT'], ['amount', 'INTEGER NOT NULL DEFAULT 0'], ['date', 'TEXT']],
  users: [['branch_id', 'TEXT'], ['teacher_id', 'TEXT'], ['staff_id', 'TEXT']],
};
function tableColumns(db: Db, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Row[];
  return new Set(rows.map((r) => String(r.name)));
}
/** Create/extend schema additively: new entity fields become columns on open. */
export function ensureSchema(db: Db): void {
  for (const e of ENTITIES) db.exec(entityTableSql(e));
  db.exec(SPECIAL_SQL);
  for (const [table, cols] of Object.entries(SPECIAL_COLUMNS)) {
    const have = tableColumns(db, table);
    for (const [name, decl] of cols) {
      if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`);
    }
  }
  for (const e of ENTITIES) {
    const cols = tableColumns(db, e.table);
    const add = (name: string, decl: string) => {
      if (!cols.has(name)) db.exec(`ALTER TABLE ${e.table} ADD COLUMN ${name} ${decl}`);
    };
    if (e.tenant !== false) add('institute_id', "TEXT NOT NULL DEFAULT ''");
    for (const f of e.fields) {
      add(f.key, colType(f.type) + (['money', 'number', 'bool'].includes(f.type) ? ' NOT NULL DEFAULT 0' : ''));
    }
    add('created_at', "TEXT NOT NULL DEFAULT ''"); add('updated_at', "TEXT NOT NULL DEFAULT ''");
    add('deleted_at', 'TEXT'); add('created_by', 'TEXT'); add('updated_by', 'TEXT');
    if (e.tenant !== false) {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_${e.table}_inst ON ${e.table}(institute_id, deleted_at)`);
    }
    if (e.fields.some((f) => f.key === 'branch_id')) {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_${e.table}_branch ON ${e.table}(branch_id)`);
    }
    if (e.fields.some((f) => f.key === 'status')) {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_${e.table}_status ON ${e.table}(status)`);
    }
  }
}
export function openDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  migrate(db);
  return db;
}
export function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as Row;
  const version = Number(row.user_version ?? 0);
  if (version > SCHEMA_VERSION) throw new Error(`Database schema v${version} is newer than this app (v${SCHEMA_VERSION}). Update MERQO CM.`);
  tx(db, () => {
    ensureSchema(db);
    if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}
const txDepth = new WeakMap<object, number>();
export function tx<T>(db: Db, fn: () => T): T {
  if ((txDepth.get(db) ?? 0) > 0) return fn();
  db.exec('BEGIN IMMEDIATE'); txDepth.set(db, 1);
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (err) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw err; }
  finally { txDepth.set(db, 0); }
}
/** Next sequential number per institute (invoice/receipt/cert/admission...). */
export function nextCounter(db: Db, instituteId: string, name: string): number {
  db.prepare(`INSERT INTO counters(institute_id,name,value) VALUES(?,?,1)
    ON CONFLICT(institute_id,name) DO UPDATE SET value=value+1`).run(instituteId, name);
  const r = db.prepare('SELECT value FROM counters WHERE institute_id=? AND name=?').get(instituteId, name) as Row;
  return Number(r.value);
}
export interface DbVerify { ok: boolean; integrity: string; schemaVersion: number; tables: string[]; counts: Record<string, number> }
export function verifyDatabaseFile(file: string): DbVerify {
  if (!fs.existsSync(file)) throw new ApiError(`File not found: ${file}`, 'NOT_FOUND');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = String((db.prepare('PRAGMA integrity_check').get() as Row)?.integrity_check ?? 'unknown');
    const fk = db.prepare('PRAGMA foreign_key_check').all() as Row[];
    const schemaVersion = Number((db.prepare('PRAGMA user_version').get() as Row).user_version ?? 0);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Row[])
      .map((r) => String(r.name));
    const required = ['institutes', 'users', 'roles', 'students', 'settings'];
    const counts: Record<string, number> = {};
    for (const t of required) {
      if (tables.includes(t)) counts[t] = Number((db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as Row).c);
    }
    const ok = integrity === 'ok' && fk.length === 0 && required.every((t) => tables.includes(t));
    return { ok, integrity: fk.length ? `${integrity}; ${fk.length} FK violations` : integrity, schemaVersion, tables, counts };
  } finally { db.close(); }
}
