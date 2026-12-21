// MERQO Coaching Management Suite — academic + examination domain.
//
// Pure-ish functions over node:sqlite. Every DB function takes the DatabaseSync
// handle first and an options object second, so service.ts can delegate a
// dispatch method straight to one of these (see ACADEMIC_DB_METHODS at the end).
//
// Schema assumptions (docs/CONTRACT.md + src/shared/entities.ts):
//   * Entity tables carry: id TEXT PK, institute_id TEXT, created_at TEXT,
//     updated_at TEXT, deleted_at TEXT (nullable) plus the entity's fields.
//   * Column presence is probed with PRAGMA table_info before use, so these
//     functions tolerate minimal/older tables (e.g. no deleted_at yet) and
//     only ever write columns that exist.
//   * Tenant isolation: every query is scoped by institute_id when the table
//     has that column; instituteId is required for all DB functions.
//   * Money is integer paisa elsewhere; this module deals in marks/percent,
//     never money. Marks may be fractional (negative marking), rounded to 2dp.
//   * History is never deleted: lifecycle/batch changes flip statuses and
//     append timestamped notes; old enrollments/attempts/certificates remain.
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export type Db = DatabaseSync;
export type Row = Record<string, any>;

export class AcademicError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AcademicError';
    this.code = code;
  }
}
const fail = (code: string, message: string): never => { throw new AcademicError(code, message); };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
export const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const nowIso = (): string => new Date().toISOString();
export const uid = (): string => randomUUID();
export const pctOf = (part: number, whole: number): number | null =>
  whole > 0 ? round2((part / whole) * 100) : null;

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const toLatinDigits = (s: unknown): string =>
  String(s ?? '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

/** Normalise a BD phone to 01XXXXXXXXX form for comparison ('' if unusable). */
export function normalizePhone(raw: unknown): string {
  let d = toLatinDigits(raw).replace(/\D/g, '');
  if (d.startsWith('00880')) d = d.slice(5);
  else if (d.startsWith('880') && d.length >= 13) d = d.slice(3);
  if (d.length === 10 && d.startsWith('1')) d = '0' + d;
  return d.length >= 7 ? d : '';
}

const NAME_ALIASES: Record<string, string> = {
  mohammad: 'md', mohammed: 'md', mohamed: 'md', muhammad: 'md', md: 'md',
  mst: 'mst', musammat: 'mst', most: 'mst',
};
/** Lowercase, punctuation-free, alias-folded name for duplicate comparison. */
export function normalizeName(raw: unknown): string {
  return toLatinDigits(raw).toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean)
    .map((w) => NAME_ALIASES[w] ?? w)
    .join(' ');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
/** 0..1 name similarity (1 = identical after normalisation). */
export function nameSimilarity(a: unknown, b: unknown): number {
  const x = normalizeName(a), y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  return round2(1 - levenshtein(x, y) / Math.max(x.length, y.length));
}

/** Deterministic RNG (mulberry32) from any string/number seed. */
export function hashSeed(seed: string | number): number {
  const s = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function seededRng(seed: string | number): () => number {
  let a = hashSeed(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Seeded Fisher–Yates; same seed + same input order = same output order. */
export function shuffleSeeded<T>(items: readonly T[], seed: string | number): T[] {
  const out = [...items];
  const rnd = seededRng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function parseJsonArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function parseJsonObject(raw: unknown): Row {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Row;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch { return {}; }
}

/** "HH:MM" (24h, Latin or Bengali digits) -> minutes since midnight, else null. */
export function timeToMinutes(raw: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(toLatinDigits(raw).trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}
export const minutesToTime = (mins: number): string =>
  `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
export const timesOverlap = (aS: number, aE: number, bS: number, bE: number): boolean =>
  aS < bE && bS < aE; // touching endpoints (10:00 end / 10:00 start) do not conflict

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function assertDate(value: unknown, label = 'date'): string {
  const v = toLatinDigits(value).trim();
  if (!DATE_RE.test(v) || Number.isNaN(Date.parse(v))) fail('INVALID_DATE', `${label} must be YYYY-MM-DD, got "${value}"`);
  return v;
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string): string => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

// ---------------------------------------------------------------------------
// DB plumbing (column-probing, tenant-scoped, savepoint transactions)
// ---------------------------------------------------------------------------
function tableColumns(db: Db, table: string): Set<string> {
  try {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Row[];
    return new Set(rows.map((r) => String(r.name)));
  } catch { return new Set(); }
}
const tableExists = (db: Db, table: string): boolean => tableColumns(db, table).size > 0;
const bind = (v: any): any => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

function all(db: Db, sql: string, params: any[] = []): Row[] {
  return db.prepare(sql).all(...params.map(bind)) as Row[];
}
function get(db: Db, sql: string, params: any[] = []): Row | undefined {
  return db.prepare(sql).get(...params.map(bind)) as Row | undefined;
}
function run(db: Db, sql: string, params: any[] = []): number {
  return Number(db.prepare(sql).run(...params.map(bind)).changes);
}

/** Insert only columns that exist; fills id/institute_id/created_at/updated_at. */
function insertRow(db: Db, table: string, instituteId: string, row: Row): string {
  const cols = tableColumns(db, table);
  if (!cols.size) fail('NO_TABLE', `Table ${table} does not exist`);
  const data: Row = { ...row };
  if (cols.has('id') && !data.id) data.id = uid();
  if (cols.has('institute_id') && data.institute_id == null) data.institute_id = instituteId;
  const now = nowIso();
  if (cols.has('created_at') && !data.created_at) data.created_at = now;
  if (cols.has('updated_at') && !data.updated_at) data.updated_at = now;
  // Omit nulls so column DEFAULTs apply (numeric/bool cols are NOT NULL DEFAULT 0).
  const keys = Object.keys(data).filter((k) => cols.has(k) && data[k] !== undefined && data[k] !== null);
  run(db, `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => data[k]));
  return String(data.id ?? '');
}
function updateRow(db: Db, table: string, id: string, patch: Row): number {
  const cols = tableColumns(db, table);
  const data: Row = { ...patch };
  // Clearing a NOT NULL column (numeric/bool are NOT NULL DEFAULT 0) writes 0/''.
  try {
    for (const c of db.prepare(`PRAGMA table_info(${table})`).all() as Row[]) {
      if (c.notnull && data[c.name] === null) data[c.name] = /INT|REAL|NUM/.test(String(c.type)) ? 0 : '';
    }
  } catch { /* tableColumns already guards existence */ }
  if (cols.has('updated_at') && data.updated_at === undefined) data.updated_at = nowIso();
  const keys = Object.keys(data).filter((k) => cols.has(k) && k !== 'id' && data[k] !== undefined);
  if (!keys.length) return 0;
  return run(db, `UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`,
    [...keys.map((k) => data[k]), id]);
}
/** WHERE fragments for tenant + soft-delete, only for columns that exist. */
function scope(db: Db, table: string, instituteId: string, alias = ''): { sql: string; params: any[] } {
  const cols = tableColumns(db, table);
  const p = alias ? `${alias}.` : '';
  const parts: string[] = [], params: any[] = [];
  if (cols.has('institute_id')) { parts.push(`${p}institute_id=?`); params.push(instituteId); }
  if (cols.has('deleted_at')) parts.push(`${p}deleted_at IS NULL`);
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', params };
}
function requireInstitute(instituteId: unknown): string {
  const v = String(instituteId ?? '').trim();
  if (!v) fail('NO_INSTITUTE', 'instituteId is required');
  return v;
}
function fetchScoped(db: Db, table: string, instituteId: string, id: string, label: string): Row {
  const s = scope(db, table, instituteId);
  const row = get(db, `SELECT * FROM ${table} WHERE id=?${s.sql}`, [id, ...s.params]);
  if (!row) fail('NOT_FOUND', `${label} ${id} not found in this institute`);
  return row!;
}
let txSeq = 0;
/** Savepoint transaction: safe to nest (split/merge reuse transfer logic). */
export function tx<T>(db: Db, fn: () => T): T {
  const sp = `academic_sp_${++txSeq}`;
  db.exec(`SAVEPOINT ${sp}`);
  try {
    const out = fn();
    db.exec(`RELEASE ${sp}`);
    return out;
  } catch (e) {
    try { db.exec(`ROLLBACK TO ${sp}`); db.exec(`RELEASE ${sp}`); } catch { /* already rolled back */ }
    throw e;
  }
}
const appendNote = (existing: unknown, line: string): string =>
  [String(existing ?? '').trim(), line].filter(Boolean).join('\n');

// ---------------------------------------------------------------------------
// Duplicate student detection
// ---------------------------------------------------------------------------
export interface DuplicateCandidate {
  student: Row; score: number; level: 'definite' | 'probable' | 'possible'; reasons: string[];
}
export interface StudentLike {
  id?: string; name?: string; phone?: string; guardian_phone?: string;
  email?: string; dob?: string; roll?: string; class_level?: string;
}
/**
 * Score how likely two student records are the same person.
 * Guardian phone alone is only "possible" (siblings share it); own phone +
 * name, or email + name/dob, is "definite".
 */
export function duplicateScore(a: StudentLike, b: StudentLike): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const pa = normalizePhone(a.phone), pb = normalizePhone(b.phone);
  const ga = normalizePhone(a.guardian_phone), gb = normalizePhone(b.guardian_phone);
  if (pa && pa === pb) { score += 50; reasons.push('same student phone'); }
  else if ((pa && pa === gb) || (ga && ga === pb)) { score += 30; reasons.push('phone matches other guardian phone'); }
  if (ga && ga === gb && !(pa && pa === pb)) { score += 35; reasons.push('same guardian phone'); }
  const ea = String(a.email ?? '').trim().toLowerCase(), eb = String(b.email ?? '').trim().toLowerCase();
  if (ea && ea === eb) { score += 40; reasons.push('same email'); }
  const sim = nameSimilarity(a.name, b.name);
  if (sim === 1 && normalizeName(a.name)) { score += 30; reasons.push('same name'); }
  else if (sim >= 0.85) { score += Math.round(20 * sim); reasons.push(`similar name (${sim})`); }
  if (a.dob && b.dob && String(a.dob).slice(0, 10) === String(b.dob).slice(0, 10)) {
    score += 20; reasons.push('same date of birth');
  }
  if (a.roll && b.roll && String(a.roll) === String(b.roll)
    && a.class_level && b.class_level
    && normalizeName(a.class_level) === normalizeName(b.class_level)) {
    score += 10; reasons.push('same roll in same class/level');
  }
  return { score: Math.min(100, score), reasons };
}
const dupLevel = (score: number): DuplicateCandidate['level'] =>
  score >= 70 ? 'definite' : score >= 45 ? 'probable' : 'possible';

/** Check a (prospective or existing) student against the institute's records. */
export function findDuplicateStudents(
  db: Db,
  opts: { instituteId: string; student: StudentLike; excludeId?: string; minScore?: number; limit?: number },
): DuplicateCandidate[] {
  const instituteId = requireInstitute(opts.instituteId);
  const s = scope(db, 'students', instituteId);
  const rows = all(db, `SELECT * FROM students WHERE 1=1${s.sql}`, s.params);
  const exclude = opts.excludeId ?? opts.student.id;
  const min = opts.minScore ?? 30;
  return rows
    .filter((r) => !exclude || String(r.id) !== String(exclude))
    .map((r) => ({ student: r, ...duplicateScore(opts.student, r) }))
    .filter((c) => c.score >= min)
    .sort((x, y) => y.score - x.score)
    .slice(0, opts.limit ?? 20)
    .map((c) => ({ ...c, level: dupLevel(c.score) }));
}

/** All duplicate pairs/groups already in the database (for a cleanup screen). */
export function findDuplicateGroups(
  db: Db, opts: { instituteId: string; minScore?: number },
): { pairs: { a: Row; b: Row; score: number; level: DuplicateCandidate['level']; reasons: string[] }[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const s = scope(db, 'students', instituteId);
  const rows = all(db, `SELECT * FROM students WHERE 1=1${s.sql}`, s.params);
  const min = opts.minScore ?? 45;
  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const { score, reasons } = duplicateScore(rows[i], rows[j]);
      if (score >= min) pairs.push({ a: rows[i], b: rows[j], score, level: dupLevel(score), reasons });
    }
  }
  return { pairs: pairs.sort((x, y) => y.score - x.score) };
}

// ---------------------------------------------------------------------------
// Student lifecycle (history-preserving)
// ---------------------------------------------------------------------------
export const STUDENT_STATUSES = ['Active', 'Pending', 'Inactive', 'Graduated', 'Dropped', 'Transferred', 'Alumni', 'Archived'] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];
export const LIFECYCLE_TRANSITIONS: Record<StudentStatus, StudentStatus[]> = {
  Pending: ['Active', 'Inactive', 'Dropped', 'Archived'],
  Active: ['Inactive', 'Graduated', 'Dropped', 'Transferred', 'Alumni', 'Archived', 'Pending'],
  Inactive: ['Active', 'Dropped', 'Graduated', 'Alumni', 'Archived'],
  Graduated: ['Alumni', 'Archived', 'Active'],
  Dropped: ['Active', 'Archived'],          // re-admission
  Transferred: ['Active', 'Archived'],      // transferred back in
  Alumni: ['Active', 'Archived'],
  Archived: ['Active', 'Inactive'],         // restore
};
export const canTransition = (from: string, to: string): boolean =>
  from === to || (LIFECYCLE_TRANSITIONS[from as StudentStatus] ?? []).includes(to as StudentStatus);

