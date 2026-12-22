// Competitor-gap wave screens (docs/COMPETITOR_GAP_CM.md §5-6).
// Honest offline substitutes only: messages are copied (never sent), online
// classes are link records, OMR is bubble-sheet entry (never machine-read),
// barcode entry uses a keyboard-wedge scanner on the admit card.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Download, Plus, RefreshCw, Save, ScanBarcode, AlertTriangle,
  CheckCircle2, Phone, Printer, Video, Package, Bus, BedDouble, Wrench,
} from 'lucide-react';
import { call, downloadText, listEntity, type Row } from '../api';
import { useLang, todayISO, toPaisa, bnDigits, parseNumInput } from '../i18n';
import CrudPage, { badgeTone } from '../components/CrudPage';
import { Empty, ErrorBox, Modal, RefPicker, Spinner, entityByKey, fetchRefs, useApp } from '../components/ui';
import './pages.css';

type Ctx = ReturnType<typeof useLang>;
const L = (ctx: Ctx, en: string, bn: string) => (ctx.lang === 'bn' ? bn : en);

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
export const renderTpl = (body: unknown, values: Record<string, unknown>): string =>
  String(body ?? '').replace(/\{([a-z_]+)\}/gi, (_m, k: string) =>
    values[k] === null || values[k] === undefined ? '' : String(values[k]))
    .replace(/[ \t]{2,}/g, ' ').trim();

async function loadTemplates(kind?: string): Promise<Row[]> {
  const { rows } = await listEntity('messageTemplates', { page: 1, pageSize: 200 });
  return rows.filter(r => String(r.status ?? 'Active') === 'Active'
    && (!kind || String(r.kind) === kind));
}
function pickTemplate(rows: Row[], ctx: Ctx): Row | null {
  const want = ctx.lang === 'bn' ? 'Bengali' : 'English';
  return rows.find(r => String(r.lang) === want) ?? rows[0] ?? null;
}

function Tabs({ tabs, active, onChange }: {
  tabs: [string, string][]; active: string; onChange: (k: string) => void;
}) {
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = tabs.findIndex(([k]) => k === active);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    onChange(next[0]);
    (e.currentTarget as HTMLElement)
      .querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [tabs.findIndex(([k]) => k === next[0])]?.focus();
  };
  return (
    <div className="range-bar" role="tablist" onKeyDown={onKey}>
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={active === k}
          className={`chip ${active === k ? 'sel' : ''}`} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}
function CrudTab({ entityKey }: { entityKey: string }) {
  const e = entityByKey(entityKey);
  return e ? <CrudPage key={e.key} entity={e} /> : <Empty />;
}
function Head({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="page-head"><div><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}</div>
      {children && <div className="head-actions">{children}</div>}</div>
  );
}
function Kpis({ items }: { items: [string, string][] }) {
  return (
    <div className="stat-grid small">
      {items.map(([label, value], i) => (
        <div key={i} className="kpi-card"><small>{label}</small><strong>{value}</strong></div>
      ))}
    </div>
  );
}
function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="card table-card"><div className="table-scroll"><table className="table">
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table></div></div>
  );
}
const badge = (v: unknown, ctx: Ctx) => v
  ? <span className={`badge ${badgeTone(String(v))}`}>{ctx.opt(v)}</span> : '—';

/** Direct A4 print for a gap document: generates via print.render with
 *  the screen's current selection, previews in a modal, prints the
 *  frame (exact @page geometry lives in print.ts). */
