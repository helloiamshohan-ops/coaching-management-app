import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users, GraduationCap, Layers, BookOpen, UserPlus, ClipboardCheck, Wallet, Receipt,
  AlertCircle, CalendarDays, Bell, Clock, FileQuestion, TrendingUp,
} from 'lucide-react';
import { call, callAny, listEntity, type Row } from '../api';
import { useLang, todayISO } from '../i18n';
import { BarChart, Donut, Empty, ErrorBox, Spinner, StatCard, useApp } from '../components/ui';
import { badgeTone } from '../components/CrudPage';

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

export default function Dashboard() {
  const ctx = useLang(); const { t } = ctx;
  const app = useApp();
  const [range, setRange] = useState<Range>('today');
  const [customFrom, setCustomFrom] = useState(todayISO());
  const [customTo, setCustomTo] = useState(todayISO());
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
      const [payments, invoices, expenseRows, attendanceRows, enquiryRows, examRows, eventRows] =
        await Promise.all([
          fetchAll('payments', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('invoices'),
          fetchAll('expenses', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('attendance', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('enquiries', { sortBy: 'enquiry_date', sortDir: 'asc' }),
          fetchAll('exams', { sortBy: 'date', sortDir: 'asc' }),
          fetchAll('events', { sortBy: 'date', sortDir: 'asc' }),
        ]);
      const ranged: Row = { from, to };
      if (payments) {
        const done = payments.filter(r => r.status === 'Completed' && inRange(r.date, from, to));
        ranged.collected = done.reduce((a, r) => a + Number(r.amount ?? 0), 0);
        ranged.recentPayments = [...done]
          .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
        ranged.collectionSeries = buckets(from, to,
          done.map(r => ({ date: String(r.date).slice(0, 10), value: Number(r.amount ?? 0) })));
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
  const collectionSeries = Array.isArray(ranged.collectionSeries)
    ? (ranged.collectionSeries as Row[]).map((x: Row) => ({
        label: /^\d{4}-\d{2}$/.test(String(x.label)) ? ctx.date(String(x.label) + '-01') : ctx.date(x.label),
        value: Number(x.value ?? 0),
      }))
    : d._serviceRanged ? series(['collectionTrend', 'collections', 'dailyCollection']) : [];
  const attendanceSeries = d._serviceRanged ? series(['attendanceSeries', 'attendanceTrend', 'dailyAttendance']) : [];
  const byCourseRaw = pick(d, ['enrollmentByCourse', 'studentsByCourse', 'enrolmentByCourse', 'byCourse']);
  const byCourse = Array.isArray(byCourseRaw)
    ? byCourseRaw.slice(0, 8).map((x: any) => ({ label: String(x.label ?? x.name ?? x.course ?? ''), value: Number(x.value ?? x.count ?? x.students ?? 0) }))
    : [];

  const notices: Row[] = (pick(d, ['notices', 'notifications']) as Row[]) ?? [];
  const events: Row[] = Array.isArray(ranged.events) ? ranged.events : [];
  const classes: Row[] = (pick(d, ['todayClasses', 'todaysClasses', 'classesToday']) as Row[]) ?? [];
  const exams: Row[] = Array.isArray(ranged.exams) ? ranged.exams : [];
  const recentPayments: Row[] = Array.isArray(ranged.recentPayments) ? ranged.recentPayments
    : d._serviceRanged ? ((pick(d, ['recentPayments', 'payments']) as Row[]) ?? []) : [];
  const followUps = num(pick(d, ['followUps', 'followUpsDue', 'pendingFollowUps']));
  const overdueCount = num(pick(d, ['overdueInvoices', 'overdue', 'dueCount']));

  const notifications = useMemo(() => {
    const out: { text: string; tone: string; page?: string }[] = [];
    if (followUps) out.push({ text: `${t('followUps')}: ${ctx.n(followUps)}`, tone: 'warn', page: 'enquiries' });
    if (overdueCount) out.push({ text: `${t('duesDue')}: ${ctx.n(overdueCount)}`, tone: 'bad', page: 'feeCollection' });
    if (enquiries) out.push({ text: `${t('newEnquiries')}: ${ctx.n(enquiries)}`, tone: 'info', page: 'enquiries' });
    for (const n of notices.slice(0, 4)) out.push({ text: String(n.name ?? n.title ?? n.message ?? n.body ?? ''), tone: 'info', page: 'notices' });
    return out;
  }, [followUps, overdueCount, enquiries, notices]); // eslint-disable-line

  if (loading && !data) return <div className="page"><Spinner /></div>;
  if (error && !data) return <div className="page"><ErrorBox msg={error} onRetry={load} /></div>;

  return (
    <div className="page dashboard">
      <div className="page-head">
        <div>
          <h2>{greeting}{userName ? `, ${userName}` : ''}</h2>
          <p className="muted">{app.institute?.name ?? t('tagline')} · {ctx.date(todayISO())}</p>
        </div>
        <div className="range-bar" role="tablist" aria-label="range">
          {([['today', t('today')], ['7d', t('last7')], ['30d', t('last30')], ['month', t('thisMonth')], ['custom', t('custom')]] as [Range, string][])
            .map(([r, label]) => (
              <button key={r} className={`chip ${range === r ? 'sel' : ''}`} onClick={() => setRange(r)}>{label}</button>
            ))}
          {range === 'custom' && (
            <span className="custom-range">
              <input type="date" className="input small" value={customFrom} max={customTo} onChange={e => setCustomFrom(e.target.value)} />
              <input type="date" className="input small" value={customTo} min={customFrom} onChange={e => setCustomTo(e.target.value)} />
            </span>
          )}
        </div>
      </div>

      <p className="muted small range-note">{t('rangeNote')}{rangeLabel ? ` ${rangeLabel}` : ''}</p>

      <div className="stat-grid">
        <StatCard icon={<GraduationCap size={22} />} label={t('activeStudents')} tone="navy"
          value={students !== undefined ? ctx.n(students) : '—'} onClick={() => app.nav('students')} />
        <StatCard icon={<Users size={22} />} label={t('teachers')} tone="teal"
          value={teachers !== undefined ? ctx.n(teachers) : '—'} onClick={() => app.nav('teachers')} />
        <StatCard icon={<Layers size={22} />} label={t('batches')} tone="amber"
          value={batches !== undefined ? ctx.n(batches) : '—'} onClick={() => app.nav('batches')} />
        <StatCard icon={<BookOpen size={22} />} label={t('courses')} tone="navy"
          value={courses !== undefined ? ctx.n(courses) : '—'} onClick={() => app.nav('courses')} />
        <StatCard icon={<UserPlus size={22} />} label={t('newEnquiries')} tone="teal"
          value={enquiries !== undefined ? ctx.n(enquiries) : '—'} sub={t('inRange')}
          onClick={() => app.nav('enquiries')} />
        <StatCard icon={<ClipboardCheck size={22} />} label={t('attendanceReport')} tone="amber"
          value={attPct !== undefined ? `${ctx.n(attPct)}%` : '—'}
          sub={attPresent !== undefined ? `${t('present')} ${ctx.n(attPresent)} · ${t('absent')} ${ctx.n(attAbsent ?? 0)}` : undefined}
          onClick={() => app.nav('attendanceGrid')} />
        <StatCard icon={<Wallet size={22} />} label={t('collected')} tone="teal"
          value={collected !== undefined ? ctx.money(collected) : '—'}
          sub={billed !== undefined ? `${t('billed')} ${ctx.money(billed)} · ${t('inRange')}` : t('inRange')}
          onClick={() => app.nav('feeCollection')} />
        <StatCard icon={<AlertCircle size={22} />} label={t('due')} tone="rose"
          value={due !== undefined ? ctx.money(due) : '—'}
          sub={`${t('currentTotal')}${expenses !== undefined ? ` · ${t('expenses')} ${ctx.money(expenses)} (${t('inRange')})` : ''}`}
          onClick={() => app.nav('feeCollection')} />
      </div>

      <div className="dash-grid">
        <section className="card widget span2">
          <header><h3><TrendingUp size={17} />{t('collectionTrend')} · {t('inRange')}</h3>
            <button className="link-btn" onClick={() => app.nav('reports')}>{t('viewAll')}</button></header>
          {collectionSeries.length
            ? <BarChart data={collectionSeries} format={v => ctx.money(v)} />
            : <div className="finance-mini">
                <div><small>{t('billed')}</small><strong>{billed !== undefined ? ctx.money(billed) : '—'}</strong></div>
                <div><small>{t('collected')}</small><strong className="teal">{collected !== undefined ? ctx.money(collected) : '—'}</strong></div>
                <div><small>{t('due')}</small><strong className="rose">{due !== undefined ? ctx.money(due) : '—'}</strong></div>
                <div><small>{t('expenses')}</small><strong>{expenses !== undefined ? ctx.money(expenses) : '—'}</strong></div>
                <div><small>{t('net')}</small><strong>{collected !== undefined ? ctx.money(collected - (expenses ?? 0)) : '—'}</strong></div>
              </div>}
        </section>

        <section className="card widget">
          <header><h3><ClipboardCheck size={17} />{t('attendanceReport')} · {t('inRange')}</h3>
            <button className="link-btn" onClick={() => app.nav('attendanceGrid')}>{t('markAttendance')}</button></header>
          {(attPresent ?? 0) + (attAbsent ?? 0) + (attLate ?? 0) + (attLeave ?? 0) > 0 ? (
            <Donut parts={[
              { label: t('present'), value: attPresent ?? 0, color: '#0d9488' },
              { label: t('absent'), value: attAbsent ?? 0, color: '#e11d48' },
              { label: t('late'), value: attLate ?? 0, color: '#f59e0b' },
              { label: t('leave'), value: attLeave ?? 0, color: '#6366f1' },
            ]} />
          ) : attendanceSeries.length ? <BarChart data={attendanceSeries} format={v => `${ctx.n(v)}%`} /> : <Empty />}
        </section>

        <section className="card widget">
          <header><h3><Bell size={17} />{t('notifications')}</h3></header>
          <div className="widget-scroll">
            {notifications.length === 0 ? <Empty msg={t('noNotifications')} /> : (
              <ul className="note-list">
                {notifications.map((n, i) => (
                  <li key={i}><span className={`dot ${n.tone}`} />
                    <button className="link-btn left" onClick={() => n.page && app.nav(n.page)}>{n.text}</button></li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card widget">
          <header><h3><Clock size={17} />{t('todaysClasses')}</h3>
            <button className="link-btn" onClick={() => app.nav('routineGrid')}>{t('viewAll')}</button></header>
          <div className="widget-scroll">
            {classes.length === 0 ? <Empty msg={t('noClasses')} /> : (
              <ul className="mini-list">
                {[...classes].sort((a, b) => String(a.start_time).localeCompare(String(b.start_time))).slice(0, 10).map((c, i) => (
                  <li key={c.id ?? i}>
                    <span className="mini-time">{ctx.time(c.start_time)}–{ctx.time(c.end_time)}</span>
                    <span className="mini-main">{c.batch_name ?? c.subject_name ?? c.name ?? `#${c.batch_id ?? ''}`}
                      <small>{[c.teacher_name, c.room_name].filter(Boolean).join(' · ')}</small></span>
                    {c.status && <span className={`badge ${badgeTone(String(c.status))}`}>{ctx.opt(c.status)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card widget">
          <header><h3><FileQuestion size={17} />{t('examsInRange')}</h3>
            <button className="link-btn" onClick={() => app.nav('exams')}>{t('viewAll')}</button></header>
          <div className="widget-scroll">
            {exams.length === 0 ? <Empty /> : (
              <ul className="mini-list">
                {exams.slice(0, 8).map((e, i) => (
                  <li key={e.id ?? i}>
                    <span className="mini-time">{ctx.date(e.date)}</span>
                    <span className="mini-main">{e.name}<small>{[ctx.opt(e.exam_type), e.full_marks ? `${ctx.n(e.full_marks)}` : ''].filter(Boolean).join(' · ')}</small></span>
                    {e.status && <span className={`badge ${badgeTone(String(e.status))}`}>{ctx.opt(e.status)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card widget">
          <header><h3><CalendarDays size={17} />{t('eventsInRange')}</h3>
            <button className="link-btn" onClick={() => app.nav('events')}>{t('viewAll')}</button></header>
          <div className="widget-scroll">
            {events.length === 0 ? <Empty msg={t('noEvents')} /> : (
              <ul className="mini-list">
                {events.slice(0, 8).map((e, i) => (
                  <li key={e.id ?? i}>
                    <span className="mini-time">{ctx.date(e.date)}</span>
                    <span className="mini-main">{e.name}<small>{ctx.opt(e.kind)}</small></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {byCourse.length > 0 && (
          <section className="card widget span2">
            <header><h3><GraduationCap size={17} />{t('enrolmentByCourse')}</h3></header>
            <BarChart data={byCourse} />
          </section>
        )}

        {recentPayments.length > 0 && (
          <section className="card widget span2">
            <header><h3><Receipt size={17} />{t('recentPayments')} · {t('inRange')}</h3>
              <button className="link-btn" onClick={() => app.nav('payments')}>{t('viewAll')}</button></header>
            <div className="widget-scroll">
              <ul className="mini-list">
                {recentPayments.slice(0, 8).map((p, i) => (
                  <li key={p.id ?? i}>
                    <span className="mini-time">{ctx.date(p.date)}</span>
                    <span className="mini-main">{p.student_name ?? p.receipt_no ?? `#${p.id}`}
                      <small>{ctx.opt(p.method)}</small></span>
                    <strong>{ctx.money(p.amount)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>

      <section className="card widget quick">
        <header><h3>{t('quickActions')}</h3></header>
        <div className="quick-row">
          <button className="btn" onClick={() => app.nav('students')}><GraduationCap size={16} />{t('newStudent')}</button>
          <button className="btn" onClick={() => app.nav('enquiries')}><UserPlus size={16} />{t('newEnquiry')}</button>
          <button className="btn" onClick={() => app.nav('feeCollection')}><Wallet size={16} />{t('collectFee')}</button>
          <button className="btn" onClick={() => app.nav('attendanceGrid')}><ClipboardCheck size={16} />{t('markAttendance')}</button>
          <button className="btn" onClick={() => app.nav('exams')}><FileQuestion size={16} />{t('newExam')}</button>
          <button className="btn" onClick={() => app.nav('printStudio')}><Receipt size={16} />{t('printStudio')}</button>
        </div>
      </section>
    </div>
  );
}