/** Enrollment status that mirrors a terminal student transition. */
const ENROLLMENT_CASCADE: Partial<Record<StudentStatus, string>> = {
  Graduated: 'Completed', Dropped: 'Withdrawn', Transferred: 'Transferred',
};

/**
 * Move a student through the lifecycle. Nothing is deleted: the status flips,
 * a timestamped line is appended to notes (and to an audit table if one
 * exists), and active enrollments are closed with a mirroring status on
 * terminal transitions. Re-activation never resurrects old enrollments.
 */
export function transitionStudent(db: Db, opts: {
  instituteId: string; studentId: string; to: StudentStatus;
  reason?: string; actor?: string; at?: string; force?: boolean;
}): { student: Row; from: string; to: StudentStatus; enrollmentsClosed: number } {
  const instituteId = requireInstitute(opts.instituteId);
  if (!STUDENT_STATUSES.includes(opts.to)) fail('INVALID_STATUS', `Unknown student status "${opts.to}"`);
  return tx(db, () => {
    const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
    const from = String(student.status ?? 'Pending');
    if (from !== opts.to && !opts.force && !canTransition(from, opts.to)) {
      fail('INVALID_TRANSITION', `Student cannot move ${from} → ${opts.to} (allowed: ${(LIFECYCLE_TRANSITIONS[from as StudentStatus] ?? []).join(', ') || 'none'})`);
    }
    const at = opts.at ?? nowIso();
    const line = `[${at.slice(0, 10)}] Status ${from} → ${opts.to}`
      + (opts.reason ? ` — ${opts.reason}` : '') + (opts.actor ? ` (by ${opts.actor})` : '');
    updateRow(db, 'students', opts.studentId, { status: opts.to, notes: appendNote(student.notes, line) });
    let enrollmentsClosed = 0;
    const cascade = ENROLLMENT_CASCADE[opts.to];
    if (cascade && tableExists(db, 'enrollments')) {
      const s = scope(db, 'enrollments', instituteId);
      const active = all(db, `SELECT id FROM enrollments WHERE student_id=? AND status='Active'${s.sql}`,
        [opts.studentId, ...s.params]);
      for (const e of active) enrollmentsClosed += updateRow(db, 'enrollments', String(e.id), { status: cascade });
    }
    const auditTable = tableExists(db, 'audit_log') ? 'audit_log'
      : tableExists(db, 'audit') ? 'audit' : null;
    if (auditTable) {
      insertRow(db, auditTable, instituteId, {
        action: 'student.lifecycle', entity: 'students', entity_id: opts.studentId,
        details: line, actor: opts.actor ?? null, user_id: opts.actor ?? null, created_at: at,
      });
    }
    return { student: fetchScoped(db, 'students', instituteId, opts.studentId, 'Student'), from, to: opts.to, enrollmentsClosed };
  });
}

// ---------------------------------------------------------------------------
// Attendance: bulk marking + analytics
// ---------------------------------------------------------------------------
export const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Leave', 'Excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceEntry { personId: string; status: AttendanceStatus; remarks?: string }

/**
 * Bulk-mark one day for a batch (or institute-wide when batchId is null).
 * Upserts on (person_type, person_id, batch_id, date): re-marking the same
 * day corrects the record instead of duplicating it. A person listed twice
 * in one payload keeps the last entry. Whole batch is one transaction.
 */
export function bulkMarkAttendance(db: Db, opts: {
  instituteId: string; date: string; batchId?: string | null;
  personType?: 'Student' | 'Teacher' | 'Staff'; entries: AttendanceEntry[];
}): { date: string; batchId: string | null; marked: number; inserted: number; updated: number } {
  const instituteId = requireInstitute(opts.instituteId);
  const date = assertDate(opts.date, 'attendance date');
  const personType = opts.personType ?? 'Student';
  const batchId = opts.batchId ?? null;
  if (batchId) fetchScoped(db, 'batches', instituteId, batchId, 'Batch');
  const byPerson = new Map<string, AttendanceEntry>();
  for (const e of opts.entries ?? []) {
    if (!e?.personId) fail('INVALID_ENTRY', 'Attendance entry is missing personId');
    if (!ATTENDANCE_STATUSES.includes(e.status)) fail('INVALID_STATUS', `Unknown attendance status "${e.status}"`);
    byPerson.set(String(e.personId), e);
  }
  return tx(db, () => {
    const s = scope(db, 'attendance', instituteId);
    let inserted = 0, updated = 0;
    for (const e of byPerson.values()) {
      const existing = get(db,
        `SELECT id FROM attendance WHERE person_type=? AND person_id=? AND batch_id IS ? AND date=?${s.sql}`,
        [personType, String(e.personId), batchId, date, ...s.params]);
      if (existing) {
        updateRow(db, 'attendance', String(existing.id), { status: e.status, remarks: e.remarks ?? null });
        updated++;
      } else {
        insertRow(db, 'attendance', instituteId, {
          person_type: personType, person_id: String(e.personId), batch_id: batchId,
          date, status: e.status, remarks: e.remarks ?? null,
        });
        inserted++;
      }
    }
    return { date, batchId, marked: byPerson.size, inserted, updated };
  });
}

/** Mark every actively-enrolled student of a batch Present, then apply exceptions. */
export function markBatchPresent(db: Db, opts: {
  instituteId: string; batchId: string; date: string;
  exceptions?: AttendanceEntry[];
}): ReturnType<typeof bulkMarkAttendance> {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const s = scope(db, 'enrollments', instituteId);
  const enrolled = all(db, `SELECT DISTINCT student_id FROM enrollments WHERE batch_id=? AND status='Active'${s.sql}`,
    [opts.batchId, ...s.params]);
  const entries: AttendanceEntry[] = enrolled.map((r) => ({ personId: String(r.student_id), status: 'Present' }));
  entries.push(...(opts.exceptions ?? [])); // last wins in bulkMarkAttendance
  return bulkMarkAttendance(db, { instituteId, batchId: opts.batchId, date: opts.date, entries });
}

/** One day's grid for a batch: enrolled students with their mark (or null). */
export function attendanceForDate(db: Db, opts: {
  instituteId: string; date: string; batchId?: string | null; personType?: string;
}): { date: string; rows: Row[]; counts: Record<string, number> } {
  const instituteId = requireInstitute(opts.instituteId);
  const date = assertDate(opts.date, 'attendance date');
  const s = scope(db, 'attendance', instituteId);
  const rows = all(db,
    `SELECT * FROM attendance WHERE date=? AND person_type=? AND batch_id IS ?${s.sql} ORDER BY person_id`,
    [date, opts.personType ?? 'Student', opts.batchId ?? null, ...s.params]);
  const counts: Record<string, number> = {};
  for (const r of rows) counts[String(r.status)] = (counts[String(r.status)] ?? 0) + 1;
  return { date, rows, counts };
}

export interface AttendancePersonStats {
  personId: string; name: string | null; total: number; countable: number;
  present: number; absent: number; late: number; leave: number; excused: number;
  attended: number; pct: number | null; rawPct: number | null;
  classification: 'chronic' | 'low' | 'good' | 'insufficient-data';
  longestAbsentStreak: number; currentAbsentStreak: number;
}
/**
 * Attendance analytics over a range. pct = (Present+Late) / countable, where
 * countable excludes Excused and approved Leave (they are not absences);
 * rawPct keeps them in the denominator. Defaults: chronic < 60%, low < 75%.
 */
export function attendanceAnalytics(db: Db, opts: {
  instituteId: string; from: string; to: string; batchId?: string | null;
  personType?: string; lowThreshold?: number; chronicThreshold?: number; minSessions?: number;
}): {
  from: string; to: string; people: AttendancePersonStats[];
  summary: { people: number; records: number; overallPct: number | null; low: number; chronic: number };
  daily: { date: string; total: number; present: number; absent: number; pct: number | null }[];
} {
  const instituteId = requireInstitute(opts.instituteId);
  const from = assertDate(opts.from, 'from'), to = assertDate(opts.to, 'to');
  if (from > to) fail('INVALID_RANGE', `from (${from}) is after to (${to})`);
  const personType = opts.personType ?? 'Student';
  const low = opts.lowThreshold ?? 75, chronic = opts.chronicThreshold ?? 60;
  const minSessions = opts.minSessions ?? 1;
  const s = scope(db, 'attendance', instituteId);
  const batchClause = opts.batchId ? ' AND batch_id=?' : '';
  const rows = all(db,
    `SELECT * FROM attendance WHERE person_type=? AND date>=? AND date<=?${batchClause}${s.sql} ORDER BY person_id, date`,
    [personType, from, to, ...(opts.batchId ? [opts.batchId] : []), ...s.params]);

  const names = new Map<string, string>();
  const nameTable = personType === 'Teacher' ? 'teachers' : personType === 'Staff' ? 'staff' : 'students';
  if (tableExists(db, nameTable)) {
    const ns = scope(db, nameTable, instituteId);
    for (const r of all(db, `SELECT id, name FROM ${nameTable} WHERE 1=1${ns.sql}`, ns.params)) {
      names.set(String(r.id), String(r.name ?? ''));
    }
  }

  const byPerson = new Map<string, Row[]>();
  const byDate = new Map<string, Row[]>();
  for (const r of rows) {
    const pid = String(r.person_id);
    if (!byPerson.has(pid)) byPerson.set(pid, []);
    byPerson.get(pid)!.push(r);
    const d = String(r.date);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(r);
  }

  const people: AttendancePersonStats[] = [...byPerson.entries()].map(([personId, recs]) => {
    const c = { Present: 0, Absent: 0, Late: 0, Leave: 0, Excused: 0 } as Record<string, number>;
    let streak = 0, longest = 0;
    for (const r of recs) {
      c[String(r.status)] = (c[String(r.status)] ?? 0) + 1;
      streak = r.status === 'Absent' ? streak + 1 : 0;
      longest = Math.max(longest, streak);
    }
    const total = recs.length;
    const countable = total - c.Excused - c.Leave;
    const attended = c.Present + c.Late;
    const pct = pctOf(attended, countable);
    const classification: AttendancePersonStats['classification'] =
      countable < minSessions || pct === null ? 'insufficient-data'
        : pct < chronic ? 'chronic' : pct < low ? 'low' : 'good';
    return {
      personId, name: names.get(personId) ?? null, total, countable,
      present: c.Present, absent: c.Absent, late: c.Late, leave: c.Leave, excused: c.Excused,
      attended, pct, rawPct: pctOf(attended, total), classification,
      longestAbsentStreak: longest, currentAbsentStreak: streak,
    };
  }).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.absent - a.absent);

  const daily = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, recs]) => {
    const present = recs.filter((r) => r.status === 'Present' || r.status === 'Late').length;
    const absent = recs.filter((r) => r.status === 'Absent').length;
    const countable = recs.filter((r) => r.status !== 'Excused' && r.status !== 'Leave').length;
    return { date, total: recs.length, present, absent, pct: pctOf(present, countable) };
  });

  const totAttended = people.reduce((n, p) => n + p.attended, 0);
  const totCountable = people.reduce((n, p) => n + p.countable, 0);
  return {
    from, to, people, daily,
    summary: {
      people: people.length, records: rows.length,
      overallPct: pctOf(totAttended, totCountable),
      low: people.filter((p) => p.classification === 'low').length,
      chronic: people.filter((p) => p.classification === 'chronic').length,
    },
  };
}

