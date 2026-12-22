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
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const real = m && (() => {
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1
      && dt.getUTCDate() === Number(m[3]);
  })();
  if (!real) fail('INVALID_DATE', `${label} must be a real YYYY-MM-DD date, got "${value}"`);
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
  if (!['Student', 'Teacher', 'Staff'].includes(personType)) {
    fail('INVALID_PERSON_TYPE', `Unknown person type "${personType}"`);
  }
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
    const personTable = personType === 'Teacher' ? 'teachers'
      : personType === 'Staff' ? 'staff' : 'students';
    for (const e of byPerson.values()) {
      fetchScoped(db, personTable, instituteId, String(e.personId), personType);
      // NB: batch attendance for a not-yet-enrolled (trial) student is a
      // supported workflow, so enrollment is not required here.
    }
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
    const byStudent = new Map<string, (typeof opts.entries)[number]>();
    for (const e of opts.entries ?? []) {
      if (e?.studentId) byStudent.set(String(e.studentId), e); // last wins, counted once
    }
    const results = [...byStudent.values()].map((e) => {
      if (!e.studentId) fail('INVALID_ENTRY', 'Marks entry is missing studentId');
      fetchScoped(db, 'students', instituteId, e.studentId, 'Student');
      const computed = computeMarkTotal(e, {
        fullMarks: exam.full_marks, passMarks: exam.pass_marks,
        negativePerWrong: exam.negative_mark, marksPerCorrect: opts.marksPerCorrect,
        graceCap: opts.graceCap, graceOnlyToPass: opts.graceOnlyToPass,
      });
      if (computed.overFull) {
        fail('INVALID_MARKS',
          `Mark components for student ${e.studentId} exceed the exam full marks (${exam.full_marks})`);
      }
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
  if (opts.examId) fetchScoped(db, 'exams', instituteId, String(opts.examId), 'Exam');
  const seed = String(opts.seed ?? `${opts.title}:${nowIso()}`);
  const mode = opts.mode ?? (opts.questionIds?.length ? 'manual' : 'random');
  const s = scope(db, 'questions', instituteId);
  const shortfalls: { spec: BlueprintSpec; requested: number; available: number }[] = [];
  let selected: Row[] = [];

  if (mode === 'manual') {
    const ids = opts.questionIds ?? [];
    if (!ids.length) fail('NO_QUESTIONS', 'Manual paper needs questionIds');
    if (new Set(ids.map(String)).size !== ids.length) {
      fail('DUPLICATE_QUESTION', 'Manual paper lists the same question more than once');
    }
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
    if (opts.enforceDeadline !== false && Number(test.duration_min) > 0) {
      const startMs = Date.parse(String(stored.startedAt ?? attempt.created_at));
      const deadline = startMs + Number(test.duration_min) * 60000 + (opts.graceSeconds ?? 0) * 1000;
      if (!Number.isNaN(startMs) && Date.parse(submittedAt) > deadline) {
        fail('DEADLINE_PASSED', `Submission deadline ${new Date(deadline).toISOString()} has passed`);
      }
    }
    const order = parseJsonArray(stored.order).map(String);
    const ids = order.length ? order : parseJsonArray(test.question_ids).map(String);
    const questions = loadQuestionsByIds(db, instituteId, ids);
    for (const q of questions) {
      if (resolveAnswerIndex(q.answer, parseOptions(q.options)) === null) {
        fail('INVALID_ANSWER_KEY', `Question ${q.id} has no resolvable correct answer; fix the question bank first`);
      }
    }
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
  // Include soft-deleted rows: a deleted certificate's number is never reused.
  const rows = tableColumns(db, 'certificates').has('institute_id')
    ? all(db, 'SELECT cert_no FROM certificates WHERE cert_no LIKE ? AND institute_id=?',
        [`${prefix}-${year}-%`, instituteId])
    : all(db, 'SELECT cert_no FROM certificates WHERE cert_no LIKE ?', [`${prefix}-${year}-%`]);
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
    if (opts.courseId) fetchScoped(db, 'courses', instituteId, String(opts.courseId), 'Course');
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
          // Only safe overrides: never id/institute_id/deleted_at from client.
          ...(g.newBatch!.teacher_id ? { teacher_id: g.newBatch!.teacher_id } : {}),
          ...(g.newBatch!.room_id ? { room_id: g.newBatch!.room_id } : {}),
          ...(g.newBatch!.capacity !== undefined ? { capacity: g.newBatch!.capacity } : {}),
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
// Competitor-gap waves 1-3 (docs/COMPETITOR_GAP_CM.md §5-6).
// Offline only: guardian messages are copy-only text (never "sent"), online
// classes are link records (never hosted), OMR is a printed bubble sheet plus
// a fast entry grid (never machine-read), barcode entry works with a cheap
// keyboard-wedge scanner on the admit card (never an identity card).
// ---------------------------------------------------------------------------
const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetweenDates = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const todayLocal = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function scopedRows(db: Db, table: string, instituteId: string, where = '1=1', params: any[] = []): Row[] {
  if (!tableExists(db, table)) return [];
  const s = scope(db, table, instituteId);
  return all(db, `SELECT * FROM ${table} WHERE ${where}${s.sql}`, [...params, ...s.params]);
}
function nameMap(db: Db, table: string, instituteId: string): Map<string, string> {
  return new Map(scopedRows(db, table, instituteId).map((r) => [String(r.id), String(r.name ?? '')]));
}

// --- 1. Message templates (copy-only) --------------------------------------
export const MESSAGE_PLACEHOLDERS = ['student', 'guardian', 'batch', 'amount',
  'due_date', 'exam', 'marks', 'rank', 'institute', 'phone', 'date', 'time', 'link'] as const;
/** Replace {placeholders}; unknown/missing values become blank, never "{x}". */
export function renderMessageTemplate(body: unknown, values: Record<string, unknown> = {}): string {
  return String(body ?? '').replace(/\{([a-z_]+)\}/gi, (_m, key: string) => {
    const v = values[key] ?? values[key.toLowerCase()];
    return v === null || v === undefined ? '' : String(v);
  }).replace(/[ \t]{2,}/g, ' ').trim();
}
export interface DefaultTemplate { name: string; kind: string; lang: string; body: string }
export const DEFAULT_MESSAGE_TEMPLATES: DefaultTemplate[] = [
  { name: 'Absence (English)', kind: 'Absence', lang: 'English',
    body: 'Assalamu alaikum {guardian}, {student} was absent from {batch} class today ({date}). Please let us know the reason. — {institute}, {phone}' },
  { name: 'অনুপস্থিতি (বাংলা)', kind: 'Absence', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {student} আজ ({date}) {batch} ব্যাচের ক্লাসে অনুপস্থিত ছিল। অনুগ্রহ করে কারণ জানাবেন। — {institute}, {phone}' },
  { name: 'Fee Due (English)', kind: 'Fee Due', lang: 'English',
    body: 'Assalamu alaikum {guardian}, {student} ({batch}) has a fee due of {amount}. Please pay by {due_date}. Thank you. — {institute}, {phone}' },
  { name: 'ফি বকেয়া (বাংলা)', kind: 'Fee Due', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {student} ({batch})-এর {amount} টাকা ফি বকেয়া আছে। অনুগ্রহ করে {due_date} তারিখের মধ্যে পরিশোধ করুন। ধন্যবাদ। — {institute}, {phone}' },
  { name: 'Result (English)', kind: 'Result', lang: 'English',
    body: 'Assalamu alaikum {guardian}, {student} scored {marks} in {exam} (merit position {rank}). — {institute}, {phone}' },
  { name: 'ফলাফল (বাংলা)', kind: 'Result', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {student} {exam} পরীক্ষায় {marks} নম্বর পেয়েছে (মেধাক্রম {rank})। — {institute}, {phone}' },
  { name: 'Admission (English)', kind: 'Admission', lang: 'English',
    body: 'Assalamu alaikum {guardian}, admission of {student} in {batch} at {institute} is confirmed. Classes start soon; please contact {phone} for details.' },
  { name: 'ভর্তি (বাংলা)', kind: 'Admission', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {institute}-এ {batch} ব্যাচে {student}-এর ভর্তি নিশ্চিত হয়েছে। বিস্তারিত জানতে {phone} নম্বরে যোগাযোগ করুন।' },
  { name: 'Routine Change (English)', kind: 'Routine Change', lang: 'English',
    body: 'Assalamu alaikum {guardian}, the {batch} class on {date} will be held at {time}. — {institute}, {phone}' },
  { name: 'রুটিন পরিবর্তন (বাংলা)', kind: 'Routine Change', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {batch} ব্যাচের {date} তারিখের ক্লাস {time} সময়ে অনুষ্ঠিত হবে। — {institute}, {phone}' },
  { name: 'Guardian Meeting (English)', kind: 'Meeting', lang: 'English',
    body: 'Assalamu alaikum {guardian}, you are invited to a guardian meeting for {student} ({batch}) on {date} at {time}. — {institute}, {phone}' },
  { name: 'অভিভাবক সভা (বাংলা)', kind: 'Meeting', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {student} ({batch})-এর অভিভাবক সভায় {date} তারিখে {time} সময়ে আপনাকে আমন্ত্রণ জানানো হচ্ছে। — {institute}, {phone}' },
  { name: 'Homework (English)', kind: 'Homework', lang: 'English',
    body: 'Assalamu alaikum {guardian}, homework for {student} ({batch}) is due on {due_date}. Please ensure it is completed. — {institute}' },
  { name: 'হোমওয়ার্ক (বাংলা)', kind: 'Homework', lang: 'Bengali',
    body: 'আসসালামু আলাইকুম {guardian}, {student} ({batch})-এর হোমওয়ার্ক {due_date} তারিখে জমা দিতে হবে। অনুগ্রহ করে সম্পন্ন করা নিশ্চিত করুন। — {institute}' },
];
/** Seed the BN+EN defaults once per institute (setup / demo / first use). */
export function ensureMessageTemplates(db: Db, instituteId: string): { created: number; total: number } {
  requireInstitute(instituteId);
  if (!tableExists(db, 'message_templates')) return { created: 0, total: 0 };
  const existing = scopedRows(db, 'message_templates', instituteId);
  const have = new Set(existing.map((r) => `${r.kind}|${r.lang}`));
  let created = 0;
  for (const t of DEFAULT_MESSAGE_TEMPLATES) {
    if (have.has(`${t.kind}|${t.lang}`)) continue;
    insertRow(db, 'message_templates', instituteId, { ...t, status: 'Active' });
    created++;
  }
  return { created, total: existing.length + created };
}
/** Bulk copy list: one rendered message per recipient, guardian phone first. */
export function buildCopyList(templateBody: unknown,
  recipients: { phone?: unknown; values?: Record<string, unknown> }[]): { text: string; count: number } {
  const lines = recipients.map((r) => {
    const msg = renderMessageTemplate(templateBody, r.values ?? {});
    const phone = String(r.phone ?? '').trim();
    return phone ? `${phone}\t${msg}` : msg;
  }).filter((l) => l.trim());
  return { text: lines.join('\n'), count: lines.length };
}

// --- 3. Progress report (longitudinal, guardian-facing data) ---------------
export function progressReport(db: Db, opts: {
  instituteId: string; studentId: string; from?: string; to?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const from = opts.from ? assertDate(opts.from, 'from') : null;
  const to = opts.to ? assertDate(opts.to, 'to') : null;
  const inRange = (date: unknown): boolean => {
    const d = String(date ?? '').slice(0, 10);
    return (!from || d >= from) && (!to || d <= to);
  };
  const att = scopedRows(db, 'attendance', instituteId,
    "person_type='Student' AND person_id=?", [opts.studentId]).filter((r) => inRange(r.date));
  const attCounts: Record<string, number> = { Present: 0, Absent: 0, Late: 0, Leave: 0, Excused: 0 };
  for (const r of att) if (String(r.status) in attCounts) attCounts[String(r.status)]++;
  const attTotal = att.length;
  const perf = studentPerformance(db, { instituteId, studentId: opts.studentId });
  // Exam-by-exam trend with merit position where the exam has results.
  const examRows = scopedRows(db, 'marks', instituteId, 'student_id=?', [opts.studentId]);
  const examsById = new Map(scopedRows(db, 'exams', instituteId).map((e) => [String(e.id), e]));
  const exams = examRows
    .map((m) => {
      const exam = examsById.get(String(m.exam_id));
      if (!exam || !inRange(exam.date)) return null;
      const c = computeMarkTotal(m, { fullMarks: exam.full_marks, passMarks: exam.pass_marks,
        negativePerWrong: exam.negative_mark });
      let merit: number | null = null;
      try {
        const results = examResults(db, { instituteId, examId: String(exam.id) }).results;
        const mine = results.find((r: Row) => String(r.student_id) === String(opts.studentId));
        merit = mine ? Number(mine.merit ?? mine.rank ?? 0) || null : null;
      } catch { merit = null; }
      return { examId: String(exam.id), examName: exam.name ?? null, date: exam.date ?? null,
        subjectId: exam.subject_id ?? null, obtained: c.total, fullMarks: Number(exam.full_marks ?? 0),
        pct: c.pct, grade: c.pct === null ? null : letterGrade(c.pct), absent: c.absent, merit };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
  const invoices = scopedRows(db, 'invoices', instituteId, 'student_id=?', [opts.studentId])
    .filter((i) => String(i.status) !== 'Cancelled');
  const billed = invoices.reduce((s, i) => s + Number(i.amount ?? 0) - Number(i.discount ?? 0) + Number(i.fine ?? 0), 0);
  const paid = invoices.reduce((s, i) => s + Number(i.paid ?? 0), 0);
  const enrollments = scopedRows(db, 'enrollments', instituteId, 'student_id=?', [opts.studentId]);
  const batchNames = nameMap(db, 'batches', instituteId);
  const remarks = scopedRows(db, 'report_remarks', instituteId, 'student_id=?', [opts.studentId])
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  const subjects = perf.subjects;
  return {
    student, from, to,
    batches: enrollments.filter((e) => e.status === 'Active')
      .map((e) => ({ batchId: e.batch_id, batchName: batchNames.get(String(e.batch_id)) ?? null,
        roll: e.roll ?? student.roll ?? null, admissionId: e.admission_id ?? null })),
    attendance: { ...attCounts, total: attTotal,
      presentPct: attTotal ? round2(((attCounts.Present + attCounts.Late) / attTotal) * 100) : null },
    overallPct: perf.overallPct, examsTaken: exams.length, exams,
    subjects, bestSubject: subjects.length ? subjects[subjects.length - 1] : null,
    weakestSubject: subjects.length ? subjects[0] : null,
    weakSubjects: perf.weakSubjects, strongSubjects: perf.strongSubjects,
    weakTopics: perf.weakTopics, improvement: perf.improvement,
    assignments: perf.assignments, mcq: perf.mcq,
    fees: { billed, paid, due: Math.max(billed - paid, 0), invoices: invoices.length },
    remark: remarks[0] ?? null,
  };
}
export function batchProgress(db: Db, opts: {
  instituteId: string; batchId: string; from?: string; to?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const enrolled = activeEnrollments(db, instituteId, 'batch_id=?', [opts.batchId]);
  const rows = enrolled.map((e) => {
    const p = progressReport(db, { instituteId, studentId: String(e.student_id), from: opts.from, to: opts.to });
    return { studentId: String(e.student_id), studentName: p.student.name ?? null,
      roll: e.roll ?? p.student.roll ?? null, attendancePct: p.attendance.presentPct,
      overallPct: p.overallPct, examsTaken: p.examsTaken, feeDue: p.fees.due,
      weakestSubject: p.weakestSubject?.subjectName ?? null };
  }).sort((a, b) => (b.overallPct ?? -1) - (a.overallPct ?? -1));
  const avg = (xs: (number | null)[]): number | null => {
    const v = xs.filter((x): x is number => x !== null && x !== undefined);
    return v.length ? round2(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  return { batch, from: opts.from ?? null, to: opts.to ?? null, students: rows,
    summary: { students: rows.length, avgAttendancePct: avg(rows.map((r) => r.attendancePct)),
      avgOverallPct: avg(rows.map((r) => r.overallPct)),
      totalFeeDue: rows.reduce((s, r) => s + r.feeDue, 0) } };
}
export function saveReportRemark(db: Db, opts: {
  instituteId: string; studentId: string; periodLabel?: string; from?: string; to?: string;
  teacherId?: string; remark: string; guardianSignature?: boolean;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const periodLabel = String(opts.periodLabel ?? '').trim()
    || `${opts.from ?? ''} – ${opts.to ?? ''}`.trim();
  const existing = scopedRows(db, 'report_remarks', instituteId,
    'student_id=? AND period_label=?', [opts.studentId, periodLabel])[0];
  const data = { student_id: opts.studentId, period_label: periodLabel,
    from_date: opts.from ?? null, to_date: opts.to ?? null, teacher_id: opts.teacherId ?? null,
    remark: String(opts.remark ?? ''), guardian_signature: opts.guardianSignature === false ? 0 : 1 };
  if (existing) { updateRow(db, 'report_remarks', String(existing.id), data); return { ...existing, ...data }; }
  const id = insertRow(db, 'report_remarks', instituteId, data);
  return { id, ...data };
}

// --- 4. Exam seat plan + invigilation duty ---------------------------------
export interface SeatRoomInput { id?: string | null; name?: string; rows?: number; cols?: number; capacity?: number }
export function allocateSeats(
  students: { id: string; roll?: unknown; name?: unknown; batch_id?: unknown }[],
  rooms: SeatRoomInput[], strategy = 'Roll Order', seed: string | number = 'merqo',
): { allocations: Row[]; capacity: number } {
  if (!rooms.length) fail('NO_ROOMS', 'At least one exam room is required for a seat plan');
  const roomSeats = rooms.map((room, ri) => {
    const cols = Math.max(1, Math.trunc(Number(room.cols ?? 0)) || 0);
    const rows = Math.max(1, Math.trunc(Number(room.rows ?? 0)) || 0);
    const capacity = Math.max(0, Math.trunc(Number(room.capacity ?? 0)) || (rows && cols ? rows * cols : 0));
    if (!capacity) fail('ROOM_CAPACITY', `Room ${room.name ?? ri + 1} needs rows x columns or a capacity`);
    const c = cols || Math.ceil(Math.sqrt(capacity));
    return { room, capacity, cols: c, rows: rows || Math.ceil(capacity / c) };
  });
  const capacity = roomSeats.reduce((s, r) => s + r.capacity, 0);
  if (students.length > capacity) {
    fail('SEAT_CAPACITY', `${students.length} students but only ${capacity} seats in the selected rooms`);
  }
  let ordered = [...students];
  if (strategy === 'Shuffled') ordered = shuffleSeeded(ordered, seed);
  else if (strategy === 'Mixed Batch') {
    const groups = new Map<string, typeof ordered>();
    for (const s of ordered) {
      const k = String(s.batch_id ?? '(none)');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(s);
    }
    for (const g of groups.values()) g.sort((a, b) => String(a.roll ?? '').localeCompare(String(b.roll ?? ''), undefined, { numeric: true }));
    ordered = [];
    let added = true;
    while (added) {
      added = false;
      for (const g of groups.values()) { const next = g.shift(); if (next) { ordered.push(next); added = true; } }
    }
  } else {
    ordered.sort((a, b) => String(a.roll ?? '').localeCompare(String(b.roll ?? ''), undefined, { numeric: true })
      || String(a.name ?? '').localeCompare(String(b.name ?? '')));
  }
  const allocations: Row[] = [];
  let idx = 0;
  for (const { room, capacity: cap, cols } of roomSeats) {
    for (let seat = 0; seat < cap && idx < ordered.length; seat++, idx++) {
      const rowNo = Math.floor(seat / cols) + 1, colNo = (seat % cols) + 1;
      allocations.push({ student_id: ordered[idx].id, batch_id: ordered[idx].batch_id ?? null,
        room_id: room.id ?? null, room_name: room.name ?? null,
        seat_label: `${String.fromCharCode(64 + Math.min(rowNo, 26))}${colNo}`,
        row_no: rowNo, col_no: colNo });
    }
  }
  return { allocations, capacity };
}
export function generateSeatPlan(db: Db, opts: {
  instituteId: string; examId: string; rooms?: SeatRoomInput[];
  strategy?: string; seed?: string; name?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  const studentsById = new Map(scopedRows(db, 'students', instituteId).map((s) => [String(s.id), s]));
  const seen = new Set<string>(); const roster: Row[] = [];
  const addStudent = (studentId: string, batchId: unknown, roll: unknown) => {
    if (seen.has(studentId) || !studentsById.has(studentId)) return;
    seen.add(studentId);
    roster.push({ id: studentId, name: studentsById.get(studentId)?.name ?? null,
      roll: roll ?? studentsById.get(studentId)?.roll ?? null, batch_id: batchId ?? null });
  };
  const enrollments = exam.batch_id
    ? activeEnrollments(db, instituteId, 'batch_id=?', [String(exam.batch_id)])
    : activeEnrollments(db, instituteId, '1=1', []);
  for (const e of enrollments) addStudent(String(e.student_id), e.batch_id, e.roll);
  // Open model-test registrations sit the same exam (external students).
  for (const r of scopedRows(db, 'model_test_registrations', instituteId,
    "exam_id=? AND status IN ('Registered','Attended','Converted')", [opts.examId])) {
    if (r.student_id) addStudent(String(r.student_id), exam.batch_id ?? null, r.roll);
  }
  let rooms = opts.rooms ?? [];
  if (!rooms.length && exam.room_id) {
    const room = scopedRows(db, 'classrooms', instituteId, 'id=?', [String(exam.room_id)])[0];
    if (room) rooms = [{ id: String(room.id), name: String(room.name ?? 'Room'),
      capacity: Number(room.capacity ?? 0) || roster.length }];
  }
  if (!rooms.length) rooms = [{ name: 'Main Hall', capacity: Math.max(roster.length, 1) }];
  const strategy = opts.strategy ?? 'Roll Order';
  const seed = String(opts.seed ?? opts.examId);
  const { allocations, capacity } = allocateSeats(roster as any, rooms, strategy, seed);
  return tx(db, () => {
    const planId = insertRow(db, 'seat_plans', instituteId, {
      name: opts.name ?? `${exam.name ?? 'Exam'} — Seat Plan`, exam_id: opts.examId,
      strategy, seed, rooms_json: JSON.stringify(rooms), status: 'Final' });
    const saved = allocations.map((a) => {
      const id = insertRow(db, 'seat_allocations', instituteId,
        { ...a, plan_id: planId, exam_id: opts.examId });
      return { id, ...a, student_name: studentsById.get(String(a.student_id))?.name ?? null,
        roll: roster.find((r) => r.id === a.student_id)?.roll ?? null };
    });
    return { planId, exam, strategy, seed, capacity, seated: saved.length, allocations: saved };
  });
}
export function assignExamDuty(db: Db, opts: {
  instituteId: string; examId: string; teacherId: string;
  roomId?: string; roomName?: string; role?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  fetchScoped(db, 'teachers', instituteId, opts.teacherId, 'Teacher');
  if (opts.roomId) fetchScoped(db, 'classrooms', instituteId, String(opts.roomId), 'Room');
  const conflicts: string[] = [];
  const sameExam = scopedRows(db, 'exam_duties', instituteId,
    "exam_id=? AND teacher_id=? AND status<>'Cancelled'", [opts.examId, opts.teacherId]);
  if (sameExam.length) conflicts.push('Teacher already has a duty in this exam');
  const examDate = String(exam.date ?? '').slice(0, 10);
  if (examDate) {
    const leave = scopedRows(db, 'leave_records', instituteId,
      "person_type='Teacher' AND person_id=? AND status='Approved'", [opts.teacherId])
      .filter((l) => String(l.from_date ?? '') <= examDate && String(l.to_date ?? '') >= examDate);
    if (leave.length) conflicts.push('Teacher is on approved leave on the exam date');
    const start = timeToMinutes(exam.start_time);
    if (start !== null) {
      const end = start + Math.max(Number(exam.duration_min ?? 60), 1);
      const weekday = weekdayOf(examDate);
      const clash = scopedRows(db, 'routines', instituteId, 'teacher_id=?', [opts.teacherId])
        .filter((r) => String(r.status ?? 'Scheduled') === 'Scheduled'
          && (String(r.date_override ?? '').slice(0, 10) === examDate
            || (!r.date_override && String(r.day) === weekday)))
        .some((r) => {
          const s = timeToMinutes(r.start_time), e = timeToMinutes(r.end_time);
          return s !== null && e !== null && timesOverlap(start, end, s, e);
        });
      if (clash) conflicts.push('Teacher has a class at the exam time');
      const otherDuties = scopedRows(db, 'exam_duties', instituteId,
        "teacher_id=? AND status<>'Cancelled'", [opts.teacherId])
        .filter((d) => String(d.exam_id) !== String(opts.examId));
      for (const d of otherDuties) {
        const other = scopedRows(db, 'exams', instituteId, 'id=?', [String(d.exam_id)])[0];
        if (!other || String(other.date ?? '').slice(0, 10) !== examDate) continue;
        const os = timeToMinutes(other.start_time);
        if (os === null) continue;
        const oe = os + Math.max(Number(other.duration_min ?? 60), 1);
        if (timesOverlap(start, end, os, oe)) {
          conflicts.push('Teacher already has invigilation duty in another exam at this time');
          break;
        }
      }
    }
  }
  if (conflicts.length) fail('DUTY_CONFLICT', conflicts.join('; '));
  const id = insertRow(db, 'exam_duties', instituteId, { exam_id: opts.examId,
    room_id: opts.roomId ?? exam.room_id ?? null, room_name: opts.roomName ?? null,
    teacher_id: opts.teacherId, role: opts.role ?? 'Invigilator', status: 'Assigned' });
  return { id, examId: opts.examId, teacherId: opts.teacherId, conflicts: [] };
}
export function dutyChart(db: Db, opts: { instituteId: string; examId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  const teachers = nameMap(db, 'teachers', instituteId);
  const rooms = nameMap(db, 'classrooms', instituteId);
  const duties = scopedRows(db, 'exam_duties', instituteId, 'exam_id=?', [opts.examId])
    .map((d) => ({ ...d, teacher_name: teachers.get(String(d.teacher_id)) ?? null,
      room_label: d.room_name ?? rooms.get(String(d.room_id)) ?? null }));
  return { exam, duties };
}

// --- 5. Barcode admit entry (Code 39, keyboard-wedge scanner) --------------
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
export function normalizeAdmitCode(raw: unknown): string {
  return toLatinDigits(raw).trim().replace(/^\*|\*$/g, '').toUpperCase();
}
/** Code 39 modules ('1' = bar) with mod-43 checksum; payload stays plain text. */
export function code39Encode(payloadRaw: unknown): { payload: string; checksum: string; modules: string } {
  const payload = normalizeAdmitCode(payloadRaw);
  if (!payload) fail('INVALID_CODE', 'Barcode payload is empty');
  for (const ch of payload) {
    if (!(ch in CODE39_PATTERNS) || ch === '*') fail('INVALID_CODE', `Character "${ch}" cannot be printed in a Code 39 barcode`);
  }
  const checksum = CODE39_VALUES[[...payload]
    .reduce((s, ch) => s + CODE39_VALUES.indexOf(ch), 0) % 43];
  const chars = ['*', ...payload, checksum, '*'];
  const modules = chars.map((ch) => {
    const pattern = CODE39_PATTERNS[ch];
    return [...pattern].map((wide, i) => {
      const width = wide === '1' ? 3 : 1;
      return (i % 2 === 0 ? '1' : '0').repeat(width);
    }).join('');
  }).join('0');
  return { payload, checksum, modules };
}
export function code39Decode(modules: string): string {
  const runs: { bit: string; len: number }[] = [];
  for (const bit of String(modules ?? '')) {
    if (bit !== '0' && bit !== '1') fail('INVALID_CODE', 'Barcode modules must be 0/1');
    const last = runs[runs.length - 1];
    if (last && last.bit === bit) last.len++; else runs.push({ bit, len: 1 });
  }
  const byPattern = new Map(Object.entries(CODE39_PATTERNS).map(([ch, p]) => [p, ch]));
  const chars: string[] = [];
  let i = 0;
  while (i < runs.length) {
    if (runs[i].bit !== '1' || i + 9 > runs.length) fail('INVALID_CODE', 'Malformed barcode');
    const pattern = runs.slice(i, i + 9).map((r) => (r.len >= 2 ? '1' : '0')).join('');
    const ch = byPattern.get(pattern);
    if (!ch) fail('INVALID_CODE', 'Unknown barcode character pattern');
    chars.push(ch as string); i += 9;
    if (i < runs.length) { // inter-character gap (single narrow space)
      if (runs[i].bit !== '0') fail('INVALID_CODE', 'Malformed barcode gap');
      i++;
    }
  }
  if (chars.length < 4 || chars[0] !== '*' || chars[chars.length - 1] !== '*') {
    fail('INVALID_CODE', 'Barcode is missing start/stop characters');
  }
  const payload = chars.slice(1, -2).join('');
  const checksum = chars[chars.length - 2];
  const expected = CODE39_VALUES[[...payload]
    .reduce((s, ch) => s + CODE39_VALUES.indexOf(ch), 0) % 43];
  if (checksum !== expected) fail('INVALID_CODE', 'Barcode checksum does not match');
  return payload;
}
export const admitCodeFor = (enrollment: Row | null, student: Row | null): string =>
  normalizeAdmitCode(enrollment?.admission_id ?? student?.roll ?? '');
export function scanAdmitEntry(db: Db, opts: {
  instituteId: string; code: string; examId?: string; batchId?: string;
  date?: string; source?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const code = normalizeAdmitCode(opts.code);
  if (!code) return { ok: false, status: 'unknown', code, message: 'Empty code' };
  const exam = opts.examId ? fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam') : null;
  const date = opts.date ? assertDate(opts.date, 'entry date')
    : String(exam?.date ?? '').slice(0, 10) || todayLocal();
  const enrollments = scopedRows(db, 'enrollments', instituteId)
    .filter((e) => normalizeAdmitCode(e.admission_id) === code);
  let enrollment: Row | null = enrollments.find((e) => e.status === 'Active') ?? enrollments[0] ?? null;
  let student: Row | null = null;
  if (enrollment) {
    student = scopedRows(db, 'students', instituteId, 'id=?', [String(enrollment.student_id)])[0] ?? null;
  }
  if (!student && opts.examId) {
    const reg = scopedRows(db, 'model_test_registrations', instituteId, 'exam_id=?', [opts.examId])
      .find((r) => normalizeAdmitCode(r.roll) === code);
    if (reg?.student_id) {
      student = scopedRows(db, 'students', instituteId, 'id=?', [String(reg.student_id)])[0] ?? null;
      enrollment = null;
    }
  }
  if (!student) {
    const byRoll = scopedRows(db, 'students', instituteId)
      .filter((s) => normalizeAdmitCode(s.roll) === code && String(s.status) !== 'Archived');
    if (byRoll.length === 1) {
      student = byRoll[0];
      enrollment = activeEnrollments(db, instituteId, 'student_id=?', [String(student.id)])[0] ?? null;
    } else if (byRoll.length > 1) {
      return { ok: false, status: 'ambiguous', code,
        message: 'More than one student has this roll — scan the admission ID instead',
        matches: byRoll.map((s) => ({ id: s.id, name: s.name, roll: s.roll })) };
    }
  }
  if (!student) return { ok: false, status: 'unknown', code, message: 'Unknown code — no student found' };
  if (['Archived', 'Dropped', 'Transferred'].includes(String(student.status ?? 'Active'))) {
    return { ok: false, status: 'inactive', code, student,
      message: `Student is ${student.status} — entry not recorded` };
  }
  if (enrollment && String(enrollment.status) !== 'Active') {
    return { ok: false, status: 'inactive', code, student, enrollment,
      message: 'Enrollment is not active — entry not recorded' };
  }
  const batchId = opts.batchId ?? exam?.batch_id ?? enrollment?.batch_id ?? null;
  if (batchId && enrollment && String(enrollment.batch_id) !== String(batchId)) {
    return { ok: false, status: 'wrong-batch', code, student, enrollment,
      message: 'Student is not enrolled in this batch — entry not recorded' };
  }
  const prior = scopedRows(db, 'exam_entries', instituteId,
    "student_id=? AND date=? AND status='Entered'", [String(student.id), date])
    .filter((e) => (opts.examId ? String(e.exam_id) === String(opts.examId) : !e.exam_id));
  if (prior.length) {
    insertRow(db, 'exam_entries', instituteId, { exam_id: opts.examId ?? null,
      student_id: student.id, batch_id: batchId, code, date, entered_at: nowIso(),
      source: opts.source ?? 'Barcode Scan', status: 'Duplicate Scan' });
    return { ok: false, status: 'duplicate', duplicate: true, code, student, enrollment,
      message: 'Already entered — duplicate scan flagged' };
  }
  const entryId = insertRow(db, 'exam_entries', instituteId, { exam_id: opts.examId ?? null,
    student_id: student.id, batch_id: batchId, code, date, entered_at: nowIso(),
    source: opts.source ?? 'Barcode Scan', status: 'Entered' });
  let attendanceMarked = false;
  if (tableExists(db, 'attendance')) {
    bulkMarkAttendance(db, { instituteId, date, batchId: batchId ? String(batchId) : null,
      entries: [{ personId: String(student.id), status: 'Present', remarks: 'Barcode admit entry' }] });
    attendanceMarked = true;
  }
  return { ok: true, status: 'entered', code, entryId, student, enrollment, attendanceMarked, date };
}

// --- 6. Batch waitlist + capacity ------------------------------------------
export function capacityDashboard(db: Db, opts: { instituteId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batches = scopedRows(db, 'batches', instituteId)
    .filter((b) => !['Completed', 'Archived'].includes(String(b.status ?? 'Active')));
  const courseNames = nameMap(db, 'courses', instituteId);
  const rows = batches.map((b) => {
    const filled = activeCountInBatch(db, instituteId, String(b.id));
    const capacity = Number(b.capacity ?? 0);
    const waiting = scopedRows(db, 'waitlist', instituteId,
      "batch_id=? AND status='Waiting'", [String(b.id)]).length;
    const offered = scopedRows(db, 'waitlist', instituteId,
      "batch_id=? AND status='Offered'", [String(b.id)]).length;
    return { batchId: String(b.id), batchName: b.name ?? null,
      courseName: courseNames.get(String(b.course_id)) ?? null, status: b.status ?? null,
      filled, capacity, waiting, offered,
      seatsFree: capacity > 0 ? Math.max(capacity - filled, 0) : null,
      full: capacity > 0 && filled >= capacity,
      fillPct: capacity > 0 ? round2((filled / capacity) * 100) : null };
  }).sort((a, b) => (b.fillPct ?? -1) - (a.fillPct ?? -1));
  return { batches: rows, fullBatches: rows.filter((r) => r.full).length,
    totalWaiting: rows.reduce((s, r) => s + r.waiting, 0) };
}
export function joinWaitlist(db: Db, opts: {
  instituteId: string; batchId: string; studentId?: string; enquiryId?: string;
  name?: string; phone?: string; joinedOn?: string; notes?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  let name = String(opts.name ?? '').trim(), phone = String(opts.phone ?? '').trim();
  if (opts.studentId) {
    const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
    name = name || String(student.name ?? ''); phone = phone || String(student.phone ?? '');
    const existing = scopedRows(db, 'waitlist', instituteId,
      "batch_id=? AND student_id=? AND status IN ('Waiting','Offered')",
      [opts.batchId, opts.studentId])[0];
    if (existing) return { ...existing, duplicate: true };
    if (activeEnrollments(db, instituteId, 'student_id=? AND batch_id=?',
      [opts.studentId, opts.batchId]).length) {
      fail('ALREADY_ENROLLED', 'Student is already actively enrolled in this batch');
    }
  }
  if (opts.enquiryId) {
    const enquiry = fetchScoped(db, 'enquiries', instituteId, opts.enquiryId, 'Enquiry');
    name = name || String(enquiry.name ?? ''); phone = phone || String(enquiry.phone ?? '');
  }
  if (!name && !opts.studentId && !opts.enquiryId) fail('VALIDATION', 'Waitlist needs a student, enquiry or name');
  const queue = scopedRows(db, 'waitlist', instituteId,
    "batch_id=? AND status IN ('Waiting','Offered')", [opts.batchId]);
  const position = queue.reduce((m, r) => Math.max(m, Number(r.position ?? 0)), 0) + 1;
  const id = insertRow(db, 'waitlist', instituteId, { student_id: opts.studentId ?? null,
    enquiry_id: opts.enquiryId ?? null, name: name || null, phone: phone || null,
    batch_id: opts.batchId, position, joined_on: opts.joinedOn ?? todayLocal(),
    status: 'Waiting', notes: opts.notes ?? null });
  return { id, batchId: opts.batchId, batchName: batch.name ?? null, position, status: 'Waiting' };
}
export function expireWaitlistOffers(db: Db, opts: { instituteId: string; asOf?: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const asOf = opts.asOf ? assertDate(opts.asOf, 'asOf') : todayLocal();
  const expired = scopedRows(db, 'waitlist', instituteId, "status='Offered'")
    .filter((r) => r.offer_expires_on && String(r.offer_expires_on).slice(0, 10) < asOf);
  for (const r of expired) updateRow(db, 'waitlist', String(r.id), { status: 'Expired' });
  return { asOf, expired: expired.length, ids: expired.map((r) => String(r.id)) };
}
export function promoteWaitlist(db: Db, opts: {
  instituteId: string; batchId: string; waitlistId?: string; offerDays?: number; date?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  expireWaitlistOffers(db, { instituteId, asOf: opts.date ?? todayLocal() });
  // Outstanding offers reserve their seats: offering the last seat twice
  // would promise it to two families.
  const reserved = scopedRows(db, 'waitlist', instituteId,
    "batch_id=? AND status='Offered'", [opts.batchId])
    .filter((r) => String(r.id) !== String(opts.waitlistId ?? '')).length;
  assertCapacity(db, instituteId, batch, 1 + reserved);
  const queue = scopedRows(db, 'waitlist', instituteId,
    "batch_id=? AND status IN ('Waiting','Offered')", [opts.batchId])
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0)
      || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  const entry: Row | undefined = opts.waitlistId
    ? queue.find((r) => String(r.id) === String(opts.waitlistId))
    : queue[0];
  if (!entry) fail('WAITLIST_EMPTY', 'No waiting student to promote for this batch');
  const entryRow = entry as Row;
  const date = opts.date ? assertDate(opts.date, 'date') : todayLocal();
  if (!entryRow.student_id) {
    const expires = addDays(date, Math.max(Number(opts.offerDays ?? 3), 1));
    updateRow(db, 'waitlist', String(entryRow.id), { status: 'Offered', offer_expires_on: expires });
    return { promoted: false, offered: true, waitlistId: String(entryRow.id),
      name: entryRow.name ?? null, phone: entryRow.phone ?? null, offerExpiresOn: expires,
      message: 'Seat offered — create the student record, then promote again' };
  }
  if (activeEnrollments(db, instituteId, 'student_id=? AND batch_id=?',
      [String(entryRow.student_id), opts.batchId]).length) {
    fail('ALREADY_ENROLLED', 'Student is already actively enrolled in this batch');
  }
  return tx(db, () => {
    let admissionId: string | null = null;
    const prior = scopedRows(db, 'enrollments', instituteId, 'student_id=?', [String(entryRow.student_id)])
      .find((e) => e.admission_id);
    if (prior) admissionId = String(prior.admission_id);
    else {
      const taken = new Set(scopedRows(db, 'enrollments', instituteId)
        .map((e) => String(e.admission_id ?? '')));
      let n = taken.size + 1;
      while (taken.has(`ADM-${String(n).padStart(4, '0')}`)) n++;
      admissionId = `ADM-${String(n).padStart(4, '0')}`;
    }
    const student = fetchScoped(db, 'students', instituteId, String(entryRow.student_id), 'Student');
    const enrollmentId = insertRow(db, 'enrollments', instituteId, {
      student_id: entryRow.student_id, course_id: batch.course_id ?? null, batch_id: opts.batchId,
      session_id: batch.session_id ?? null, admission_id: admissionId,
      roll: student.roll ?? null, enrolled_on: date, discount_pct: 0, status: 'Active' });
    updateRow(db, 'waitlist', String(entryRow.id), { status: 'Admitted' });
    return { promoted: true, offered: false, waitlistId: String(entryRow.id),
      studentId: String(entryRow.student_id), enrollmentId, admissionId };
  });
}

// --- 7. Homework / class diary + 22. syllabus coverage ---------------------
export function upsertClassDiary(db: Db, opts: {
  instituteId: string; batchId: string; date: string; subjectId?: string;
  teacherId?: string; chapterId?: string; topicTaught?: string; homework?: string;
  homeworkDue?: string; nextTopic?: string; remarks?: string; forceNew?: boolean;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const date = assertDate(opts.date, 'diary date');
  const data = { batch_id: opts.batchId, date, subject_id: opts.subjectId ?? null,
    teacher_id: opts.teacherId ?? null, chapter_id: opts.chapterId ?? null,
    topic_taught: opts.topicTaught ?? null, homework: opts.homework ?? null,
    homework_due: opts.homeworkDue ?? null, next_topic: opts.nextTopic ?? null,
    remarks: opts.remarks ?? null };
  const existing = scopedRows(db, 'class_diary', instituteId, 'batch_id=? AND date=?',
    [opts.batchId, date]).filter((r) => String(r.subject_id ?? '') === String(opts.subjectId ?? ''));
  if (existing.length && !opts.forceNew) {
    updateRow(db, 'class_diary', String(existing[0].id), data);
    return { id: String(existing[0].id), ...data, duplicate: true,
      warning: 'A diary entry already existed for this batch/date/subject — it was updated, not duplicated' };
  }
  const id = insertRow(db, 'class_diary', instituteId, data);
  return { id, ...data, duplicate: false, warning: null };
}
export function classDiaryWeek(db: Db, opts: {
  instituteId: string; batchId: string; from: string; to: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const subjects = nameMap(db, 'subjects', instituteId);
  const chapters = nameMap(db, 'chapters', instituteId);
  const teachers = nameMap(db, 'teachers', instituteId);
  const entries = scopedRows(db, 'class_diary', instituteId,
    'batch_id=? AND date>=? AND date<=?', [opts.batchId, assertDate(opts.from, 'from'), assertDate(opts.to, 'to')])
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((r): Row => ({ ...r, subject_name: subjects.get(String(r.subject_id)) ?? null,
      chapter_name: chapters.get(String(r.chapter_id)) ?? null,
      teacher_name: teachers.get(String(r.teacher_id)) ?? null }));
  return { batch, from: opts.from, to: opts.to, entries,
    homeworkSet: entries.filter((e) => String(e.homework ?? '').trim()).length };
}
export function syllabusCoverage(db: Db, opts: {
  instituteId: string; batchId: string; subjectId?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const diary = scopedRows(db, 'class_diary', instituteId, 'batch_id=?', [opts.batchId]);
  const subjectIds = opts.subjectId ? [opts.subjectId]
    : [...new Set([batch.subject_id, ...diary.map((d) => d.subject_id)].filter(Boolean).map(String))];
  const subjects = nameMap(db, 'subjects', instituteId);
  const bySubject = subjectIds.map((subjectId) => {
    const chapters = scopedRows(db, 'chapters', instituteId, 'subject_id=?', [subjectId])
      .sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0));
    const coveredIds = new Set(diary
      .filter((d) => String(d.subject_id ?? subjectId) === subjectId && d.chapter_id)
      .map((d) => String(d.chapter_id)));
    const covered = chapters.filter((c) => coveredIds.has(String(c.id)));
    const remaining = chapters.filter((c) => !coveredIds.has(String(c.id)));
    return { subjectId, subjectName: subjects.get(subjectId) ?? null,
      totalChapters: chapters.length, coveredChapters: covered.length,
      coveragePct: chapters.length ? round2((covered.length / chapters.length) * 100) : null,
      covered: covered.map((c) => ({ id: String(c.id), name: c.name })),
      remaining: remaining.map((c) => ({ id: String(c.id), name: c.name })),
      diaryEntries: diary.filter((d) => String(d.subject_id ?? '') === subjectId).length };
  });
  const total = bySubject.reduce((s, x) => s + x.totalChapters, 0);
  const coveredTotal = bySubject.reduce((s, x) => s + x.coveredChapters, 0);
  return { batch, subjects: bySubject, totalChapters: total, coveredChapters: coveredTotal,
    coveragePct: total ? round2((coveredTotal / total) * 100) : null,
    diaryEntries: diary.length };
}

// --- 9. Absence streaks / at-risk ------------------------------------------
export function absenceStreaks(db: Db, opts: {
  instituteId: string; batchId?: string; minStreak?: number;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const minStreak = Math.max(Number(opts.minStreak ?? 3), 1);
  const rows = scopedRows(db, 'attendance', instituteId, "person_type='Student'")
    .filter((r) => !opts.batchId || String(r.batch_id ?? '') === String(opts.batchId))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const byStudent = new Map<string, Row[]>();
  for (const r of rows) {
    const k = String(r.person_id);
    if (!byStudent.has(k)) byStudent.set(k, []);
    byStudent.get(k)!.push(r);
  }
  const students = new Map(scopedRows(db, 'students', instituteId).map((s) => [String(s.id), s]));
  const batchNames = nameMap(db, 'batches', instituteId);
  const atRisk: Row[] = [];
  for (const [studentId, records] of byStudent) {
    // Streak counts consecutive class-day records, not calendar days, so
    // weekends/holidays with no class never break or inflate a streak.
    let streak = 0;
    for (let i = records.length - 1; i >= 0; i--) {
      if (String(records[i].status) === 'Absent') streak++; else break;
    }
    if (streak < minStreak) continue;
    const student = students.get(studentId);
    if (!student || String(student.status) === 'Archived') continue;
    const lastPresent = [...records].reverse()
      .find((r) => ['Present', 'Late'].includes(String(r.status)));
    atRisk.push({ studentId, studentName: student.name ?? null, roll: student.roll ?? null,
      guardianPhone: student.guardian_phone ?? student.phone ?? null,
      batchId: records[records.length - 1].batch_id ?? null,
      batchName: batchNames.get(String(records[records.length - 1].batch_id)) ?? null,
      streak, absentTotal: records.filter((r) => r.status === 'Absent').length,
      lastPresentDate: lastPresent?.date ?? null,
      lastAbsentDate: records[records.length - 1].date ?? null });
  }
  atRisk.sort((a, b) => b.streak - a.streak);
  let atRiskByMarks: Row[] = [];
  try { atRiskByMarks = cohortPerformance(db, { instituteId, batchId: opts.batchId ?? null }).atRisk; }
  catch { atRiskByMarks = []; }
  return { minStreak, students: atRisk, count: atRisk.length, atRiskByMarks };
}

// --- 8. Teacher substitution planner ---------------------------------------
function teacherBusyAt(db: Db, instituteId: string, teacherId: string,
  date: string, start: number, end: number, excludeRoutineId?: string): string | null {
  const leave = scopedRows(db, 'leave_records', instituteId,
    "person_type='Teacher' AND person_id=? AND status='Approved'", [teacherId])
    .filter((l) => String(l.from_date ?? '') <= date && String(l.to_date ?? '') >= date);
  if (leave.length) return 'On approved leave';
  const weekday = weekdayOf(date);
  const clash = scopedRows(db, 'routines', instituteId, 'teacher_id=?', [teacherId])
    .filter((r) => String(r.id) !== String(excludeRoutineId ?? '')
      && String(r.status ?? 'Scheduled') === 'Scheduled'
      && (String(r.date_override ?? '').slice(0, 10) === date
        || (!r.date_override && String(r.day) === weekday)))
    .some((r) => {
      const s = timeToMinutes(r.start_time), e = timeToMinutes(r.end_time);
      return s !== null && e !== null && timesOverlap(start, end, s, e);
    });
  if (clash) return 'Teaching another class at that time';
  const subClash = scopedRows(db, 'substitutions', instituteId,
    "substitute_teacher_id=? AND date=? AND status IN ('Planned','Confirmed')", [teacherId, date])
    .some((r) => {
      const s = timeToMinutes(r.start_time), e = timeToMinutes(r.end_time);
      return s === null || e === null || timesOverlap(start, end, s, e);
    });
  if (subClash) return 'Already substituting at that time';
  return null;
}
export function substitutionCandidates(db: Db, opts: {
  instituteId: string; date: string; routineId?: string;
  startTime?: string; endTime?: string; subjectId?: string; batchId?: string;
  absentTeacherId?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const date = assertDate(opts.date, 'substitution date');
  const routine = opts.routineId
    ? fetchScoped(db, 'routines', instituteId, opts.routineId, 'Routine') : null;
  const startTime = opts.startTime ?? routine?.start_time ?? '16:00';
  const endTime = opts.endTime ?? routine?.end_time ?? '17:30';
  const start = timeToMinutes(startTime), end = timeToMinutes(endTime);
  if (start === null || end === null || end <= start) fail('INVALID_TIME', 'Substitution needs a valid start/end time');
  const subjectId = opts.subjectId ?? routine?.subject_id ?? null;
  const batchId = opts.batchId ?? routine?.batch_id ?? null;
  const absentTeacherId = opts.absentTeacherId ?? routine?.teacher_id ?? null;
  const subjectName = subjectId
    ? String(scopedRows(db, 'subjects', instituteId, 'id=?', [String(subjectId)])[0]?.name ?? '') : '';
  const batch = batchId ? scopedRows(db, 'batches', instituteId, 'id=?', [String(batchId)])[0] : null;
  const routines = scopedRows(db, 'routines', instituteId)
    .filter((r) => String(r.status ?? 'Scheduled') === 'Scheduled');
  const workload = new Map<string, number>();
  const teachesSubject = new Set<string>();
  for (const r of routines) {
    const s = timeToMinutes(r.start_time), e = timeToMinutes(r.end_time);
    if (r.teacher_id && s !== null && e !== null && e > s) {
      workload.set(String(r.teacher_id), (workload.get(String(r.teacher_id)) ?? 0) + (e - s));
    }
    if (subjectId && String(r.subject_id) === String(subjectId) && r.teacher_id) {
      teachesSubject.add(String(r.teacher_id));
    }
  }
  const candidates: Row[] = [], unavailable: Row[] = [];
  for (const t of scopedRows(db, 'teachers', instituteId)) {
    if (String(t.status ?? 'Active') === 'Inactive') continue;
    if (absentTeacherId && String(t.id) === String(absentTeacherId)) continue;
    const busy = teacherBusyAt(db, instituteId, String(t.id), date, start as number, end as number, opts.routineId);
    const subjectMatch = teachesSubject.has(String(t.id))
      || (subjectName && String(t.specialization ?? '').toLowerCase().includes(subjectName.toLowerCase()));
    const assistant = batch && String(batch.assistant_id ?? '') === String(t.id);
    const entry = { teacherId: String(t.id), teacherName: t.name ?? null,
      specialization: t.specialization ?? null, subjectMatch: !!subjectMatch,
      batchAssistant: !!assistant, weeklyMinutes: workload.get(String(t.id)) ?? 0,
      reason: busy ?? (subjectMatch ? 'Teaches this subject'
        : assistant ? 'Assistant teacher of this batch' : 'Free at that time') };
    if (busy) unavailable.push(entry); else candidates.push(entry);
  }
  candidates.sort((a, b) => Number(b.subjectMatch) - Number(a.subjectMatch)
    || Number(b.batchAssistant) - Number(a.batchAssistant)
    || a.weeklyMinutes - b.weeklyMinutes);
  return { date, startTime, endTime, subjectId, batchId, absentTeacherId,
    routine, candidates, unavailable };
}
export function assignSubstitution(db: Db, opts: {
  instituteId: string; date: string; routineId?: string; batchId?: string;
  subjectId?: string; absentTeacherId: string; substituteTeacherId: string;
  startTime?: string; endTime?: string; status?: string; notes?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const date = assertDate(opts.date, 'substitution date');
  if (String(opts.absentTeacherId) === String(opts.substituteTeacherId)) {
    fail('VALIDATION', 'Substitute must be a different teacher');
  }
  fetchScoped(db, 'teachers', instituteId, String(opts.absentTeacherId), 'Teacher');
  fetchScoped(db, 'teachers', instituteId, String(opts.substituteTeacherId), 'Teacher');
  if (opts.batchId) fetchScoped(db, 'batches', instituteId, String(opts.batchId), 'Batch');
  if (opts.subjectId) fetchScoped(db, 'subjects', instituteId, String(opts.subjectId), 'Subject');
  if (opts.status && !['Planned', 'Confirmed', 'Completed', 'Cancelled'].includes(opts.status)) {
    fail('INVALID_STATUS', `Unknown substitution status "${opts.status}"`);
  }
  const routine = opts.routineId
    ? fetchScoped(db, 'routines', instituteId, opts.routineId, 'Routine') : null;
  const startTime = opts.startTime ?? routine?.start_time ?? null;
  const endTime = opts.endTime ?? routine?.end_time ?? null;
  const start = timeToMinutes(startTime), end = timeToMinutes(endTime);
  if (start !== null && end !== null) {
    const busy = teacherBusyAt(db, instituteId, String(opts.substituteTeacherId),
      date, start, end, opts.routineId);
    if (busy) fail('SUBSTITUTION_CONFLICT', `Substitute unavailable: ${busy}`);
  }
  const id = insertRow(db, 'substitutions', instituteId, { date,
    routine_id: opts.routineId ?? null, batch_id: opts.batchId ?? routine?.batch_id ?? null,
    subject_id: opts.subjectId ?? routine?.subject_id ?? null,
    absent_teacher_id: opts.absentTeacherId, substitute_teacher_id: opts.substituteTeacherId,
    start_time: startTime, end_time: endTime,
    status: opts.status ?? 'Confirmed', notes: opts.notes ?? null });
  return { id, date, substituteTeacherId: opts.substituteTeacherId,
    payrollNote: 'Confirmed substituted classes count for the substitute in Per Class payroll' };
}
export function substitutionsForDate(db: Db, opts: { instituteId: string; date?: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const date = opts.date ? assertDate(opts.date, 'date') : todayLocal();
  const teachers = nameMap(db, 'teachers', instituteId);
  const batches = nameMap(db, 'batches', instituteId);
  const subjects = nameMap(db, 'subjects', instituteId);
  const rows = scopedRows(db, 'substitutions', instituteId, 'date=?', [date])
    .map((r) => ({ ...r, absent_teacher_name: teachers.get(String(r.absent_teacher_id)) ?? null,
      substitute_teacher_name: teachers.get(String(r.substitute_teacher_id)) ?? null,
      batch_name: batches.get(String(r.batch_id)) ?? null,
      subject_name: subjects.get(String(r.subject_id)) ?? null }));
  return { date, substitutions: rows, count: rows.length };
}
export function substitutionClassCount(db: Db, opts: {
  instituteId: string; teacherId: string; period: string;
}): { teacherId: string; period: string; classes: number } {
  const instituteId = requireInstitute(opts.instituteId);
  const classes = scopedRows(db, 'substitutions', instituteId,
    "substitute_teacher_id=? AND status IN ('Confirmed','Completed')", [opts.teacherId])
    .filter((r) => String(r.date ?? '').slice(0, 7) === opts.period).length;
  return { teacherId: opts.teacherId, period: opts.period, classes };
}

// --- 12. Guardian meetings --------------------------------------------------
export function generateMeetingSlots(db: Db, opts: {
  instituteId: string; meetingId: string; studentIds?: string[];
  startTime?: string; minutesPer?: number;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const meeting = fetchScoped(db, 'meetings', instituteId, opts.meetingId, 'Meeting');
  let studentIds = opts.studentIds ?? [];
  if (!studentIds.length && meeting.batch_id) {
    studentIds = activeEnrollments(db, instituteId, 'batch_id=?', [String(meeting.batch_id)])
      .map((e) => String(e.student_id));
  }
  if (!studentIds.length) fail('VALIDATION', 'No students for meeting slots (pick a batch or students)');
  const start = timeToMinutes(opts.startTime ?? meeting.start_time ?? '16:00');
  if (start === null) fail('INVALID_TIME', 'Meeting start time must be HH:MM');
  const minutesPer = Math.max(Math.trunc(Number(opts.minutesPer ?? 10)), 1);
  const existing = new Set(scopedRows(db, 'meeting_slots', instituteId, 'meeting_id=?',
    [opts.meetingId]).map((r) => String(r.student_id)));
  const guardians = new Map(scopedRows(db, 'guardians', instituteId).map((g) => [String(g.id), g]));
  const created: Row[] = []; let skipped = 0; let cursor = start as number;
  for (const studentId of studentIds) {
    if (existing.has(String(studentId))) { skipped++; continue; }
    existing.add(String(studentId));
    if (cursor >= 24 * 60) fail('INVALID_TIME', 'Meeting slots run past midnight — split the meeting');
    const student = fetchScoped(db, 'students', instituteId, String(studentId), 'Student');
    const guardian = student.guardian_id ? guardians.get(String(student.guardian_id)) : null;
    const slotTime = minutesToTime(cursor); cursor += minutesPer;
    const id = insertRow(db, 'meeting_slots', instituteId, { meeting_id: opts.meetingId,
      student_id: studentId, guardian_id: student.guardian_id ?? null,
      guardian_name: guardian?.name ?? null,
      guardian_phone: student.guardian_phone ?? guardian?.phone ?? null,
      slot_time: slotTime, status: 'Invited' });
    created.push({ id, studentId: String(studentId), studentName: student.name ?? null,
      guardianPhone: student.guardian_phone ?? guardian?.phone ?? null, slotTime });
  }
  return { meeting, created, createdCount: created.length, skippedExisting: skipped,
    minutesPer, endsAt: minutesToTime(cursor) };
}
export function meetingSummary(db: Db, opts: { instituteId: string; meetingId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const meeting = fetchScoped(db, 'meetings', instituteId, opts.meetingId, 'Meeting');
  const students = nameMap(db, 'students', instituteId);
  const slots = scopedRows(db, 'meeting_slots', instituteId, 'meeting_id=?', [opts.meetingId])
    .sort((a, b) => String(a.slot_time ?? '').localeCompare(String(b.slot_time ?? '')))
    .map((r): Row => ({ ...r, student_name: students.get(String(r.student_id)) ?? null }));
  const counts: Record<string, number> = {};
  for (const s of slots) counts[String(s.status ?? 'Invited')] = (counts[String(s.status ?? 'Invited')] ?? 0) + 1;
  return { meeting, slots, counts, total: slots.length,
    attendedPct: slots.length ? round2(((counts.Attended ?? 0) / slots.length) * 100) : null };
}

// --- 13. Online-class link records -----------------------------------------
export function checkOnlineClassLink(link: unknown): { ok: boolean; warning: string | null } {
  const s = String(link ?? '').trim();
  if (!s) return { ok: false, warning: 'No link recorded yet' };
  if (/^https?:\/\/\S+$/i.test(s)) return { ok: true, warning: null };
  return { ok: false, warning: 'Link does not look like a web address — saved as recorded, please check it' };
}
export function onlineClassSheet(db: Db, opts: {
  instituteId: string; batchId?: string; from?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const from = opts.from ? assertDate(opts.from, 'from') : todayLocal();
  const batches = nameMap(db, 'batches', instituteId);
  const subjects = nameMap(db, 'subjects', instituteId);
  const teachers = nameMap(db, 'teachers', instituteId);
  const rows = scopedRows(db, 'online_classes', instituteId)
    .filter((r) => (!opts.batchId || String(r.batch_id ?? '') === String(opts.batchId))
      && String(r.status ?? 'Scheduled') !== 'Cancelled'
      && (!r.scheduled_date || String(r.scheduled_date).slice(0, 10) >= from))
    .sort((a, b) => `${a.scheduled_date ?? ''} ${a.scheduled_time ?? ''}`
      .localeCompare(`${b.scheduled_date ?? ''} ${b.scheduled_time ?? ''}`))
    .map((r) => ({ ...r, batch_name: batches.get(String(r.batch_id)) ?? null,
      subject_name: subjects.get(String(r.subject_id)) ?? null,
      teacher_name: teachers.get(String(r.teacher_id)) ?? null,
      linkCheck: checkOnlineClassLink(r.link) }));
  return { from, classes: rows, count: rows.length,
    note: 'Link records only — classes run on the platform named in each record' };
}

// --- 16. Per-question / chapter weak-topic analysis ------------------------
export function itemAnalysis(db: Db, opts: { instituteId: string; testId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const test = fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  const questionIds = parseJsonArray(test.question_ids).map(String);
  const questions = loadQuestionsByIds(db, instituteId, questionIds);
  const attempts = scopedRows(db, 'mcq_attempts', instituteId,
    "test_id=? AND status='Submitted'", [opts.testId]);
  const chapterNames = nameMap(db, 'chapters', instituteId);
  const perQuestion = questions.map((q, qi) => {
    const options = parseOptions(q.options);
    const correctIndex = resolveAnswerIndex(q.answer, options);
    let correct = 0, wrong = 0, unanswered = 0;
    const wrongChoices = new Map<number, number>();
    for (const a of attempts) {
      const stored = parseJsonObject(a.answers);
      const responses = parseJsonObject(stored.responses ?? stored.answers ?? stored);
      const raw = responses[String(q.id)];
      const selected = raw === null || raw === undefined || raw === '' ? null
        : typeof raw === 'number' ? raw : resolveAnswerIndex(raw, options);
      if (selected === null || selected < 0) unanswered++;
      else if (selected === correctIndex) correct++;
      else { wrong++; wrongChoices.set(selected, (wrongChoices.get(selected) ?? 0) + 1); }
    }
    const topWrong = [...wrongChoices.entries()].sort((a, b) => b[1] - a[1])[0];
    return { questionId: String(q.id), position: qi + 1, question: q.question ?? null,
      chapterId: q.chapter_id ?? null,
      chapterName: chapterNames.get(String(q.chapter_id)) ?? null,
      attempts: attempts.length, correct, wrong, unanswered,
      correctPct: attempts.length ? round2((correct / attempts.length) * 100) : null,
      mostChosenWrong: topWrong ? { index: topWrong[0], letter: answerLetter(topWrong[0]),
        option: options[topWrong[0]] ?? null, count: topWrong[1] } : null };
  });
  const chapterAgg = new Map<string, Row>();
  for (const q of perQuestion) {
    const key = String(q.chapterId ?? '(none)');
    const cur = chapterAgg.get(key) ?? { chapterId: q.chapterId,
      chapterName: q.chapterName, questions: 0, correct: 0, wrong: 0, unanswered: 0 };
    cur.questions++; cur.correct += q.correct; cur.wrong += q.wrong; cur.unanswered += q.unanswered;
    chapterAgg.set(key, cur);
  }
  const chapters = [...chapterAgg.values()].map((c) => ({ ...c,
    accuracyPct: pctOf(c.correct, c.correct + c.wrong) }))
    .sort((a, b) => (a.accuracyPct ?? 101) - (b.accuracyPct ?? 101));
  return { test, attempts: attempts.length, questions: perQuestion, chapters,
    weakChapters: chapters.filter((c) => c.accuracyPct !== null && c.accuracyPct < 50) };
}

// --- 18. Alumni -------------------------------------------------------------
export function convertToAlumni(db: Db, opts: {
  instituteId: string; studentId: string; completionYear?: number;
  resultAchieved?: string; institutionNow?: string; designation?: string;
  phone?: string; consentPublish?: boolean; successStory?: boolean; notes?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const existing = scopedRows(db, 'alumni', instituteId, 'student_id=?', [opts.studentId])[0];
  const data = { student_id: opts.studentId,
    completion_year: opts.completionYear ?? new Date().getFullYear(),
    result_achieved: opts.resultAchieved ?? null,
    institution_now: opts.institutionNow ?? null, designation: opts.designation ?? null,
    phone: opts.phone ?? student.phone ?? null,
    consent_publish: opts.consentPublish ? 1 : 0,
    success_story: opts.successStory ? 1 : 0, status: 'Active', notes: opts.notes ?? null };
  return tx(db, () => {
    const id = existing
      ? (updateRow(db, 'alumni', String(existing.id), data), String(existing.id))
      : insertRow(db, 'alumni', instituteId, data);
    if (String(student.status) !== 'Alumni') {
      updateRow(db, 'students', opts.studentId, { status: 'Alumni',
        notes: appendNote(student.notes, `[${todayLocal()}] Converted to alumni record`) });
    }
    return { id, ...data, studentName: student.name ?? null };
  });
}
export function alumniList(db: Db, opts: {
  instituteId: string; consentOnly?: boolean; successOnly?: boolean;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const students = nameMap(db, 'students', instituteId);
  const rows = scopedRows(db, 'alumni', instituteId)
    .filter((r) => (!opts.consentOnly || Number(r.consent_publish) === 1)
      && (!opts.successOnly || Number(r.success_story) === 1))
    .map((r): Row => ({ ...r, student_name: students.get(String(r.student_id)) ?? null }));
  return { alumni: rows, count: rows.length,
    publishable: rows.filter((r) => Number(r.consent_publish) === 1).length };
}

// --- 25. Enquiry funnel analytics ------------------------------------------
export function enquiryFunnel(db: Db, opts: {
  instituteId: string; from?: string; to?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const from = opts.from ? assertDate(opts.from, 'from') : null;
  const to = opts.to ? assertDate(opts.to, 'to') : null;
  const rows = scopedRows(db, 'enquiries', instituteId).filter((r) => {
    const d = String(r.enquiry_date ?? r.created_at ?? '').slice(0, 10);
    return (!from || d >= from) && (!to || d <= to);
  });
  const courseNames = nameMap(db, 'courses', instituteId);
  const group = (keyOf: (r: Row) => string, labelOf?: (k: string) => string | null) => {
    const map = new Map<string, Row>();
    for (const r of rows) {
      const k = keyOf(r);
      const cur = map.get(k) ?? { key: k, label: labelOf ? labelOf(k) : k,
        total: 0, confirmed: 0, lost: 0, open: 0 };
      cur.total++;
      if (r.status === 'Admission Confirmed') cur.confirmed++;
      else if (['Lost', 'Not Interested'].includes(String(r.status))) cur.lost++;
      else cur.open++;
      map.set(k, cur);
    }
    return [...map.values()].map((g): Row => ({ ...g,
      conversionPct: g.total ? round2((g.confirmed / g.total) * 100) : null }))
      .sort((a, b) => b.total - a.total);
  };
  const today = todayLocal();
  const overdue = rows.filter((r) => r.followup_date
    && String(r.followup_date).slice(0, 10) < today
    && !['Admission Confirmed', 'Lost', 'Not Interested'].includes(String(r.status)));
  const confirmed = rows.filter((r) => r.status === 'Admission Confirmed').length;
  return { from, to, total: rows.length, confirmed,
    conversionPct: rows.length ? round2((confirmed / rows.length) * 100) : null,
    bySource: group((r) => String(r.source ?? 'Other')),
    byStatus: group((r) => String(r.status ?? 'New')),
    byCourse: group((r) => String(r.course_id ?? '(none)'),
      (k) => courseNames.get(k) ?? null),
    overdueFollowups: overdue.length,
    overdue: overdue.map((r) => ({ id: r.id, name: r.name, phone: r.phone,
      followupDate: r.followup_date, status: r.status })) };
}

// --- 19. Assets + consumable stock -----------------------------------------
export function assetSummary(db: Db, opts: { instituteId: string; asOf?: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const asOf = opts.asOf ? assertDate(opts.asOf, 'asOf') : todayLocal();
  const assets = scopedRows(db, 'assets', instituteId);
  const byStatus: Record<string, number> = {};
  for (const a of assets) byStatus[String(a.status ?? 'In Use')] = (byStatus[String(a.status ?? 'In Use')] ?? 0) + 1;
  const warrantySoon = assets.filter((a) => a.warranty_end
    && String(a.warranty_end).slice(0, 10) >= asOf
    && daysBetweenDates(asOf, String(a.warranty_end).slice(0, 10)) <= 90);
  return { total: assets.length, byStatus,
    totalPurchaseCost: assets.reduce((s, a) => s + Number(a.purchase_cost ?? 0), 0),
    warrantyExpiringSoon: warrantySoon, assets };
}
export function stockBalances(db: Db, opts: { instituteId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const moves = scopedRows(db, 'stock_moves', instituteId);
  const items = scopedRows(db, 'stock_items', instituteId).map((item) => {
    const balance = moves.filter((m) => String(m.item_id) === String(item.id))
      .reduce((s, m) => s + (m.kind === 'Stock Out' ? -Number(m.quantity ?? 0)
        : Number(m.quantity ?? 0)), 0);
    const lowLevel = Number(item.low_stock_level ?? 0);
    return { ...item, balance, lowStock: lowLevel > 0 && balance <= lowLevel };
  });
  return { items, lowStock: items.filter((i) => i.lowStock),
    lowStockCount: items.filter((i) => i.lowStock).length };
}
export function recordStockMove(db: Db, opts: {
  instituteId: string; itemId: string; kind: string; quantity: number;
  date?: string; reason?: string; staffName?: string; force?: boolean;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'stock_items', instituteId, opts.itemId, 'Stock item');
  if (!['Stock In', 'Stock Out', 'Adjustment'].includes(opts.kind)) {
    fail('VALIDATION', 'Stock movement kind must be Stock In, Stock Out or Adjustment');
  }
  const quantity = Number(opts.quantity);
  if (!Number.isFinite(quantity) || quantity === 0
    || (opts.kind !== 'Adjustment' && quantity < 0)) {
    fail('VALIDATION', 'Quantity must be positive (Adjustment may be negative)');
  }
  const current = stockBalances(db, { instituteId }).items
    .find((i: Row) => String(i.id) === String(opts.itemId))?.balance ?? 0;
  const delta = opts.kind === 'Stock Out' ? -quantity : quantity;
  if (current + delta < 0 && !opts.force) {
    fail('STOCK_NEGATIVE', `Only ${current} in stock — cannot issue ${quantity}`);
  }
  const id = insertRow(db, 'stock_moves', instituteId, { item_id: opts.itemId,
    date: opts.date ?? todayLocal(), kind: opts.kind, quantity,
    reason: opts.reason ?? null, staff_name: opts.staffName ?? null });
  return { id, itemId: opts.itemId, balanceBefore: current, balance: current + delta };
}

// --- 20. Transport records (no GPS claim) ----------------------------------
export function transportCapacity(db: Db, opts: { instituteId: string; routeId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const route = fetchScoped(db, 'transport_routes', instituteId, opts.routeId, 'Transport route');
  const vehicle = route.vehicle_id
    ? scopedRows(db, 'vehicles', instituteId, 'id=?', [String(route.vehicle_id)])[0] : null;
  const assigned = scopedRows(db, 'transport_assignments', instituteId,
    "route_id=? AND status='Active'", [opts.routeId]).length;
  const capacity = Number(vehicle?.capacity ?? 0);
  return { route, vehicle, assigned, capacity,
    seatsFree: capacity > 0 ? Math.max(capacity - assigned, 0) : null,
    full: capacity > 0 && assigned >= capacity,
    warning: capacity > 0 && assigned >= capacity ? 'Vehicle is full on this route' : null };
}
export function assignTransport(db: Db, opts: {
  instituteId: string; studentId: string; routeId: string;
  pickupPoint?: string; startDate?: string; force?: boolean;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const cap = transportCapacity(db, { instituteId, routeId: opts.routeId });
  const existing = scopedRows(db, 'transport_assignments', instituteId,
    "student_id=? AND route_id=? AND status='Active'", [opts.studentId, opts.routeId])[0];
  if (existing) return { ...existing, duplicate: true, warning: cap.warning };
  const otherRoute = scopedRows(db, 'transport_assignments', instituteId,
    "student_id=? AND status='Active'", [opts.studentId])[0];
  if (otherRoute) fail('ALREADY_ASSIGNED', 'Student already has an active transport assignment on another route');
  if (cap.full && !opts.force) fail('TRANSPORT_FULL', 'Vehicle is full on this route');
  const id = insertRow(db, 'transport_assignments', instituteId, {
    student_id: opts.studentId, route_id: opts.routeId,
    pickup_point: opts.pickupPoint ?? null, start_date: opts.startDate ?? todayLocal(),
    status: 'Active' });
  return { id, assigned: cap.assigned + 1, capacity: cap.capacity,
    warning: cap.capacity > 0 && cap.assigned + 1 >= cap.capacity
      ? 'Vehicle is now full on this route' : null };
}

// --- 21. Hostel records -----------------------------------------------------
export function hostelOccupancy(db: Db, opts: { instituteId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const students = nameMap(db, 'students', instituteId);
  const rooms: Row[] = scopedRows(db, 'hostel_rooms', instituteId).map((room): Row => {
    const allocations = scopedRows(db, 'hostel_allocations', instituteId,
      "room_id=? AND status='Active'", [String(room.id)])
      .map((a) => ({ ...a, student_name: students.get(String(a.student_id)) ?? null }));
    return { ...room, occupied: allocations.length,
      freeBeds: Math.max(Number(room.beds ?? 0) - allocations.length, 0), allocations };
  });
  return { rooms, totalBeds: rooms.reduce((s, r) => s + Number(r.beds ?? 0), 0),
    occupied: rooms.reduce((s, r) => s + r.occupied, 0) };
}
export function allocateHostelBed(db: Db, opts: {
  instituteId: string; studentId: string; roomId: string; bedLabel: string;
  fromDate?: string; toDate?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const room = fetchScoped(db, 'hostel_rooms', instituteId, opts.roomId, 'Hostel room');
  const bed = String(opts.bedLabel ?? '').trim();
  if (!bed) fail('VALIDATION', 'Bed label is required');
  const active = scopedRows(db, 'hostel_allocations', instituteId,
    "room_id=? AND status='Active'", [opts.roomId]);
  if (active.some((a) => String(a.bed_label ?? '').trim().toLowerCase() === bed.toLowerCase())) {
    fail('BED_OCCUPIED', `Bed ${bed} in this room is already allocated`);
  }
  if (active.some((a) => String(a.student_id) === String(opts.studentId))) {
    fail('ALREADY_ALLOCATED', 'Student already has an active bed in this room');
  }
  const elsewhere = scopedRows(db, 'hostel_allocations', instituteId,
    "student_id=? AND status='Active'", [opts.studentId]);
  if (elsewhere.length) fail('ALREADY_ALLOCATED', 'Student already has an active hostel bed');
  if (Number(room.beds ?? 0) > 0 && active.length >= Number(room.beds)) {
    fail('HOSTEL_FULL', 'All beds in this room are allocated');
  }
  const id = insertRow(db, 'hostel_allocations', instituteId, {
    student_id: opts.studentId, room_id: opts.roomId, bed_label: bed,
    from_date: opts.fromDate ?? todayLocal(), to_date: opts.toDate ?? null, status: 'Active' });
  return { id, roomId: opts.roomId, bedLabel: bed, occupied: active.length + 1,
    beds: Number(room.beds ?? 0) };
}

// --- 24. Complaints ---------------------------------------------------------
export function overdueComplaints(db: Db, opts: { instituteId: string; asOf?: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const asOf = opts.asOf ? assertDate(opts.asOf, 'asOf') : todayLocal();
  const rows = scopedRows(db, 'complaints', instituteId)
    .filter((r) => ['Open', 'In Progress'].includes(String(r.status ?? 'Open')));
  const overdue = rows.filter((r) => r.followup_date
    && String(r.followup_date).slice(0, 10) < asOf);
  return { asOf, open: rows.length, overdue: overdue.length, complaints: overdue };
}

// --- 26. Document vault checklist (local files only) ------------------------
export const DEFAULT_DOCUMENT_KINDS = ['Photo', 'Birth Certificate', 'SSC Certificate',
  'Transcript', 'Guardian NID'];
export function ensureDocumentChecklist(db: Db, opts: {
  instituteId: string; studentId: string; kinds?: string[];
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
  const kinds = opts.kinds?.length ? opts.kinds : DEFAULT_DOCUMENT_KINDS;
  const existing = new Set(scopedRows(db, 'student_documents', instituteId,
    'student_id=?', [opts.studentId]).map((r) => String(r.document_kind)));
  let created = 0;
  for (const kind of kinds) {
    if (existing.has(kind)) continue;
    insertRow(db, 'student_documents', instituteId,
      { student_id: opts.studentId, document_kind: kind, status: 'Missing' });
    created++;
  }
  return { created, ...documentCompleteness(db, opts) };
}
export function documentCompleteness(db: Db, opts: {
  instituteId: string; studentId: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const docs = scopedRows(db, 'student_documents', instituteId, 'student_id=?', [opts.studentId]);
  const received = docs.filter((d) => d.status === 'Received');
  return { studentId: opts.studentId, documents: docs, total: docs.length,
    received: received.length,
    missing: docs.filter((d) => d.status === 'Missing').map((d) => String(d.document_kind)),
    completePct: docs.length ? round2((received.length / docs.length) * 100) : null,
    note: 'Checklist only — document files stay on the institute computer' };
}

// --- 27. Open model-test registration --------------------------------------
export function registerModelTestStudent(db: Db, opts: {
  instituteId: string; examId: string; studentId?: string; name?: string;
  phone?: string; guardianPhone?: string; institution?: string; fee?: number;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const exam = fetchScoped(db, 'exams', instituteId, opts.examId, 'Exam');
  return tx(db, () => {
    let student: Row;
    if (opts.studentId) {
      student = fetchScoped(db, 'students', instituteId, opts.studentId, 'Student');
    } else {
      const name = String(opts.name ?? '').trim();
      if (!name) fail('VALIDATION', 'Student name is required for model-test registration');
      const phone = normalizePhone(opts.phone);
      const existingStudent = phone
        ? scopedRows(db, 'students', instituteId)
          .find((s) => normalizePhone(s.phone) === phone
            && normalizeName(s.name) === normalizeName(name))
        : null;
      if (existingStudent) student = existingStudent;
      else {
        const sid = insertRow(db, 'students', instituteId, { name,
          phone: opts.phone ?? null, guardian_phone: opts.guardianPhone ?? null,
          institution: opts.institution ?? null, status: 'Active', is_external: 1,
          admission_date: todayLocal(),
          notes: `External model-test registration for ${exam.name ?? opts.examId}` });
        student = { id: sid, name, is_external: 1 };
      }
    }
    const existing = scopedRows(db, 'model_test_registrations', instituteId,
      "exam_id=? AND student_id=? AND status<>'Cancelled'", [opts.examId, String(student.id)])[0];
    if (existing) return { ...existing, duplicate: true, student };
    const taken = new Set(scopedRows(db, 'model_test_registrations', instituteId,
      'exam_id=?', [opts.examId]).map((r) => String(r.roll ?? '')));
    let n = taken.size + 1;
    while (taken.has(`MT-${String(n).padStart(3, '0')}`)) n++;
    const roll = `MT-${String(n).padStart(3, '0')}`;
    const fee = Number(opts.fee ?? 0);
    if (!Number.isInteger(fee) || fee < 0) fail('VALIDATION', 'fee must be non-negative integer paisa');
    const id = insertRow(db, 'model_test_registrations', instituteId, {
      exam_id: opts.examId, student_id: student.id,
      name: student.name ?? opts.name ?? null, phone: opts.phone ?? student.phone ?? null,
      guardian_phone: opts.guardianPhone ?? student.guardian_phone ?? null,
      institution: opts.institution ?? student.institution ?? null,
      roll, fee, status: 'Registered' });
    return { id, examId: opts.examId, student, roll, fee, status: 'Registered',
      admitCode: roll };
  });
}
export function convertModelTestRegistration(db: Db, opts: {
  instituteId: string; registrationId: string; batchId: string; date?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const reg = fetchScoped(db, 'model_test_registrations', instituteId,
    opts.registrationId, 'Model-test registration');
  if (reg.status === 'Converted' && reg.converted_enrollment_id) {
    return { registrationId: opts.registrationId, enrollmentId: reg.converted_enrollment_id,
      duplicate: true };
  }
  const batch = fetchScoped(db, 'batches', instituteId, opts.batchId, 'Batch');
  const already = activeEnrollments(db, instituteId, 'student_id=? AND batch_id=?',
    [String(reg.student_id), opts.batchId])[0];
  if (already) {
    return { registrationId: opts.registrationId, enrollmentId: String(already.id), duplicate: true };
  }
  assertCapacity(db, instituteId, batch, 1);
  const date = opts.date ? assertDate(opts.date, 'date') : todayLocal();
  return tx(db, () => {
    // Same student row: marks/attempts from the model test are preserved.
    const enrollmentId = insertRow(db, 'enrollments', instituteId, {
      student_id: reg.student_id, course_id: batch.course_id ?? null, batch_id: opts.batchId,
      session_id: batch.session_id ?? null, admission_id: null, roll: null,
      enrolled_on: date, discount_pct: 0, status: 'Active' });
    updateRow(db, 'students', String(reg.student_id), { is_external: 0, status: 'Active' });
    updateRow(db, 'model_test_registrations', opts.registrationId,
      { status: 'Converted', converted_enrollment_id: enrollmentId });
    return { registrationId: opts.registrationId, studentId: String(reg.student_id),
      enrollmentId, marksPreserved: true };
  });
}

// --- 17. OMR-style bubble sheet data + fast entry grid ---------------------
export function omrSheetData(db: Db, opts: { instituteId: string; testId: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const test = fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  const questions = loadQuestionsByIds(db, instituteId,
    parseJsonArray(test.question_ids).map(String));
  return { test, questionCount: questions.length,
    questions: questions.map((q, i) => ({ position: i + 1, questionId: String(q.id),
      options: parseOptions(q.options).length || 4,
      chapterId: q.chapter_id ?? null })),
    note: 'Printed bubble sheet + keyboard entry grid — sheets are not machine-read' };
}
/** Letters string ("AB-D…") or array -> option indexes (null = blank). */
export function parseOmrAnswers(input: unknown, questionCount: number): (number | null)[] {
  const raw = Array.isArray(input) ? input.map((v) => String(v ?? ''))
    : String(input ?? '').replace(/[\s,]/g, '').split('');
  const out: (number | null)[] = [];
  for (let i = 0; i < questionCount; i++) {
    const ch = String(raw[i] ?? '').trim().toUpperCase();
    if (!ch || ch === '-' || ch === '.' || ch === '0') out.push(null);
    else if (/^[A-H]$/.test(ch)) out.push(ch.charCodeAt(0) - 65);
    else if (/^[1-8]$/.test(ch)) out.push(Number(ch) - 1);
    else fail('INVALID_OMR', `Invalid bubble answer "${ch}" at question ${i + 1}`);
  }
  return out;
}
export function submitOmrEntries(db: Db, opts: {
  instituteId: string; testId: string;
  entries: { studentId: string; answers: string | string[] }[];
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const test = fetchScoped(db, 'mcq_tests', instituteId, opts.testId, 'MCQ test');
  const questions = loadQuestionsByIds(db, instituteId,
    parseJsonArray(test.question_ids).map(String));
  const students = nameMap(db, 'students', instituteId);
  const entryIds = (opts.entries ?? []).map((e) => String(e.studentId));
  if (new Set(entryIds).size !== entryIds.length) {
    fail('DUPLICATE_ENTRY', 'OMR entries list the same student more than once');
  }
  for (const q of questions) {
    if (resolveAnswerIndex(q.answer, parseOptions(q.options)) === null) {
      fail('INVALID_ANSWER_KEY', `Question ${q.id} has no resolvable correct answer; fix the question bank first`);
    }
  }
  const results = tx(db, () => (opts.entries ?? []).map((entry) => {
    fetchScoped(db, 'students', instituteId, String(entry.studentId), 'Student');
    const indexes = parseOmrAnswers(entry.answers, questions.length);
    const answers: Record<string, number | null> = {};
    questions.forEach((q, i) => { answers[String(q.id)] = indexes[i]; });
    const scored = scoreMcq(questions, answers, { negativeMark: test.negative_mark });
    const answersJson = JSON.stringify({ order: questions.map((q) => String(q.id)),
      responses: answers, source: 'omr-entry-grid', submittedAt: nowIso(),
      analysis: { totalMarks: scored.totalMarks, pct: scored.pct,
        unanswered: scored.unanswered, bySubject: scored.bySubject,
        byChapter: scored.byChapter, byDifficulty: scored.byDifficulty,
        details: scored.details } });
    const existing = scopedRows(db, 'mcq_attempts', instituteId,
      'test_id=? AND student_id=?', [opts.testId, String(entry.studentId)])[0];
    let attemptId: string;
    if (existing) {
      attemptId = String(existing.id);
      updateRow(db, 'mcq_attempts', attemptId, { answers: answersJson,
        score: scored.score, correct: scored.correct, wrong: scored.wrong, status: 'Submitted' });
    } else {
      attemptId = insertRow(db, 'mcq_attempts', instituteId, { test_id: opts.testId,
        student_id: entry.studentId, answers: answersJson, score: scored.score,
        correct: scored.correct, wrong: scored.wrong, status: 'Submitted' });
    }
    return { studentId: String(entry.studentId),
      studentName: students.get(String(entry.studentId)) ?? null, attemptId,
      score: scored.score, totalMarks: scored.totalMarks, pct: scored.pct,
      correct: scored.correct, wrong: scored.wrong, unanswered: scored.unanswered };
  }));
  const ranked = [...results].sort((a, b) => b.score - a.score || b.correct - a.correct)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  return { testId: opts.testId, entered: results.length, results: ranked };
}

// --- 14. Data health + duplicate merge --------------------------------------
export function dataHealth(db: Db, opts: { instituteId: string; asOf?: string }): Row {
  const instituteId = requireInstitute(opts.instituteId);
  const asOf = opts.asOf ? assertDate(opts.asOf, 'asOf') : todayLocal();
  const checks: Row[] = [];
  const add = (key: string, label: string, severity: string, items: Row[]) => {
    checks.push({ key, label, severity, count: items.length, items: items.slice(0, 50) });
  };
  const students = scopedRows(db, 'students', instituteId)
    .filter((s) => String(s.status) !== 'Archived');
  const byPhone = new Map<string, Row[]>();
  for (const s of students) {
    const phone = normalizePhone(s.phone);
    if (!phone) continue;
    if (!byPhone.has(phone)) byPhone.set(phone, []);
    byPhone.get(phone)!.push(s);
  }
  add('duplicate-phones', 'Students sharing the same phone', 'warning',
    [...byPhone.entries()].filter(([, v]) => v.length > 1)
      .map(([phone, v]) => ({ phone, students: v.map((s) => ({ id: s.id, name: s.name })) })));
  const byRoll = new Map<string, Row[]>();
  for (const s of students.filter((x) => x.roll && x.status === 'Active')) {
    const k = String(s.roll);
    if (!byRoll.has(k)) byRoll.set(k, []);
    byRoll.get(k)!.push(s);
  }
  add('duplicate-rolls', 'Active students sharing a roll', 'warning',
    [...byRoll.entries()].filter(([, v]) => v.length > 1)
      .map(([roll, v]) => ({ roll, students: v.map((s) => ({ id: s.id, name: s.name })) })));
  add('missing-guardian-phone', 'Students without a guardian phone', 'warning',
    students.filter((s) => !String(s.guardian_phone ?? '').trim())
      .map((s) => ({ id: s.id, name: s.name, roll: s.roll })));
  const studentIds = new Set(students.map((s) => String(s.id)));
  const allStudentIds = new Set(scopedRows(db, 'students', instituteId).map((s) => String(s.id)));
  const batchIds = new Set(scopedRows(db, 'batches', instituteId).map((b) => String(b.id)));
  const examIds = new Set(scopedRows(db, 'exams', instituteId).map((e) => String(e.id)));
  const enrollmentIds = new Set(scopedRows(db, 'enrollments', instituteId).map((e) => String(e.id)));
  const orphans: Row[] = [];
  for (const e of scopedRows(db, 'enrollments', instituteId)) {
    if (e.student_id && !allStudentIds.has(String(e.student_id))) {
      orphans.push({ table: 'enrollments', id: e.id, problem: 'student missing' });
    }
    if (e.batch_id && !batchIds.has(String(e.batch_id))) {
      orphans.push({ table: 'enrollments', id: e.id, problem: 'batch missing' });
    }
  }
  for (const i of scopedRows(db, 'invoices', instituteId)) {
    if (i.student_id && !allStudentIds.has(String(i.student_id))) {
      orphans.push({ table: 'invoices', id: i.id, problem: 'student missing' });
    }
  }
  for (const m of scopedRows(db, 'marks', instituteId)) {
    if (m.exam_id && !examIds.has(String(m.exam_id))) {
      orphans.push({ table: 'marks', id: m.id, problem: 'exam missing' });
    }
    if (m.student_id && !allStudentIds.has(String(m.student_id))) {
      orphans.push({ table: 'marks', id: m.id, problem: 'student missing' });
    }
  }
  add('orphan-references', 'Records pointing at missing students/batches/exams', 'error', orphans);
  const completedBatches = new Set(scopedRows(db, 'batches', instituteId)
    .filter((b) => ['Completed', 'Archived'].includes(String(b.status)))
    .map((b) => String(b.id)));
  add('enrollments-in-completed-batches', 'Active enrollments in completed batches', 'warning',
    scopedRows(db, 'enrollments', instituteId, "status='Active'")
      .filter((e) => completedBatches.has(String(e.batch_id)))
      .map((e) => ({ id: e.id, studentId: e.student_id, batchId: e.batch_id })));
  add('invoices-without-enrollment', 'Invoices with no enrollment link', 'info',
    scopedRows(db, 'invoices', instituteId)
      .filter((i) => String(i.status) !== 'Cancelled'
        && (!i.enrollment_id || !enrollmentIds.has(String(i.enrollment_id))))
      .map((i) => ({ id: i.id, invoiceNo: i.invoice_no, studentId: i.student_id })));
  const bookIssues = scopedRows(db, 'book_issues', instituteId,
    "status IN ('Issued','Overdue')");
  add('book-availability-mismatch', 'Library available copies do not match issues', 'warning',
    scopedRows(db, 'books', instituteId).filter((b) => {
      const issued = bookIssues.filter((i) => String(i.book_id) === String(b.id)).length;
      return Number(b.available ?? 0) !== Math.max(Number(b.total_copies ?? 0) - issued, 0)
        || Number(b.available ?? 0) < 0;
    }).map((b) => ({ id: b.id, name: b.name, total: b.total_copies, available: b.available })));
  const cap = capacityDashboard(db, { instituteId });
  add('batch-over-capacity', 'Batches filled beyond capacity', 'error',
    cap.batches.filter((b: Row) => b.capacity > 0 && b.filled > b.capacity));
  let routineConflictCount = 0;
  try { routineConflictCount = allRoutineConflicts(db, { instituteId }).conflicts.length; }
  catch { routineConflictCount = 0; }
  add('routine-conflicts', 'Teacher/room/batch routine conflicts', 'error',
    routineConflictCount ? [{ count: routineConflictCount }] : []);
  const funnel = enquiryFunnel(db, { instituteId });
  add('stale-enquiries', 'Enquiries past their follow-up date', 'warning', funnel.overdue);
  const negativeStock = stockBalances(db, { instituteId }).items
    .filter((i: Row) => i.balance < 0);
  add('negative-stock', 'Stock items below zero', 'error', negativeStock);
  add('expired-waitlist-offers', 'Waitlist offers past expiry (still marked Offered)', 'info',
    scopedRows(db, 'waitlist', instituteId, "status='Offered'")
      .filter((r) => r.offer_expires_on && String(r.offer_expires_on).slice(0, 10) < asOf)
      .map((r) => ({ id: r.id, name: r.name, offerExpiresOn: r.offer_expires_on })));
  let backupAgeDays: number | null = null;
  if (tableExists(db, 'backups')) {
    const last = all(db, 'SELECT MAX(created_at) AS last FROM backups WHERE institute_id=?',
      [instituteId])[0];
    if (last?.last) backupAgeDays = Math.max(daysBetweenDates(String(last.last).slice(0, 10), asOf), 0);
  }
  add('backup-age', 'Days since the last backup', backupAgeDays === null || backupAgeDays > 7 ? 'warning' : 'info',
    backupAgeDays === null ? [{ problem: 'No backup recorded yet' }]
      : backupAgeDays > 7 ? [{ backupAgeDays }] : []);
  void studentIds;
  const issues = checks.reduce((s, c) => s + (c.key === 'routine-conflicts'
    ? (c.items[0]?.count ?? 0) : c.count), 0);
  return { asOf, healthy: issues === 0, issueCount: issues, backupAgeDays, checks,
    note: 'Report only — nothing is auto-repaired; fix records from their own screens' };
}
const MERGE_STUDENT_TABLES: [string, string][] = [
  ['enrollments', 'student_id'], ['invoices', 'student_id'], ['payments', 'student_id'],
  ['marks', 'student_id'], ['submissions', 'student_id'], ['mcq_attempts', 'student_id'],
  ['certificates', 'student_id'], ['waitlist', 'student_id'],
  ['fee_followups', 'student_id'], ['report_remarks', 'student_id'],
  ['seat_allocations', 'student_id'], ['exam_entries', 'student_id'],
  ['meeting_slots', 'student_id'], ['scholarship_awards', 'student_id'],
  ['alumni', 'student_id'], ['transport_assignments', 'student_id'],
  ['hostel_allocations', 'student_id'], ['student_notes', 'student_id'],
  ['complaints', 'student_id'], ['student_documents', 'student_id'],
  ['model_test_registrations', 'student_id'], ['installment_plans', 'student_id'],
];
export function mergeDuplicateStudents(db: Db, opts: {
  instituteId: string; keepId: string; mergeId: string; actor?: string;
}): Row {
  const instituteId = requireInstitute(opts.instituteId);
  if (String(opts.keepId) === String(opts.mergeId)) fail('VALIDATION', 'Keep and merge students must differ');
  const keep = fetchScoped(db, 'students', instituteId, opts.keepId, 'Student');
  const merge = fetchScoped(db, 'students', instituteId, opts.mergeId, 'Student');
  return tx(db, () => {
    const moved: Record<string, number> = {};
    // De-duplicate records that would collide under the kept student:
    // same-exam marks, same-batch active enrollments, same-day attendance.
    // The kept student's record wins; the duplicate's is retired, not moved.
    const retire = (table: string, id: string, patch: Row) => {
      if (tableColumns(db, table).has('deleted_at')) {
        updateRow(db, table, id, { ...patch, deleted_at: nowIso() });
      } else updateRow(db, table, id, patch);
    };
    if (tableExists(db, 'marks')) {
      const keepExams = new Set(scopedRows(db, 'marks', instituteId, 'student_id=?',
        [opts.keepId]).map((r) => String(r.exam_id)));
      for (const r of scopedRows(db, 'marks', instituteId, 'student_id=?', [opts.mergeId])) {
        if (keepExams.has(String(r.exam_id))) retire('marks', String(r.id), {});
      }
    }
    if (tableExists(db, 'enrollments')) {
      const keepBatches = new Set(scopedRows(db, 'enrollments', instituteId,
        "student_id=? AND status='Active'", [opts.keepId]).map((r) => String(r.batch_id)));
      for (const r of scopedRows(db, 'enrollments', instituteId,
          "student_id=? AND status='Active'", [opts.mergeId])) {
        if (keepBatches.has(String(r.batch_id))) {
          updateRow(db, 'enrollments', String(r.id), { status: 'Transferred' });
        }
      }
    }
    if (tableExists(db, 'attendance')) {
      const key = (r: Row) => `${r.batch_id ?? ''}|${r.date}`;
      const keepDays = new Set(scopedRows(db, 'attendance', instituteId,
        "person_type='Student' AND person_id=?", [opts.keepId]).map(key));
      for (const r of scopedRows(db, 'attendance', instituteId,
          "person_type='Student' AND person_id=?", [opts.mergeId])) {
        if (keepDays.has(key(r))) retire('attendance', String(r.id), {});
      }
    }
    for (const [table, column] of MERGE_STUDENT_TABLES) {
      if (!tableExists(db, table) || !tableColumns(db, table).has(column)) continue;
      const s = scope(db, table, instituteId);
      const changes = run(db, `UPDATE ${table} SET ${column}=? WHERE ${column}=?${s.sql}`,
        [opts.keepId, opts.mergeId, ...s.params]);
      if (changes) moved[table] = changes;
    }
    // Payment allocations carry student_id too: without moving them the
    // kept student's advance (received - allocated) is overstated.
    if (tableExists(db, 'payment_allocations')
        && tableColumns(db, 'payment_allocations').has('student_id')) {
      const changes = run(db,
        'UPDATE payment_allocations SET student_id=? WHERE student_id=? AND institute_id=?',
        [opts.keepId, opts.mergeId, instituteId]);
      if (changes) moved.payment_allocations = changes;
    }
    for (const table of ['attendance', 'book_issues']) {
      if (!tableExists(db, table)) continue;
      const s = scope(db, table, instituteId);
      const changes = run(db,
        `UPDATE ${table} SET person_id=? WHERE person_type='Student' AND person_id=?${s.sql}`,
        [opts.keepId, opts.mergeId, ...s.params]);
      if (changes) moved[table] = changes;
    }
    // Fill blanks on the kept record from the duplicate; never overwrite.
    const fill: Row = {};
    for (const key of ['phone', 'guardian_id', 'guardian_phone', 'dob', 'email',
      'present_address', 'permanent_address', 'institution', 'class_level', 'roll']) {
      if (!String(keep[key] ?? '').trim() && String(merge[key] ?? '').trim()) fill[key] = merge[key];
    }
    updateRow(db, 'students', opts.keepId, { ...fill,
      notes: appendNote(keep.notes,
        `[${todayLocal()}] Merged duplicate student ${merge.name ?? opts.mergeId}${opts.actor ? ` (by ${opts.actor})` : ''}`) });
    updateRow(db, 'students', opts.mergeId, { status: 'Archived',
      notes: appendNote(merge.notes, `[${todayLocal()}] Merged into ${keep.name ?? opts.keepId}; history moved, record archived`) });
    return { keepId: opts.keepId, mergeId: opts.mergeId, moved,
      totalMoved: Object.values(moved).reduce((a, b) => a + b, 0) };
  });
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
  'academic.ensureMessageTemplates': ensureMessageTemplates,
  'academic.progressReport': progressReport,
  'academic.batchProgress': batchProgress,
  'academic.saveReportRemark': saveReportRemark,
  'academic.generateSeatPlan': generateSeatPlan,
  'academic.assignExamDuty': assignExamDuty,
  'academic.dutyChart': dutyChart,
  'academic.scanAdmitEntry': scanAdmitEntry,
  'academic.capacityDashboard': capacityDashboard,
  'academic.joinWaitlist': joinWaitlist,
  'academic.promoteWaitlist': promoteWaitlist,
  'academic.expireWaitlistOffers': expireWaitlistOffers,
  'academic.upsertClassDiary': upsertClassDiary,
  'academic.classDiaryWeek': classDiaryWeek,
  'academic.syllabusCoverage': syllabusCoverage,
  'academic.absenceStreaks': absenceStreaks,
  'academic.substitutionCandidates': substitutionCandidates,
  'academic.assignSubstitution': assignSubstitution,
  'academic.substitutionsForDate': substitutionsForDate,
  'academic.generateMeetingSlots': generateMeetingSlots,
  'academic.meetingSummary': meetingSummary,
  'academic.onlineClassSheet': onlineClassSheet,
  'academic.itemAnalysis': itemAnalysis,
  'academic.convertToAlumni': convertToAlumni,
  'academic.alumniList': alumniList,
  'academic.enquiryFunnel': enquiryFunnel,
  'academic.assetSummary': assetSummary,
  'academic.stockBalances': stockBalances,
  'academic.recordStockMove': recordStockMove,
  'academic.transportCapacity': transportCapacity,
  'academic.assignTransport': assignTransport,
  'academic.hostelOccupancy': hostelOccupancy,
  'academic.allocateHostelBed': allocateHostelBed,
  'academic.overdueComplaints': overdueComplaints,
  'academic.ensureDocumentChecklist': ensureDocumentChecklist,
  'academic.documentCompleteness': documentCompleteness,
  'academic.registerModelTestStudent': registerModelTestStudent,
  'academic.convertModelTestRegistration': convertModelTestRegistration,
  'academic.omrSheetData': omrSheetData,
  'academic.submitOmrEntries': submitOmrEntries,
  'academic.dataHealth': dataHealth,
  'academic.mergeDuplicateStudents': mergeDuplicateStudents,
};
