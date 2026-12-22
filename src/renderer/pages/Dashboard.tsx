import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users, GraduationCap, Layers, BookOpen, UserPlus, ClipboardCheck, Wallet, Receipt,
  AlertCircle, CalendarDays, Bell, Clock, FileQuestion, TrendingUp, TrendingDown,
  Printer, Briefcase, Inbox,
} from 'lucide-react';
import { call, callAny, listEntity, type Row } from '../api';
import { bnDigits, useLang, todayISO } from '../i18n';
import { ErrorBox, Spinner, useApp } from '../components/ui';
import { BusinessLogo } from '../components/brand';
import { badgeTone } from '../components/CrudPage';
import './pages.css';

type Range = 'today' | '7d' | '30d' | 'month' | 'custom';
function rangeDates(r: Range, from: string, to: string) {
  const now = new Date(); const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (r === 'today') return { from: iso(now), to: iso(now) };
  if (r === '7d') { const d = new Date(now); d.setDate(d.getDate() - 6); return { from: iso(d), to: iso(now) }; }
  if (r === '30d') { const d = new Date(now); d.setDate(d.getDate() - 29); return { from: iso(d), to: iso(now) }; }
  if (r === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  return { from, to };
}
const pick = (obj: any, keys: string[]): any => {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const r = pick(v, keys);
      if (r !== undefined) return r;
    }
  }
  return undefined;
};
const num = (v: any) => (v === undefined || v === null || isNaN(Number(v)) ? undefined : Number(v));
const inRange = (v: any, from: string, to: string) => {
  const d = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && d <= to;
};
/** Every row of an entity (500/page), or null when not permitted/available. */
async function fetchAll(entity: string, params: Row = {}): Promise<Row[] | null> {
  try {
    const rows: Row[] = [];
    for (let page = 1; page <= 200; page++) {
      const res = await listEntity(entity, { page, pageSize: 500, ...params });
      rows.push(...res.rows);
      if (!res.rows.length || rows.length >= res.total) break;
    }
    return rows;
  } catch { return null; }
}
/** Daily buckets (monthly for long ranges), zero-filled, ISO labels. */
function buckets(from: string, to: string, dated: { date: string; value: number }[]) {
  const start = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  const monthly = days > 62;
  const map = new Map<string, number>();
  const cursor = new Date(start);
  while (cursor <= end) {
    const key = monthly
      ? `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
      : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (!map.has(key)) map.set(key, 0);
    if (monthly) cursor.setMonth(cursor.getMonth() + 1, 1); else cursor.setDate(cursor.getDate() + 1);
  }
  for (const x of dated) {
    const key = monthly ? x.date.slice(0, 7) : x.date.slice(0, 10);
    if (map.has(key)) map.set(key, (map.get(key) ?? 0) + x.value);
  }
  return [...map.entries()].map(([label, value]) => ({ label, value }));
}


/** Short axis label for a course name; full name stays in the tooltip. */
function shortCourseLabel(name: string): string {
  return name
    .replace(/\s+Batch\s+\d{4}$/i, '')
    .replace(/^University Admission\s*/i, 'Admission ')
    .replace(/\s+Foundation to Advanced$/i, '')
    .replace(/\s+Basics$/i, '')
    .trim();
}
const BN_MONTHS_SHORT = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলাই', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
const EN_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Compact axis label for an ISO date/month bucket (full date in tooltip). */
function shortDateLabel(iso: string, bn: boolean): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso);
  if (!m) return iso;
  const month = (bn ? BN_MONTHS_SHORT : EN_MONTHS_SHORT)[Number(m[2]) - 1] ?? m[2];
  if (!m[3]) return bn ? `${month} ${bnDigits(m[1])}` : `${month} ${m[1]}`;
  const day = bn ? bnDigits(String(Number(m[3]))) : String(Number(m[3]));
  return `${day} ${month}`;
}

export interface ChartDatum { label: string; shortLabel?: string; value: number }

/** ES-style collection chart: gradient bars + area line, y gridlines with
 *  money labels, x labels, dashed baseline. Renders the full axis even
 *  when every value is zero — never an empty void. X labels use short
 *  forms, skip when crowded, and rotate instead of overlapping; the SVG
 *  keeps its aspect ratio so label text is never stretched or clipped. */
function PgChart({ data, format, emptyMsg, wide }: {
  data: ChartDatum[];
  format: (v: number) => string; emptyMsg?: string; wide?: boolean;
}) {
  const n = Math.max(data.length, 1);
  const labels = data.map(d => d.shortLabel ?? d.label);
  const longest = Math.max(...labels.map(l => l.length), 1);
  const W = wide ? 1080 : 760;
  const L = 74, R = 16, T = 16;
  const slot = (W - L - R) / n;
  // ~6.8px per char at 11px font; skip labels until they fit, then rotate
  // if even the shown labels are wider than their slot (course names).
  const labelEvery = Math.max(1, Math.ceil((longest * 6.8) / Math.max(slot, 1)));
  const rotate = longest * 6.8 > slot * labelEvery * 0.92;
  const B = rotate ? 66 : 34;
  const H = 252 + (rotate ? 32 : 0);
  const iw = W - L - R, ih = H - T - B;
  const max = Math.max(...data.map(d => d.value), 0);
  const top = max > 0 ? max * 1.15 : 1;
  const bw = Math.max(3, Math.min(42, slot * 0.58));
  const y = (v: number) => T + ih - (v / top) * ih;
  const cx = (i: number) => L + slot * i + slot / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => top * f);
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${cx(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = data.length > 1
    ? `${line} L${cx(data.length - 1).toFixed(1)},${(T + ih).toFixed(1)} L${cx(0).toFixed(1)},${(T + ih).toFixed(1)} Z` : '';
  // Never force the last label in: it would collide with the previous
  // shown label when the count is not a multiple of labelEvery.
  const shown = (i: number) => i % labelEvery === 0;
  const clip = (l: string) => (l.length > 26 ? `${l.slice(0, 25)}…` : l);
  return (
    <div className="pg-chart" style={{ alignItems: 'center', justifyContent: 'center' }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
        aria-label={emptyMsg ?? ''}
        style={{ width: '100%', height: 'auto', maxHeight: 340, minHeight: 0 }}>
        <defs>
          <linearGradient id="pg-bar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e8b33c" />
            <stop offset="45%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#232a63" />
          </linearGradient>
          <linearGradient id="pg-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((tv, i) => {
          const tickLabel = max > 0 ? format(Math.round(tv)) : format(0);
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(tv)} y2={y(tv)}
                stroke={i === 0 ? '#b9c2dc' : '#e9e4d4'} strokeWidth="1"
                strokeDasharray={i === 0 ? '5 4' : undefined} />
              <text x={L - 8} y={y(tv) + 4} textAnchor="end"
                fontSize={tickLabel.length > 10 ? 9.5 : 11} fill="#5a6580">
                {tickLabel}
              </text>
            </g>
          );
        })}
        {area && <path d={area} fill="url(#pg-area)" />}
        {data.map((d, i) => (
          <g key={i}>
            <rect x={cx(i) - bw / 2} y={d.value > 0 ? y(d.value) : T + ih - 3}
              width={bw} height={d.value > 0 ? Math.max(3, T + ih - y(d.value)) : 3}
              rx="3" fill="url(#pg-bar)" opacity={d.value > 0 ? 1 : 0.25}>
              <title>{`${d.label}: ${format(d.value)}`}</title>
            </rect>
            {shown(i) && (rotate ? (
              <text x={cx(i)} y={T + ih + 14} textAnchor="end" fontSize="11" fill="#5a6580"
                transform={`rotate(-28 ${cx(i)} ${T + ih + 14})`}>
                <title>{d.label}</title>{clip(labels[i])}
              </text>
            ) : (
              <text x={cx(i)} y={H - 12} fontSize="11" fill="#5a6580"
                textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>
                <title>{d.label}</title>{clip(labels[i])}
              </text>
            ))}
          </g>
        ))}
        {data.length > 1 && max > 0 && (
          <path d={line} fill="none" stroke="#c98a1b" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        )}
        {max > 0 && data.map((d, i) => d.value === max ? (
          <circle key={`p${i}`} cx={cx(i)} cy={y(d.value)} r="4" fill="#fff" stroke="#c98a1b" strokeWidth="2.4" />
        ) : null)}
      </svg>
      {max === 0 && emptyMsg && (
        <div className="pg-chart-empty"><TrendingUp size={22} /><span>{emptyMsg}</span></div>
      )}
    </div>
  );
}

/** Widget header that cannot clip: icon and View-all are fixed-size, the
 *  title flexes and wraps inside the card. Inline layout guards keep this
 *  true even before pages.css catches up (see parent CSS notes). */
function WidgetHeader({ icon, title, actionLabel, onAction }: {
  icon: React.ReactNode; title: string; actionLabel: string; onAction: () => void;
}) {
  return (
    <header className="pg-widget-head"
      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minWidth: 0, boxSizing: 'border-box' }}>
      <h3 className="pg-widget-title" title={title}
        style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 auto', minWidth: 0, margin: 0 }}>
        <span aria-hidden style={{ flex: 'none', display: 'inline-flex' }}>{icon}</span>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.3 }}>{title}</span>
      </h3>
      <button type="button" className="link-btn pg-widget-action" onClick={onAction}
        style={{ flex: '0 0 auto', marginLeft: 'auto', whiteSpace: 'nowrap', paddingInline: 2 }}>
        {actionLabel}
      </button>
    </header>
  );
}

/** Compact empty state: one line + optional action, never a tall void. */
function CompactEmpty({ msg, actionLabel, onAction }: {
  msg: string; actionLabel?: string; onAction?: () => void;
}) {
  return (
    <div className="pg-empty-compact" role="status"
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: 6, textAlign: 'center', padding: '16px 12px', minHeight: 76,
        color: 'var(--pg-muted)', fontSize: 13, lineHeight: 1.45,
        border: '1px dashed var(--pg-border2)', borderRadius: 12, background: 'var(--pg-soft)',
      }}>
      <Inbox size={18} aria-hidden style={{ color: 'var(--pg-gold)', flex: 'none' }} />
      <span style={{ maxWidth: '42ch', overflowWrap: 'anywhere' }}>{msg}</span>
      {actionLabel && onAction && (
        <button type="button" className="link-btn" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  );
}

/** Attendance donut + legend rows with counts and % (BN digits via ctx). */
function PgDonut({ parts, totalLabel, fmt }: {
  parts: { label: string; value: number; color: string }[];
  totalLabel: string; fmt: (v: number) => string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const R = 52, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="pg-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={totalLabel}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="#e6eaf4" strokeWidth="20" />
        {parts.filter(p => p.value > 0).map((p, i) => {
          const frac = total ? p.value / total : 0;
          const el = (
            <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="20"
              strokeDasharray={`${Math.max(0, frac * C - 2)} ${C}`} strokeDashoffset={-acc * C}
              transform="rotate(-90 70 70)" strokeLinecap="round" />
          );
          acc += frac;
          return el;
        })}
        <text x="70" y="67" textAnchor="middle" className="pg-donut-total">{fmt(total)}</text>
        <text x="70" y="85" textAnchor="middle" className="pg-donut-sub">{totalLabel}</text>
      </svg>
      <ul className="pg-donut-legend">
        {parts.map((p, i) => (
          <li key={i}>
            <i style={{ background: p.color }} />
            <span className="pg-donut-lbl">{p.label}</span>
            <b>{fmt(p.value)}</b>
            <span className="pg-donut-pct">{fmt(total ? Math.round((p.value / total) * 100) : 0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const BN_WEEKDAYS = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function Dashboard() {
  const ctx = useLang(); const { t } = ctx;
  const app = useApp();
  const [range, setRange] = useState<Range>('today');
  const [customFrom, setCustomFrom] = useState(todayISO());
  const [customTo, setCustomTo] = useState(todayISO());
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    let { from, to } = rangeDates(range, customFrom, customTo);
    if (!from || !to) { from = todayISO(); to = todayISO(); }
    if (from > to) [from, to] = [to, from];
    try {
      // Pass the range to the service; if it does not echo the range back
      // it ignored it, so range-scoped widgets are computed client-side
      // from entity rows below — never relabelled month/today aggregates.
      const summary: Row = await callAny(['dashboard.summary', 'dashboard.get', 'reports.summary'],
        { from, to, range }).catch(() => ({}));
      summary._serviceRanged = !!(
        (summary.range?.from === from && summary.range?.to === to)
        || (summary.from === from && summary.to === to));
      const [payments, invoices, expenseRows, attendanceRows, enquiryRows, examRows, eventRows, studentRows] =
        await Promise.all([
          fetchAll('payments', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('invoices'),
          fetchAll('expenses', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('attendance', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('enquiries', { sortBy: 'enquiry_date', sortDir: 'asc' }),
          fetchAll('exams', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('events', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('students'),
        ]);
      const studentName = new Map((studentRows ?? []).map(r => [String(r.id), String(r.name ?? '')]));
      const ranged: Row = { from, to };
      if (payments) {
        const done = payments.filter(r => r.status === 'Completed' && inRange(r.date, from, to));
        ranged.collected = done.reduce((a, r) => a + Number(r.amount ?? 0), 0);
        ranged.paymentCount = done.length;
        ranged.recentPayments = [...done]
          .sort((a, b) => String(b.created_at ?? b.date).localeCompare(String(a.created_at ?? a.date)))
          .slice(0, 8)
          .map(r => ({ ...r, student_name: r.student_name ?? studentName.get(String(r.student_id)) }));
        ranged.collectionSeries = buckets(from, to,
          done.map(r => ({ date: String(r.date).slice(0, 10), value: Number(r.amount ?? 0) })));
        // Single day (Today): hourly buckets from payment timestamps so the
        // chart is a real intraday curve, never one lonely bar / a void.
        if (from === to) {
          const hours = new Array(24).fill(0); let timed = 0;
          for (const r of done) {
            // created_at is a UTC ISO timestamp: bucket by LOCAL hour so
            // 15:00 Dhaka collections do not chart at 09:00.
            const stamp = String(r.created_at ?? r.paid_at ?? '');
            const when = stamp ? new Date(stamp) : null;
            if (when && !isNaN(when.getTime()) && /[T ]\d{1,2}:\d{2}/.test(stamp)) {
              hours[when.getHours()] += Number(r.amount ?? 0); timed++;
            }
          }
          ranged.hourly = timed > 0 ? hours : null;
        }
      }
      if (invoices) {
        ranged.billed = invoices
          .filter(r => r.status !== 'Cancelled'
            && inRange(r.created_at ?? (r.period ? `${r.period}-01` : r.due_date), from, to))
          .reduce((a, r) => a + Number(r.amount ?? 0) - Number(r.discount ?? 0) + Number(r.fine ?? 0), 0);
      }
      if (expenseRows) {
        ranged.expenses = expenseRows
          .filter(r => r.kind === 'Expense' && inRange(r.date, from, to))
          .reduce((a, r) => a + Number(r.amount ?? 0), 0);
      }
      if (attendanceRows) {
        const att: Row = { Present: 0, Absent: 0, Late: 0, Leave: 0, Excused: 0 };
        for (const r of attendanceRows) {
          if (r.person_type === 'Student' && inRange(r.date, from, to) && r.status in att)
            att[String(r.status)] += 1;
        }
        ranged.attendance = att;
      }
      if (enquiryRows) {
        ranged.enquiries = enquiryRows
          .filter(r => inRange(r.enquiry_date ?? r.created_at, from, to)).length;
      }
      if (examRows) {
        ranged.exams = examRows.filter(r => inRange(r.date, from, to))
          .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      }
      if (eventRows) {
        ranged.events = eventRows
          .filter(r => String(r.date ?? '').slice(0, 10) <= to
            && String(r.end_date ?? r.date ?? '').slice(0, 10) >= from)
          .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      }
      summary._range = ranged;
      // Current-state counts (labelled as current totals in the UI).
      const need = async (key: string, entity: string, params: Row = {}) => {
        if (pick(summary, [key]) !== undefined) return;
        try { summary[key] = (await listEntity(entity, { page: 1, pageSize: 1, ...params })).total; }
        catch { /* leave undefined */ }
      };
      await Promise.all([
        need('students', 'students'), need('teachers', 'teachers'),
        need('staff', 'staff'),
        need('batches', 'batches'), need('courses', 'courses'),
      ]);
      if (pick(summary, ['notices', 'notifications']) === undefined
        || !Array.isArray(pick(summary, ['notices']))) {
        try { summary.notices = (await listEntity('notices', { page: 1, pageSize: 5, filters: { status: 'Published' }, status: 'Published' })).rows; } catch { /* */ }
      }
      if (!Array.isArray(pick(summary, ['todayClasses', 'todaysClasses', 'classesToday']))) {
        try {
          const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
          summary.todaysClasses = (await listEntity('routines', { page: 1, pageSize: 50, filters: { day }, day })).rows;
        } catch { /* */ }
      }
      setData(summary);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, [range, customFrom, customTo]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('greetingMorning') : hour < 17 ? t('greetingAfternoon') : t('greetingEvening');
  const userName = app.me?.name ?? app.me?.fullName ?? app.me?.username ?? '';

  const d = data ?? {};
  const students = num(pick(d, ['activeStudents', 'students', 'totalStudents', 'studentCount']));
  const teachers = num(pick(d, ['teachers', 'totalTeachers', 'teacherCount']));
  const staff = num(pick(d, ['staff', 'totalStaff', 'staffCount']));
  const batches = num(pick(d, ['batches', 'activeBatches', 'batchCount']));
  const courses = num(pick(d, ['courses', 'activeCourses', 'courseCount']));
  const ranged: Row = d._range ?? {};
  const rangeLabel = ranged.from ? `${ctx.date(ranged.from)} – ${ctx.date(ranged.to)}` : '';
  const enquiries = num(ranged.enquiries)
    ?? (d._serviceRanged ? num(pick(d, ['enquiriesNew', 'newEnquiries', 'leads'])) : undefined);
  const collected = num(ranged.collected)
    ?? (d._serviceRanged ? num(pick(d, ['collectedInRange', 'collected', 'totalCollected'])) : undefined);
  const billed = num(ranged.billed)
    ?? (d._serviceRanged ? num(pick(d, ['billedInRange', 'billed', 'totalBilled'])) : undefined);
  const due = num(pick(d, ['dueTotal', 'totalDue', 'receivable', 'outstanding']));
  const expenses = num(ranged.expenses)
    ?? (d._serviceRanged ? num(pick(d, ['expensesInRange', 'expenses', 'totalExpenses'])) : undefined);
  const att = (ranged.attendance
    ?? (d._serviceRanged ? pick(d, ['attendanceInRange', 'attendance']) : undefined)) as Row | undefined;
  const attPresent = num(pick(att ?? d, ['Present', 'present', 'presentToday']));
  const attAbsent = num(pick(att ?? d, ['Absent', 'absent', 'absentToday']));
  const attLate = num(pick(att ?? d, ['Late', 'late', 'lateToday']));
  const attLeave = (num(pick(att ?? d, ['Leave', 'leave'])) ?? 0) + (num(pick(att ?? d, ['Excused', 'excused'])) ?? 0);
  const attPct = num(pick(att ?? d, ['attendancePct', 'attendanceRate', 'presentPct']))
    ?? (attPresent !== undefined && (attPresent + (attAbsent ?? 0)) > 0
      ? Math.round((attPresent / (attPresent + (attAbsent ?? 0) + (attLate ?? 0))) * 100) : undefined);

  const series = (keys: string[]): { label: string; value: number }[] => {
    const arr = pick(d, keys);
    if (!Array.isArray(arr)) return [];
    return arr.slice(-14).map((x: any) => ({
      label: String(x.label ?? x.date ?? x.day ?? x.month ?? x.name ?? ''),
      value: Number(x.value ?? x.collected ?? x.present ?? x.amount ?? x.total ?? x.count ?? 0),
    })).map(x => ({ ...x, label: /^\d{4}-\d{2}$/.test(x.label) ? ctx.date(x.label + '-01')
      : /^\d{4}-\d{2}-\d{2}/.test(x.label) ? ctx.date(x.label.slice(0, 10)) : x.label }));
  };
  const bn = ctx.lang === 'bn';
  const collectionSeries: ChartDatum[] = Array.isArray(ranged.collectionSeries)
    ? (ranged.collectionSeries as Row[]).map((x: Row) => ({
        label: /^\d{4}-\d{2}$/.test(String(x.label)) ? ctx.date(String(x.label) + '-01') : ctx.date(x.label),
        shortLabel: shortDateLabel(String(x.label), bn),
        value: Number(x.value ?? 0),
      }))
    : d._serviceRanged ? series(['collectionTrend', 'collections', 'dailyCollection']) : [];
  const byCourseRaw = pick(d, ['enrollmentByCourse', 'studentsByCourse', 'enrolmentByCourse', 'byCourse']);
  const byCourse: ChartDatum[] = Array.isArray(byCourseRaw)
    ? byCourseRaw.slice(0, 8).map((x: any) => {
        const full = String(x.label ?? x.name ?? x.course ?? '');
        return { label: full, shortLabel: shortCourseLabel(full), value: Number(x.value ?? x.count ?? x.students ?? 0) };
      })
    : [];

  const notices: Row[] = (pick(d, ['notices', 'notifications']) as Row[]) ?? [];
  const events: Row[] = Array.isArray(ranged.events) ? ranged.events : [];
  const classes: Row[] = (pick(d, ['todayClasses', 'todaysClasses', 'classesToday']) as Row[]) ?? [];
  const exams: Row[] = Array.isArray(ranged.exams) ? ranged.exams : [];
  const recentPayments: Row[] = Array.isArray(ranged.recentPayments) ? ranged.recentPayments
    : d._serviceRanged ? ((pick(d, ['recentPayments', 'payments']) as Row[]) ?? []) : [];
  // Summary nests these under gap/counts; pick() searches recursively.
  const followUps = num(pick(d, ['promisesDueToday', 'followUps', 'followUpsDue', 'pendingFollowUps']));
  const lowStock = num(pick(d, ['lowStockItems', 'lowStock']));
  const waitlistWaiting = num(pick(d, ['waitlistWaiting']));
  const overdueComplaints = num(pick(d, ['overdueComplaints']));

  const notifications = useMemo(() => {
    const out: { text: string; tone: string; page?: string }[] = [];
    if (followUps) out.push({ text: `${t('followUps')}: ${ctx.n(followUps)}`, tone: 'warn', page: 'feeCollection' });
    if (overdueComplaints) out.push({ text: `${t('overdueComplaints')}: ${ctx.n(overdueComplaints)}`, tone: 'bad', page: 'operationsHub' });
    if (lowStock) out.push({ text: `${t('lowStock')}: ${ctx.n(lowStock)}`, tone: 'warn', page: 'operationsHub' });
    if (waitlistWaiting) out.push({ text: `${bn ? 'অপেক্ষমাণ তালিকা' : 'Waitlist'}: ${ctx.n(waitlistWaiting)}`, tone: 'info', page: 'waitlist' });
    if (enquiries) out.push({ text: `${t('newEnquiries')}: ${ctx.n(enquiries)}`, tone: 'info', page: 'enquiries' });
    for (const n of notices.slice(0, 4)) out.push({ text: String(n.name ?? n.title ?? n.message ?? n.body ?? ''), tone: 'info', page: 'notices' });
    return out;
  }, [followUps, overdueComplaints, lowStock, waitlistWaiting, enquiries, notices, bn]); // eslint-disable-line

  const instituteName = app.institute?.name ?? t('appName');
  const weekday = bn ? BN_WEEKDAYS[now.getDay()] : EN_WEEKDAYS[now.getDay()];
  const clockRaw = (() => {
    let h = now.getHours(); const ap = h >= 12 ? (bn ? 'অপরাহ্ন' : 'PM') : (bn ? 'পূর্বাহ্ন' : 'AM');
    h = h % 12 || 12;
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const out = `${h}:${mm}:${ss} ${ap}`;
    return bn ? bnDigits(out) : out;
  })();
  // Today: hourly intraday curve when payment timestamps exist; otherwise
  // the zero-filled daily series. Either way the axis always renders.
  const hourly: number[] | null = Array.isArray(ranged.hourly) ? ranged.hourly : null;
  const chartData: ChartDatum[] = hourly
    ? hourly.map((v, h) => ({
        label: ctx.time(`${String(h).padStart(2, '0')}:00`),
        shortLabel: bn ? bnDigits(String(h % 12 || 12)) : String(h % 12 || 12),
        value: v,
      }))
    : collectionSeries;
  const paymentCount = num(ranged.paymentCount);
  const chartEmptyMsg = bn
    ? 'এই সময়ে এখনো কোনো ফি আদায় হয়নি — আদায় শুরু হলেই এখানে গ্রাফ দেখা যাবে।'
    : 'No fee collection in this range yet — the chart fills in as soon as payments come in.';
  const glanceTitle = range === 'today'
    ? (bn ? 'আজ এক নজরে' : 'Today at a glance')
    : (bn ? 'নির্বাচিত সময় এক নজরে' : 'Selected range at a glance');
  const dash = (v: string | undefined) => v ?? '—';

  if (loading && !data) return <div className="page pg"><Spinner /></div>;
  if (error && !data) return <div className="page pg"><ErrorBox msg={error} onRetry={load} /></div>;

  // Glance = operational, selected-range (Today by default). KPI cards =
  // institute snapshot (current totals + billed/expenses in range). No
  // metric appears in both strips.
  const kpis: { icon: React.ReactNode; tone: string; label: string; value: string; sub?: string; page: string }[] = [
    { icon: <GraduationCap size={21} />, tone: '', label: t('activeStudents'),
      value: dash(students !== undefined ? ctx.n(students) : undefined), sub: t('currentTotal'), page: 'students' },
    { icon: <Users size={21} />, tone: 'teal', label: t('teachers'),
      value: dash(teachers !== undefined ? ctx.n(teachers) : undefined), sub: t('currentTotal'), page: 'teachers' },
    { icon: <Briefcase size={21} />, tone: 'gold', label: ctx.opt('Staff'),
      value: dash(staff !== undefined ? ctx.n(staff) : undefined), sub: t('currentTotal'), page: 'staff' },
    { icon: <Layers size={21} />, tone: 'teal', label: t('batches'),
      value: dash(batches !== undefined ? ctx.n(batches) : undefined), sub: t('currentTotal'), page: 'batches' },
    { icon: <BookOpen size={21} />, tone: '', label: t('courses'),
      value: dash(courses !== undefined ? ctx.n(courses) : undefined), sub: t('currentTotal'), page: 'courses' },
    { icon: <AlertCircle size={21} />, tone: 'rose', label: t('due'),
      value: dash(due !== undefined ? ctx.money(due) : undefined), sub: t('currentTotal'), page: 'feeCollection' },
    { icon: <Receipt size={21} />, tone: 'gold', label: t('billed'),
      value: dash(billed !== undefined ? ctx.money(billed) : undefined), sub: t('inRange'), page: 'invoices' },
    { icon: <TrendingDown size={21} />, tone: 'rose', label: t('expenses'),
      value: dash(expenses !== undefined ? ctx.money(expenses) : undefined), sub: t('inRange'), page: 'expenses' },
  ];
  const firstClass = [...classes].sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))[0];
  const glance: { icon: React.ReactNode; label: string; value: string; sub: string; page: string; hero?: boolean }[] = [
    { icon: <Wallet size={17} />, label: t('collected'), hero: true,
      value: dash(collected !== undefined ? ctx.money(collected) : undefined),
      sub: paymentCount !== undefined
        ? (bn ? `${ctx.n(paymentCount)}টি পেমেন্ট · ${t('inRange')}` : `${ctx.n(paymentCount)} payments · ${t('inRange')}`)
        : t('inRange'), page: 'feeCollection' },
    { icon: <ClipboardCheck size={17} />, label: t('attendanceReport'),
      value: dash(attPct !== undefined ? `${ctx.n(attPct)}%` : undefined),
      sub: attPresent !== undefined
        ? `${t('present')} ${ctx.n(attPresent)} · ${t('absent')} ${ctx.n(attAbsent ?? 0)} · ${t('late')} ${ctx.n(attLate ?? 0)}`
        : t('inRange'),
      page: 'attendanceGrid' },
    { icon: <Clock size={17} />, label: t('todaysClasses'), value: ctx.n(classes.length),
      sub: firstClass
        ? `${ctx.time(firstClass.start_time)} ${bn ? 'থেকে শুরু' : 'first class'}${firstClass.batch_name ? ` · ${firstClass.batch_name}` : ''}`
        : t('noClasses'),
      page: 'routineGrid' },
    { icon: <UserPlus size={17} />, label: t('newEnquiries'),
      value: dash(enquiries !== undefined ? ctx.n(enquiries) : undefined),
      sub: followUps ? `${t('followUps')}: ${ctx.n(followUps)}` : t('inRange'), page: 'enquiries' },
    { icon: <FileQuestion size={17} />, label: t('examsInRange'), value: ctx.n(exams.length),
      sub: exams.length ? `${exams[0].name} · ${ctx.date(exams[0].date)}` : t('inRange'), page: 'exams' },
    { icon: <CalendarDays size={17} />, label: t('eventsInRange'), value: ctx.n(events.length),
      sub: events.length ? `${events[0].name} · ${ctx.date(events[0].date)}` : t('noEvents'), page: 'events' },
  ];
  const quick: { icon: React.ReactNode; tone: string; label: string; page: string }[] = [
    { icon: <GraduationCap size={18} />, tone: '', label: t('newStudent'), page: 'students' },
    { icon: <UserPlus size={18} />, tone: 'gold', label: t('newEnquiry'), page: 'enquiries' },
    { icon: <Wallet size={18} />, tone: 'teal', label: t('collectFee'), page: 'feeCollection' },
    { icon: <ClipboardCheck size={18} />, tone: '', label: t('markAttendance'), page: 'attendanceGrid' },
    { icon: <FileQuestion size={18} />, tone: 'gold', label: t('newExam'), page: 'exams' },
    { icon: <Printer size={18} />, tone: 'teal', label: t('printStudio'), page: 'printStudio' },
  ];

  return (
    <div className="page pg pg-dashboard">
      {/* Greeting hero: institute identity, live clock, range segmented */}
      <section className="card pg-hero">
        <div className="pg-hero-id">
          <span className="pg-hero-logo">
            <BusinessLogo logo={app.institute?.logoDataUrl ?? app.institute?.logo ?? app.status?.logoDataUrl}
              name={instituteName} size={66} />
          </span>
          <div className="pg-hero-text">
            <span className="pg-eyebrow">{weekday} · {ctx.date(todayISO())}</span>
            <h2>{greeting}, {instituteName}</h2>
            <p className="pg-hero-sub">
              {userName ? `${userName} · ` : ''}{t('tagline')}
              {rangeLabel ? ` · ${rangeLabel}` : ''}
            </p>
          </div>
        </div>
        <div className="pg-hero-side">
          <div className="pg-clock" role="timer" aria-label={`${weekday} ${ctx.date(todayISO())} ${clockRaw}`}>
            <span className="pg-clock-time">{clockRaw}</span>
            <span className="pg-clock-date">{weekday} · {ctx.date(todayISO())}</span>
          </div>
          <div className="pg-range-wrap">
            <div className="pg-segmented" role="tablist" aria-label={t('date')}>
              {([['today', t('today')], ['7d', t('last7')], ['30d', t('last30')], ['month', t('thisMonth')], ['custom', t('custom')]] as [Range, string][])
                .map(([r, label]) => (
                  <button key={r} role="tab" aria-selected={range === r}
                    className={`pg-seg ${range === r ? 'sel' : ''}`} onClick={() => setRange(r)}>{label}</button>
                ))}
            </div>
            {range === 'custom' && (
              <span className="pg-custom-range">
                <input type="date" className="input" value={customFrom} max={customTo}
                  aria-label={t('from')} onChange={e => setCustomFrom(e.target.value)} />
                <input type="date" className="input" value={customTo} min={customFrom}
                  aria-label={t('to')} onChange={e => setCustomTo(e.target.value)} />
              </span>
            )}
          </div>
        </div>
      </section>

      <p className="pg-range-note">{t('rangeNote')}{rangeLabel ? ` ${rangeLabel}` : ''}</p>

      {/* Today-at-a-glance strip */}
      <section className="card pg-glance pg-cq" aria-label={glanceTitle}>
        <h3 className="pg-glance-title"><Clock size={16} />{glanceTitle}</h3>
        <div className="pg-glance-grid">
          {glance.map((g, i) => (
            <button key={i} type="button" className={`pg-glance-stat ${g.hero ? 'pg-glance-hero' : ''}`}
              onClick={() => app.nav(g.page)}>
              <span className="pg-glance-valrow">{g.icon}<span className="pg-glance-val" title={g.value}>{g.value}</span></span>
              <span className="pg-glance-lbl">{g.label}</span>
              <span className="pg-glance-sub">{g.sub}</span>
            </button>
          ))}
        </div>
      </section>

      {/* KPI grid: 8 cards, balanced 4x2 / 2x4 / 1 — no orphan void */}
      <div className="pg-cq">
        <div className="pg-kpis">
          {kpis.map((k, i) => (
            <button key={i} type="button" className="pg-kpi" onClick={() => app.nav(k.page)}>
              <span className={`pg-kpi-ic ${k.tone}`}>{k.icon}</span>
              <span className="pg-kpi-val" title={k.value}>{k.value}</span>
              <span className="pg-kpi-lbl">{k.label}</span>
              {k.sub && <span className="pg-kpi-sub">{k.sub}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Quick actions: uniform equal tiles */}
      <section className="card pg-quick pg-cq">
        <h3 className="pg-glance-title"><TrendingUp size={16} />{t('quickActions')}</h3>
        <div className="pg-quick-grid">
          {quick.map((q, i) => (
            <button key={i} type="button" className="pg-quick-btn" onClick={() => app.nav(q.page)}>
              <span className={`pg-kpi-ic ${q.tone}`}>{q.icon}</span>
              <span className="pg-quick-lbl" title={q.label}>{q.label}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="pg-widgets">
        <section className="card pg-widget span2 pg-cq">
          <WidgetHeader icon={<TrendingUp size={17} />}
            title={`${t('collectionTrend')} · ${t('inRange')}`}
            actionLabel={t('viewAll')} onAction={() => app.nav('reports')} />
          <PgChart data={chartData} format={v => ctx.money(v)} emptyMsg={chartEmptyMsg} />
        </section>

        <section className="card pg-widget">
          <WidgetHeader icon={<ClipboardCheck size={17} />}
            title={`${t('attendanceReport')} · ${t('inRange')}`}
            actionLabel={t('markAttendance')} onAction={() => app.nav('attendanceGrid')} />
          <PgDonut totalLabel={t('total')} fmt={v => ctx.n(v)} parts={[
            { label: t('present'), value: attPresent ?? 0, color: '#2563eb' },
            { label: t('absent'), value: attAbsent ?? 0, color: '#b42318' },
            { label: t('late'), value: attLate ?? 0, color: '#e8b33c' },
            { label: t('leave'), value: attLeave ?? 0, color: '#6366f1' },
          ]} />
          {(attPresent ?? 0) + (attAbsent ?? 0) + (attLate ?? 0) + attLeave === 0 && (
            <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--pg-muted)', textAlign: 'center' }}>
              {bn ? 'এই সময়ে এখনো হাজিরা নেওয়া হয়নি।' : 'No attendance marked in this range yet.'}
            </p>
          )}
        </section>

        <section className="card pg-widget">
          <WidgetHeader icon={<Bell size={17} />} title={t('notifications')}
            actionLabel={t('viewAll')} onAction={() => app.nav('notices')} />
          <div className="pg-widget-scroll">
            {notifications.length === 0 ? <CompactEmpty msg={t('noNotifications')} /> : (
              <ul className="note-list">
                {notifications.map((n, i) => (
                  <li key={i}><span className={`dot ${n.tone}`} />
                    <button className="link-btn left" onClick={() => n.page && app.nav(n.page)}>{n.text}</button></li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card pg-widget">
          <WidgetHeader icon={<Clock size={17} />} title={t('todaysClasses')}
            actionLabel={t('viewAll')} onAction={() => app.nav('routineGrid')} />
          <div className="pg-widget-scroll">
            {classes.length === 0 ? <CompactEmpty msg={t('noClasses')} actionLabel={t('viewAll')} onAction={() => app.nav('routineGrid')} /> : (
              <ul className="mini-list">
                {[...classes].sort((a, b) => String(a.start_time).localeCompare(String(b.start_time))).map((c, i) => (
                  <li key={c.id ?? i}>
                    <span className="mini-time">{ctx.time(c.start_time)}–{ctx.time(c.end_time)}</span>
                    <span className="mini-main" title={String(c.batch_name ?? c.subject_name ?? c.name ?? '')}>
                      {c.batch_name ?? c.subject_name ?? c.name ?? `#${c.batch_id ?? ''}`}
                      <small>{[c.teacher_name, c.room_name].filter(Boolean).join(' · ')}</small></span>
                    {c.status && <span className={`pg-pill ${badgeTone(String(c.status))}`}>{ctx.opt(c.status)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card pg-widget">
          <WidgetHeader icon={<FileQuestion size={17} />} title={t('examsInRange')}
            actionLabel={t('viewAll')} onAction={() => app.nav('exams')} />
          <div className="pg-widget-scroll">
            {exams.length === 0 ? <CompactEmpty msg={bn ? 'এই সময়ে কোনো পরীক্ষা নেই।' : 'No exams in this range.'} actionLabel={t('newExam')} onAction={() => app.nav('exams')} /> : (
              <ul className="mini-list">
                {exams.map((e, i) => (
                  <li key={e.id ?? i}>
                    <span className="mini-time">{ctx.date(e.date)}</span>
                    <span className="mini-main" title={String(e.name ?? '')}>{e.name}
                      <small>{[ctx.opt(e.exam_type), e.full_marks ? `${ctx.n(e.full_marks)}` : ''].filter(Boolean).join(' · ')}</small></span>
                    {e.status && <span className={`pg-pill ${badgeTone(String(e.status))}`}>{ctx.opt(e.status)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card pg-widget">
          <WidgetHeader icon={<CalendarDays size={17} />} title={t('eventsInRange')}
            actionLabel={t('viewAll')} onAction={() => app.nav('events')} />
          <div className="pg-widget-scroll">
            {events.length === 0 ? <CompactEmpty msg={t('noEvents')} actionLabel={t('viewAll')} onAction={() => app.nav('events')} /> : (
              <ul className="mini-list">
                {events.map((e, i) => (
                  <li key={e.id ?? i}>
                    <span className="mini-time">{ctx.date(e.date)}</span>
                    <span className="mini-main" title={String(e.name ?? '')}>{e.name}<small>{ctx.opt(e.kind)}</small></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card pg-widget span2">
          <WidgetHeader icon={<Receipt size={17} />}
            title={`${t('recentPayments')} · ${t('inRange')}`}
            actionLabel={t('viewAll')} onAction={() => app.nav('payments')} />
          <div className="pg-widget-scroll">
            {recentPayments.length === 0 ? <CompactEmpty msg={bn ? 'এই সময়ে এখনো কোনো পেমেন্ট হয়নি।' : 'No payments in this range yet.'} actionLabel={t('collectFee')} onAction={() => app.nav('feeCollection')} /> : (
              <ul className="mini-list">
                {recentPayments.map((p, i) => (
                  <li key={p.id ?? i}>
                    <span className="mini-time">{ctx.date(p.date)}</span>
                    <span className="mini-main" title={String(p.student_name ?? p.receipt_no ?? '')}>
                      {p.student_name ?? p.receipt_no ?? `#${p.id}`}
                      <small>{[p.receipt_no, ctx.opt(p.method)].filter(Boolean).join(' · ')}</small></span>
                    <strong className="pg-mini-amount">{ctx.money(p.amount)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {byCourse.length > 0 && (
          <section className="card pg-widget span3 pg-cq">
            <WidgetHeader icon={<GraduationCap size={17} />} title={t('enrolmentByCourse')}
              actionLabel={t('viewAll')} onAction={() => app.nav('courses')} />
            <PgChart data={byCourse} format={v => ctx.n(v)} wide />
          </section>
        )}
      </div>
    </div>
  );
}