// ---------------------------------------------------------------------------
// Routine conflict detection (teacher / room / batch overlap)
// ---------------------------------------------------------------------------
export interface RoutineLike {
  id?: string; batch_id?: string | null; teacher_id?: string | null; room_id?: string | null;
  subject_id?: string | null; day?: string; start_time?: string; end_time?: string;
  status?: string | null; date_override?: string | null;
}
export interface RoutineConflict {
  type: 'teacher' | 'room' | 'batch'; aId: string | null; bId: string | null;
  day: string | null; dateOverride: string | null;
  overlapStart: string; overlapEnd: string; message: string;
}
export function validateRoutineEntry(e: RoutineLike): { start: number; end: number } {
  const start = timeToMinutes(e.start_time), end = timeToMinutes(e.end_time);
  if (start === null || end === null) fail('INVALID_TIME', `Routine times must be HH:MM, got "${e.start_time}"–"${e.end_time}"`);
  if (end! <= start!) fail('INVALID_TIME', `Routine end (${e.end_time}) must be after start (${e.start_time})`);
  if (e.date_override) assertDate(e.date_override, 'date_override');
  else if (!e.day) fail('INVALID_DAY', 'Routine needs a day or a date_override');
  return { start: start!, end: end! };
}
/** Do two routine entries fall on the same actual day? Weekly vs one-off aware. */
export function routineSameDay(a: RoutineLike, b: RoutineLike): boolean {
  const ao = a.date_override ? String(a.date_override).slice(0, 10) : null;
  const bo = b.date_override ? String(b.date_override).slice(0, 10) : null;
  if (ao && bo) return ao === bo;
  if (ao) return weekdayOf(ao) === b.day;
  if (bo) return weekdayOf(bo) === a.day;
  return !!a.day && a.day === b.day;
}
function conflictPair(a: RoutineLike, b: RoutineLike): RoutineConflict[] {
  if (a.status === 'Cancelled' || b.status === 'Cancelled') return [];
  if (!routineSameDay(a, b)) return [];
  const as = timeToMinutes(a.start_time), ae = timeToMinutes(a.end_time);
  const bs = timeToMinutes(b.start_time), be = timeToMinutes(b.end_time);
  if (as === null || ae === null || bs === null || be === null) return [];
  if (!timesOverlap(as, ae, bs, be)) return [];
  const overlapStart = minutesToTime(Math.max(as, bs));
  const overlapEnd = minutesToTime(Math.min(ae, be));
  const day = a.day ?? b.day ?? null;
  const dateOverride = (a.date_override ?? b.date_override ?? null) as string | null;
  const out: RoutineConflict[] = [];
  const checks: [RoutineConflict['type'], unknown, unknown][] = [
    ['teacher', a.teacher_id, b.teacher_id],
    ['room', a.room_id, b.room_id],
    ['batch', a.batch_id, b.batch_id],
  ];
  for (const [type, av, bv] of checks) {
    if (av && bv && String(av) === String(bv)) {
      out.push({
        type, aId: a.id ?? null, bId: b.id ?? null, day, dateOverride, overlapStart, overlapEnd,
        message: `${type} double-booked ${day ?? dateOverride ?? ''} ${overlapStart}–${overlapEnd}`,
      });
    }
  }
  return out;
}
/** Pure conflict scan. With a candidate: candidate vs entries. Without: all pairs. */
export function detectRoutineConflicts(entries: RoutineLike[], candidate?: RoutineLike): RoutineConflict[] {
  if (candidate) {
    validateRoutineEntry(candidate);
    return entries
      .filter((e) => !candidate.id || String(e.id) !== String(candidate.id))
      .flatMap((e) => conflictPair(candidate, e));
  }
  const out: RoutineConflict[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) out.push(...conflictPair(entries[i], entries[j]));
  }
  return out;
}
/** DB check before saving a routine entry (excludeId = the entry being edited). */
export function checkRoutineConflicts(db: Db, opts: {
  instituteId: string; candidate: RoutineLike; excludeId?: string;
}): { ok: boolean; conflicts: RoutineConflict[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const s = scope(db, 'routines', instituteId);
  const rows = all(db, `SELECT * FROM routines WHERE 1=1${s.sql}`, s.params)
    .filter((r) => !opts.excludeId || String(r.id) !== String(opts.excludeId));
  const conflicts = detectRoutineConflicts(rows, opts.candidate);
  return { ok: conflicts.length === 0, conflicts };
}
/** Every conflict currently in the institute's routine (audit screen). */
export function allRoutineConflicts(db: Db, opts: { instituteId: string }): { conflicts: RoutineConflict[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const s = scope(db, 'routines', instituteId);
  const rows = all(db, `SELECT * FROM routines WHERE 1=1${s.sql}`, s.params);
  return { conflicts: detectRoutineConflicts(rows) };
}

// ---------------------------------------------------------------------------
// Marks: totals, negative marking, grace
// ---------------------------------------------------------------------------
export interface MarkInput {
  written?: number | null; mcq?: number | null; practical?: number | null; viva?: number | null;
  correct?: number | null; wrong?: number | null; unanswered?: number | null;
  grace?: number | null; absent?: boolean | number | null;
}
export interface MarkOptions {
  fullMarks?: number | null; passMarks?: number | null;
  negativePerWrong?: number | null;   // deducted per wrong MCQ answer
  marksPerCorrect?: number;           // used when mcq gross is not supplied (default 1)
  graceCap?: number | null;           // max grace that may be applied
  graceOnlyToPass?: boolean;          // grace may only lift a fail to exactly pass
  allowNegativeTotal?: boolean;       // default: total floors at 0
}
export interface MarkResult {
  total: number; rawTotal: number; mcqGross: number; negativeDeducted: number;
  graceRequested: number; graceApplied: number; pct: number | null;
  passed: boolean | null; absent: boolean; overFull: boolean;
}
const nonNeg = (v: unknown, label: string): number => {
  const n = v == null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0) fail('INVALID_MARKS', `${label} must be a non-negative number, got "${v}"`);
  return n;
};
/**
 * Total = written + mcq(gross) + practical + viva − wrong×negative + grace.
 * If `mcq` is omitted, gross MCQ = correct × marksPerCorrect. Grace is capped
 * by graceCap and by fullMarks (a total can never exceed full marks).
 */
export function computeMarkTotal(input: MarkInput, opts: MarkOptions = {}): MarkResult {
  const absent = input.absent === true || input.absent === 1;
  const written = nonNeg(input.written, 'written');
  const practical = nonNeg(input.practical, 'practical');
  const viva = nonNeg(input.viva, 'viva');
  const correct = nonNeg(input.correct, 'correct');
  const wrong = nonNeg(input.wrong, 'wrong');
  nonNeg(input.unanswered, 'unanswered');
  // mcq column defaults to 0 when unset, so 0 with a correct-count means derive.
  const mcqGross = input.mcq == null || (Number(input.mcq) === 0 && correct > 0)
    ? correct * (opts.marksPerCorrect ?? 1)
    : nonNeg(input.mcq, 'mcq');
  const negativeDeducted = wrong * nonNeg(opts.negativePerWrong, 'negativePerWrong');
  const graceRequested = nonNeg(input.grace, 'grace');
  // full/pass columns default to 0 when unset; 0 therefore means "not set".
  const full = opts.fullMarks ? nonNeg(opts.fullMarks, 'fullMarks') : null;
  const pass = opts.passMarks ? nonNeg(opts.passMarks, 'passMarks') : null;

  if (absent) {
    return {
      total: 0, rawTotal: 0, mcqGross: 0, negativeDeducted: 0,
      graceRequested, graceApplied: 0, pct: full ? 0 : null,
      passed: false, absent: true, overFull: false,
    };
  }
  const rawTotal = round2(written + mcqGross + practical + viva - negativeDeducted);
  let graceApplied = graceRequested;
  if (opts.graceCap != null) graceApplied = Math.min(graceApplied, nonNeg(opts.graceCap, 'graceCap'));
  if (full !== null) graceApplied = Math.min(graceApplied, Math.max(0, full - rawTotal));
  if (opts.graceOnlyToPass && pass !== null) {
    graceApplied = rawTotal >= pass ? 0 : Math.min(graceApplied, pass - rawTotal);
  }
  graceApplied = round2(Math.max(0, graceApplied));
  let total = round2(rawTotal + graceApplied);
  if (!opts.allowNegativeTotal) total = Math.max(0, total);
  if (full !== null) total = Math.min(total, full);
  return {
    total, rawTotal, mcqGross: round2(mcqGross), negativeDeducted: round2(negativeDeducted),
    graceRequested, graceApplied,
    pct: full ? round2((total / full) * 100) : null,
    passed: pass !== null ? total >= pass : full ? total / full >= 0.33 : null,
    absent: false, overFull: full !== null && rawTotal > full,
  };
}

// ---------------------------------------------------------------------------
// Grading: configurable scale, GPA, letter grade, merit ranking
// ---------------------------------------------------------------------------
export interface GradeRule { min: number; grade: string; gpa: number }
/** Bangladesh board scale (SSC/HSC): A+ 80+ … D 33+, F below. */
export const DEFAULT_BD_SCALE: GradeRule[] = [
  { min: 80, grade: 'A+', gpa: 5.0 }, { min: 70, grade: 'A', gpa: 4.0 },
  { min: 60, grade: 'A-', gpa: 3.5 }, { min: 50, grade: 'B', gpa: 3.0 },
  { min: 40, grade: 'C', gpa: 2.0 }, { min: 33, grade: 'D', gpa: 1.0 },
  { min: 0, grade: 'F', gpa: 0.0 },
];
export function validateGradeScale(rules: GradeRule[]): GradeRule[] {
  if (!Array.isArray(rules) || !rules.length) fail('INVALID_SCALE', 'Grade scale needs at least one rule');
  const clean = rules.map((r) => {
    const min = Number(r.min), gpa = Number(r.gpa);
    if (!Number.isFinite(min) || min < 0 || min > 100) fail('INVALID_SCALE', `Rule min must be 0–100, got "${r.min}"`);
    if (!String(r.grade ?? '').trim()) fail('INVALID_SCALE', 'Every rule needs a grade label');
    if (!Number.isFinite(gpa) || gpa < 0) fail('INVALID_SCALE', `Rule gpa must be ≥ 0, got "${r.gpa}"`);
    return { min, grade: String(r.grade).trim(), gpa };
  }).sort((a, b) => b.min - a.min);
  for (let i = 1; i < clean.length; i++) {
    if (clean[i].min === clean[i - 1].min) fail('INVALID_SCALE', `Duplicate scale threshold ${clean[i].min}`);
  }
  return clean;
}
/** Parse a grade_scales.rules JSON value (or pass rules through); BD default if empty. */
export function parseGradeScale(raw: unknown): GradeRule[] {
  if (Array.isArray(raw)) return validateGradeScale(raw as GradeRule[]);
  const arr = parseJsonArray(raw);
  return arr.length ? validateGradeScale(arr as GradeRule[]) : [...DEFAULT_BD_SCALE];
}
export function gradeFor(pct: number, scale: GradeRule[] = DEFAULT_BD_SCALE): GradeRule {
  const rules = validateGradeScale(scale);
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return rules.find((r) => p >= r.min) ?? rules[rules.length - 1];
}
export const letterGrade = (pct: number, scale?: GradeRule[]): string => gradeFor(pct, scale).grade;

/**
 * Credit-weighted GPA. By BD board convention a fail in any subject makes the
 * overall GPA 0 — pass failZero:false for coaching-internal averages.
 */
export function computeGpa(
  subjects: { pct?: number; gpa?: number; grade?: string; credit?: number }[],
  opts: { scale?: GradeRule[]; failZero?: boolean } = {},
): { gpa: number; maxGpa: number; failed: number; subjects: { grade: string; gpa: number; credit: number }[] } {
  const scale = validateGradeScale(opts.scale ?? DEFAULT_BD_SCALE);
  const maxGpa = Math.max(...scale.map((r) => r.gpa));
  if (!subjects.length) return { gpa: 0, maxGpa, failed: 0, subjects: [] };
  const rows = subjects.map((s) => {
    let rule: GradeRule;
    if (s.pct != null) rule = gradeFor(s.pct, scale);
    else if (s.grade) rule = scale.find((r) => r.grade === s.grade) ?? fail('INVALID_GRADE', `Grade "${s.grade}" not in scale`);
    else if (s.gpa != null) rule = { min: 0, grade: gradeFor((s.gpa / maxGpa) * 100, scale).grade, gpa: Number(s.gpa) };
    else fail('INVALID_SUBJECT', 'Each subject needs pct, grade or gpa');
    const credit = s.credit == null ? 1 : Number(s.credit);
    if (!Number.isFinite(credit) || credit <= 0) fail('INVALID_CREDIT', `credit must be > 0, got "${s.credit}"`);
    return { grade: rule!.grade, gpa: s.gpa != null && s.pct == null && !s.grade ? Number(s.gpa) : rule!.gpa, credit };
  });
  const failed = rows.filter((r) => r.gpa === 0).length;
  const credits = rows.reduce((n, r) => n + r.credit, 0);
  const weighted = rows.reduce((n, r) => n + r.gpa * r.credit, 0) / credits;
  const gpa = (opts.failZero ?? true) && failed > 0 ? 0 : round2(Math.min(weighted, maxGpa));
  return { gpa, maxGpa, failed, subjects: rows };
}

/**
 * Competition ranking ("1224"): equal keys share a rank, next rank skips.
 * Also returns dense rank ("1223") and percentile. Input order is preserved
 * in `ranked` sorted best-first; ties keep their original relative order.
 */
export function meritRanking<T extends Row>(
  rows: T[],
  opts: { score?: (r: T) => number; tieBreakers?: ((r: T) => number)[] } = {},
): (T & { rank: number; denseRank: number; percentile: number | null })[] {
  const score = opts.score ?? ((r: T) => Number(r.total ?? r.score ?? 0));
  const keys = (r: T) => [score(r), ...(opts.tieBreakers ?? []).map((f) => f(r))];
  const sorted = rows.map((r, i) => ({ r, i, k: keys(r) }))
    .sort((a, b) => {
      for (let j = 0; j < a.k.length; j++) if (b.k[j] !== a.k[j]) return b.k[j] - a.k[j];
      return a.i - b.i;
    });
  const out: (T & { rank: number; denseRank: number; percentile: number | null })[] = [];
  let rank = 0, dense = 0;
  sorted.forEach((entry, idx) => {
    const prev = sorted[idx - 1];
    const tied = prev && entry.k.every((v, j) => v === prev.k[j]);
    if (!tied) { rank = idx + 1; dense += 1; }
    const below = sorted.filter((e) => e.k[0] < entry.k[0]).length;
    out.push({
      ...entry.r, rank, denseRank: dense,
      percentile: rows.length > 1 ? round2((below / (rows.length - 1)) * 100) : 100,
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Admission score (configurable weights)
// ---------------------------------------------------------------------------
export interface AdmissionComponent { name: string; score: number; full: number; weight: number }
export function admissionScore(components: AdmissionComponent[]): {
  total: number; maxTotal: number; pct: number | null;
  breakdown: (AdmissionComponent & { weighted: number })[];
} {
  if (!components.length) fail('INVALID_COMPONENTS', 'Admission score needs at least one component');
  const breakdown = components.map((c) => {
    const score = nonNeg(c.score, `${c.name} score`);
    const full = Number(c.full), weight = Number(c.weight);
    if (!Number.isFinite(full) || full <= 0) fail('INVALID_COMPONENTS', `${c.name} full must be > 0`);
    if (!Number.isFinite(weight) || weight < 0) fail('INVALID_COMPONENTS', `${c.name} weight must be ≥ 0`);
    const capped = Math.min(score, full);
    return { ...c, score: capped, weighted: round2((capped / full) * weight) };
  });
  const total = round2(breakdown.reduce((n, c) => n + c.weighted, 0));
  const maxTotal = round2(breakdown.reduce((n, c) => n + c.weight, 0));
  return { total, maxTotal, pct: pctOf(total, maxTotal), breakdown };
}
/** Common BD university-admission preset; weights are configurable per institute. */
export function bdAdmissionScore(input: {
  sscGpa: number; hscGpa: number; testScore: number; testFull?: number;
  weights?: { ssc?: number; hsc?: number; test?: number };
}): ReturnType<typeof admissionScore> {
  const w = { ssc: 25, hsc: 25, test: 50, ...(input.weights ?? {}) };
  return admissionScore([
    { name: 'SSC GPA', score: input.sscGpa, full: 5, weight: w.ssc },
    { name: 'HSC GPA', score: input.hscGpa, full: 5, weight: w.hsc },
    { name: 'Admission Test', score: input.testScore, full: input.testFull ?? 100, weight: w.test },
  ]);
}
export function rankAdmissionCandidates<T extends Row & Parameters<typeof bdAdmissionScore>[0]>(
  candidates: T[],
): (T & { admissionTotal: number; rank: number; denseRank: number; percentile: number | null })[] {
  const scored = candidates.map((c) => ({ ...c, admissionTotal: bdAdmissionScore(c).total }));
  return meritRanking(scored, { score: (r) => r.admissionTotal });
}

// ---------------------------------------------------------------------------
// Exam marks in the DB: record + results/merit
// ---------------------------------------------------------------------------
/** Upsert marks for an exam; totals are computed (and grace capped) on write. */
export function recordMarks(db: Db, opts: {
  instituteId: string; examId: string;
  entries: (MarkInput & { studentId: string; approved?: boolean })[];
  graceCap?: number | null; graceOnlyToPass?: boolean; marksPerCorrect?: number;
}): { examId: string; recorded: number; results: (MarkResult & { studentId: string })[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  return tx(db, () => {
    const s = scope(db, 'marks', instituteId);
    const results = (opts.entries ?? []).map((e) => {
      if (!e.studentId) fail('INVALID_ENTRY', 'Marks entry is missing studentId');
      fetchScoped(db, 'students', instituteId, e.studentId, 'Student');
      const computed = computeMarkTotal(e, {
        fullMarks: exam.full_marks, passMarks: exam.pass_marks,
        negativePerWrong: exam.negative_mark, marksPerCorrect: opts.marksPerCorrect,
        graceCap: opts.graceCap, graceOnlyToPass: opts.graceOnlyToPass,
      });
      const row: Row = {
        exam_id: opts.examId, student_id: e.studentId,
        written: e.written ?? null, mcq: e.mcq ?? null, practical: e.practical ?? null,
        viva: e.viva ?? null, correct: e.correct ?? null, wrong: e.wrong ?? null,
        unanswered: e.unanswered ?? null, grace: computed.graceApplied,
        absent: computed.absent ? 1 : 0, approved: e.approved ? 1 : 0,
      };
      const existing = get(db, `SELECT id FROM marks WHERE exam_id=? AND student_id=?${s.sql}`,
        [opts.examId, e.studentId, ...s.params]);
      if (existing) updateRow(db, 'marks', String(existing.id), row);
      else insertRow(db, 'marks', instituteId, row);
      return { studentId: e.studentId, ...computed };
    });
    return { examId: opts.examId, recorded: results.length, results };
  });
}

function loadScale(db: Db, instituteId: string, opts: { scale?: GradeRule[]; scaleId?: string }): GradeRule[] {
  if (opts.scale) return validateGradeScale(opts.scale);
  if (opts.scaleId && tableExists(db, 'grade_scales')) {
    const row = fetchScoped(db, 'grade_scales', instituteId, opts.scaleId, 'Grade scale');
    return parseGradeScale(row.rules);
  }
  return [...DEFAULT_BD_SCALE];
}

/** Computed results for one exam: total, pct, grade, pass, merit rank. */
export function examResults(db: Db, opts: {
  instituteId: string; examId: string; scale?: GradeRule[]; scaleId?: string; marksPerCorrect?: number;
}): {
  exam: Row; scale: GradeRule[];
  results: Row[]; // ranked best-first; absent students last with rank null
  summary: { students: number; present: number; absent: number; passed: number; failed: number; averagePct: number | null; highest: number | null };
} {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  const scale = loadScale(db, instituteId, opts);
  const s = scope(db, 'marks', instituteId, 'm');
  const rows = all(db,
    `SELECT m.*, st.name AS student_name, st.roll AS student_roll
       FROM marks m LEFT JOIN students st ON st.id = m.student_id
      WHERE m.exam_id=?${s.sql}`, [opts.examId, ...s.params]);
  const computed: Row[] = rows.map((r) => {
    const c = computeMarkTotal(r, {
      fullMarks: exam.full_marks, passMarks: exam.pass_marks,
      negativePerWrong: exam.negative_mark, marksPerCorrect: opts.marksPerCorrect,
    });
    const rule = c.absent ? null : gradeFor(c.pct ?? 0, scale);
    return {
      ...r, total: c.total, pct: c.pct, passed: c.passed, isAbsent: c.absent,
      graceApplied: c.graceApplied, negativeDeducted: c.negativeDeducted,
      grade: c.absent ? 'Absent' : rule!.grade, gpa: c.absent ? 0 : rule!.gpa,
    };
  });
  const present = computed.filter((r) => !r.isAbsent);
  const absentRows = computed.filter((r) => r.isAbsent).map((r) => ({ ...r, rank: null, denseRank: null, percentile: null }));
  const ranked = meritRanking(present, {
    score: (r) => r.total,
    tieBreakers: [(r) => Number(r.written ?? 0), (r) => -Number(r.wrong ?? 0)],
  });
  const pcts = present.map((r) => r.pct).filter((p): p is number => p !== null);
  return {
    exam, scale, results: [...ranked, ...absentRows],
    summary: {
      students: computed.length, present: present.length, absent: absentRows.length,
      passed: present.filter((r) => r.passed).length,
      failed: present.filter((r) => r.passed === false).length,
      averagePct: pcts.length ? round2(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
      highest: present.length ? Math.max(...present.map((r) => r.total)) : null,
    },
  };
}
/** Merit list = ranked present students only (absent excluded). */
export function examMeritList(db: Db, opts: Parameters<typeof examResults>[1]): Row[] {
  return examResults(db, opts).results.filter((r) => r.rank !== null);
}

// ---------------------------------------------------------------------------
// Question bank helpers + paper builder
// ---------------------------------------------------------------------------
/** Options are stored one-per-line (or as a JSON array); "A. Dhaka" prefixes are stripped. */
export function parseOptions(raw: unknown): string[] {
  const arr = parseJsonArray(raw);
  const lines = arr.length ? arr.map(String)
    : String(raw ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.map((l) => l.replace(/^[A-Za-z][.)]\s*/, '').replace(/^[কখগঘঙ][.)]\s*/, '').trim());
}
/**
 * Resolve a stored answer to an option index. Accepts the exact option text,
 * a letter (A–D), "B. Dhaka", or a 1-based number. Returns null if unresolvable.
 */
export function resolveAnswerIndex(answer: unknown, options: string[]): number | null {
  const a = toLatinDigits(answer).trim();
  if (!a || !options.length) return null;
  const exact = options.findIndex((o) => o.trim().toLowerCase() === a.toLowerCase());
  if (exact >= 0) return exact;
  const letter = /^([A-Za-z])(?:[.)]\s*(.*))?$/.exec(a);
  if (letter) {
    const idx = letter[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      if (!letter[2]) return idx;
      const rest = letter[2].trim().toLowerCase();
      const byText = options.findIndex((o) => o.trim().toLowerCase() === rest);
      return byText >= 0 ? byText : idx;
    }
  }
  if (/^\d+$/.test(a)) {
    const n = Number(a);
    if (n >= 1 && n <= options.length) return n - 1;
  }
  return null;
}
export const answerLetter = (index: number | null): string | null =>
  index === null || index < 0 ? null : String.fromCharCode(65 + index);

export interface PaperQuestion {
  position: number; questionId: string; question: string; qtype: string | null;
  options: string[]; marks: number; negative: number;
  subjectId: string | null; chapterId: string | null; difficulty: string | null;
}
export interface AnswerKeyEntry {
  position: number; questionId: string; answer: string | null;
  answerIndex: number | null; answerText: string | null; explanation: string | null;
}
export interface BlueprintSpec {
  count: number; subjectId?: string; chapterId?: string; chapterIds?: string[];
  difficulty?: string; qtype?: string;
}

/**
 * Build a question paper manually (explicit ids, order preserved) or randomly
 * from the bank by subject/chapter/difficulty/type blueprint. Selection and
 * shuffling are seeded: the same seed over an unchanged bank reproduces the
 * identical paper and answer key, which is how a printed paper stays
 * re-printable. Questions never carry their answer; the key is separate.
 */
export function buildQuestionPaper(db: Db, opts: {
  instituteId: string; title: string; examId?: string | null;
  mode?: 'manual' | 'random'; questionIds?: string[];
  blueprint?: BlueprintSpec[]; criteria?: Omit<BlueprintSpec, 'count'>; count?: number;
  seed?: string | number; shuffleQuestions?: boolean; shuffleOptions?: boolean;
  durationMin?: number | null; instructions?: string | null;
  allowShortfall?: boolean; save?: boolean;
}): {
  paperId: string | null; title: string; seed: string; totalMarks: number;
  durationMin: number | null; questions: PaperQuestion[]; answerKey: AnswerKeyEntry[];
  shortfalls: { spec: BlueprintSpec; requested: number; available: number }[];
} {
  const instituteId = requireInstitute(opts.instituteId);
  if (!String(opts.title ?? '').trim()) fail('INVALID_TITLE', 'Paper title is required');
  const seed = String(opts.seed ?? `${opts.title}:${nowIso()}`);
  const mode = opts.mode ?? (opts.questionIds?.length ? 'manual' : 'random');
  const s = scope(db, 'questions', instituteId);
  const shortfalls: { spec: BlueprintSpec; requested: number; available: number }[] = [];
  let selected: Row[] = [];

  if (mode === 'manual') {
    const ids = opts.questionIds ?? [];
    if (!ids.length) fail('NO_QUESTIONS', 'Manual paper needs questionIds');
    const byId = new Map(all(db, `SELECT * FROM questions WHERE 1=1${s.sql}`, s.params)
      .map((r) => [String(r.id), r]));
    const missing = ids.filter((id) => !byId.has(String(id)));
    if (missing.length) fail('NOT_FOUND', `Questions not found in this institute: ${missing.join(', ')}`);
    selected = ids.map((id) => byId.get(String(id))!);
  } else {
    const blueprint: BlueprintSpec[] = opts.blueprint?.length
      ? opts.blueprint
      : [{ ...(opts.criteria ?? {}), count: opts.count ?? 0 }];
    if (blueprint.some((b) => !Number.isInteger(b.count) || b.count <= 0)) {
      fail('INVALID_BLUEPRINT', 'Every blueprint spec needs a positive integer count');
    }
    const pool = all(db, `SELECT * FROM questions WHERE 1=1${s.sql}`, s.params)
      .filter((r) => !r.status || r.status === 'Active');
    const used = new Set<string>();
    blueprint.forEach((spec, i) => {
      const chapters = spec.chapterIds?.length ? spec.chapterIds : spec.chapterId ? [spec.chapterId] : null;
      const matches = pool.filter((r) => !used.has(String(r.id))
        && (!spec.subjectId || String(r.subject_id) === String(spec.subjectId))
        && (!chapters || chapters.includes(String(r.chapter_id)))
        && (!spec.difficulty || r.difficulty === spec.difficulty)
        && (!spec.qtype || r.qtype === spec.qtype));
      const shuffled = shuffleSeeded(matches, `${seed}:spec:${i}`);
      if (shuffled.length < spec.count) {
        shortfalls.push({ spec, requested: spec.count, available: shuffled.length });
      }
      for (const q of shuffled.slice(0, spec.count)) { used.add(String(q.id)); selected.push(q); }
    });
    if (shortfalls.length && !opts.allowShortfall) {
      fail('INSUFFICIENT_QUESTIONS',
        'Question bank cannot fill the blueprint: ' + shortfalls.map((x) =>
          `wanted ${x.requested}, have ${x.available} (${JSON.stringify(x.spec)})`).join('; '));
    }
    if (!selected.length) fail('NO_QUESTIONS', 'No questions matched the blueprint');
  }

  if (opts.shuffleQuestions) selected = shuffleSeeded(selected, `${seed}:questions`);

  const questions: PaperQuestion[] = [];
  const answerKey: AnswerKeyEntry[] = [];
  selected.forEach((q, i) => {
    const originalOptions = parseOptions(q.options);
    const correctIdx = resolveAnswerIndex(q.answer, originalOptions);
    let options = originalOptions;
    let shuffledIdx = correctIdx;
    if (opts.shuffleOptions && originalOptions.length > 1) {
      // Per-question seed: option order is stable even if question order changes.
      const order = shuffleSeeded(originalOptions.map((_, idx) => idx), `${seed}:options:${q.id}`);
      options = order.map((idx) => originalOptions[idx]);
      shuffledIdx = correctIdx === null ? null : order.indexOf(correctIdx);
    }
    questions.push({
      position: i + 1, questionId: String(q.id), question: String(q.question ?? ''),
      qtype: q.qtype ?? null, options,
      marks: Number(q.marks) > 0 ? Number(q.marks) : 1,
      negative: q.negative == null ? 0 : Number(q.negative),
      subjectId: q.subject_id ?? null, chapterId: q.chapter_id ?? null,
      difficulty: q.difficulty ?? null,
    });
    answerKey.push({
      position: i + 1, questionId: String(q.id),
      answer: answerLetter(shuffledIdx) ?? (q.answer != null ? String(q.answer) : null),
      answerIndex: shuffledIdx,
      answerText: shuffledIdx !== null ? options[shuffledIdx] : (q.answer != null ? String(q.answer) : null),
      explanation: q.explanation ?? null,
    });
  });

  const totalMarks = round2(questions.reduce((n, q) => n + q.marks, 0));
  let paperId: string | null = null;
  if (opts.save !== false && tableExists(db, 'papers')) {
    paperId = insertRow(db, 'papers', instituteId, {
      name: opts.title, exam_id: opts.examId ?? null,
      question_ids: JSON.stringify(questions.map((q) => q.questionId)),
      total_marks: totalMarks, duration_min: opts.durationMin ?? null,
      instructions: opts.instructions ?? null,
    });
  }
  return {
    paperId, title: opts.title, seed, totalMarks,
    durationMin: opts.durationMin ?? null, questions, answerKey, shortfalls,
  };
}

// ---------------------------------------------------------------------------
// MCQ engine: attempt lifecycle, scoring, ranking, analysis
// ---------------------------------------------------------------------------
/** Answers as {questionId: selectedIndex | letter | optionText | null} or a list. */
export type McqAnswers =
  | Record<string, number | string | null | undefined>
  | { questionId: string; selected?: number | string | null; answer?: number | string | null }[];

export function normalizeMcqAnswers(answers: McqAnswers | undefined | null): Record<string, number | string | null> {
  const out: Record<string, number | string | null> = {};
  if (!answers) return out;
  if (Array.isArray(answers)) {
    for (const a of answers) out[String(a.questionId)] = a.selected ?? a.answer ?? null;
  } else {
    for (const [k, v] of Object.entries(answers)) out[k] = v ?? null;
  }
  return out;
}

export interface McqDetail {
  questionId: string; subjectId: string | null; chapterId: string | null; difficulty: string | null;
  selectedIndex: number | null; correctIndex: number | null;
  outcome: 'correct' | 'wrong' | 'unanswered'; marksAwarded: number; marks: number;
}
export interface McqBucket { total: number; correct: number; wrong: number; unanswered: number; score: number; accuracyPct: number | null }
const bucket = (): McqBucket => ({ total: 0, correct: 0, wrong: 0, unanswered: 0, score: 0, accuracyPct: null });
function addToBucket(map: Record<string, McqBucket>, key: string | null, d: McqDetail): void {
  const k = key ?? '(none)';
  const b = map[k] ?? (map[k] = bucket());
  b.total++; b[d.outcome]++; b.score = round2(b.score + d.marksAwarded);
  b.accuracyPct = pctOf(b.correct, b.correct + b.wrong);
}

/**
 * Pure MCQ scoring. Selected answers are option indexes in the bank's original
 * option order (letters/text also accepted). Negative mark: per-question
 * `negative` wins, else the test-level negativeMark. Score may go negative
 * (admission-style) unless floorZero is set.
 */
export function scoreMcq(
  questions: Row[], answers: McqAnswers,
  opts: { negativeMark?: number | null; floorZero?: boolean } = {},
): {
  score: number; totalMarks: number; pct: number | null;
  correct: number; wrong: number; unanswered: number; details: McqDetail[];
  bySubject: Record<string, McqBucket>; byChapter: Record<string, McqBucket>; byDifficulty: Record<string, McqBucket>;
} {
  const given = normalizeMcqAnswers(answers);
  const bySubject: Record<string, McqBucket> = {};
  const byChapter: Record<string, McqBucket> = {};
  const byDifficulty: Record<string, McqBucket> = {};
  let correct = 0, wrong = 0, unanswered = 0, score = 0, totalMarks = 0;
  const details: McqDetail[] = questions.map((q) => {
    const options = parseOptions(q.options);
    const correctIndex = resolveAnswerIndex(q.answer, options);
    const raw = given[String(q.id)];
    const selectedIndex = raw === null || raw === undefined || raw === ''
      ? null
      : typeof raw === 'number' ? (Number.isInteger(raw) && raw >= 0 && raw < options.length ? raw : -1)
        : resolveAnswerIndex(raw, options);
    const marks = Number(q.marks) > 0 ? Number(q.marks) : 1; // 0 = unset default
    const negative = Number(q.negative) > 0 ? Number(q.negative) : Number(opts.negativeMark ?? 0); // 0 = inherit test-level
    totalMarks += marks;
    let outcome: McqDetail['outcome'], marksAwarded: number;
    if (selectedIndex === null) { outcome = 'unanswered'; marksAwarded = 0; unanswered++; }
    else if (correctIndex !== null && selectedIndex === correctIndex) { outcome = 'correct'; marksAwarded = marks; correct++; }
    else { outcome = 'wrong'; marksAwarded = -Math.abs(negative); wrong++; }
    score += marksAwarded;
    const d: McqDetail = {
      questionId: String(q.id), subjectId: q.subject_id ?? null, chapterId: q.chapter_id ?? null,
      difficulty: q.difficulty ?? null,
      selectedIndex: selectedIndex === -1 ? null : selectedIndex,
      correctIndex, outcome, marksAwarded: round2(marksAwarded), marks,
    };
    addToBucket(bySubject, d.subjectId, d);
    addToBucket(byChapter, d.chapterId, d);
    addToBucket(byDifficulty, d.difficulty, d);
    return d;
  });
  const finalScore = round2(opts.floorZero ? Math.max(0, score) : score);
  return {
    score: finalScore, totalMarks: round2(totalMarks),
    pct: totalMarks > 0 ? round2((finalScore / totalMarks) * 100) : null,
    correct, wrong, unanswered, details, bySubject, byChapter, byDifficulty,
  };
}

function loadQuestionsByIds(db: Db, instituteId: string, ids: string[]): Row[] {
  const s = scope(db, 'questions', instituteId);
  const byId = new Map(all(db, `SELECT * FROM questions WHERE 1=1${s.sql}`, s.params)
    .map((r) => [String(r.id), r]));
  const missing = ids.filter((id) => !byId.has(String(id)));
  if (missing.length) fail('NOT_FOUND', `Questions not found in this institute: ${missing.join(', ')}`);
  return ids.map((id) => byId.get(String(id))!);
}
const publicQuestion = (q: Row) => ({
  id: String(q.id), question: String(q.question ?? ''), qtype: q.qtype ?? null,
  options: parseOptions(q.options), marks: Number(q.marks) > 0 ? Number(q.marks) : 1,
  subjectId: q.subject_id ?? null, chapterId: q.chapter_id ?? null, difficulty: q.difficulty ?? null,
});

/**
 * Start (or resume) an MCQ attempt. One live attempt per student per test:
 * an In-Progress attempt is resumed with its original question order; a
 * Submitted attempt blocks a new start unless allowRetake. Randomised order
 * is seeded per test+student, so resuming shows the identical order.
 */
export function startMcqAttempt(db: Db, opts: {
  instituteId: string; testId: string; studentId: string;
  seed?: string | number; allowRetake?: boolean; allowDraft?: boolean; at?: string;
}): {
  attempt: Row; resumed: boolean; durationMin: number | null; deadline: string | null;
  questions: ReturnType<typeof publicQuestion>[];
} {
  const instituteId = requireInstitute(opts.instituteId);
  const test = fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  if (test.status && test.status !== 'Live' && !opts.allowDraft) {
    fail('TEST_NOT_LIVE', `MCQ test is "${test.status}", not Live`);
  }
  const questionIds = parseJsonArray(test.question_ids).map(String);
  if (!questionIds.length) fail('NO_QUESTIONS', 'MCQ test has no questions');
  const s = scope(db, 'mcq_attempts', instituteId);
  const existing = all(db,
    `SELECT * FROM mcq_attempts WHERE test_id=? AND student_id=?${s.sql} ORDER BY created_at`,
    [opts.testId, opts.studentId, ...s.params]);
  const inProgress = existing.find((a) => a.status === 'In Progress');
  const submitted = existing.filter((a) => a.status === 'Submitted');
  if (!inProgress && submitted.length && !opts.allowRetake) {
    fail('ALREADY_SUBMITTED', 'Student has already submitted this test');
  }
  const startedAt = opts.at ?? nowIso();
  let attempt: Row, order: string[], resumed = false;
  if (inProgress) {
    attempt = inProgress; resumed = true;
    order = parseJsonArray(parseJsonObject(inProgress.answers).order).map(String);
    if (!order.length) order = questionIds;
  } else {
    order = test.randomize
      ? shuffleSeeded(questionIds, opts.seed ?? `${opts.testId}:${opts.studentId}`)
      : questionIds;
    const id = insertRow(db, 'mcq_attempts', instituteId, {
      test_id: opts.testId, student_id: opts.studentId,
      answers: JSON.stringify({ order, responses: {}, startedAt }),
      score: null, correct: null, wrong: null, status: 'In Progress',
      created_at: startedAt,
    });
    attempt = fetchScoped(db, 'mcq_attempts', instituteId, id, 'MCQ attempt');
  }
  const questions = loadQuestionsByIds(db, instituteId, order).map(publicQuestion);
  const durationMin = Number(test.duration_min) > 0 ? Number(test.duration_min) : null;
  const startMs = Date.parse(String(parseJsonObject(attempt.answers).startedAt ?? attempt.created_at));
  return {
    attempt, resumed, durationMin, questions,
    deadline: durationMin && !Number.isNaN(startMs)
      ? new Date(startMs + durationMin * 60000).toISOString() : null,
  };
}

/**
 * Submit an attempt exactly once. The conditional UPDATE (status must still
 * be 'In Progress') makes duplicate/double-click submits fail instead of
 * overwriting the first score. Per-question detail is stored in the attempt's
 * answers JSON and, when the mcq_answers table exists, as rows there too.
 */
export function submitMcqAttempt(db: Db, opts: {
  instituteId: string; attemptId: string; answers: McqAnswers;
  at?: string; floorZero?: boolean; enforceDeadline?: boolean; graceSeconds?: number;
}): {
  attempt: Row; score: number; totalMarks: number; pct: number | null;
  correct: number; wrong: number; unanswered: number; details: McqDetail[];
  bySubject: Record<string, McqBucket>; byChapter: Record<string, McqBucket>; byDifficulty: Record<string, McqBucket>;
} {
  const instituteId = requireInstitute(opts.instituteId);
  return tx(db, () => {
    const attempt = fetchScoped(db, 'mcq_attempts', instituteId, opts.attemptId, 'MCQ attempt');
    if (attempt.status === 'Submitted') fail('ALREADY_SUBMITTED', 'This attempt has already been submitted');
    const test = fetchScoped(db, 'mcq_tests', instituteId, String(attempt.test_id), 'MCQ test');
    const stored = parseJsonObject(attempt.answers);
    const submittedAt = opts.at ?? nowIso();
    if (opts.enforceDeadline && Number(test.duration_min) > 0) {
      const startMs = Date.parse(String(stored.startedAt ?? attempt.created_at));
      const deadline = startMs + Number(test.duration_min) * 60000 + (opts.graceSeconds ?? 0) * 1000;
      if (!Number.isNaN(startMs) && Date.parse(submittedAt) > deadline) {
        fail('DEADLINE_PASSED', `Submission deadline ${new Date(deadline).toISOString()} has passed`);
      }
    }
    const order = parseJsonArray(stored.order).map(String);
    const ids = order.length ? order : parseJsonArray(test.question_ids).map(String);
    const questions = loadQuestionsByIds(db, instituteId, ids);
    const scored = scoreMcq(questions, opts.answers, {
      negativeMark: test.negative_mark, floorZero: opts.floorZero,
    });
    const answersJson = JSON.stringify({
      order: ids, responses: normalizeMcqAnswers(opts.answers),
      startedAt: stored.startedAt ?? attempt.created_at, submittedAt,
      analysis: {
        totalMarks: scored.totalMarks, pct: scored.pct, unanswered: scored.unanswered,
        bySubject: scored.bySubject, byChapter: scored.byChapter,
        byDifficulty: scored.byDifficulty, details: scored.details,
      },
    });
    const cols = tableColumns(db, 'mcq_attempts');
    const sets = ['answers=?', 'score=?', 'correct=?', 'wrong=?', "status='Submitted'"];
    const params: any[] = [answersJson, scored.score, scored.correct, scored.wrong];
    if (cols.has('updated_at')) { sets.push('updated_at=?'); params.push(submittedAt); }
    const changes = run(db,
      `UPDATE mcq_attempts SET ${sets.join(',')} WHERE id=? AND status='In Progress'`,
      [...params, opts.attemptId]);
    if (!changes) fail('ALREADY_SUBMITTED', 'This attempt has already been submitted');

    if (tableExists(db, 'mcq_answers')) {
      const as = scope(db, 'mcq_answers', instituteId);
      run(db, `DELETE FROM mcq_answers WHERE attempt_id=?${as.sql}`, [opts.attemptId, ...as.params]);
      for (const d of scored.details) {
        insertRow(db, 'mcq_answers', instituteId, {
          attempt_id: opts.attemptId, test_id: attempt.test_id, student_id: attempt.student_id,
          question_id: d.questionId,
          selected: answerLetter(d.selectedIndex), selected_index: d.selectedIndex,
          correct_answer: answerLetter(d.correctIndex), correct_index: d.correctIndex,
          is_correct: d.outcome === 'correct' ? 1 : 0, outcome: d.outcome,
          marks: d.marksAwarded, marks_awarded: d.marksAwarded, created_at: submittedAt,
        });
      }
    }
    return {
      attempt: fetchScoped(db, 'mcq_attempts', instituteId, opts.attemptId, 'MCQ attempt'),
      score: scored.score, totalMarks: scored.totalMarks, pct: scored.pct,
      correct: scored.correct, wrong: scored.wrong, unanswered: scored.unanswered,
      details: scored.details, bySubject: scored.bySubject,
      byChapter: scored.byChapter, byDifficulty: scored.byDifficulty,
    };
  });
}

/** Ranking for a test: best submitted attempt per student, merit-ranked. */
export function mcqRanking(db: Db, opts: { instituteId: string; testId: string }): Row[] {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  const s = scope(db, 'mcq_attempts', instituteId, 'a');
  const rows = all(db,
    `SELECT a.*, st.name AS student_name, st.roll AS student_roll
       FROM mcq_attempts a LEFT JOIN students st ON st.id = a.student_id
      WHERE a.test_id=? AND a.status='Submitted'${s.sql}`, [opts.testId, ...s.params]);
  const best = new Map<string, Row>();
  for (const r of rows) {
    const prev = best.get(String(r.student_id));
    const better = !prev
      || Number(r.score ?? -Infinity) > Number(prev.score ?? -Infinity)
      || (Number(r.score) === Number(prev.score) && Number(r.correct ?? 0) > Number(prev.correct ?? 0));
    if (better) best.set(String(r.student_id), r);
  }
  return meritRanking([...best.values()], {
    score: (r) => Number(r.score ?? 0),
    tieBreakers: [(r) => Number(r.correct ?? 0), (r) => -Number(r.wrong ?? 0)],
  }).map((r) => {
    const analysis = parseJsonObject(parseJsonObject(r.answers).analysis);
    return { ...r, unanswered: analysis.unanswered ?? null, pct: analysis.pct ?? null };
  });
}

/** Item analysis for a test: facility (% correct) per question + score spread. */
export function mcqTestAnalysis(db: Db, opts: { instituteId: string; testId: string }): {
  test: Row; attempts: number; averageScore: number | null; highest: number | null; lowest: number | null;
  questions: { questionId: string; attempts: number; correct: number; wrong: number; unanswered: number; facilityPct: number | null }[];
} {
  const instituteId = requireInstitute(opts.instituteId);
  const test = fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  const s = scope(db, 'mcq_attempts', instituteId);
  const rows = all(db, `SELECT * FROM mcq_attempts WHERE test_id=? AND status='Submitted'${s.sql}`,
    [opts.testId, ...s.params]);
  const perQ = new Map<string, { questionId: string; attempts: number; correct: number; wrong: number; unanswered: number }>();
  for (const id of parseJsonArray(test.question_ids).map(String)) {
    perQ.set(id, { questionId: id, attempts: 0, correct: 0, wrong: 0, unanswered: 0 });
  }
  for (const r of rows) {
    const details = parseJsonArray(parseJsonObject(parseJsonObject(r.answers).analysis).details) as McqDetail[];
    for (const d of details) {
      const q = perQ.get(String(d.questionId))
        ?? { questionId: String(d.questionId), attempts: 0, correct: 0, wrong: 0, unanswered: 0 };
      q.attempts++; q[d.outcome]++;
      perQ.set(String(d.questionId), q);
    }
  }
  const scores = rows.map((r) => Number(r.score ?? 0));
  return {
    test, attempts: rows.length,
    averageScore: scores.length ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    highest: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
    questions: [...perQ.values()].map((q) => ({ ...q, facilityPct: pctOf(q.correct, q.attempts) })),
  };
}

// ---------------------------------------------------------------------------
// Performance analytics: weak/strong subjects & topics, improvement trend
// ---------------------------------------------------------------------------
/** Trend of a chronological pct series: least-squares slope + half-vs-half delta. */
export function analyzeSeries(points: number[]): {
  count: number; first: number | null; last: number | null; average: number | null;
  slopePerStep: number | null; earlierAvg: number | null; recentAvg: number | null;
  delta: number | null; label: 'Improving' | 'Declining' | 'Stable' | 'Insufficient data';
} {
  const pts = points.filter((p) => Number.isFinite(p));
  if (pts.length < 2) {
    return {
      count: pts.length, first: pts[0] ?? null, last: pts[0] ?? null,
      average: pts.length ? round2(pts[0]) : null, slopePerStep: null,
      earlierAvg: null, recentAvg: null, delta: null, label: 'Insufficient data',
    };
  }
  const n = pts.length, meanX = (n - 1) / 2, meanY = pts.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  pts.forEach((y, x) => { num += (x - meanX) * (y - meanY); den += (x - meanX) ** 2; });
  const slope = den ? num / den : 0;
  const half = Math.floor(n / 2);
  const earlier = pts.slice(0, half), recent = pts.slice(n - half);
  const avg = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0) / xs.length);
  const earlierAvg = avg(earlier), recentAvg = avg(recent);
  return {
    count: n, first: pts[0], last: pts[n - 1], average: round2(meanY),
    slopePerStep: round2(slope), earlierAvg, recentAvg,
    delta: round2(recentAvg - earlierAvg),
    label: slope > 1.5 ? 'Improving' : slope < -1.5 ? 'Declining' : 'Stable',
  };
}
export type Strength = 'weak' | 'strong' | 'average';
export function classifyStrength(avgPct: number, overallPct: number | null): Strength {
  if (avgPct < 50 || (overallPct !== null && avgPct < overallPct - 15)) return 'weak';
  if (avgPct >= 75 || (overallPct !== null && avgPct > overallPct + 15)) return 'strong';
  return 'average';
}

/**
 * One student's performance across sources: exam marks by subject (with trend),
 * MCQ accuracy by subject/chapter/topic, assignment scores. Weak/strong lists
 * are derived from those aggregates, never from a single data point alone
 * for topics (minTopicAttempts, default 3 answered questions).
 */
export function studentPerformance(db: Db, opts: {
  instituteId: string; studentId: string; minTopicAttempts?: number;
}): {
  student: Row; overallPct: number | null; examsTaken: number;
  improvement: ReturnType<typeof analyzeSeries>;
  subjects: { subjectId: string | null; subjectName: string | null; exams: number; avgPct: number; bestPct: number; worstPct: number; trend: string; strength: Strength }[];
  weakSubjects: string[]; strongSubjects: string[];
  topics: { chapterId: string; chapterName: string | null; answered: number; correct: number; accuracyPct: number | null; strength: Strength }[];
  weakTopics: string[]; strongTopics: string[];
  mcq: { attempts: number; accuracyPct: number | null };
  assignments: { submitted: number; avgPct: number | null };
} {
  const instituteId = requireInstitute(opts.instituteId);
  const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const minTopic = opts.minTopicAttempts ?? 3;

  // --- exam marks by subject, chronological ---
  const ms = scope(db, 'marks', instituteId, 'm');
  const markRows = all(db,
    `SELECT m.*, e.subject_id AS exam_subject_id, e.full_marks, e.pass_marks, e.negative_mark,
            e.date AS exam_date, e.name AS exam_name
       FROM marks m JOIN exams e ON e.id = m.exam_id
      WHERE m.student_id=?${ms.sql}
      ORDER BY COALESCE(e.date, m.created_at), m.created_at`,
    [opts.studentId, ...ms.params]);
  const subjectNames = new Map<string, string>();
  if (tableExists(db, 'subjects')) {
    const ss = scope(db, 'subjects', instituteId);
    for (const r of all(db, `SELECT id, name FROM subjects WHERE 1=1${ss.sql}`, ss.params)) {
      subjectNames.set(String(r.id), String(r.name ?? ''));
    }
  }
  const chapterNames = new Map<string, string>();
  if (tableExists(db, 'chapters')) {
    const cs = scope(db, 'chapters', instituteId);
    for (const r of all(db, `SELECT id, name FROM chapters WHERE 1=1${cs.sql}`, cs.params)) {
      chapterNames.set(String(r.id), String(r.name ?? ''));
    }
  }
  const series: number[] = [];
  const bySubject = new Map<string, number[]>();
  for (const r of markRows) {
    const c = computeMarkTotal(r, {
      fullMarks: r.full_marks, passMarks: r.pass_marks, negativePerWrong: r.negative_mark,
    });
    if (c.absent || c.pct === null) continue;
    series.push(c.pct);
    const key = r.exam_subject_id ? String(r.exam_subject_id) : '(no subject)';
    if (!bySubject.has(key)) bySubject.set(key, []);
    bySubject.get(key)!.push(c.pct);
  }
  const overallPct = series.length ? round2(series.reduce((a, b) => a + b, 0) / series.length) : null;
  const subjects = [...bySubject.entries()].map(([subjectId, pcts]) => {
    const avgPct = round2(pcts.reduce((a, b) => a + b, 0) / pcts.length);
    return {
      subjectId: subjectId === '(no subject)' ? null : subjectId,
      subjectName: subjectNames.get(subjectId) ?? null,
      exams: pcts.length, avgPct,
      bestPct: Math.max(...pcts), worstPct: Math.min(...pcts),
      trend: analyzeSeries(pcts).label,
      strength: classifyStrength(avgPct, overallPct),
    };
  }).sort((a, b) => a.avgPct - b.avgPct);

  // --- MCQ accuracy by chapter/topic ---
  const topicAgg = new Map<string, { answered: number; correct: number }>();
  let mcqAttempts = 0, mcqCorrect = 0, mcqAnswered = 0;
  if (tableExists(db, 'mcq_attempts')) {
    const as = scope(db, 'mcq_attempts', instituteId);
    const attempts = all(db,
      `SELECT * FROM mcq_attempts WHERE student_id=? AND status='Submitted'${as.sql}`,
      [opts.studentId, ...as.params]);
    mcqAttempts = attempts.length;
    for (const a of attempts) {
      const byChapter = parseJsonObject(parseJsonObject(parseJsonObject(a.answers).analysis).byChapter);
      for (const [chapterId, raw] of Object.entries(byChapter)) {
        if (chapterId === '(none)') continue;
        const b = raw as McqBucket;
        const agg = topicAgg.get(chapterId) ?? { answered: 0, correct: 0 };
        agg.answered += Number(b.correct ?? 0) + Number(b.wrong ?? 0);
        agg.correct += Number(b.correct ?? 0);
        topicAgg.set(chapterId, agg);
      }
      mcqCorrect += Number(a.correct ?? 0);
      mcqAnswered += Number(a.correct ?? 0) + Number(a.wrong ?? 0);
    }
  }
  const topics = [...topicAgg.entries()].map(([chapterId, agg]) => {
    const accuracyPct = pctOf(agg.correct, agg.answered);
    return {
      chapterId, chapterName: chapterNames.get(chapterId) ?? null,
      answered: agg.answered, correct: agg.correct, accuracyPct,
      strength: (agg.answered < minTopic || accuracyPct === null ? 'average'
        : accuracyPct < 50 ? 'weak' : accuracyPct >= 80 ? 'strong' : 'average') as Strength,
    };
  }).sort((a, b) => (a.accuracyPct ?? 101) - (b.accuracyPct ?? 101));

  // --- assignments ---
  let assignmentCount = 0, assignmentPctSum = 0, assignmentScored = 0;
  if (tableExists(db, 'submissions') && tableExists(db, 'assignments')) {
    const ss = scope(db, 'submissions', instituteId, 'sub');
    const subs = all(db,
      `SELECT sub.score, a.marks AS full_marks FROM submissions sub
         JOIN assignments a ON a.id = sub.assignment_id
        WHERE sub.student_id=?${ss.sql}`, [opts.studentId, ...ss.params]);
    assignmentCount = subs.length;
    for (const r of subs) {
      if (r.score != null && Number(r.full_marks) > 0) {
        assignmentPctSum += (Number(r.score) / Number(r.full_marks)) * 100;
        assignmentScored++;
      }
    }
  }

  return {
    student, overallPct, examsTaken: series.length,
    improvement: analyzeSeries(series), subjects,
    weakSubjects: subjects.filter((x) => x.strength === 'weak').map((x) => x.subjectName ?? x.subjectId ?? '(no subject)'),
    strongSubjects: subjects.filter((x) => x.strength === 'strong').map((x) => x.subjectName ?? x.subjectId ?? '(no subject)'),
    topics,
    weakTopics: topics.filter((x) => x.strength === 'weak').map((x) => x.chapterName ?? x.chapterId),
    strongTopics: topics.filter((x) => x.strength === 'strong').map((x) => x.chapterName ?? x.chapterId),
    mcq: { attempts: mcqAttempts, accuracyPct: pctOf(mcqCorrect, mcqAnswered) },
    assignments: {
      submitted: assignmentCount,
      avgPct: assignmentScored ? round2(assignmentPctSum / assignmentScored) : null,
    },
  };
}

/** Cohort view (optionally one batch/subject): subject averages + at-risk students. */
export function cohortPerformance(db: Db, opts: {
  instituteId: string; batchId?: string | null; subjectId?: string | null; atRiskBelow?: number;
}): {
  students: { studentId: string; studentName: string | null; exams: number; avgPct: number }[];
  subjects: { subjectId: string | null; entries: number; avgPct: number }[];
  atRisk: { studentId: string; studentName: string | null; avgPct: number }[];
  overallPct: number | null;
} {
  const instituteId = requireInstitute(opts.instituteId);
  const ms = scope(db, 'marks', instituteId, 'm');
  const clauses: string[] = [], params: any[] = [];
  if (opts.subjectId) { clauses.push('e.subject_id=?'); params.push(opts.subjectId); }
  if (opts.batchId) {
    clauses.push(`m.student_id IN (SELECT student_id FROM enrollments WHERE batch_id=? AND status='Active')`);
    params.push(opts.batchId);
  }
  const rows = all(db,
    `SELECT m.*, e.subject_id AS exam_subject_id, e.full_marks, e.pass_marks, e.negative_mark,
            st.name AS student_name
       FROM marks m JOIN exams e ON e.id = m.exam_id
       LEFT JOIN students st ON st.id = m.student_id
      WHERE 1=1${clauses.length ? ' AND ' + clauses.join(' AND ') : ''}${ms.sql}`,
    [...params, ...ms.params]);
  const perStudent = new Map<string, { name: string | null; pcts: number[] }>();
  const perSubject = new Map<string, number[]>();
  const allPcts: number[] = [];
  for (const r of rows) {
    const c = computeMarkTotal(r, {
      fullMarks: r.full_marks, passMarks: r.pass_marks, negativePerWrong: r.negative_mark,
    });
    if (c.absent || c.pct === null) continue;
    allPcts.push(c.pct);
    const st = perStudent.get(String(r.student_id))
      ?? { name: (r.student_name ?? null) as string | null, pcts: [] as number[] };
    st.pcts.push(c.pct); perStudent.set(String(r.student_id), st);
    const key = r.exam_subject_id ? String(r.exam_subject_id) : '(no subject)';
    if (!perSubject.has(key)) perSubject.set(key, []);
    perSubject.get(key)!.push(c.pct);
  }
  const avg = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0) / xs.length);
  const students = [...perStudent.entries()]
    .map(([studentId, v]) => ({ studentId, studentName: v.name, exams: v.pcts.length, avgPct: avg(v.pcts) }))
    .sort((a, b) => b.avgPct - a.avgPct);
  const threshold = opts.atRiskBelow ?? 50;
  return {
    students,
    subjects: [...perSubject.entries()]
      .map(([subjectId, pcts]) => ({
        subjectId: subjectId === '(no subject)' ? null : subjectId,
        entries: pcts.length, avgPct: avg(pcts),
      })).sort((a, b) => a.avgPct - b.avgPct),
    atRisk: students.filter((s) => s.avgPct < threshold)
      .map((s) => ({ studentId: s.studentId, studentName: s.studentName, avgPct: s.avgPct })),
    overallPct: allPcts.length ? avg(allPcts) : null,
  };
}

// ---------------------------------------------------------------------------
// Certificates: sequential numbering, issue / revoke / verify
// ---------------------------------------------------------------------------
/**
 * Next certificate number for an institute+year: PREFIX-YYYY-NNNN.
 * Revoked numbers are never reused (the scan includes them), so a revoked
 * certificate can never collide with a later genuine one.
 */
export function nextCertificateNo(db: Db, opts: {
  instituteId: string; prefix?: string; year?: number;
}): string {
  const instituteId = requireInstitute(opts.instituteId);
  const prefix = (opts.prefix ?? 'MEDH').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MEDH';
  const year = opts.year ?? new Date().getFullYear();
  const s = scope(db, 'certificates', instituteId);
  const rows = all(db, `SELECT cert_no FROM certificates WHERE cert_no LIKE ?${s.sql}`,
    [`${prefix}-${year}-%`, ...s.params]);
  let max = 0;
  for (const r of rows) {
    const m = new RegExp(`^${prefix}-${year}-(\\d+)$`).exec(String(r.cert_no ?? ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
}

export function issueCertificate(db: Db, opts: {
  instituteId: string; studentId: string; kind: string; courseId?: string | null;
  issuedOn?: string; signatory?: string; prefix?: string; notes?: string;
  allowDuplicate?: boolean;
}): { certificate: Row; certNo: string } {
  const instituteId = requireInstitute(opts.instituteId);
  if (!String(opts.kind ?? '').trim()) fail('INVALID_KIND', 'Certificate kind is required');
  const issuedOn = opts.issuedOn ? assertDate(opts.issuedOn, 'issuedOn') : nowIso().slice(0, 10);
  return tx(db, () => {
    fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
    if (!opts.allowDuplicate) {
      const s = scope(db, 'certificates', instituteId);
      const dupe = get(db,
        `SELECT id, cert_no FROM certificates
          WHERE student_id=? AND kind=? AND course_id IS ? AND status='Issued'${s.sql}`,
        [opts.studentId, opts.kind, opts.courseId ?? null, ...s.params]);
      if (dupe) fail('DUPLICATE_CERTIFICATE',
        `Student already holds an issued ${opts.kind} certificate (${dupe.cert_no}); pass allowDuplicate to issue another`);
    }
    const certNo = nextCertificateNo(db, {
      instituteId, prefix: opts.prefix, year: Number(issuedOn.slice(0, 4)),
    });
    const id = insertRow(db, 'certificates', instituteId, {
      cert_no: certNo, student_id: opts.studentId, kind: opts.kind,
      course_id: opts.courseId ?? null, issued_on: issuedOn,
      signatory: opts.signatory ?? null, status: 'Issued', notes: opts.notes ?? null,
    });
    return { certificate: fetchScoped(db, 'certificates', instituteId, id, 'Certificate'), certNo };
  });
}

/** Revoke keeps the row and number forever; the reason is appended to notes. */
export function revokeCertificate(db: Db, opts: {
  instituteId: string; certificateId: string; reason?: string; actor?: string; at?: string;
}): { certificate: Row } {
  const instituteId = requireInstitute(opts.instituteId);
  return tx(db, () => {
    const cert = fetchScoped(db, 'certificates', instituteId, opts.certificateId, 'Certificate');
    if (cert.status === 'Revoked') fail('ALREADY_REVOKED', `Certificate ${cert.cert_no} is already revoked`);
    const at = opts.at ?? nowIso();
    const line = `[${at.slice(0, 10)}] Revoked${opts.reason ? ` — ${opts.reason}` : ''}${opts.actor ? ` (by ${opts.actor})` : ''}`;
    updateRow(db, 'certificates', opts.certificateId, {
      status: 'Revoked', notes: appendNote(cert.notes, line),
    });
    return { certificate: fetchScoped(db, 'certificates', instituteId, opts.certificateId, 'Certificate') };
  });
}

export function verifyCertificate(db: Db, opts: { instituteId: string; certNo: string }): {
  found: boolean; valid: boolean; certificate: Row | null; studentName: string | null;
} {
  const instituteId = requireInstitute(opts.instituteId);
  const s = scope(db, 'certificates', instituteId, 'c');
  const row = get(db,
    `SELECT c.*, st.name AS student_name FROM certificates c
       LEFT JOIN students st ON st.id = c.student_id
      WHERE c.cert_no=?${s.sql}`, [String(opts.certNo).trim(), ...s.params]);
  if (!row) return { found: false, valid: false, certificate: null, studentName: null };
  return {
    found: true, valid: row.status === 'Issued',
    certificate: row, studentName: row.student_name ?? null,
  };
}

// ---------------------------------------------------------------------------
// Batch transfer / merge / split (enrollment history preserved)
// ---------------------------------------------------------------------------
function activeEnrollments(db: Db, instituteId: string, where: string, params: any[]): Row[] {
  const s = scope(db, 'enrollments', instituteId);
  return all(db, `SELECT * FROM enrollments WHERE status='Active' AND ${where}${s.sql}`,
    [...params, ...s.params]);
}
const activeCountInBatch = (db: Db, instituteId: string, batchId: string): number =>
  activeEnrollments(db, instituteId, 'batch_id=?', [batchId]).length;

function assertCapacity(db: Db, instituteId: string, batch: Row, incoming: number, force?: boolean): void {
  const capacity = batch.capacity == null ? 0 : Number(batch.capacity);
  if (force || capacity <= 0) return; // capacity 0/null = unlimited
  const current = activeCountInBatch(db, instituteId, String(batch.id));
  if (current + incoming > capacity) {
    fail('BATCH_FULL', `Batch "${batch.name ?? batch.id}" capacity ${capacity} would be exceeded (${current} enrolled + ${incoming} incoming)`);
  }
}
/** Close source enrollment as Transferred and open a fresh one in the target. */
function moveEnrollment(db: Db, instituteId: string, source: Row | null, studentId: string,
  targetBatch: Row, enrolledOn: string): string {
  if (source) updateRow(db, 'enrollments', String(source.id), { status: 'Transferred' });
  return insertRow(db, 'enrollments', instituteId, {
    student_id: studentId,
    course_id: targetBatch.course_id ?? source?.course_id ?? null,
    batch_id: targetBatch.id,
    session_id: targetBatch.session_id ?? source?.session_id ?? null,
    admission_id: source?.admission_id ?? null,
    roll: source?.roll ?? null,
    enrolled_on: enrolledOn,
    discount_pct: source?.discount_pct ?? null,
    status: 'Active',
  });
}

/**
 * Transfer one student to another batch. The old enrollment is closed as
 * 'Transferred' (history kept) and a new Active enrollment opened carrying
 * admission id / roll / discount. Without fromBatchId, the student's single
 * active enrollment is used; with several, fromBatchId is required.
 */
export function transferStudent(db: Db, opts: {
  instituteId: string; studentId: string; toBatchId: string; fromBatchId?: string;
  reason?: string; actor?: string; date?: string; force?: boolean;
}): { enrollmentId: string; fromBatchId: string | null; toBatchId: string } {
  const instituteId = requireInstitute(opts.instituteId);
  const date = opts.date ? assertDate(opts.date, 'transfer date') : nowIso().slice(0, 10);
  return tx(db, () => {
    const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
    const target = fetchScoped(db, 'batches', instituteId, opts.toBatchId, 'Batch');
    const actives = activeEnrollments(db, instituteId, 'student_id=?', [opts.studentId]);
    if (actives.some((e) => String(e.batch_id) === String(opts.toBatchId))) {
      fail('ALREADY_ENROLLED', 'Student is already actively enrolled in the target batch');
    }
    let source: Row | null = null;
    if (opts.fromBatchId) {
      source = actives.find((e) => String(e.batch_id) === String(opts.fromBatchId)) ?? null;
      if (!source) fail('NOT_ENROLLED', 'Student has no active enrollment in the source batch');
    } else if (actives.length === 1) source = actives[0];
    else if (actives.length > 1) {
      fail('AMBIGUOUS_SOURCE', 'Student has several active enrollments; pass fromBatchId');
    }
    assertCapacity(db, instituteId, target, 1, opts.force);
    const enrollmentId = moveEnrollment(db, instituteId, source, opts.studentId, target, date);
    const line = `[${date}] Transferred to batch ${target.name ?? opts.toBatchId}`
      + (opts.reason ? ` — ${opts.reason}` : '') + (opts.actor ? ` (by ${opts.actor})` : '');
    updateRow(db, 'students', opts.studentId, { notes: appendNote(student.notes, line) });
    return { enrollmentId, fromBatchId: source ? String(source.batch_id) : null, toBatchId: opts.toBatchId };
  });
}

/**
 * Merge source batches into a target: every actively-enrolled student moves
 * (students already in the target are de-duplicated), source enrollments close
 * as Transferred, and source batches are Archived. Source routines are left
 * untouched as history — the target keeps its own routine.
 */
export function mergeBatches(db: Db, opts: {
  instituteId: string; sourceBatchIds: string[]; targetBatchId: string;
  date?: string; force?: boolean; archiveSources?: boolean;
}): { targetBatchId: string; moved: number; deduplicated: number; archivedSources: string[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const date = opts.date ? assertDate(opts.date, 'merge date') : nowIso().slice(0, 10);
  const sources = [...new Set(opts.sourceBatchIds ?? [])].filter((id) => id !== opts.targetBatchId);
  if (!sources.length) fail('NO_SOURCES', 'mergeBatches needs at least one source batch different from the target');
  return tx(db, () => {
    const target = fetchScoped(db, 'batches', instituteId, opts.targetBatchId, 'Batch');
    const sourceRows = sources.map((id) => fetchScoped(db, 'batches', instituteId, id, 'Batch'));
    const inTarget = new Set(activeEnrollments(db, instituteId, 'batch_id=?', [opts.targetBatchId])
      .map((e) => String(e.student_id)));
    const incoming = sources.flatMap((id) => activeEnrollments(db, instituteId, 'batch_id=?', [id]));
    const newStudents = new Set(incoming.map((e) => String(e.student_id)).filter((id) => !inTarget.has(id)));
    assertCapacity(db, instituteId, target, newStudents.size, opts.force);
    let moved = 0, deduplicated = 0;
    for (const e of incoming) {
      if (inTarget.has(String(e.student_id))) {
        updateRow(db, 'enrollments', String(e.id), { status: 'Transferred' });
        deduplicated++;
      } else {
        moveEnrollment(db, instituteId, e, String(e.student_id), target, date);
        inTarget.add(String(e.student_id));
        moved++;
      }
    }
    const archivedSources: string[] = [];
    if (opts.archiveSources !== false) {
      for (const b of sourceRows) {
        updateRow(db, 'batches', String(b.id), { status: 'Archived' });
        archivedSources.push(String(b.id));
      }
    }
    return { targetBatchId: opts.targetBatchId, moved, deduplicated, archivedSources };
  });
}

/**
 * Split a batch: each group names either an existing batch or a new batch
 * (created copying course/session/teacher/room/branch/fee from the source).
 * Listed students transfer; everyone else stays. All validation happens
 * before any move, and the whole split is one transaction.
 */
export function splitBatch(db: Db, opts: {
  instituteId: string; sourceBatchId: string; date?: string; force?: boolean;
  groups: {
    batchId?: string;
    newBatch?: { name: string; teacher_id?: string; room_id?: string; capacity?: number; [k: string]: any };
    studentIds: string[];
  }[];
}): {
  sourceBatchId: string; remaining: number;
  groups: { batchId: string; batchName: string | null; created: boolean; moved: number }[];
} {
  const instituteId = requireInstitute(opts.instituteId);
  const date = opts.date ? assertDate(opts.date, 'split date') : nowIso().slice(0, 10);
  if (!opts.groups?.length) fail('NO_GROUPS', 'splitBatch needs at least one group');
  return tx(db, () => {
    const source = fetchScoped(db, 'batches', instituteId, opts.sourceBatchId, 'Batch');
    const sourceEnrollments = new Map(
      activeEnrollments(db, instituteId, 'batch_id=?', [opts.sourceBatchId])
        .map((e) => [String(e.student_id), e]));
    const seen = new Set<string>();
    for (const g of opts.groups) {
      if (!g.batchId && !g.newBatch?.name) fail('INVALID_GROUP', 'Each group needs batchId or newBatch.name');
      if (g.batchId === opts.sourceBatchId) fail('INVALID_GROUP', 'A split group cannot target the source batch');
      for (const sid of g.studentIds ?? []) {
        if (seen.has(String(sid))) fail('DUPLICATE_STUDENT', `Student ${sid} appears in more than one split group`);
        seen.add(String(sid));
        if (!sourceEnrollments.has(String(sid))) {
          fail('NOT_ENROLLED', `Student ${sid} has no active enrollment in the source batch`);
        }
      }
    }
    const groups = opts.groups.map((g) => {
      let target: Row, created = false;
      if (g.batchId) {
        target = fetchScoped(db, 'batches', instituteId, g.batchId, 'Batch');
      } else {
        const id = insertRow(db, 'batches', instituteId, {
          name: g.newBatch!.name,
          course_id: source.course_id, subject_id: source.subject_id,
          session_id: source.session_id, teacher_id: source.teacher_id,
          assistant_id: source.assistant_id, branch_id: source.branch_id,
          room_id: source.room_id, start_date: source.start_date, end_date: source.end_date,
          capacity: source.capacity, fee: source.fee, status: 'Active',
          ...g.newBatch,
        });
        target = fetchScoped(db, 'batches', instituteId, id, 'Batch');
        created = true;
      }
      assertCapacity(db, instituteId, target, (g.studentIds ?? []).length, opts.force);
      let moved = 0;
      for (const sid of g.studentIds ?? []) {
        moveEnrollment(db, instituteId, sourceEnrollments.get(String(sid))!, String(sid), target, date);
        moved++;
      }
      return { batchId: String(target.id), batchName: target.name ?? null, created, moved };
    });
    return {
      sourceBatchId: opts.sourceBatchId,
      remaining: activeCountInBatch(db, instituteId, opts.sourceBatchId),
      groups,
    };
  });
}

// ---------------------------------------------------------------------------
// Teacher workload
// ---------------------------------------------------------------------------
export interface TeacherWorkload {
  teacherId: string; teacherName: string | null;
  classesPerWeek: number; minutesPerWeek: number; hoursPerWeek: number;
  byDay: Record<string, { classes: number; minutes: number }>;
  batches: number; subjects: number; studentsTaught: number;
  batchesAsTeacher: number; batchesAsAssistant: number; examsInvigilated: number;
  conflicts: number; overloaded: boolean; overloadReasons: string[];
}
/**
 * Weekly teaching load from the routine (Scheduled entries only), plus batch
 * assignments, distinct students taught, invigilation duty (matched by name,
 * as exams.invigilator is free text) and any routine conflicts.
 */
export function teacherWorkload(db: Db, opts: {
  instituteId: string; teacherId?: string;
  maxClassesPerWeek?: number; maxMinutesPerWeek?: number;
}): { teachers: TeacherWorkload[] } {
  const instituteId = requireInstitute(opts.instituteId);
  const maxClasses = opts.maxClassesPerWeek ?? 30;
  const maxMinutes = opts.maxMinutesPerWeek ?? 30 * 60;

  const ts = scope(db, 'teachers', instituteId);
  const teachers = all(db, `SELECT * FROM teachers WHERE 1=1${ts.sql}`, ts.params)
    .filter((t) => !opts.teacherId || String(t.id) === String(opts.teacherId));
  if (opts.teacherId && !teachers.length) fail('NOT_FOUND', `Teacher ${opts.teacherId} not found in this institute`);

  const rs = scope(db, 'routines', instituteId);
  const routines = all(db, `SELECT * FROM routines WHERE 1=1${rs.sql}`, rs.params)
    .filter((r) => !r.status || r.status === 'Scheduled');
  const conflicts = detectRoutineConflicts(routines);

  const bs = scope(db, 'batches', instituteId);
  const batches = tableExists(db, 'batches')
    ? all(db, `SELECT * FROM batches WHERE 1=1${bs.sql}`, bs.params) : [];
  const enrollments = tableExists(db, 'enrollments')
    ? activeEnrollments(db, instituteId, '1=1', []) : [];
  const studentsByBatch = new Map<string, Set<string>>();
  for (const e of enrollments) {
    const key = String(e.batch_id);
    if (!studentsByBatch.has(key)) studentsByBatch.set(key, new Set());
    studentsByBatch.get(key)!.add(String(e.student_id));
  }
  const es = scope(db, 'exams', instituteId);
  const exams = tableExists(db, 'exams')
    ? all(db, `SELECT invigilator FROM exams WHERE 1=1${es.sql}`, es.params) : [];

  const result: TeacherWorkload[] = teachers.map((t) => {
    const mine = routines.filter((r) => String(r.teacher_id) === String(t.id));
    const byDay: TeacherWorkload['byDay'] = {};
    let minutes = 0;
    for (const r of mine) {
      const start = timeToMinutes(r.start_time), end = timeToMinutes(r.end_time);
      const dur = start !== null && end !== null && end > start ? end - start : 0;
      minutes += dur;
      const day = r.date_override ? weekdayOf(String(r.date_override).slice(0, 10)) : String(r.day ?? 'Unknown');
      byDay[day] = byDay[day] ?? { classes: 0, minutes: 0 };
      byDay[day].classes++; byDay[day].minutes += dur;
    }
    const batchIds = new Set(mine.map((r) => String(r.batch_id)).filter(Boolean));
    const students = new Set<string>();
    for (const bid of batchIds) for (const sid of studentsByBatch.get(bid) ?? []) students.add(sid);
    const myConflicts = conflicts.filter((c) => c.type === 'teacher'
      && mine.some((r) => String(r.id) === c.aId || String(r.id) === c.bId)).length;
    const overloadReasons: string[] = [];
    if (mine.length > maxClasses) overloadReasons.push(`${mine.length} classes/week exceeds ${maxClasses}`);
    if (minutes > maxMinutes) overloadReasons.push(`${round2(minutes / 60)}h/week exceeds ${round2(maxMinutes / 60)}h`);
    return {
      teacherId: String(t.id), teacherName: t.name ?? null,
      classesPerWeek: mine.length, minutesPerWeek: minutes,
      hoursPerWeek: round2(minutes / 60), byDay,
      batches: batchIds.size,
      subjects: new Set(mine.map((r) => String(r.subject_id)).filter((x) => x !== 'null' && x !== 'undefined')).size,
      studentsTaught: students.size,
      batchesAsTeacher: batches.filter((b) => String(b.teacher_id) === String(t.id)).length,
      batchesAsAssistant: batches.filter((b) => String(b.assistant_id) === String(t.id)).length,
      examsInvigilated: exams.filter((e) =>
        normalizeName(e.invigilator) && normalizeName(e.invigilator) === normalizeName(t.name)).length,
      conflicts: myConflicts,
      overloaded: overloadReasons.length > 0, overloadReasons,
    };
  }).sort((a, b) => b.minutesPerWeek - a.minutesPerWeek || b.classesPerWeek - a.classesPerWeek);
  return { teachers: result };
}

// ---------------------------------------------------------------------------
// Dispatch registry for service.ts (method name -> handler(db, params))
// ---------------------------------------------------------------------------
export const ACADEMIC_DB_METHODS: Record<string, (db: Db, params: any) => any> = {
  'academic.findDuplicates': findDuplicateStudents,
  'academic.duplicateGroups': findDuplicateGroups,
  'academic.transitionStudent': transitionStudent,
  'academic.bulkAttendance': bulkMarkAttendance,
  'academic.markBatchPresent': markBatchPresent,
  'academic.attendanceForDate': attendanceForDate,
  'academic.attendanceAnalytics': attendanceAnalytics,
  'academic.checkRoutineConflicts': checkRoutineConflicts,
  'academic.allRoutineConflicts': allRoutineConflicts,
  'academic.recordMarks': recordMarks,
  'academic.examResults': examResults,
  'academic.examMeritList': examMeritList,
  'academic.buildQuestionPaper': buildQuestionPaper,
  'academic.startMcqAttempt': startMcqAttempt,
  'academic.submitMcqAttempt': submitMcqAttempt,
  'academic.mcqRanking': mcqRanking,
  'academic.mcqTestAnalysis': mcqTestAnalysis,
  'academic.studentPerformance': studentPerformance,
  'academic.cohortPerformance': cohortPerformance,
  'academic.issueCertificate': issueCertificate,
  'academic.revokeCertificate': revokeCertificate,
  'academic.verifyCertificate': verifyCertificate,
  'academic.transferStudent': transferStudent,
  'academic.mergeBatches': mergeBatches,
  'academic.splitBatch': splitBatch,
  'academic.teacherWorkload': teacherWorkload,
};