function PrintButton({ kind, params, label, small, disabled }: {
  kind: string; params?: Row; label?: string; small?: boolean; disabled?: boolean;
}) {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [html, setHtml] = useState('');
  const [busy, setBusy] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const open = async () => {
    setBusy(true);
    try {
      const res: any = await call('print.render', { kind, lang: ctx.lang, ...(params ?? {}) });
      const out = typeof res === 'string' ? res : res?.html ?? '';
      if (out) setHtml(out);
      else app.toast(t('error'), 'err');
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  return (
    <>
      <button className={`btn ghost${small ? ' small' : ''}`} disabled={disabled || busy}
        onClick={open}>
        <Printer size={small ? 14 : 15} />{busy ? t('loading') : (label ?? t('print'))}
      </button>
      {html && (
        <Modal wide title={label ?? t('print')} onClose={() => setHtml('')}>
          <iframe ref={frameRef} title={t('preview')} srcDoc={html} className="print-frame" />
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setHtml('')}>{t('close')}</button>
            <button className="btn primary" onClick={() => {
              const w = frameRef.current?.contentWindow;
              if (w) { w.focus(); w.print(); }
            }}><Printer size={15} />{t('print')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ---------------- Guardian hub: templates / defaulters / at-risk / meetings
function CopyComposer() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [templates, setTemplates] = useState<Row[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Row>({});
  const load = useCallback(async () => {
    try {
      let rows = await loadTemplates();
      if (!rows.length && !app.readOnly) {
        await call('academic.ensureMessageTemplates', {}).catch(() => null);
        rows = await loadTemplates();
      }
      setTemplates(rows);
      const picked = pickTemplate(rows, ctx);
      if (picked) setTemplateId(String(picked.id));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const template = templates.find(r => String(r.id) === templateId) ?? null;
  const preview = template ? renderTpl(template.body, {
    institute: app.institute?.name ?? '', phone: app.institute?.phone ?? '', ...values,
  }) : '';
  const fields: [string, string, string][] = [
    ['student', 'Student', 'শিক্ষার্থী'], ['guardian', 'Guardian', 'অভিভাবক'],
    ['batch', 'Batch', 'ব্যাচ'], ['amount', 'Amount', 'পরিমাণ'],
    ['due_date', 'Due Date', 'শেষ তারিখ'], ['exam', 'Exam', 'পরীক্ষা'],
    ['marks', 'Marks', 'নম্বর'], ['rank', 'Rank', 'মেধাক্রম'],
    ['date', 'Date', 'তারিখ'], ['time', 'Time', 'সময়'],
  ];
  return (
    <div className="card pad">
      <div className="card-title">{t('copyMessage')}</div>
      <p className="muted">{t('copyOnlyNote')}</p>
      <div className="form-grid">
        <label className="form-field span2"><span>{t('selectTemplate')}</span>
          <select className="input" value={templateId} onChange={e => setTemplateId(e.target.value)}>
            {templates.map(r => <option key={r.id} value={r.id}>{r.name} · {ctx.opt(r.kind)} · {ctx.opt(r.lang)}</option>)}
          </select></label>
        {fields.map(([k, en, bn]) => (
          <label key={k} className="form-field"><span>{L(ctx, en, bn)}</span>
            <input className="input" value={values[k] ?? ''}
              onChange={e => setValues({ ...values, [k]: e.target.value })} /></label>
        ))}
      </div>
      {templates.length === 0 && <Empty msg={L(ctx, 'No message templates yet — add one in the Templates tab.',
        'এখনো কোনো বার্তার টেমপ্লেট নেই — টেমপ্লেট ট্যাব থেকে যোগ করুন।')} />}
      {preview && <div className="banner info" style={{ marginTop: 12 }}><span className="grow">{preview}</span></div>}
      <div className="modal-actions">
        <button className="btn primary" disabled={!preview} onClick={async () => {
          app.toast(await copyText(preview) ? t('copied') : t('error'));
        }}><Copy size={15} />{t('copyMessage')}</button>
      </div>
    </div>
  );
}

export function DefaulterBoard() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [data, setData] = useState<Row | null>(null);
  const [bucket, setBucket] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [follow, setFollow] = useState<Row>({ channel: 'Call', outcome: 'Promised' });
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await call('finance.defaulterList', {})); }
    catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const students: Row[] = data?.students ?? [];
  const shown = bucket === 'All' ? students
    : students.filter(s => Number(s.aging?.[bucket] ?? 0) > 0);
  const messageFor = async (s: Row): Promise<string> => {
    const tpl = pickTemplate(await loadTemplates('Fee Due'), ctx);
    const body = tpl?.body ?? '{student}: {amount} due by {due_date}';
    return renderTpl(body, { student: s.student_name, guardian: '',
      batch: s.batch_name ?? '', amount: ctx.money(s.due),
      due_date: s.oldest_due_date ? ctx.date(s.oldest_due_date) : '',
      institute: app.institute?.name ?? '', phone: app.institute?.phone ?? '' });
  };
  const bulk = async (download: boolean) => {
    const lines: string[] = [];
    for (const s of shown) lines.push(`${s.guardian_phone ?? ''}\t${await messageFor(s)}`);
    if (download) downloadText('defaulter-call-list.txt', lines.join('\n'), 'text/plain;charset=utf-8');
    else app.toast(await copyText(lines.join('\n')) ? `${t('copied')}: ${ctx.n(lines.length)}` : t('error'));
  };
  const logFollow = async () => {
    if (!follow.student_id) { app.toast(t('selectStudent'), 'err'); return; }
    try {
      await call('finance.logFeeFollowup', { student_id: follow.student_id,
        channel: follow.channel, outcome: follow.outcome,
        promise_date: follow.promise_date || null,
        promised_amount: toPaisa(follow.promised_amount || 0), notes: follow.notes || null });
      app.toast(t('saved')); setFollow({ channel: 'Call', outcome: 'Promised' }); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const buckets = ['All', 'Current', '1-30', '31-60', '61-90', '90+'];
  return (
    <div>
      <Head title={t('defaulterBoard')}
        sub={`${t('due')}: ${ctx.money(data?.total_due ?? 0)} · ${t('copyOnlyNote')}`}>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
        <button className="btn ghost" disabled={!shown.length} onClick={() => bulk(false)}>
          <Copy size={15} />{t('bulkCopy')}</button>
        <button className="btn ghost" disabled={!shown.length} onClick={() => bulk(true)}>
          <Download size={15} />{t('downloadList')}</button>
        <PrintButton kind="defaulter-list" label={L(ctx, 'Print Defaulter List', 'বকেয়া তালিকা ছাপুন')} />
      </Head>
      <Kpis items={buckets.slice(1).map(b => [`${t('ageing')} ${ctx.lang === 'bn' ? b.replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[Number(d)]) : b}`,
        ctx.money(data?.aging?.[b] ?? 0)] as [string, string])} />
      <Tabs tabs={buckets.map(b => [b, b === 'All' ? t('all') : b === 'Current' ? ctx.opt('Current') : ctx.lang === 'bn' ? bnDigits(b) : b])} active={bucket} onChange={setBucket} />
      {loading ? <Spinner /> : error ? <ErrorBox msg={error} onRetry={load} />
        : shown.length === 0 ? <div className="card"><Empty /></div> : (
          <Table head={[t('students'), t('guardianPhone'), t('batch'), t('due'), t('stage'), t('promiseDate'), t('actions')]}>
            {shown.map(s => (
              <tr key={s.student_id} className={s.promise_overdue ? 'row-overdue' : ''}>
                <td className="strong">{s.student_name ?? s.student_id}
                  <small className="muted block">{ctx.n(s.invoices)} {t('invoice')}</small></td>
                <td>{s.guardian_phone ?? '—'}</td><td>{s.batch_name ?? '—'}</td>
                <td className="strong">{ctx.money(s.due)}</td>
                <td>{badge(s.stage, ctx)}</td>
                <td>{s.promise_date ? ctx.date(s.promise_date) : '—'}
                  {s.promise_due_today && <span className="badge warn">{t('today')}</span>}
                  {s.promise_overdue && <span className="badge bad">{t('overdue')}</span>}</td>
                <td><div className="head-actions">
                  <button className="btn ghost small" onClick={async () =>
                    app.toast(await copyText(await messageFor(s)) ? t('copied') : t('error'))}>
                    <Copy size={14} />{t('copy')}</button>
                  <button className="btn ghost small" disabled={app.readOnly}
                    onClick={() => setFollow({ ...follow, student_id: s.student_id })}>
                    <Phone size={14} />{t('logFollowup')}</button>
                </div></td>
              </tr>
            ))}
          </Table>
        )}
      {!app.readOnly && (
        <div className="card pad">
          <div className="card-title">{t('logFollowup')}</div>
          <div className="form-grid">
            <label className="form-field span2"><span>{t('students')}</span>
              <RefPicker entity="students" value={follow.student_id ?? ''}
                onChange={v => setFollow({ ...follow, student_id: v })} placeholder={t('selectStudent')} /></label>
            <label className="form-field"><span>{t('channel')}</span>
              <select className="input" value={follow.channel}
                onChange={e => setFollow({ ...follow, channel: e.target.value })}>
                {['Call', 'Visit', 'Message Copied', 'Guardian Meeting', 'Other']
                  .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
              </select></label>
            <label className="form-field"><span>{t('outcome')}</span>
              <select className="input" value={follow.outcome}
                onChange={e => setFollow({ ...follow, outcome: e.target.value })}>
                {['Promised', 'Paid', 'No Answer', 'Refused', 'Wrong Number', 'Will Visit', 'Other']
                  .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
              </select></label>
            <label className="form-field"><span>{t('promiseDate')}</span>
              <input type="date" className="input" value={follow.promise_date ?? ''}
                onChange={e => setFollow({ ...follow, promise_date: e.target.value })} /></label>
            <label className="form-field"><span>{t('promisedAmount')} (৳)</span>
              <input type="text" inputMode="decimal" className="input" value={follow.promised_amount ?? ''}
                onChange={e => setFollow({ ...follow, promised_amount: e.target.value })} /></label>
            <label className="form-field span2"><span>{t('note')}</span>
              <input className="input" value={follow.notes ?? ''}
                onChange={e => setFollow({ ...follow, notes: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" onClick={logFollow}><Save size={15} />{t('save')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function AtRisk() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [minStreak, setMinStreak] = useState('3');
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await call('academic.absenceStreaks', { minStreak: Math.max(parseNumInput(minStreak) || 3, 1) })); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setLoading(false);
  }, [minStreak]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const rows: Row[] = data?.students ?? [];
  const copyFor = async (s: Row) => {
    const tpl = pickTemplate(await loadTemplates('Absence'), ctx);
    const msg = renderTpl(tpl?.body ?? '{student} absent', { student: s.studentName,
      batch: s.batchName ?? '', date: ctx.date(todayISO()),
      institute: app.institute?.name ?? '', phone: app.institute?.phone ?? '' });
    app.toast(await copyText(msg) ? t('copied') : t('error'));
  };
  return (
    <div>
      <Head title={t('atRisk')} sub={t('copyOnlyNote')}>
        <label className="filter-item"><span>{t('streak')}</span>
          <input type="text" inputMode="numeric" className="input small" value={minStreak}
            onChange={e => setMinStreak(e.target.value)} /></label>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
      </Head>
      {loading ? <Spinner /> : rows.length === 0 ? <div className="card"><Empty /></div> : (
        <Table head={[t('students'), t('guardianPhone'), t('batch'), t('streak'), t('absentDays'), t('lastPresent'), t('actions')]}>
          {rows.map(s => (
            <tr key={s.studentId}>
              <td className="strong">{s.studentName}{s.roll && <small className="muted"> · {s.roll}</small>}</td>
              <td>{s.guardianPhone ?? '—'}</td><td>{s.batchName ?? '—'}</td>
              <td><span className="badge bad">{ctx.n(s.streak)}</span></td>
              <td>{ctx.n(s.absentTotal)}</td><td>{ctx.date(s.lastPresentDate)}</td>
              <td><button className="btn ghost small" onClick={() => copyFor(s)}>
                <Copy size={14} />{t('copyMessage')}</button></td>
            </tr>
          ))}
        </Table>
      )}
      {(data?.atRiskByMarks?.length ?? 0) > 0 && (
        <div className="card pad"><div className="card-title">{L(ctx, 'At risk by marks', 'নম্বরের ভিত্তিতে ঝুঁকিতে')}</div>
          <p className="muted">{data?.atRiskByMarks.map((s: Row) =>
            `${s.studentName ?? s.studentId} (${ctx.n(s.avgPct, 1)}%)`).join(' · ')}</p></div>
      )}
    </div>
  );
}

function GuardianMeetings() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [form, setForm] = useState<Row>({ date: todayISO(), start_time: '16:00' });
  const [meetingId, setMeetingId] = useState<any>('');
  const [minutesPer, setMinutesPer] = useState('10');
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Row | null>(null);
  const loadSummary = useCallback(async () => {
    if (!meetingId) { setSummary(null); return; }
    try { setSummary(await call('academic.meetingSummary', { meetingId })); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, [meetingId]); // eslint-disable-line
  useEffect(() => { loadSummary(); }, [loadSummary]);
  const create = async () => {
    if (!String(form.name ?? '').trim() || !form.date || !form.start_time) {
      app.toast(t('required'), 'err'); return;
    }
    setBusy(true);
    try {
      const m = await call('meetings.create', { name: form.name, batch_id: form.batch_id || null,
        date: form.date, start_time: form.start_time, venue: form.venue || null,
        agenda: form.agenda || null, status: 'Scheduled' });
      app.toast(t('saved')); setMeetingId(m.id);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  const generate = async () => {
    try {
      const res = await call('academic.generateMeetingSlots',
        { meetingId, minutesPer: Math.max(parseNumInput(minutesPer) || 10, 1) });
      app.toast(`${t('saved')}: ${ctx.n(res.createdCount)}`); loadSummary();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const copyInvite = async (slot: Row) => {
    const tpl = pickTemplate(await loadTemplates('Meeting'), ctx);
    const msg = renderTpl(tpl?.body ?? '{student} meeting {date} {time}', {
      student: slot.student_name, guardian: slot.guardian_name ?? '',
      batch: summary?.meeting?.name ?? '', date: ctx.date(summary?.meeting?.date),
      time: ctx.time(slot.slot_time), institute: app.institute?.name ?? '',
      phone: app.institute?.phone ?? '' });
    app.toast(await copyText(msg) ? t('copied') : t('error'));
  };
  return (
    <div>
      <Head title={t('guardianMeetings')} sub={t('copyOnlyNote')}>
        <PrintButton kind="meeting-schedule" params={{ meetingId }}
          disabled={!meetingId}
          label={L(ctx, 'Print Schedule', 'সময়সূচি ছাপুন')} />
      </Head>
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('createMeeting')}</div>
          <div className="form-grid">
            <label className="form-field span2"><span>{L(ctx, 'Meeting Title', 'সভার শিরোনাম')}</span>
              <input className="input" value={form.name ?? ''}
                onChange={e => setForm({ ...form, name: e.target.value })} /></label>
            <label className="form-field"><span>{t('batch')}</span>
              <RefPicker entity="batches" value={form.batch_id ?? ''}
                onChange={v => setForm({ ...form, batch_id: v })} /></label>
            <label className="form-field"><span>{t('meetingDate')}</span>
              <input type="date" className="input" value={form.date}
                onChange={e => setForm({ ...form, date: e.target.value })} /></label>
            <label className="form-field"><span>{t('time')}</span>
              <input type="time" className="input" value={form.start_time}
                onChange={e => setForm({ ...form, start_time: e.target.value })} /></label>
            <label className="form-field"><span>{t('venue')}</span>
              <input className="input" value={form.venue ?? ''}
                onChange={e => setForm({ ...form, venue: e.target.value })} /></label>
            <label className="form-field span2"><span>{t('agenda')}</span>
              <input className="input" value={form.agenda ?? ''}
                onChange={e => setForm({ ...form, agenda: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" disabled={!String(form.name ?? '').trim() || busy} onClick={create}>
              <Plus size={15} />{t('createMeeting')}</button>
          </div>
        </div>
      )}
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('selectMeeting')}</span>
          <RefPicker entity="meetings" value={meetingId} onChange={setMeetingId}
            placeholder={t('selectMeeting')} allowEmpty={false} /></label>
        <label className="filter-item"><span>{t('minutesPerGuardian')}</span>
          <input type="text" inputMode="numeric" className="input small" value={minutesPer}
            onChange={e => setMinutesPer(e.target.value)} /></label>
        <button className="btn primary" disabled={!meetingId || app.readOnly} onClick={generate}>
          {t('generateSlots')}</button>
      </div>
      {summary && (
        <>
          <Kpis items={[[t('total'), ctx.n(summary.total)],
            [t('attended'), `${ctx.n(summary.counts?.Attended ?? 0)} (${ctx.n(summary.attendedPct ?? 0, 1)}%)`],
            [ctx.opt('Confirmed'), ctx.n(summary.counts?.Confirmed ?? 0)],
            [ctx.opt('Invited'), ctx.n(summary.counts?.Invited ?? 0)]]} />
          <Table head={[t('slotTime'), t('students'), t('guardianName'), t('guardianPhone'), t('status'), t('actions')]}>
            {(summary.slots ?? []).map((slot: Row) => (
              <tr key={slot.id}>
                <td className="strong">{ctx.time(slot.slot_time)}</td>
                <td>{slot.student_name ?? slot.student_id}</td>
                <td>{slot.guardian_name ?? '—'}</td><td>{slot.guardian_phone ?? '—'}</td>
                <td>{app.readOnly ? badge(slot.status, ctx) : (
                  <select className="input small" value={slot.status ?? 'Invited'}
                    onChange={async e => {
                      await call('meetingSlots.update', { id: slot.id, status: e.target.value })
                        .catch((err: any) => app.toast(err.message, 'err'));
                      loadSummary();
                    }}>
                    {['Invited', 'Confirmed', 'Attended', 'Absent']
                      .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
                  </select>)}</td>
                <td><div className="head-actions">
                  <button className="btn ghost small" onClick={() => copyInvite(slot)}>
                    <Copy size={14} />{t('copyMessage')}</button>
                  <PrintButton small kind="meeting-slip" params={{ slotId: slot.id }}
                    label={L(ctx, 'Print Slip', 'স্লিপ ছাপুন')} />
                </div></td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <CrudTab entityKey="meetings" />
      <CrudTab entityKey="meetingSlots" />
    </div>
  );
}

export function GuardianHub() {
  const ctx = useLang(); const { t } = ctx;
  const [tab, setTab] = useState('defaulter');
  return (
    <div className="page pg">
      <Head title={t('guardianHub')} sub={t('copyOnlyNote')} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['defaulter', t('defaulterBoard')], ['atrisk', t('atRisk')],
        ['meetings', t('guardianMeetings')], ['compose', t('copyMessage')],
        ['templates', L(ctx, 'Templates', 'টেমপ্লেট')],
        ['complaints', L(ctx, 'Complaints', 'অভিযোগ')],
      ]} />
      {tab === 'defaulter' && <DefaulterBoard />}
      {tab === 'atrisk' && <AtRisk />}
      {tab === 'meetings' && <GuardianMeetings />}
      {tab === 'compose' && <CopyComposer />}
      {tab === 'templates' && <CrudTab entityKey="messageTemplates" />}
      {tab === 'complaints' && <CrudTab entityKey="complaints" />}
    </div>
  );
}

// ---------------- Progress report ------------------------------------------
export function ProgressReportPage() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [mode, setMode] = useState<'student' | 'batch'>('student');
  const [studentId, setStudentId] = useState<any>('');
  const [batchId, setBatchId] = useState<any>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<Row | null>(null);
  const [remark, setRemark] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (mode === 'student' && !studentId) return;
    if (mode === 'batch' && !batchId) return;
    if (from && to && from > to) { app.toast(t('invalidRange'), 'err'); return; }
    setLoading(true);
    try {
      const res = mode === 'student'
        ? await call('academic.progressReport', { studentId, from: from || undefined, to })
        : await call('academic.batchProgress', { batchId, from: from || undefined, to });
      setData(res); setRemark(res.remark?.remark ?? '');
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setLoading(false);
  }, [mode, studentId, batchId, from, to]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const saveRemark = async () => {
    try {
      await call('academic.saveReportRemark', { studentId, from: from || undefined, to,
        periodLabel: `${from || '…'} – ${to}`, remark, guardianSignature: true });
      app.toast(t('saved')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div className="page pg">
      <Head title={t('progressReport')} sub={t('printFromStudio')}>
        <PrintButton kind={mode === 'student' ? 'progress-card' : 'batch-progress'}
          params={mode === 'student'
            ? { studentId, from: from || undefined, to }
            : { batchId, from: from || undefined, to }}
          disabled={mode === 'student' ? !studentId : !batchId}
          label={mode === 'student'
            ? L(ctx, 'Print Progress Card', 'অগ্রগতি কার্ড ছাপুন')
            : L(ctx, 'Print Batch Progress', 'ব্যাচ অগ্রগতি ছাপুন')} />
      </Head>
      <Tabs active={mode} onChange={k => { setMode(k as any); setData(null); }} tabs={[
        ['student', t('students')], ['batch', t('batchProgress')]]} />
      <div className="toolbar card">
        {mode === 'student'
          ? <label className="filter-item grow"><span>{t('students')}</span>
              <RefPicker entity="students" value={studentId} onChange={setStudentId}
                placeholder={t('selectStudent')} allowEmpty={false} /></label>
          : <label className="filter-item grow"><span>{t('batch')}</span>
              <RefPicker entity="batches" value={batchId} onChange={setBatchId}
                placeholder={t('selectBatch')} allowEmpty={false} /></label>}
        <label className="filter-item"><span>{t('from')}</span>
          <input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="filter-item"><span>{t('to')}</span>
          <input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn primary" disabled={loading} onClick={load}>
          {loading ? t('loading') : t('runReport')}</button>
      </div>
      {!data ? <div className="card"><Empty msg={mode === 'student' ? t('selectStudent') : t('selectBatch')} /></div>
        : mode === 'batch' ? (
          <>
            <Kpis items={[[t('students'), ctx.n(data.summary?.students ?? 0)],
              [t('attendancePct'), `${ctx.n(data.summary?.avgAttendancePct ?? 0, 1)}%`],
              [t('overall'), `${ctx.n(data.summary?.avgOverallPct ?? 0, 1)}%`],
              [t('feeDue'), ctx.money(data.summary?.totalFeeDue ?? 0)]]} />
            <Table head={[t('students'), t('attendancePct'), t('overall'), t('exam'), t('weakestSubject'), t('feeDue')]}>
              {(data.students ?? []).map((s: Row) => (
                <tr key={s.studentId}>
                  <td className="strong">{s.studentName}{s.roll && <small className="muted"> · {s.roll}</small>}</td>
                  <td>{s.attendancePct === null ? '—' : `${ctx.n(s.attendancePct, 1)}%`}</td>
                  <td>{s.overallPct === null ? '—' : `${ctx.n(s.overallPct, 1)}%`}</td>
                  <td>{ctx.n(s.examsTaken)}</td><td>{s.weakestSubject ?? '—'}</td>
                  <td>{ctx.money(s.feeDue)}</td>
                </tr>
              ))}
            </Table>
          </>
        ) : (
          <>
            <Kpis items={[[t('attendancePct'), `${ctx.n(data.attendance?.presentPct ?? 0, 1)}%`],
              [t('overall'), `${ctx.n(data.overallPct ?? 0, 1)}%`],
              [t('exam'), ctx.n(data.examsTaken ?? 0)],
              [t('feeDue'), ctx.money(data.fees?.due ?? 0)],
              [t('bestSubject'), data.bestSubject?.subjectName ?? '—'],
              [t('weakestSubject'), data.weakestSubject?.subjectName ?? '—']]} />
            <Table head={[t('subject'), t('exam'), t('avgScore'), t('result')]}>
              {(data.subjects ?? []).map((s: Row) => (
                <tr key={s.subjectId ?? s.subjectName}>
                  <td className="strong">{s.subjectName ?? '—'}</td><td>{ctx.n(s.exams)}</td>
                  <td>{ctx.n(s.avgPct, 1)}%</td><td>{badge(s.strength === 'weak' ? 'Weak' : s.strength === 'strong' ? 'Strong' : 'Average', ctx)}</td>
                </tr>
              ))}
            </Table>
            <Table head={[t('exam'), t('date'), t('obtained'), '%', t('grade'), t('merit')]}>
              {(data.exams ?? []).map((e: Row) => (
                <tr key={e.examId}>
                  <td className="strong">{e.examName}</td><td>{ctx.date(e.date)}</td>
                  <td>{e.absent ? t('absent') : `${ctx.n(e.obtained, 1)} / ${ctx.n(e.fullMarks)}`}</td>
                  <td>{e.pct === null ? '—' : `${ctx.n(e.pct, 1)}%`}</td>
                  <td>{e.grade ?? '—'}</td><td>{e.merit ? ctx.n(e.merit) : '—'}</td>
                </tr>
              ))}
            </Table>
            {!app.readOnly && (
              <div className="card pad"><div className="card-title">{t('teacherRemark')}</div>
                <textarea className="input" rows={3} value={remark}
                  onChange={e => setRemark(e.target.value)} />
                <div className="modal-actions">
                  <button className="btn primary" onClick={saveRemark}>
                    <Save size={15} />{t('saveRemark')}</button>
                </div>
              </div>
            )}
          </>
        )}
    </div>
  );
}

// ---------------- Exam day: seat plan / barcode / analysis / OMR / model test
function SeatPlan() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [examId, setExamId] = useState<any>('');
  const [strategy, setStrategy] = useState('Mixed Batch');
  const [seed, setSeed] = useState('merqo');
  const [rooms, setRooms] = useState<Row[]>([{ name: '', rows: 5, cols: 4 }]);
  const [plan, setPlan] = useState<Row | null>(null);
  const [duty, setDuty] = useState<Row>({ role: 'Invigilator' });
  const [chart, setChart] = useState<Row | null>(null);
  const loadChart = useCallback(async () => {
    if (!examId) { setChart(null); return; }
    try { setChart(await call('academic.dutyChart', { examId })); } catch { setChart(null); }
  }, [examId]);
  useEffect(() => { loadChart(); }, [loadChart]);
  const generate = async () => {
    const clean = rooms.map((r, i) => ({
      name: String(r.name ?? '').trim() || `${t('room')} ${ctx.n(i + 1)}`,
      rows: parseNumInput(r.rows), cols: parseNumInput(r.cols),
    }));
    if (!clean.length || clean.some(r => !(r.rows >= 1) || !(r.cols >= 1))) {
      app.toast(L(ctx, 'Every room needs at least 1 row and 1 column.',
        'প্রতিটি রুমে কমপক্ষে ১টি সারি ও ১টি কলাম থাকতে হবে।'), 'err');
      return;
    }
    try {
      const res = await call('academic.generateSeatPlan', { examId, strategy, seed, rooms: clean });
      setPlan(res); app.toast(`${t('saved')}: ${ctx.n(res.seated)} / ${ctx.n(res.capacity)}`);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const assignDuty = async () => {
    try {
      await call('academic.assignExamDuty', { examId, teacherId: duty.teacher_id,
        roomName: duty.room_name || undefined, role: duty.role });
      app.toast(t('saved')); loadChart();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const byRoom = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const a of plan?.allocations ?? []) {
      const k = String(a.room_name ?? a.room_id ?? t('room'));
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(a);
    }
    return [...map.entries()];
  }, [plan]); // eslint-disable-line
  return (
    <div>
      <Head title={t('seatPlan')} sub={t('printFromStudio')}>
        <PrintButton kind="seat-plan" disabled={!examId}
          params={{ examId, planId: plan?.planId }}
          label={L(ctx, 'Print Seat Plan', 'আসন পরিকল্পনা ছাপুন')} />
        <PrintButton kind="duty-chart" disabled={!examId} params={{ examId }}
          label={L(ctx, 'Print Duty Chart', 'দায়িত্ব তালিকা ছাপুন')} />
      </Head>
      <div className="card pad">
        <div className="form-grid">
          <label className="form-field span2"><span>{t('exam')}</span>
            <RefPicker entity="exams" value={examId} onChange={setExamId}
              placeholder={t('selectExam')} allowEmpty={false} /></label>
          <label className="form-field"><span>{t('strategy')}</span>
            <select className="input" value={strategy} onChange={e => setStrategy(e.target.value)}>
              {['Roll Order', 'Shuffled', 'Mixed Batch']
                .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
            </select></label>
          <label className="form-field"><span>{L(ctx, 'Shuffle Seed', 'শাফল সিড')}</span>
            <input className="input" value={seed} onChange={e => setSeed(e.target.value)} /></label>
        </div>
        <div className="card-title" style={{ marginTop: 12 }}>{t('rooms')}</div>
        {rooms.map((room, i) => (
          <div key={i} className="form-grid" style={{ marginBottom: 8 }}>
            <label className="form-field"><span>{t('room')}</span>
              <input className="input" value={room.name}
                onChange={e => setRooms(rooms.map((r, j) => j === i ? { ...r, name: e.target.value } : r))} /></label>
            <label className="form-field"><span>{t('rowsLabel')}</span>
              <input type="text" inputMode="numeric" className="input" value={room.rows}
                onChange={e => setRooms(rooms.map((r, j) => j === i ? { ...r, rows: e.target.value } : r))} /></label>
            <label className="form-field"><span>{t('columnsLabel')}</span>
              <input type="text" inputMode="numeric" className="input" value={room.cols}
                onChange={e => setRooms(rooms.map((r, j) => j === i ? { ...r, cols: e.target.value } : r))} /></label>
            <label className="form-field"><span>{t('seats')}</span>
              <input className="input" disabled value={ctx.n((parseNumInput(room.rows) || 0) * (parseNumInput(room.cols) || 0))} /></label>
            <label className="form-field"><span>{t('delete')}</span>
              <button type="button" className="btn ghost" disabled={rooms.length <= 1 || app.readOnly}
                onClick={() => setRooms(rooms.filter((_, j) => j !== i))}>{t('delete')}</button></label>
          </div>
        ))}
        <div className="modal-actions spread">
          <button className="btn ghost" onClick={() =>
            setRooms([...rooms, { name: '', rows: 5, cols: 4 }])}>
            <Plus size={15} />{t('room')}</button>
          <button className="btn primary" disabled={!examId || app.readOnly} onClick={generate}>
            {t('generateSeatPlan')}</button>
        </div>
      </div>
      {byRoom.map(([roomName, allocations]) => (
        <div key={roomName}>
          <div className="card-title">{roomName} · {ctx.n(allocations.length)} {t('students')}</div>
          <Table head={[t('seats'), t('students'), L(ctx, 'Roll', 'রোল')]}>
            {allocations.map((a: Row) => (
              <tr key={a.id}><td className="strong">{a.seat_label}</td>
                <td>{a.student_name ?? a.student_id}</td><td>{a.roll ?? '—'}</td></tr>
            ))}
          </Table>
        </div>
      ))}
      <div className="card pad"><div className="card-title">{t('assignDuty')}</div>
        <div className="form-grid">
          <label className="form-field"><span>{t('teacher')}</span>
            <RefPicker entity="teachers" value={duty.teacher_id ?? ''}
              onChange={v => setDuty({ ...duty, teacher_id: v })} allowEmpty={false} /></label>
          <label className="form-field"><span>{t('room')}</span>
            <input className="input" value={duty.room_name ?? ''}
              onChange={e => setDuty({ ...duty, room_name: e.target.value })} /></label>
          <label className="form-field"><span>{t('duty')}</span>
            <select className="input" value={duty.role}
              onChange={e => setDuty({ ...duty, role: e.target.value })}>
              {['Chief Invigilator', 'Invigilator', 'Reliever', 'Exam Controller']
                .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
            </select></label>
        </div>
        <div className="modal-actions">
          <button className="btn primary" disabled={!examId || !duty.teacher_id || app.readOnly}
            onClick={assignDuty}>{t('assignDuty')}</button>
        </div>
        {(chart?.duties?.length ?? 0) > 0 && (
          <Table head={[t('teacher'), t('room'), t('duty'), t('status')]}>
            {chart?.duties.map((d: Row) => (
              <tr key={d.id}><td className="strong">{d.teacher_name ?? d.teacher_id}</td>
                <td>{d.room_label ?? '—'}</td><td>{ctx.opt(d.role)}</td><td>{badge(d.status, ctx)}</td></tr>
            ))}
          </Table>
        )}
      </div>
    </div>
  );
}

function BarcodeEntry() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [examId, setExamId] = useState<any>('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<Row | null>(null);
  const [entries, setEntries] = useState<Row[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});
  const [scanBusy, setScanBusy] = useState(false);
  const loadEntries = useCallback(async () => {
    try {
      const { rows } = await listEntity('examEntries', {
        page: 1, pageSize: 100,
        ...(examId ? { filters: { exam_id: examId }, exam_id: examId } : {}),
      });
      setEntries(rows.filter(r => !examId || String(r.exam_id ?? '') === String(examId)));
      const studs = await fetchRefs('students').catch(() => []);
      setStudentNames(Object.fromEntries(studs.map(x => [String(x.id), x.name ?? String(x.id)])));
    } catch { setEntries([]); }
  }, [examId]);
  useEffect(() => { loadEntries(); inputRef.current?.focus(); }, [loadEntries]);
  const beep = (ok: boolean) => {
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      const ac = new AC(); const osc = ac.createOscillator(); const gain = ac.createGain();
      osc.frequency.value = ok ? 880 : 220; gain.gain.value = 0.08;
      osc.connect(gain); gain.connect(ac.destination); osc.start();
      setTimeout(() => { osc.stop(); ac.close(); }, ok ? 120 : 300);
    } catch { /* sound is optional */ }
  };
  const scan = async () => {
    if (!code.trim() || scanBusy) return;
    setScanBusy(true);
    try {
      const res = await call('academic.scanAdmitEntry',
        { code: code.trim(), examId: examId || undefined });
      setResult(res); beep(!!res.ok);
      if (res.ok) app.toast(`${t('entered')}: ${res.student?.name ?? ''}`);
      else app.toast(res.message || t('unknownCode'), 'err');
    } catch (e: any) { setResult({ ok: false, message: e.message }); beep(false); }
    setCode(''); setScanBusy(false); loadEntries(); inputRef.current?.focus();
  };
  return (
    <div>
      <Head title={t('barcodeEntry')} sub={t('scanHint')} />
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('exam')}</span>
          <RefPicker entity="exams" value={examId} onChange={setExamId} placeholder={t('all')} /></label>
        <label className="filter-item grow"><span>{t('scanCode')}</span>
          <input ref={inputRef} autoFocus className="input" value={code}
            placeholder="ADM-0001" disabled={app.readOnly}
            onChange={e => setCode(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') scan(); }} /></label>
        <button className="btn primary" disabled={!code.trim() || app.readOnly || scanBusy} onClick={scan}>
          <ScanBarcode size={16} />{t('entered')}</button>
      </div>
      {result && (
        <div className={`banner ${result.ok ? 'ok' : 'warn'}`} role="status">
          {result.ok ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <span className="grow">
            {result.ok
              ? `${t('entered')}: ${result.student?.name ?? ''} · ${result.code} · ${t('present')}`
              : result.status === 'duplicate'
                ? `${t('duplicateScan')}: ${result.student?.name ?? ''} · ${result.code}`
                : `${t('unknownCode')}: ${result.code ?? code} ${result.message ?? ''}`}
          </span>
        </div>
      )}
      {entries.length === 0 ? <div className="card"><Empty /></div> : (
      <Table head={[t('date'), L(ctx, 'Code', 'কোড'), t('students'), t('status')]}>
        {entries.map(e => (
          <tr key={e.id}><td>{ctx.date(e.date)}</td><td className="strong">{e.code}</td>
            <td>{studentNames[String(e.student_id)] ?? e.student_id}</td><td>{badge(e.status, ctx)}</td></tr>
        ))}
      </Table>)}
    </div>
  );
}

function ItemAnalysis() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [testId, setTestId] = useState<any>('');
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!testId) { setData(null); return; }
    setLoading(true);
    try { setData(await call('academic.itemAnalysis', { testId })); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setLoading(false);
  }, [testId]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <Head title={t('chapterAnalysis')}>
        <PrintButton kind="item-analysis" disabled={!testId} params={{ testId }}
          label={L(ctx, 'Print Analysis', 'বিশ্লেষণ ছাপুন')} />
      </Head>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('selectTest2')}</span>
          <RefPicker entity="mcqTests" value={testId} onChange={setTestId}
            placeholder={t('selectTest2')} allowEmpty={false} /></label>
        <button className="btn ghost" disabled={!testId} onClick={load}>
          <RefreshCw size={15} />{t('refresh')}</button>
      </div>
      {loading ? <Spinner /> : !data ? <div className="card"><Empty msg={t('selectTest2')} /></div> : (
        <>
          <Kpis items={[[L(ctx, 'Attempts', 'অংশগ্রহণ'), ctx.n(data.attempts ?? 0)],
            [t('weakChapters'), ctx.n(data.weakChapters?.length ?? 0)]]} />
          <div className="card-title">{t('weakChapters')}</div>
          <Table head={[L(ctx, 'Chapter', 'অধ্যায়'), t('question'), t('correct'), t('wrong'), t('correctPct')]}>
            {(data.chapters ?? []).map((c: Row) => (
              <tr key={c.chapterId ?? 'none'}>
                <td className="strong">{c.chapterName ?? '—'}</td><td>{ctx.n(c.questions)}</td>
                <td>{ctx.n(c.correct)}</td><td>{ctx.n(c.wrong)}</td>
                <td>{c.accuracyPct === null ? '—' : `${ctx.n(c.accuracyPct, 1)}%`}</td>
              </tr>
            ))}
          </Table>
          <Table head={['#', t('question'), L(ctx, 'Chapter', 'অধ্যায়'), t('correctPct'), t('mostChosenWrong')]}>
            {(data.questions ?? []).map((q: Row) => (
              <tr key={q.questionId}>
                <td>{ctx.n(q.position)}</td>
                <td>{String(q.question ?? '').slice(0, 80)}</td>
                <td>{q.chapterName ?? '—'}</td>
                <td>{q.correctPct === null ? '—' : `${ctx.n(q.correctPct, 1)}%`}</td>
                <td>{q.mostChosenWrong
                  ? `${q.mostChosenWrong.letter} · ${q.mostChosenWrong.option ?? ''} (${ctx.n(q.mostChosenWrong.count)})`
                  : '—'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </div>
  );
}

function OmrEntry() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [testId, setTestId] = useState<any>('');
  const [sheet, setSheet] = useState<Row | null>(null);
  const [students, setStudents] = useState<Row[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Row[]>([]);
  const load = useCallback(async () => {
    if (!testId) { setSheet(null); setStudents([]); return; }
    try {
      const data = await call('academic.omrSheetData', { testId });
      setSheet(data);
      const batchId = data.test?.batch_id;
      if (batchId) {
        const enr = (await listEntity('enrollments', { page: 1, pageSize: 500,
          filters: { batch_id: batchId }, batch_id: batchId })).rows
          .filter(e => String(e.batch_id) === String(batchId) && e.status === 'Active');
        const all = await fetchRefs('students');
        const byId = new Map(all.map(s => [String(s.id), s]));
        setStudents(enr.map(e => ({ ...(byId.get(String(e.student_id)) ?? { id: e.student_id }),
          roll: e.roll ?? byId.get(String(e.student_id))?.roll })));
      } else {
        setStudents((await listEntity('students',
          { page: 1, pageSize: 200, filters: { status: 'Active' } })).rows);
      }
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, [testId]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const submit = async () => {
    const qCount = Number(sheet?.questionCount ?? 0);
    for (const stu of students) {
      const a = String(answers[String(stu.id)] ?? '').trim();
      if (!a) continue;
      if (!/^[A-Ha-h1-8\-.0\s]+$/.test(a) || (qCount > 0 && a.replace(/\s/g, '').length > qCount)) {
        app.toast(`${stu.name ?? stu.id}: ${t('answersHint')}`, 'err');
        return;
      }
    }
    const entries = students
      .filter(s => String(answers[String(s.id)] ?? '').trim())
      .map(s => ({ studentId: String(s.id), answers: answers[String(s.id)] }));
    if (!entries.length) { app.toast(t('noData'), 'err'); return; }
    try {
      const res = await call('academic.submitOmrEntries', { testId, entries });
      setResults(res.results ?? []); app.toast(`${t('saved')}: ${ctx.n(res.entered)}`);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div>
      <Head title={t('omrEntry')} sub={`${t('omrNote')} ${t('answersHint')}`}>
        <PrintButton kind="omr-sheet" disabled={!testId} params={{ testId }}
          label={L(ctx, 'Print OMR Sheet', 'ওএমআর শিট ছাপুন')} />
      </Head>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('selectTest2')}</span>
          <RefPicker entity="mcqTests" value={testId} onChange={setTestId}
            placeholder={t('selectTest2')} allowEmpty={false} /></label>
        {sheet && <span className="muted">{ctx.n(sheet.questionCount)} {t('question')}</span>}
        <button className="btn primary" disabled={!testId || app.readOnly} onClick={submit}>
          <Save size={15} />{t('submitEntries')}</button>
      </div>
      {!testId ? <div className="card"><Empty msg={t('selectTest2')} /></div>
        : students.length === 0 ? <div className="card"><Empty /></div> : (
        <Table head={[t('students'), L(ctx, 'Bubble Answers', 'বাবল উত্তর')]}>
          {students.map(s => (
            <tr key={s.id}>
              <td className="strong">{s.name ?? s.id}{s.roll && <small className="muted"> · {s.roll}</small>}</td>
              <td><input className="input" disabled={app.readOnly}
                placeholder={sheet ? 'A'.repeat(Math.min(Number(sheet.questionCount), 20)) : 'ABCD'}
                value={answers[String(s.id)] ?? ''}
                onChange={e => setAnswers({ ...answers, [String(s.id)]: e.target.value.toUpperCase() })} /></td>
            </tr>
          ))}
        </Table>
      )}
      {results.length > 0 && (
        <>
          <div className="card-title">{t('rankList')}</div>
          <Table head={[t('rank'), t('students'), t('score'), t('correct'), t('wrong'), t('unanswered')]}>
            {results.map(r => (
              <tr key={r.studentId}><td>{ctx.n(r.rank)}</td>
                <td className="strong">{r.studentName ?? r.studentId}</td>
                <td>{ctx.n(r.score, 2)} / {ctx.n(r.totalMarks)}</td>
                <td>{ctx.n(r.correct)}</td><td>{ctx.n(r.wrong)}</td><td>{ctx.n(r.unanswered)}</td></tr>
            ))}
          </Table>
        </>
      )}
    </div>
  );
}

function ModelTest() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [form, setForm] = useState<Row>({});
  const [last, setLast] = useState<Row | null>(null);
  const [convert, setConvert] = useState<Row>({});
  const [busy, setBusy] = useState(false);
  const register = async () => {
    if (busy) return;
    if (parseNumInput(form.fee || 0) < 0) { app.toast(t('negativeValue'), 'err'); return; }
    setBusy(true);
    try {
      const res = await call('academic.registerModelTestStudent', {
        examId: form.exam_id, name: form.name, phone: form.phone || undefined,
        guardianPhone: form.guardian_phone || undefined,
        institution: form.institution || undefined, fee: toPaisa(form.fee || 0) });
      if (parseNumInput(form.fee || 0) > 0 && res.student?.id) {
        await call('finance.chargeStudentFee', { student_id: res.student.id,
          category: 'Model Test Fee', amount: toPaisa(form.fee),
          notes: `Open model test ${res.roll}` }).catch((e: any) => app.toast(e.message, 'err'));
      }
      setLast(res); app.toast(`${t('saved')} · ${t('instantRoll')}: ${res.roll}`);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  const doConvert = async () => {
    try {
      await call('academic.convertModelTestRegistration',
        { registrationId: convert.registration_id, batchId: convert.batch_id });
      app.toast(t('saved'));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div>
      <Head title={L(ctx, 'Open Model Test', 'উন্মুক্ত মডেল টেস্ট')} />
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('registerExternal')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{t('exam')}</span>
              <RefPicker entity="exams" value={form.exam_id ?? ''}
                onChange={v => setForm({ ...form, exam_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('studentName')}</span>
              <input className="input" value={form.name ?? ''}
                onChange={e => setForm({ ...form, name: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Phone', 'মোবাইল')}</span>
              <input className="input" value={form.phone ?? ''}
                onChange={e => setForm({ ...form, phone: e.target.value })} /></label>
            <label className="form-field"><span>{t('guardianPhone')}</span>
              <input className="input" value={form.guardian_phone ?? ''}
                onChange={e => setForm({ ...form, guardian_phone: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'School/College', 'স্কুল/কলেজ')}</span>
              <input className="input" value={form.institution ?? ''}
                onChange={e => setForm({ ...form, institution: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Fee (৳)', 'ফি (৳)')}</span>
              <input type="text" inputMode="decimal" className="input" value={form.fee ?? ''}
                onChange={e => setForm({ ...form, fee: e.target.value })} /></label>
          </div>
          {last && <div className="banner ok" style={{ marginTop: 12 }}>
            <CheckCircle2 size={16} /><span className="grow">
              {last.student?.name} · {t('instantRoll')}: <strong>{last.roll}</strong>
            </span></div>}
          <div className="modal-actions">
            <button className="btn primary" disabled={!form.exam_id || !String(form.name ?? '').trim() || busy} onClick={register}>
              <Plus size={15} />{t('registerExternal')}</button>
          </div>
        </div>
      )}
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('convertToAdmission')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{L(ctx, 'Registration', 'নিবন্ধন')}</span>
              <RefPicker entity="modelTestRegistrations" value={convert.registration_id ?? ''}
                onChange={v => setConvert({ ...convert, registration_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('batch')}</span>
              <RefPicker entity="batches" value={convert.batch_id ?? ''}
                onChange={v => setConvert({ ...convert, batch_id: v })} allowEmpty={false} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary"
              disabled={!convert.registration_id || !convert.batch_id} onClick={doConvert}>
              {t('convertToAdmission')}</button>
          </div>
        </div>
      )}
      <CrudTab entityKey="modelTestRegistrations" />
    </div>
  );
}

export function ExamDay() {
  const ctx = useLang(); const { t } = ctx;
  const [tab, setTab] = useState('seat');
  return (
    <div className="page pg">
      <Head title={t('examDay')} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['seat', t('seatPlan')], ['barcode', t('barcodeEntry')],
        ['analysis', t('chapterAnalysis')], ['omr', t('omrEntry')],
        ['model', L(ctx, 'Open Model Test', 'উন্মুক্ত মডেল টেস্ট')],
        ['duties', L(ctx, 'Duties', 'দায়িত্ব')], ['entries', L(ctx, 'Entries', 'প্রবেশ তালিকা')],
        ['seatRecords', L(ctx, 'Seat Records', 'আসনের রেকর্ড')],
      ]} />
      {tab === 'seat' && <SeatPlan />}
      {tab === 'barcode' && <BarcodeEntry />}
      {tab === 'analysis' && <ItemAnalysis />}
      {tab === 'omr' && <OmrEntry />}
      {tab === 'model' && <ModelTest />}
      {tab === 'duties' && <CrudTab entityKey="examDuties" />}
      {tab === 'entries' && <CrudTab entityKey="examEntries" />}
      {tab === 'seatRecords' && <><CrudTab entityKey="seatPlans" />
        <CrudTab entityKey="seatAllocations" /></>}
    </div>
  );
}

// ---------------- Diary / syllabus / substitution / online links -----------
function Diary() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [batchId, setBatchId] = useState<any>('');
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<Row | null>(null);
  const [coverage, setCoverage] = useState<Row | null>(null);
  const [form, setForm] = useState<Row>({ date: todayISO() });
  const load = useCallback(async () => {
    if (!batchId) { setData(null); setCoverage(null); return; }
    if (from && to && from > to) { app.toast(t('invalidRange'), 'err'); return; }
    try {
      setData(await call('academic.classDiaryWeek', { batchId, from, to }));
      setCoverage(await call('academic.syllabusCoverage', { batchId }));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, [batchId, from, to]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    if (!form.date) { app.toast(`${t('date')}: ${t('required')}`, 'err'); return; }
    if (!String(form.topic ?? '').trim() && !String(form.homework ?? '').trim()
      && !String(form.next_topic ?? '').trim()) {
      app.toast(L(ctx, 'Write the topic taught, homework or next topic first.',
        'আগে পড়ানো বিষয়, বাড়ির কাজ বা পরের বিষয় লিখুন।'), 'err');
      return;
    }
    try {
      const res = await call('academic.upsertClassDiary', { batchId, date: form.date,
        subjectId: form.subject_id || undefined, teacherId: form.teacher_id || undefined,
        chapterId: form.chapter_id || undefined, topicTaught: form.topic || undefined,
        homework: form.homework || undefined, homeworkDue: form.homework_due || undefined,
        nextTopic: form.next_topic || undefined });
      app.toast(res.warning || t('saved')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const copyHomework = async (entry: Row) => {
    const tpl = pickTemplate(await loadTemplates('Homework'), ctx);
    const msg = renderTpl(tpl?.body ?? '{batch} homework: {homework}', {
      batch: data?.batch?.name ?? '', subject: entry.subject_name ?? '',
      homework: entry.homework ?? '', date: ctx.date(entry.homework_due ?? entry.date),
      institute: app.institute?.name ?? '', phone: app.institute?.phone ?? '' });
    app.toast(await copyText(msg) ? t('copied') : t('error'));
  };
  return (
    <div>
      <Head title={t('classDiary')} sub={t('copyOnlyNote')}>
        <PrintButton kind="class-diary" params={{ batchId: batchId || undefined, from, to }}
          label={L(ctx, 'Print Diary', 'ডায়েরি ছাপুন')} />
      </Head>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('batch')}</span>
          <RefPicker entity="batches" value={batchId} onChange={setBatchId}
            placeholder={t('selectBatch')} allowEmpty={false} /></label>
        <label className="filter-item"><span>{t('from')}</span>
          <input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="filter-item"><span>{t('to')}</span>
          <input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn ghost" disabled={!batchId} onClick={load}>
          <RefreshCw size={15} />{t('refresh')}</button>
      </div>
      {coverage && (
        <>
          <div className="card-title">{t('syllabusCoverage')}</div>
          <Table head={[t('subject'), L(ctx, 'Chapters', 'অধ্যায়'), '%', L(ctx, 'Remaining', 'বাকি')]}>
            {(coverage.subjects ?? []).map((s: Row) => (
              <tr key={s.subjectId ?? s.subjectName}>
                <td className="strong">{s.subjectName ?? '—'}</td>
                <td>{ctx.n(s.coveredChapters)} / {ctx.n(s.totalChapters)}</td>
                <td>{s.coveragePct === null ? '—' : `${ctx.n(s.coveragePct, 1)}%`}</td>
                <td>{(s.remaining ?? []).map((c: Row) => c.name).join(', ') || '—'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
      {data && (
        <Table head={[t('date'), t('subject'), t('topic'), t('homework'), t('nextTopic'), t('actions')]}>
          {(data.entries ?? []).map((e: Row) => (
            <tr key={e.id}><td>{ctx.date(e.date)}</td><td>{e.subject_name ?? '—'}</td>
              <td>{e.topic_taught ?? '—'}{e.chapter_name && <small className="muted block">{e.chapter_name}</small>}</td>
              <td>{e.homework ?? '—'}</td><td>{e.next_topic ?? '—'}</td>
              <td>{e.homework && <button className="btn ghost small" onClick={() => copyHomework(e)}>
                <Copy size={14} />{t('copy')}</button>}</td></tr>
          ))}
        </Table>
      )}
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('addDiaryEntry')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{t('date')}</span>
              <input type="date" className="input" value={form.date}
                onChange={e => setForm({ ...form, date: e.target.value })} /></label>
            <label className="form-field"><span>{t('subject')}</span>
              <RefPicker entity="subjects" value={form.subject_id ?? ''}
                onChange={v => setForm({ ...form, subject_id: v })} /></label>
            <label className="form-field"><span>{t('teacher')}</span>
              <RefPicker entity="teachers" value={form.teacher_id ?? ''}
                onChange={v => setForm({ ...form, teacher_id: v })} /></label>
            <label className="form-field"><span>{L(ctx, 'Chapter', 'অধ্যায়')}</span>
              <RefPicker entity="chapters" value={form.chapter_id ?? ''}
                onChange={v => setForm({ ...form, chapter_id: v })} /></label>
            <label className="form-field span2"><span>{t('topic')}</span>
              <input className="input" value={form.topic ?? ''}
                onChange={e => setForm({ ...form, topic: e.target.value })} /></label>
            <label className="form-field span2"><span>{t('homework')}</span>
              <input className="input" value={form.homework ?? ''}
                onChange={e => setForm({ ...form, homework: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Homework Due', 'বাড়ির কাজের শেষ তারিখ')}</span>
              <input type="date" className="input" value={form.homework_due ?? ''}
                onChange={e => setForm({ ...form, homework_due: e.target.value })} /></label>
            <label className="form-field"><span>{t('nextTopic')}</span>
              <input className="input" value={form.next_topic ?? ''}
                onChange={e => setForm({ ...form, next_topic: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" disabled={!batchId} onClick={add}>
              <Plus size={15} />{t('addDiaryEntry')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Substitution() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [date, setDate] = useState(todayISO());
  const [routineId, setRoutineId] = useState<any>('');
  const [data, setData] = useState<Row | null>(null);
  const [today, setToday] = useState<Row[]>([]);
  const loadToday = useCallback(async () => {
    try {
      const res = await call('academic.substitutionsForDate', { date });
      setToday(res.substitutions ?? res ?? []);
    } catch { setToday([]); }
  }, [date]);
  useEffect(() => { loadToday(); }, [loadToday]);
  const find = async () => {
    try { setData(await call('academic.substitutionCandidates', { routineId, date })); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const assign = async (teacherId: any) => {
    try {
      await call('academic.assignSubstitution', { routineId, date, substituteTeacherId: teacherId,
        absentTeacherId: data?.absentTeacherId });
      app.toast(t('saved')); loadToday(); find();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div>
      <Head title={t('substitutionPlanner')} />
      <div className="toolbar card">
        <label className="filter-item"><span>{t('date')}</span>
          <input type="date" className="input" value={date}
            onChange={e => { setDate(e.target.value); setData(null); }} /></label>
        <label className="filter-item grow"><span>{L(ctx, 'Routine Class', 'রুটিনের ক্লাস')}</span>
          <RefPicker entity="routines" value={routineId}
            onChange={v => { setRoutineId(v); setData(null); }} allowEmpty={false} /></label>
        <button className="btn primary" disabled={!routineId} onClick={find}>{t('findSubstitute')}</button>
      </div>
      {data && (
        <>
          <div className="card-title">{t('candidates')}</div>
          {(data.candidates ?? []).length === 0 ? <div className="card"><Empty /></div> : (
            <Table head={[t('teacher'), t('subject'), t('weeklyLoad'), t('actions')]}>
              {data.candidates.map((c: Row) => (
                <tr key={c.teacherId}>
                  <td className="strong">{c.teacherName}</td>
                  <td>{c.subjectMatch ? badge('Subject Match', ctx) : '—'}
                    {c.batchAssistant ? ` ${t('batch')}` : ''}</td>
                  <td>{ctx.n((c.weeklyMinutes ?? 0) / 60, 1)}</td>
                  <td><button className="btn primary small" disabled={app.readOnly}
                    onClick={() => assign(c.teacherId)}>{t('assignSubstitute')}</button></td>
                </tr>
              ))}
            </Table>
          )}
          {(data.unavailable ?? []).length > 0 && (
            <div className="card pad"><div className="card-title">{t('unavailable')}</div>
              <p className="muted">{data.unavailable.map((u: Row) =>
                `${u.teacherName} (${u.reason})`).join(' · ')}</p></div>
          )}
        </>
      )}
      <div className="card-title">{ctx.date(date)}</div>
      {today.length === 0 ? <div className="card"><Empty /></div> : (
        <Table head={[t('time'), t('batch'), t('subject'), t('teacher'), t('status')]}>
          {today.map((s: Row) => (
            <tr key={s.id}><td>{ctx.time(s.start_time)}</td><td>{s.batch_name ?? s.batch_id ?? '—'}</td>
              <td>{s.subject_name ?? '—'}</td>
              <td>{s.substitute_teacher_name ?? s.substitute_teacher_id}</td><td>{badge(s.status, ctx)}</td></tr>
          ))}
        </Table>
      )}
    </div>
  );
}

function OnlineLinks() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [sheet, setSheet] = useState<Row | null>(null);
  const load = useCallback(async () => {
    try { setSheet(await call('academic.onlineClassSheet', {})); } catch { setSheet(null); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const copyLink = async (row: Row) => {
    const tpl = pickTemplate(await loadTemplates('Routine Change'), ctx);
    const msg = renderTpl(tpl?.body ?? '{batch} {subject} {date} {time} {link}', {
      batch: row.batch_name ?? '', subject: row.subject_name ?? '',
      date: ctx.date(row.scheduled_date), time: ctx.time(row.scheduled_time), link: row.link ?? '',
      institute: app.institute?.name ?? '', phone: app.institute?.phone ?? '' });
    app.toast(await copyText(msg.includes(String(row.link ?? ''))
      ? msg : `${msg} ${row.link ?? ''}`) ? t('copied') : t('error'));
  };
  return (
    <div>
      <Head title={t('onlineClasses')} sub={t('onlineClassNote')}>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
        <PrintButton kind="online-class-sheet"
          label={L(ctx, 'Print Class Sheet', 'ক্লাসের তালিকা ছাপুন')} />
      </Head>
      {(sheet?.classes?.length ?? 0) === 0 && (
        <div className="card"><Empty msg={L(ctx, 'No online classes scheduled yet.',
          'এখনো কোনো অনলাইন ক্লাস নির্ধারিত নেই।')} /></div>)}
      {(sheet?.classes?.length ?? 0) > 0 && (
        <Table head={[t('date'), t('time'), t('batch'), t('subject'), t('teacher'), t('platform'), t('actions')]}>
          {sheet?.classes.map((row: Row) => (
            <tr key={row.id}><td>{ctx.date(row.scheduled_date)}</td><td>{ctx.time(row.scheduled_time)}</td>
              <td>{row.batch_name ?? '—'}</td><td>{row.subject_name ?? '—'}</td>
              <td>{row.teacher_name ?? '—'}</td><td>{ctx.opt(row.platform)}</td>
              <td><button className="btn ghost small" onClick={() => copyLink(row)}>
                <Video size={14} />{t('copyLink')}</button></td></tr>
          ))}
        </Table>
      )}
      <CrudTab entityKey="onlineClasses" />
    </div>
  );
}

export function AcademicHub() {
  const ctx = useLang(); const { t } = ctx;
  const [tab, setTab] = useState('diary');
  return (
    <div className="page pg">
      <Head title={t('substitutionPlanner')} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['diary', t('classDiary')], ['sub', t('substitutionPlanner')],
        ['online', t('onlineClasses')], ['remarks', t('teacherRemark')],
        ['notes', L(ctx, 'Student Notes', 'শিক্ষার্থী নোট')],
        ['subRecords', L(ctx, 'Substitution Records', 'বদলির রেকর্ড')],
      ]} />
      {tab === 'diary' && <Diary />}
      {tab === 'sub' && <Substitution />}
      {tab === 'online' && <OnlineLinks />}
      {tab === 'subRecords' && <CrudTab entityKey="substitutions" />}
      {tab === 'remarks' && <CrudTab entityKey="reportRemarks" />}
      {tab === 'notes' && <CrudTab entityKey="studentNotes" />}
    </div>
  );
}

// ---------------- Admission insights: capacity / funnel / alumni / documents
function CapacityBoard() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [data, setData] = useState<Row | null>(null);
  const [join, setJoin] = useState<Row>({});
  const load = useCallback(async () => {
    try { setData(await call('academic.capacityDashboard', {})); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const promote = async (batchId: any) => {
    if (!window.confirm(L(ctx, 'Admit the next waiting student into this batch?',
      'অপেক্ষমাণ তালিকার পরের শিক্ষার্থীকে এই ব্যাচে ভর্তি করবেন?'))) return;
    try {
      const res = await call('academic.promoteWaitlist', { batchId });
      app.toast(res.message || (res.promoted ? `${t('promote')}: ${res.admissionId ?? ''}` : t('saved'))); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const doJoin = async () => {
    try {
      await call('academic.joinWaitlist', { batchId: join.batch_id,
        studentId: join.student_id || undefined, name: join.name || undefined,
        phone: join.phone || undefined });
      app.toast(t('saved')); setJoin({}); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const batches: Row[] = data?.batches ?? [];
  return (
    <div className="pg-stack">
      <div className="head-actions pg-tab-actions">
        <button className="btn ghost" onClick={() => app.nav('waitlist')}>
          {L(ctx, 'Open Batch Waitlist', 'ব্যাচের অপেক্ষমাণ তালিকা খুলুন')}</button>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
        <PrintButton kind="waitlist"
          label={L(ctx, 'Print Waitlist', 'অপেক্ষমাণ তালিকা ছাপুন')} />
      </div>
      {data && batches.length === 0
        ? <div className="card"><Empty msg={L(ctx, 'No batches yet — create a batch to see its capacity here.',
            'এখনো কোনো ব্যাচ নেই — ব্যাচ তৈরি করলে এখানে আসন অবস্থা দেখা যাবে।')} /></div>
        : (
      <Table head={[t('batch'), t('filled'), t('capacity'), t('seatsFree'), t('waiting'), t('actions')]}>
        {batches.map((b: Row) => (
          <tr key={b.batchId}>
            <td className="strong">{b.batchName} {b.full && <span className="badge bad">{t('full')}</span>}</td>
            <td>{ctx.n(b.filled)}</td><td>{b.capacity ? ctx.n(b.capacity) : '—'}</td>
            <td>{b.seatsFree === null ? '—' : ctx.n(b.seatsFree)}</td>
            <td>{ctx.n(b.waiting)}{b.offered ? ` (+${ctx.n(b.offered)})` : ''}</td>
            <td>{!b.waiting
              ? <span className="muted pg-promote-none">
                  {L(ctx, 'No one waiting', 'কেউ অপেক্ষমাণ নেই')}</span>
              : <button className="btn ghost small" disabled={app.readOnly}
                  title={app.readOnly
                    ? L(ctx, 'Demo is view-only — promoting is disabled here.',
                        'ডেমো শুধু দেখার জন্য — এখানে ভর্তি করা যাবে না।')
                    : L(ctx, 'Admit the next waiting student into this batch.',
                        'অপেক্ষমাণ তালিকার পরের শিক্ষার্থীকে এই ব্যাচে ভর্তি করুন।')}
                  onClick={() => promote(b.batchId)}>{t('promote')}</button>}</td>
          </tr>
        ))}
      </Table>)}
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('joinWaitlist')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{t('batch')}</span>
              <RefPicker entity="batches" value={join.batch_id ?? ''}
                onChange={v => setJoin({ ...join, batch_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('students')}</span>
              <RefPicker entity="students" value={join.student_id ?? ''}
                onChange={v => setJoin({ ...join, student_id: v })} placeholder={t('selectStudent')} /></label>
            <label className="form-field"><span>{L(ctx, 'Or Name', 'অথবা নাম')}</span>
              <input className="input" value={join.name ?? ''}
                onChange={e => setJoin({ ...join, name: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Phone', 'মোবাইল')}</span>
              <input className="input" value={join.phone ?? ''}
                onChange={e => setJoin({ ...join, phone: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary"
              disabled={!join.batch_id || (!join.student_id && !String(join.name ?? '').trim())} onClick={doJoin}>
              <Plus size={15} />{t('joinWaitlist')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function EnquiryFunnel() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (from && to && from > to) { setError(t('invalidRange')); return; }
    setError('');
    try { setData(await call('academic.enquiryFunnel', { from: from || undefined, to })); }
    catch (e: any) { setError(e.message || t('error')); }
  }, [from, to]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const breakdown = (title: string, rows: Row[] | undefined) => (
    <div className="pg-breakdown"><div className="card-title">{title}</div>
      {(rows ?? []).length === 0
        ? <div className="card"><Empty msg={L(ctx, 'No enquiries in this period yet.',
            'এই সময়ে এখনো কোনো অনুসন্ধান নেই।')} /></div>
        : (
      <Table head={[title, t('total'), t('converted'), t('conversion')]}>
        {(rows ?? []).map((r: Row, i: number) => (
          <tr key={i}><td className="strong">{ctx.opt(r.label ?? r.key ?? '—')}</td>
            <td>{ctx.n(r.total)}</td><td>{ctx.n(r.confirmed)}</td>
            <td>{ctx.n(r.conversionPct, 1)}%</td></tr>
        ))}
      </Table>)}</div>
  );
  return (
    <div className="pg-stack">
      <div className="toolbar card">
        <label className="filter-item"><span>{t('from')}</span>
          <input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="filter-item"><span>{t('to')}</span>
          <input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
      </div>
      {data && (
        <>
          <Kpis items={[[t('total'), ctx.n(data.total ?? 0)],
            [t('converted'), ctx.n(data.confirmed ?? 0)],
            [t('conversion'), `${ctx.n(data.conversionPct ?? 0, 1)}%`],
            [t('overdueFollowups'), ctx.n(data.overdueFollowups ?? 0)]]} />
          <div className="pg-funnel-grid">
            {breakdown(t('bySource'), data.bySource)}
            {breakdown(t('byCourse'), data.byCourse)}
          </div>
          {(data.overdue?.length ?? 0) > 0 && (
            <>
              <div className="card-title">{t('overdueFollowups')}</div>
              <Table head={[L(ctx, 'Name', 'নাম'), L(ctx, 'Phone', 'মোবাইল'), t('followup'), t('status')]}>
                {data.overdue.map((e: Row) => (
                  <tr key={e.id}><td className="strong">{e.name ?? e.student_name ?? '—'}</td>
                    <td>{e.phone ?? '—'}</td><td>{ctx.date(e.followupDate)}</td>
                    <td>{badge(e.status, ctx)}</td></tr>
                ))}
              </Table>
            </>
          )}
        </>
      )}
      {error ? <ErrorBox msg={error} onRetry={load} />
        : !data && <div className="card"><Empty msg={t('loading')} /></div>}
    </div>
  );
}

function AlumniDocs() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [studentId, setStudentId] = useState<any>('');
  const [docs, setDocs] = useState<Row | null>(null);
  const [convert, setConvert] = useState<Row>({ publish_consent: false });
  const loadDocs = useCallback(async () => {
    if (!studentId) { setDocs(null); return; }
    try {
      if (!app.readOnly) await call('academic.ensureDocumentChecklist', { studentId }).catch(() => null);
      setDocs(await call('academic.documentCompleteness', { studentId }));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, [studentId]); // eslint-disable-line
  useEffect(() => { loadDocs(); }, [loadDocs]);
  const doConvert = async () => {
    if (!window.confirm(L(ctx, 'Convert this student to alumni?',
      'এই শিক্ষার্থীকে প্রাক্তন শিক্ষার্থী করবেন?'))) return;
    try {
      await call('academic.convertToAlumni', { studentId: convert.student_id,
        resultAchieved: convert.result || undefined, institutionNow: convert.institution || undefined,
        designation: convert.designation || undefined, consentPublish: !!convert.publish_consent,
        successStory: !!convert.success_story });
      app.toast(t('saved'));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div>
      <div className="card pad"><div className="card-title">{t('documents')}</div>
        <p className="muted">{t('documentsNote')}</p>
        <label className="filter-item grow"><span>{t('students')}</span>
          <RefPicker entity="students" value={studentId} onChange={setStudentId}
            placeholder={t('selectStudent')} allowEmpty={false} /></label>
        {docs && (
          <>
            <Kpis items={[[t('received'), `${ctx.n(docs.received)} / ${ctx.n(docs.total)}`],
              [t('missing'), ctx.n(docs.missing?.length ?? 0)],
              ['%', `${ctx.n(docs.completePct ?? 0, 1)}%`]]} />
            <Table head={[t('documents'), t('status'), t('actions')]}>
              {(docs.documents ?? []).map((d: Row) => (
                <tr key={d.id}><td className="strong">{ctx.opt(d.document_kind)}</td>
                  <td>{badge(d.status, ctx)}</td>
                  <td>{!app.readOnly && (
                    <select className="input small" value={d.status ?? 'Missing'}
                      onChange={async e => {
                        await call('studentDocuments.update',
                          { id: d.id, status: e.target.value })
                          .catch((err: any) => app.toast(err.message, 'err'));
                        loadDocs();
                      }}>
                      {['Missing', 'Received', 'Returned']
                        .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
                    </select>)}</td></tr>
              ))}
            </Table>
          </>
        )}
      </div>
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('convertAlumni')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{t('students')}</span>
              <RefPicker entity="students" value={convert.student_id ?? ''}
                onChange={v => setConvert({ ...convert, student_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('result')}</span>
              <input className="input" value={convert.result ?? ''}
                onChange={e => setConvert({ ...convert, result: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Institution/Company', 'প্রতিষ্ঠান/কোম্পানি')}</span>
              <input className="input" value={convert.institution ?? ''}
                onChange={e => setConvert({ ...convert, institution: e.target.value })} /></label>
            <label className="form-field"><span>{L(ctx, 'Designation', 'পদবি')}</span>
              <input className="input" value={convert.designation ?? ''}
                onChange={e => setConvert({ ...convert, designation: e.target.value })} /></label>
            <label className="check-field"><input type="checkbox"
              checked={!!convert.publish_consent}
              onChange={e => setConvert({ ...convert, publish_consent: e.target.checked })} />
              <span>{t('publishConsent')}</span></label>
            <label className="check-field"><input type="checkbox"
              checked={!!convert.success_story}
              onChange={e => setConvert({ ...convert, success_story: e.target.checked })} />
              <span>{L(ctx, 'Success Story', 'সাফল্যের গল্প')}</span></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" disabled={!convert.student_id} onClick={doConvert}>
              {t('convertAlumni')}</button>
          </div>
        </div>
      )}
      <div className="head-actions" style={{ marginBottom: 10 }}>
        <PrintButton kind="alumni-list"
          label={L(ctx, 'Print Alumni List', 'প্রাক্তন শিক্ষার্থী তালিকা ছাপুন')} />
      </div>
      <CrudTab entityKey="alumni" />
      <CrudTab entityKey="studentDocuments" />
    </div>
  );
}

export function AdmissionInsights() {
  const ctx = useLang(); const { t } = ctx;
  const [tab, setTab] = useState('funnel');
  const title = tab === 'capacity' ? t('capacityBoard')
    : tab === 'alumni' ? L(ctx, 'Alumni & Documents', 'প্রাক্তন শিক্ষার্থী ও নথি')
    : t('enquiryFunnel');
  return (
    <div className="page pg">
      <Head title={title} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['funnel', t('enquiryFunnel')], ['capacity', t('capacityBoard')],
        ['alumni', L(ctx, 'Alumni & Documents', 'প্রাক্তন শিক্ষার্থী ও নথি')],
      ]} />
      {tab === 'capacity' && <CapacityBoard />}
      {tab === 'funnel' && <EnquiryFunnel />}
      {tab === 'alumni' && <AlumniDocs />}
    </div>
  );
}

// ---------------- Finance plans: installments + scholarships ---------------
export function FinancePlans() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [tab, setTab] = useState('installments');
  const [form, setForm] = useState<Row>({ installment_count: 3, interval_months: 1,
    first_due_date: todayISO(), category: 'Course Fee' });
  const [planId, setPlanId] = useState<any>('');
  const [progress, setProgress] = useState<Row | null>(null);
  const [award, setAward] = useState<Row>({});
  const [renewals, setRenewals] = useState<Row | null>(null);
  const loadProgress = useCallback(async () => {
    if (!planId) { setProgress(null); return; }
    try { setProgress(await call('finance.installmentPlanProgress', { plan_id: planId })); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  }, [planId]); // eslint-disable-line
  useEffect(() => { loadProgress(); }, [loadProgress]);
  const loadRenewals = useCallback(async () => {
    try { setRenewals(await call('finance.scholarshipRenewals', {})); }
    catch { setRenewals(null); }
  }, []);
  useEffect(() => { loadRenewals(); }, [loadRenewals]);
  const [busy, setBusy] = useState(false);
  const createPlan = async () => {
    const count = parseNumInput(form.installment_count);
    const interval = parseNumInput(form.interval_months);
    if (!(count >= 1 && count <= 60) || !(interval >= 1) || !form.first_due_date) {
      app.toast(t('required'), 'err'); return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const res = await call('finance.createInstallmentPlan', {
        student_id: form.student_id, category: form.category,
        total_amount: toPaisa(form.total_amount || 0),
        installment_count: count,
        interval_months: interval,
        first_due_date: form.first_due_date });
      app.toast(`${t('saved')}: ${ctx.n(res.invoices?.length ?? 0)} ${t('installments')}`);
      if (res.plan?.id) setPlanId(res.plan.id);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  const cancelPlan = async () => {
    if (!window.confirm(L(ctx, 'Cancel this installment plan? Unpaid installments will be cancelled.',
      'এই কিস্তির পরিকল্পনা বাতিল করবেন? অপরিশোধিত কিস্তি বাতিল হয়ে যাবে।'))) return;
    try {
      const res = await call('finance.cancelInstallmentPlan', { plan_id: planId });
      app.toast(res.note || t('saved')); loadProgress();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const doAward = async () => {
    if (!(parseNumInput(award.reference_fee || 0) > 0)) {
      app.toast(`${t('referenceFee')}: ${t('required')}`, 'err'); return;
    }
    if (award.start_date && award.end_date && award.start_date > award.end_date) {
      app.toast(t('invalidRange'), 'err'); return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await call('finance.awardScholarship', { student_id: award.student_id,
        scholarship_id: award.scholarship_id,
        reference_fee: toPaisa(award.reference_fee || 0),
        start_date: award.start_date || undefined, end_date: award.end_date || undefined });
      app.toast(t('saved')); loadRenewals();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  return (
    <div className="page pg">
      <Head title={t('installments')} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['installments', t('installments')],
        ['scholarships', L(ctx, 'Scholarships', 'বৃত্তি')],
        ['followups', t('feeFollowups')],
      ]} />
      {tab === 'installments' && (
        <div>
          {!app.readOnly && (
            <div className="card pad"><div className="card-title">{t('createPlan')}</div>
              <div className="form-grid">
                <label className="form-field"><span>{t('students')}</span>
                  <RefPicker entity="students" value={form.student_id ?? ''}
                    onChange={v => setForm({ ...form, student_id: v })} allowEmpty={false} /></label>
                <label className="form-field"><span>{t('totalAmount')} (৳)</span>
                  <input type="text" inputMode="decimal" className="input" value={form.total_amount ?? ''}
                    onChange={e => setForm({ ...form, total_amount: e.target.value })} /></label>
                <label className="form-field"><span>{t('installmentCount')}</span>
                  <input type="text" inputMode="numeric" className="input"
                    value={form.installment_count}
                    onChange={e => setForm({ ...form, installment_count: e.target.value })} /></label>
                <label className="form-field"><span>{t('intervalMonths')}</span>
                  <input type="text" inputMode="numeric" className="input" value={form.interval_months}
                    onChange={e => setForm({ ...form, interval_months: e.target.value })} /></label>
                <label className="form-field"><span>{t('firstDue')}</span>
                  <input type="date" className="input" value={form.first_due_date}
                    onChange={e => setForm({ ...form, first_due_date: e.target.value })} /></label>
                <label className="form-field"><span>{t('category')}</span>
                  <select className="input" value={form.category}
                    onChange={e => setForm({ ...form, category: e.target.value })}>
                    {['Admission Fee', 'Monthly Tuition', 'Course Fee', 'Registration Fee',
                      'Examination Fee', 'Model Test Fee', 'Practical Fee', 'Training Fee',
                      'Certificate Fee', 'Special Class Fee', 'Other']
                      .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
                  </select></label>
              </div>
              <div className="modal-actions">
                <button className="btn primary"
                  disabled={!form.student_id || !(parseNumInput(form.total_amount) > 0) || busy} onClick={createPlan}>
                  <Plus size={15} />{t('createPlan')}</button>
              </div>
            </div>
          )}
          <div className="toolbar card">
            <label className="filter-item grow"><span>{t('installments')}</span>
              <RefPicker entity="installmentPlans" value={planId} onChange={setPlanId}
                allowEmpty={false} /></label>
            <button className="btn danger" disabled={!planId || app.readOnly} onClick={cancelPlan}>
              {t('cancelPlan')}</button>
          </div>
          {progress && (
            <>
              <Kpis items={[[t('totalAmount'), ctx.money(progress.billed)],
                [t('collected'), ctx.money(progress.paid)],
                [t('due'), ctx.money(progress.due)],
                [t('installments'),
                  `${ctx.n(progress.paidInstallments)} / ${ctx.n(progress.totalInstallments)}`]]} />
              <Table head={['#', t('invoice'), t('dueDate'), t('amount'), t('collected'), t('status')]}>
                {(progress.invoices ?? []).map((inv: Row) => (
                  <tr key={inv.id}><td>{ctx.n(inv.installment_no)}</td>
                    <td>{inv.invoice_no ?? inv.id}</td><td>{ctx.date(inv.due_date)}</td>
                    <td>{ctx.money(Number(inv.amount ?? 0) - Number(inv.discount ?? 0)
                      + Number(inv.fine ?? 0))}</td>
                    <td>{ctx.money(inv.paid)}</td><td>{badge(inv.status, ctx)}</td></tr>
                ))}
              </Table>
            </>
          )}
          <CrudTab entityKey="installmentPlans" />
        </div>
      )}
      {tab === 'scholarships' && (
        <div>
          {!app.readOnly && (
            <div className="card pad"><div className="card-title">{t('awardScholarship')}</div>
              <div className="form-grid">
                <label className="form-field"><span>{t('students')}</span>
                  <RefPicker entity="students" value={award.student_id ?? ''}
                    onChange={v => setAward({ ...award, student_id: v })} allowEmpty={false} /></label>
                <label className="form-field"><span>{L(ctx, 'Scheme', 'স্কিম')}</span>
                  <RefPicker entity="scholarships" value={award.scholarship_id ?? ''}
                    onChange={v => setAward({ ...award, scholarship_id: v })} allowEmpty={false} /></label>
                <label className="form-field"><span>{t('referenceFee')} (৳)</span>
                  <input type="text" inputMode="decimal" className="input" value={award.reference_fee ?? ''}
                    onChange={e => setAward({ ...award, reference_fee: e.target.value })} /></label>
                <label className="form-field"><span>{t('from')}</span>
                  <input type="date" className="input" value={award.start_date ?? ''}
                    onChange={e => setAward({ ...award, start_date: e.target.value })} /></label>
                <label className="form-field"><span>{t('to')}</span>
                  <input type="date" className="input" value={award.end_date ?? ''}
                    onChange={e => setAward({ ...award, end_date: e.target.value })} /></label>
              </div>
              <div className="modal-actions">
                <button className="btn primary"
                  disabled={!award.student_id || !award.scholarship_id || busy} onClick={doAward}>
                  <Plus size={15} />{t('awardScholarship')}</button>
              </div>
            </div>
          )}
          {renewals && ((renewals.expiring?.length ?? 0) + (renewals.alreadyExpired?.length ?? 0) > 0) && (
            <>
              <div className="card-title">{t('scholarshipRenewals')}</div>
              <Table head={[t('students'), L(ctx, 'Scheme', 'স্কিম'), t('to'), t('status'), t('actions')]}>
                {[...(renewals.expiring ?? []), ...(renewals.alreadyExpired ?? [])].map((a: Row) => (
                  <tr key={a.id}><td className="strong">{a.student_name ?? a.student_id}</td>
                    <td>{a.scheme_name ?? a.scholarship_id}</td>
                    <td>{ctx.date(a.end_date)}</td>
                    <td>{badge(String(a.end_date) < String(renewals.asOf)
                      ? 'Expired' : 'Expiring Soon', ctx)}</td>
                    <td><PrintButton small kind="scholarship-letter"
                      params={{ awardId: a.id }}
                      label={L(ctx, 'Print Letter', 'চিঠি ছাপুন')} /></td></tr>
                ))}
              </Table>
            </>
          )}
          <CrudTab entityKey="scholarships" />
          <CrudTab entityKey="scholarshipAwards" />
        </div>
      )}
      {tab === 'followups' && <CrudTab entityKey="feeFollowups" />}
    </div>
  );
}

// ---------------- Operations: assets / stock / transport / hostel ----------
function AssetsStock() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [assets, setAssets] = useState<Row | null>(null);
  const [stock, setStock] = useState<Row | null>(null);
  const [move, setMove] = useState<Row>({ kind: 'Stock In', quantity: 1 });
  const [loadError, setLoadError] = useState('');
  const load = useCallback(async () => {
    setLoadError('');
    try { setAssets(await call('academic.assetSummary', {})); }
    catch (e: any) { setAssets(null); setLoadError(e.message || ''); }
    try { setStock(await call('academic.stockBalances', {})); }
    catch (e: any) { setStock(null); setLoadError(prev => prev || e.message || ''); }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const record = async () => {
    const qty = parseNumInput(move.quantity);
    if (!Number.isFinite(qty) || qty === 0 || (move.kind !== 'Adjustment' && qty < 0)) {
      app.toast(t('quantity') + ': ' + t('error'), 'err'); return;
    }
    try {
      await call('academic.recordStockMove', { itemId: move.item_id, kind: move.kind,
        quantity: qty, reason: move.reason || undefined });
      app.toast(t('saved')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div>
      <Head title={L(ctx, 'Assets & Stock', 'সম্পদ ও মজুদ')}>
        <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
      </Head>
      {loadError && <ErrorBox msg={loadError} onRetry={load} />}
      <Kpis items={[[L(ctx, 'Assets', 'সম্পদ'), ctx.n(assets?.total ?? 0)],
        [L(ctx, 'Purchase Cost', 'ক্রয়মূল্য'), ctx.money(assets?.totalPurchaseCost ?? 0)],
        [t('warrantyExpiring'), ctx.n(assets?.warrantyExpiringSoon?.length ?? 0)],
        [t('lowStock'), ctx.n(stock?.lowStockCount ?? 0)]]} />
      <Table head={[L(ctx, 'Item', 'আইটেম'), L(ctx, 'Unit', 'একক'), t('balance'), t('lowStock')]}>
        {(stock?.items ?? []).map((item: Row) => (
          <tr key={item.id}><td className="strong">{item.name}</td><td>{ctx.opt(item.unit)}</td>
            <td>{ctx.n(item.balance)}</td>
            <td>{item.lowStock ? <span className="badge warn">{t('lowStock')}</span> : '—'}</td></tr>
        ))}
      </Table>
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('recordStockMove')}</div>
          <div className="form-grid">
            <label className="form-field"><span>{L(ctx, 'Item', 'আইটেম')}</span>
              <RefPicker entity="stockItems" value={move.item_id ?? ''}
                onChange={v => setMove({ ...move, item_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{L(ctx, 'Movement', 'চলাচল')}</span>
              <select className="input" value={move.kind}
                onChange={e => setMove({ ...move, kind: e.target.value })}>
                {['Stock In', 'Stock Out', 'Adjustment']
                  .map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
              </select></label>
            <label className="form-field"><span>{t('quantity')}</span>
              <input type="text" inputMode="decimal" className="input" value={move.quantity}
                onChange={e => setMove({ ...move, quantity: e.target.value })} /></label>
            <label className="form-field"><span>{t('note')}</span>
              <input className="input" value={move.reason ?? ''}
                onChange={e => setMove({ ...move, reason: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" disabled={!move.item_id} onClick={record}>
              <Package size={15} />{t('recordStockMove')}</button>
          </div>
        </div>
      )}
      <CrudTab entityKey="assets" />
      <CrudTab entityKey="stockItems" />
      <CrudTab entityKey="stockMoves" />
    </div>
  );
}

function TransportHostel() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [routeId, setRouteId] = useState<any>('');
  const [capacity, setCapacity] = useState<Row | null>(null);
  const [assign, setAssign] = useState<Row>({});
  const [hostel, setHostel] = useState<Row | null>(null);
  const [bed, setBed] = useState<Row>({});
  const loadHostel = useCallback(async () => {
    try { setHostel(await call('academic.hostelOccupancy', {})); } catch { setHostel(null); }
  }, []);
  useEffect(() => { loadHostel(); }, [loadHostel]);
  useEffect(() => {
    if (!routeId) { setCapacity(null); return; }
    call('academic.transportCapacity', { routeId }).then(setCapacity).catch(() => setCapacity(null));
  }, [routeId]);
  const [busy, setBusy] = useState(false);
  const doAssign = async (): Promise<boolean> => {
    if (parseNumInput(assign.fee || 0) < 0) { app.toast(t('negativeValue'), 'err'); return false; }
    try {
      const res = await call('academic.assignTransport', { studentId: assign.student_id,
        routeId, pickupPoint: assign.pickup_point || undefined });
      app.toast(res.warning || t('saved'));
      if (routeId) setCapacity(await call('academic.transportCapacity', { routeId }));
      return true;
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); return false; }
  };
  const chargeFee = async (category: string, amount: any, studentId: any) => {
    if (!studentId || !(parseNumInput(amount) > 0)) return;
    await call('finance.chargeStudentFee', { student_id: studentId, category,
      amount: toPaisa(amount) }).catch((e: any) => app.toast(e.message, 'err'));
  };
  const doBed = async () => {
    if (parseNumInput(bed.fee || 0) < 0) { app.toast(t('negativeValue'), 'err'); return; }
    if (busy) return;
    setBusy(true);
    try {
      await call('academic.allocateHostelBed', { studentId: bed.student_id,
        roomId: bed.room_id, bedLabel: bed.bed_label });
      await chargeFee('Hostel Fee', bed.fee, bed.student_id);
      app.toast(t('saved')); loadHostel();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  return (
    <div>
      <Head title={`${t('transport')} · ${t('hostel')}`} sub={t('transportNote')}>
        <PrintButton kind="transport-route" params={{ routeId: routeId || undefined }}
          label={L(ctx, 'Print Route List', 'রুট তালিকা ছাপুন')} />
        <PrintButton kind="hostel-occupancy"
          label={L(ctx, 'Print Hostel Occupancy', 'হোস্টেল অবস্থা ছাপুন')} />
      </Head>
      <div className="card pad"><div className="card-title"><Bus size={16} /> {t('transport')}</div>
        <div className="form-grid">
          <label className="form-field"><span>{t('route')}</span>
            <RefPicker entity="transportRoutes" value={routeId} onChange={setRouteId}
              allowEmpty={false} /></label>
          <label className="form-field"><span>{t('students')}</span>
            <RefPicker entity="students" value={assign.student_id ?? ''}
              onChange={v => setAssign({ ...assign, student_id: v })} allowEmpty={false} /></label>
          <label className="form-field"><span>{L(ctx, 'Pickup Point', 'ওঠার জায়গা')}</span>
            <input className="input" value={assign.pickup_point ?? ''}
              onChange={e => setAssign({ ...assign, pickup_point: e.target.value })} /></label>
          <label className="form-field"><span>{L(ctx, 'Monthly Fee (৳)', 'মাসিক ফি (৳)')}</span>
            <input type="text" inputMode="decimal" className="input" value={assign.fee ?? ''}
              onChange={e => setAssign({ ...assign, fee: e.target.value })} /></label>
        </div>
        {capacity && (
          <Kpis items={[[t('assigned'), ctx.n(capacity.assigned)],
            [t('capacity'), capacity.capacity ? ctx.n(capacity.capacity) : '—'],
            [t('seatsFree'), capacity.seatsFree === null ? '—' : ctx.n(capacity.seatsFree)]]} />
        )}
        {capacity?.warning && <div className="banner warn"><AlertTriangle size={16} />
          <span className="grow">{capacity.warning}</span></div>}
        <div className="modal-actions">
          <button className="btn primary" disabled={!routeId || !assign.student_id || app.readOnly || busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              // Charge only when the assignment actually succeeded.
              if (await doAssign())
                await chargeFee('Transport Fee', assign.fee, assign.student_id);
              setBusy(false);
            }}>
            {t('assignTransport')}</button>
        </div>
      </div>
      <CrudTab entityKey="vehicles" />
      <CrudTab entityKey="transportRoutes" />
      <CrudTab entityKey="transportAssignments" />
      <div className="card pad"><div className="card-title"><BedDouble size={16} /> {t('hostel')}</div>
        <Kpis items={[[t('occupancy'),
          `${ctx.n(hostel?.occupied ?? 0)} / ${ctx.n(hostel?.totalBeds ?? 0)}`],
          [t('freeBeds'), ctx.n(Math.max((hostel?.totalBeds ?? 0) - (hostel?.occupied ?? 0), 0))]]} />
        <Table head={[t('room'), t('occupancy'), t('freeBeds'), t('students')]}>
          {(hostel?.rooms ?? []).map((room: Row) => (
            <tr key={room.id}><td className="strong">{room.name}</td>
              <td>{ctx.n(room.occupied)} / {ctx.n(room.beds)}</td><td>{ctx.n(room.freeBeds)}</td>
              <td>{(room.allocations ?? []).map((a: Row) =>
                `${a.bed_label}: ${a.student_name ?? a.student_id}`).join(' · ') || '—'}</td></tr>
          ))}
        </Table>
        {!app.readOnly && (
          <>
            <div className="form-grid">
              <label className="form-field"><span>{t('students')}</span>
                <RefPicker entity="students" value={bed.student_id ?? ''}
                  onChange={v => setBed({ ...bed, student_id: v })} allowEmpty={false} /></label>
              <label className="form-field"><span>{t('room')}</span>
                <RefPicker entity="hostelRooms" value={bed.room_id ?? ''}
                  onChange={v => setBed({ ...bed, room_id: v })} allowEmpty={false} /></label>
              <label className="form-field"><span>{L(ctx, 'Bed Label', 'বেড নম্বর')}</span>
                <input className="input" value={bed.bed_label ?? ''}
                  onChange={e => setBed({ ...bed, bed_label: e.target.value })} /></label>
              <label className="form-field"><span>{L(ctx, 'Monthly Fee (৳)', 'মাসিক ফি (৳)')}</span>
                <input type="text" inputMode="decimal" className="input" value={bed.fee ?? ''}
                  onChange={e => setBed({ ...bed, fee: e.target.value })} /></label>
            </div>
            <div className="modal-actions">
              <button className="btn primary"
                disabled={!bed.student_id || !bed.room_id || !String(bed.bed_label ?? '').trim() || busy} onClick={doBed}>
                {t('allocateBed')}</button>
            </div>
          </>
        )}
      </div>
      <CrudTab entityKey="hostelRooms" />
      <CrudTab entityKey="hostelAllocations" />
    </div>
  );
}

export function DataHealth() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [merge, setMerge] = useState<Row>({});
  const load = useCallback(async () => {
    if (app.readOnly) return; // demo surface excludes data health
    setLoading(true); setError('');
    try { setData(await call('system.dataHealth', {})); }
    catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, []); // eslint-disable-line
  const CHECK_BN: Record<string, string> = {
    'duplicate-phones': 'একই মোবাইল নম্বর একাধিক শিক্ষার্থীর',
    'duplicate-rolls': 'একই রোল একাধিক সক্রিয় শিক্ষার্থীর',
    'missing-guardian-phone': 'অভিভাবকের মোবাইল নেই এমন শিক্ষার্থী',
    'orphan-references': 'হারানো শিক্ষার্থী/ব্যাচ/পরীক্ষার দিকে নির্দেশ করা রেকর্ড',
    'enrollments-in-completed-batches': 'সম্পন্ন ব্যাচে সক্রিয় এনরোলমেন্ট',
    'invoices-without-enrollment': 'এনরোলমেন্টের সঙ্গে যুক্ত নয় এমন বিল',
    'book-availability-mismatch': 'লাইব্রেরির উপলব্ধ কপি ইস্যুর সঙ্গে মিলছে না',
    'batch-over-capacity': 'আসনের বেশি ভর্তি হওয়া ব্যাচ',
    'routine-conflicts': 'শিক্ষক/রুম/ব্যাচের রুটিন সংঘর্ষ',
    'stale-enquiries': 'ফলো-আপের তারিখ পেরিয়ে যাওয়া অনুসন্ধান',
    'negative-stock': 'শূন্যের নিচে মজুত',
    'expired-waitlist-offers': 'মেয়াদ শেষ অপেক্ষমাণ প্রস্তাব',
    'backup-age': 'শেষ ব্যাকআপের পর থেকে দিন',
  };
  useEffect(() => { load(); }, [load]);
  const doMerge = async () => {
    if (!window.confirm(t('mergeConfirm'))) return;
    try {
      const res = await call('academic.mergeDuplicateStudents',
        { keepId: merge.keep_id, mergeId: merge.merge_id });
      const moved = Object.values(res.moved ?? {})
        .reduce((s: number, v: any) => s + Number(v || 0), 0);
      app.toast(`${t('saved')} · ${ctx.n(moved)}`); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div className="page pg">
      <Head title={t('dataHealth')} sub={t('dataHealthNote')}>
        <button className="btn ghost" disabled={loading} onClick={load}>
          <RefreshCw size={15} />{loading ? t('loading') : t('runHealthCheck')}</button>
      </Head>
      {app.readOnly && <div className="card pad"><p className="muted">{t('demoBanner')}</p></div>}
      {error && <ErrorBox msg={error} onRetry={load} />}
      {loading && !data ? <Spinner /> : data && (
        <>
          <Kpis items={[[t('issues'), ctx.n(data.issueCount ?? 0)],
            [L(ctx, 'Healthy', 'সুস্থ'), data.healthy ? t('yes') : t('no')],
            [t('backupAge'), data.backupAgeDays === null || data.backupAgeDays === undefined
              ? '—' : ctx.n(data.backupAgeDays)]]} />
          <Table head={[t('check'), t('issues'), t('status')]}>
            {(data.checks ?? []).map((c: Row) => (
              <tr key={c.key}><td className="strong">{ctx.lang === 'bn' ? (CHECK_BN[c.key] ?? c.label) : c.label}
                {(c.items?.length ?? 0) > 0 && (
                  <small className="muted block">
                    {c.items.slice(0, 3).map((item: Row) =>
                      item.name ?? item.phone ?? item.roll ?? item.id ?? '').filter(Boolean).join(' · ')}
                  </small>)}</td>
                <td>{ctx.n(c.count)}</td>
                <td>{badge(c.count === 0 ? 'OK' : c.severity, ctx)}</td></tr>
            ))}
          </Table>
        </>
      )}
      {!app.readOnly && (
        <div className="card pad"><div className="card-title">{t('mergeDuplicates')}</div>
          <p className="muted">{t('mergeConfirm')}</p>
          <div className="form-grid">
            <label className="form-field"><span>{t('keepStudent')}</span>
              <RefPicker entity="students" value={merge.keep_id ?? ''}
                onChange={v => setMerge({ ...merge, keep_id: v })} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('mergeStudent')}</span>
              <RefPicker entity="students" value={merge.merge_id ?? ''}
                onChange={v => setMerge({ ...merge, merge_id: v })} allowEmpty={false} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn danger"
              disabled={!merge.keep_id || !merge.merge_id
                || String(merge.keep_id) === String(merge.merge_id)} onClick={doMerge}>
              <Wrench size={15} />{t('mergeDuplicates')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function OperationsHub() {
  const ctx = useLang(); const { t } = ctx;
  const [tab, setTab] = useState('assets');
  return (
    <div className="page pg">
      <Head title={t('operationsHub')} />
      <Tabs active={tab} onChange={setTab} tabs={[
        ['assets', L(ctx, 'Assets & Stock', 'সম্পদ ও মজুদ')],
        ['transport', `${t('transport')} · ${t('hostel')}`],
        ['complaints', L(ctx, 'Complaints', 'অভিযোগ')],
        ['health', t('dataHealth')],
      ]} />
      {tab === 'assets' && <AssetsStock />}
      {tab === 'transport' && <TransportHostel />}
      {tab === 'complaints' && <CrudTab entityKey="complaints" />}
      {tab === 'health' && <DataHealth />}
    </div>
  );
}
