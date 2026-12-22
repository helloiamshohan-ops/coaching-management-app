// Competitor-gap wave 2 screens (docs/COMPETITOR_GAP_CM.md §9, 2026-12-22).
// Offline equivalents only: coupons/referrals/trials/feedback/doubts are
// records + transparent rule-based summaries; the routine generator is a
// local constraint solver; WhatsApp links are click-to-chat (the user
// clicks, nothing is sent by MERQO CM and no API is used). All writes go
// through the RBAC-enforced generic CRUD. BN/EN via L(); numbers/money/
// dates via ctx so বাংলা mode shows Bengali digits.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, AlertTriangle, MessageCircle } from 'lucide-react';
import { call, listEntity, type Row } from '../api';
import { useLang, todayISO, toPaisa } from '../i18n';
import CrudPage, { badgeTone } from '../components/CrudPage';
import { Empty, RefPicker, entityByKey, useApp } from '../components/ui';
import {
  checkCoupon, referralSummary, isSelfReferral, trialFunnel, feedbackSummary,
  doubtQueue, riskScore, generateRoutine, transferCheck, chequeSummary,
  purchaseSummary, visitorSummary, leaveBalances, staffAttendanceSummary,
  discountNeedsApproval, approvalSummary, recheckSummary,
  depreciatedValuePaisa, upcomingBirthdays, recurringDue, nextDueDate,
  budgetVsActual, whatsappLink, badgeSummary, daysBetween,
} from '../../shared/growth';
import './pages.css';

type Ctx = ReturnType<typeof useLang>;
const L = (ctx: Ctx, en: string, bn: string) => (ctx.lang === 'bn' ? bn : en);

function Tabs({ tabs, active, onChange }: {
  tabs: [string, string][]; active: string; onChange: (k: string) => void;
}) {
  return (
    <div className="range-bar" role="tablist">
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

/** Load several entities (first 500 rows each) for computed summaries. */
function useRows(keys: string[]) {
  const app = useApp(); const ctx = useLang();
  const [data, setData] = useState<Record<string, Row[]>>({});
  const load = useCallback(async () => {
    try {
      const out: Record<string, Row[]> = {};
      for (const k of keys) out[k] = (await listEntity(k, { page: 1, pageSize: 500 })).rows;
      setData(out);
    } catch (e: any) { app.toast(e.message || ctx.t('error'), 'err'); }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { data, load };
}
const nameOf = (rows: Row[] | undefined, id: unknown) =>
  rows?.find(r => String(r.id) === String(id))?.name ?? String(id ?? '—');

// ---------------- Growth: coupons, referrals, trials ----------------
function GrowthTab() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [sub, setSub] = useState('coupons');
  const [code, setCode] = useState(''); const [basis, setBasis] = useState('');
  const [studentId, setStudentId] = useState('');
  const [result, setResult] = useState<string>('');
  const { data, load } = useRows(['coupons', 'couponRedemptions', 'referrals', 'trialClasses']);
  const ref = referralSummary(data.referrals ?? []);
  const trials = trialFunnel(data.trialClasses ?? []);
  const selfRefs = (data.referrals ?? []).filter(isSelfReferral).length;
  const coupon = (data.coupons ?? []).find(c =>
    String(c.code ?? '').trim().toLowerCase() === code.trim().toLowerCase()) ?? null;
  const check = () => {
    const r = checkCoupon(coupon, data.couponRedemptions ?? [],
      { today: todayISO(), basisPaisa: toPaisa(basis || 0) });
    setResult(r.ok
      ? `${L(ctx, 'Valid — discount', 'কার্যকর — ছাড়')}: ${ctx.money(r.discountPaisa)} (${L(ctx, 'used', 'ব্যবহৃত')} ${ctx.n(r.used)})`
      : `${L(ctx, 'Not valid', 'কার্যকর নয়')}: ${r.reason}`);
    return r;
  };
  const redeem = async () => {
    const r = check();
    if (!r.ok || !coupon) return;
    try {
      await call('couponRedemptions.create', { coupon_id: coupon.id,
        student_id: studentId || undefined, amount_basis: toPaisa(basis || 0),
        discount_amount: r.discountPaisa, redeemed_on: todayISO(), status: 'Applied' });
      app.toast(t('saved')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div className="pg-stack">
      <Kpis items={[
        [L(ctx, 'Referrals', 'সুপারিশ'), ctx.n(ref.total)],
        [L(ctx, 'Referral conversion', 'সুপারিশ থেকে ভর্তি'), `${ctx.n(ref.conversionPct, 1)}%`],
        [L(ctx, 'Rewards due', 'বকেয়া পুরস্কার'), ctx.money(ref.duePaisa)],
        [L(ctx, 'Trial classes', 'ট্রায়াল ক্লাস'), ctx.n(trials.booked)],
        [L(ctx, 'Trial → admission', 'ট্রায়াল → ভর্তি'), `${ctx.n(trials.convertPct, 1)}%`],
        [L(ctx, 'Trial no-shows', 'ট্রায়ালে অনুপস্থিত'), ctx.n(trials.noShow)],
      ]} />
      {selfRefs > 0 && <div className="card pad"><AlertTriangle size={15} />{' '}
        {L(ctx, `${selfRefs} referral(s) look like self-referrals (same phone). Review before paying rewards.`,
          `${ctx.n(selfRefs)}টি সুপারিশ নিজের বলে মনে হচ্ছে (একই মোবাইল)। পুরস্কার দেওয়ার আগে যাচাই করুন।`)}</div>}
      <div className="card pad">
        <div className="card-title">{L(ctx, 'Check / redeem a coupon', 'কুপন যাচাই / ব্যবহার করুন')}</div>
        <p className="muted">{L(ctx,
          'Recording a redemption does not change any invoice — apply the discount on the invoice/enrollment through the normal finance flow.',
          'ব্যবহার লিপিবদ্ধ করলে কোনো বিল বদলায় না — স্বাভাবিক অর্থ-প্রবাহে বিল/এনরোলমেন্টে ছাড়টি প্রয়োগ করুন।')}</p>
        <div className="form-grid">
          <label className="form-field"><span>{L(ctx, 'Coupon code', 'কুপন কোড')}</span>
            <input className="input" value={code} onChange={e => setCode(e.target.value)} /></label>
          <label className="form-field"><span>{L(ctx, 'Fee amount (৳)', 'ফির পরিমাণ (৳)')}</span>
            <input className="input" inputMode="decimal" value={basis}
              onChange={e => setBasis(e.target.value)} /></label>
          <label className="form-field"><span>{t('students')}</span>
            <RefPicker entity="students" value={studentId} onChange={setStudentId}
              placeholder={t('selectStudent')} /></label>
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={check}>{L(ctx, 'Check', 'যাচাই করুন')}</button>
          <button className="btn primary" disabled={app.readOnly || !code} onClick={redeem}>
            <Plus size={15} />{L(ctx, 'Record redemption', 'ব্যবহার লিপিবদ্ধ করুন')}</button>
        </div>
        {result && <p className="strong">{result}</p>}
      </div>
      <Tabs active={sub} onChange={setSub} tabs={[
        ['coupons', L(ctx, 'Coupons', 'কুপন')],
        ['couponRedemptions', L(ctx, 'Redemptions', 'কুপন ব্যবহার')],
        ['referrals', L(ctx, 'Referrals', 'সুপারিশ')],
        ['trialClasses', L(ctx, 'Trial Classes', 'ট্রায়াল ক্লাস')],
      ]} />
      <CrudTab entityKey={sub} />
    </div>
  );
}

// ---------------- Feedback, doubts, badges ----------------
function FeedbackTab() {
  const ctx = useLang();
  const [sub, setSub] = useState('feedbackResponses');
  const { data } = useRows(['feedbackResponses', 'doubtTickets', 'teachers', 'achievementBadges', 'students']);
  const fb = feedbackSummary(data.feedbackResponses ?? []);
  const dq = doubtQueue(data.doubtTickets ?? [], todayISO());
  const bd = badgeSummary(data.achievementBadges ?? []);
  return (
    <div className="pg-stack">
      <Kpis items={[
        [L(ctx, 'Feedback responses', 'মতামত'), ctx.n(fb.total)],
        [L(ctx, 'Average rating', 'গড় রেটিং'), `${ctx.n(fb.average, 1)} / ${ctx.n(5)}`],
        [L(ctx, 'Anonymous', 'নাম গোপন'), ctx.n(fb.anonymous)],
        [L(ctx, 'Open doubts', 'খোলা সন্দেহ'), ctx.n(dq.open)],
        [L(ctx, 'Overdue doubts (>2 days)', 'দেরি হওয়া সন্দেহ (২ দিনের বেশি)'), ctx.n(dq.overdue.length)],
        [L(ctx, 'Badges awarded', 'প্রদত্ত ব্যাজ'), ctx.n(bd.awarded)],
      ]} />
      {fb.groups.length > 0 && (
        <Table head={[L(ctx, 'Teacher / Category', 'শিক্ষক / ক্যাটাগরি'),
          L(ctx, 'Responses', 'মতামত'), L(ctx, 'Average', 'গড়'),
          L(ctx, 'Low ratings (≤2)', 'কম রেটিং (≤২)')]}>
          {fb.groups.map(g => (
            <tr key={g.key}>
              <td className="strong">{nameOf(data.teachers, g.key) === g.key ? ctx.opt(g.key) : nameOf(data.teachers, g.key)}</td>
              <td>{ctx.n(g.count)}</td><td>{ctx.n(g.average, 1)}</td><td>{ctx.n(g.low)}</td>
            </tr>))}
        </Table>)}
      {dq.overdue.length > 0 && (
        <Table head={[L(ctx, 'Overdue doubt', 'দেরি হওয়া সন্দেহ'),
          L(ctx, 'Student', 'শিক্ষার্থী'), L(ctx, 'Asked', 'জিজ্ঞাসা'), ctx.t('actions')]}>
          {dq.overdue.map(d => (
            <tr key={d.id}>
              <td>{String(d.question ?? '').slice(0, 90)}</td>
              <td>{nameOf(data.students, d.student_id)}</td>
              <td>{ctx.date(d.asked_on)}</td><td>{badge(d.priority, ctx)}</td>
            </tr>))}
        </Table>)}
      <Tabs active={sub} onChange={setSub} tabs={[
        ['feedbackResponses', L(ctx, 'Feedback', 'মতামত')],
        ['doubtTickets', L(ctx, 'Doubts', 'সন্দেহ')],
        ['achievementBadges', L(ctx, 'Badges', 'ব্যাজ')],
      ]} />
      <CrudTab entityKey={sub} />
    </div>
  );
}

// ---------------- Early-warning risk list ----------------
function RiskTab() {
  const ctx = useLang();
  const { data } = useRows(['students', 'attendance', 'marks', 'exams', 'invoices']);
  const rows = useMemo(() => {
    const today = todayISO();
    const examFull = new Map((data.exams ?? []).map(e => [String(e.id), Number(e.full_marks ?? 0)]));
    return (data.students ?? [])
      .filter(s => String(s.status ?? 'Active') === 'Active')
      .map(s => {
        const att = (data.attendance ?? [])
          .filter(a => String(a.person_type) === 'Student' && String(a.person_id) === String(s.id))
          .sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const present = att.filter(a => ['Present', 'Late'].includes(String(a.status))).length;
        const marked = att.filter(a => ['Present', 'Late', 'Absent'].includes(String(a.status))).length;
        let streak = 0;
        for (let i = att.length - 1; i >= 0; i--) {
          if (String(att[i].status) === 'Absent') streak++;
          else if (['Present', 'Late'].includes(String(att[i].status))) break;
        }
        const pcts = (data.marks ?? [])
          .filter(m => String(m.student_id) === String(s.id) && examFull.get(String(m.exam_id)))
          .map(m => (Number(m.written ?? 0) + Number(m.mcq ?? 0)
            + Number(m.practical ?? 0) + Number(m.viva ?? 0))
            * 100 / (examFull.get(String(m.exam_id)) || 1));
        const marksAvg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
        const trend = pcts.length >= 2 ? pcts[pcts.length - 1] - pcts[0] : null;
        const dueInvoices = (data.invoices ?? []).filter(i =>
          String(i.student_id) === String(s.id) && ['Unpaid', 'Partial'].includes(String(i.status)));
        const duePaisa = dueInvoices.reduce((sum, i) =>
          sum + Math.max(0, Number(i.amount ?? 0) + Number(i.fine ?? 0)
            - Number(i.discount ?? 0) - Number(i.paid ?? 0)), 0);
        const dueDays = dueInvoices.reduce((mx, i) => i.due_date
          ? Math.max(mx, daysBetween(String(i.due_date), today)) : mx, 0);
        const risk = riskScore({
          attendancePct: marked ? present * 100 / marked : null,
          absenceStreak: streak, marksAvgPct: marksAvg, marksTrendPct: trend,
          dueDays, duePaisa });
        return { s, risk, attendancePct: marked ? Math.round(present * 1000 / marked) / 10 : null,
          streak, duePaisa };
      })
      .filter(r => r.risk.band !== 'Low')
      .sort((a, b) => b.risk.score - a.risk.score);
  }, [data]);
  const reasonBn: Record<string, string> = {
    'Low attendance': 'উপস্থিতি কম', 'Absence streak': 'টানা অনুপস্থিত',
    'Low marks': 'নম্বর কম', 'Marks falling': 'নম্বর কমছে',
    'Long-overdue fees': 'দীর্ঘদিনের বকেয়া ফি' };
  return (
    <div className="pg-stack">
      <p className="muted">{L(ctx,
        'Transparent rule-based score from attendance, absence streak, marks and overdue fees — not AI and not a prediction. Use it as a call list, never as a label on the student.',
        'উপস্থিতি, টানা অনুপস্থিতি, নম্বর ও বকেয়া ফি থেকে স্বচ্ছ নিয়মভিত্তিক স্কোর — এআই নয়, ভবিষ্যদ্বাণীও নয়। ফোন করার তালিকা হিসেবে ব্যবহার করুন, শিক্ষার্থীর গায়ে তকমা হিসেবে নয়।')}</p>
      <Kpis items={[
        [L(ctx, 'High risk', 'উচ্চ ঝুঁকি'), ctx.n(rows.filter(r => r.risk.band === 'High').length)],
        [L(ctx, 'Watch', 'নজরে রাখুন'), ctx.n(rows.filter(r => r.risk.band === 'Watch').length)],
      ]} />
      {rows.length === 0
        ? <div className="card"><Empty msg={L(ctx, 'No student is in the Watch/High band on current data.',
            'বর্তমান তথ্যে কোনো শিক্ষার্থী নজরে/উচ্চ ঝুঁকিতে নেই।')} /></div>
        : <Table head={[L(ctx, 'Student', 'শিক্ষার্থী'), L(ctx, 'Guardian phone', 'অভিভাবকের মোবাইল'),
            L(ctx, 'Score', 'স্কোর'), L(ctx, 'Band', 'স্তর'),
            L(ctx, 'Attendance', 'উপস্থিতি'), L(ctx, 'Due', 'বকেয়া'),
            L(ctx, 'Reasons', 'কারণ')]}>
            {rows.map(({ s, risk, attendancePct, duePaisa }) => (
              <tr key={s.id}>
                <td className="strong">{s.name}</td>
                <td>{s.guardian_phone || s.phone || '—'}</td>
                <td>{ctx.n(risk.score)}</td>
                <td><span className={`badge ${risk.band === 'High' ? 'bad' : 'warn'}`}>
                  {L(ctx, risk.band, risk.band === 'High' ? 'উচ্চ' : 'নজরে')}</span></td>
                <td>{attendancePct === null ? '—' : `${ctx.n(attendancePct, 1)}%`}</td>
                <td>{duePaisa ? ctx.money(duePaisa) : '—'}</td>
                <td>{risk.reasons.map(r => L(ctx, r, reasonBn[r] ?? r)).join(', ')}</td>
              </tr>))}
          </Table>}
    </div>
  );
}

// ---------------- Automatic routine generator ----------------
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
function RoutineGenTab() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const { data } = useRows(['batches', 'subjects', 'teachers', 'classrooms', 'routines']);
  const [batchId, setBatchId] = useState(''); const [subjectId, setSubjectId] = useState('');
  const [teacherId, setTeacherId] = useState(''); const [roomId, setRoomId] = useState('');
  const [perWeek, setPerWeek] = useState('3');
  const [start, setStart] = useState('16:00'); const [end, setEnd] = useState('17:00');
  const [preview, setPreview] = useState<ReturnType<typeof generateRoutine> | null>(null);
  const generate = () => {
    const slots = DAYS.map(day => ({ day, start, end }));
    const existing = (data.routines ?? []).map(r => ({
      batchId: String(r.batch_id), subjectId: r.subject_id, teacherId: r.teacher_id,
      roomId: r.room_id, sessionsPerWeek: 0, day: String(r.day),
      start: String(r.start_time), end: String(r.end_time) }));
    setPreview(generateRoutine([{
      batchId, subjectId: subjectId || undefined, teacherId: teacherId || undefined,
      roomId: roomId || undefined, sessionsPerWeek: Number(perWeek) || 0,
    }], slots, existing));
  };
  const save = async () => {
    if (!preview) return;
    try {
      for (const p of preview.placed) {
        await call('routines.create', { batch_id: p.batchId, subject_id: p.subjectId,
          teacher_id: p.teacherId, room_id: p.roomId, day: p.day,
          start_time: p.start, end_time: p.end, kind: 'Regular' });
      }
      app.toast(t('saved')); setPreview(null);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div className="pg-stack">
      <p className="muted">{L(ctx,
        'Places weekly classes for one batch/subject into a daily time slot, avoiding teacher, batch and room clashes with the existing routine. Preview first — nothing is saved until you confirm.',
        'একটি ব্যাচ/বিষয়ের সাপ্তাহিক ক্লাস প্রতিদিনের নির্দিষ্ট সময়ে বসায়, বিদ্যমান রুটিনের সঙ্গে শিক্ষক, ব্যাচ ও রুমের সংঘর্ষ এড়িয়ে। আগে দেখুন — নিশ্চিত না করা পর্যন্ত কিছুই সংরক্ষিত হয় না।')}</p>
      <div className="card pad"><div className="form-grid">
        <label className="form-field"><span>{t('batch')}</span>
          <RefPicker entity="batches" value={batchId} onChange={setBatchId} allowEmpty={false} /></label>
        <label className="form-field"><span>{L(ctx, 'Subject', 'বিষয়')}</span>
          <RefPicker entity="subjects" value={subjectId} onChange={setSubjectId} /></label>
        <label className="form-field"><span>{L(ctx, 'Teacher', 'শিক্ষক')}</span>
          <RefPicker entity="teachers" value={teacherId} onChange={setTeacherId} /></label>
        <label className="form-field"><span>{L(ctx, 'Room', 'রুম')}</span>
          <RefPicker entity="classrooms" value={roomId} onChange={setRoomId} /></label>
        <label className="form-field"><span>{L(ctx, 'Classes per week', 'সপ্তাহে ক্লাস')}</span>
          <input className="input" inputMode="numeric" value={perWeek}
            onChange={e => setPerWeek(e.target.value)} /></label>
        <label className="form-field"><span>{L(ctx, 'Start', 'শুরু')}</span>
          <input className="input" type="time" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="form-field"><span>{L(ctx, 'End', 'শেষ')}</span>
          <input className="input" type="time" value={end} onChange={e => setEnd(e.target.value)} /></label>
      </div>
      <div className="modal-actions">
        <button className="btn ghost" disabled={!batchId} onClick={generate}>
          {L(ctx, 'Generate preview', 'প্রিভিউ তৈরি করুন')}</button>
        <button className="btn primary" disabled={app.readOnly || !preview?.placed.length} onClick={save}>
          <Plus size={15} />{L(ctx, 'Save to routine', 'রুটিনে সংরক্ষণ করুন')}</button>
      </div></div>
      {preview && (
        <>
          <Kpis items={[
            [L(ctx, 'Placed', 'বসানো হয়েছে'), ctx.n(preview.placed.length)],
            [L(ctx, 'Could not place', 'বসানো যায়নি'),
              ctx.n(preview.unplaced.reduce((s, u) => s + u.sessionsPerWeek, 0))],
          ]} />
          <Table head={[L(ctx, 'Day', 'বার'), L(ctx, 'Time', 'সময়'),
            L(ctx, 'Batch', 'ব্যাচ'), L(ctx, 'Teacher', 'শিক্ষক')]}>
            {preview.placed.map((p, i) => (
              <tr key={i}><td className="strong">{ctx.opt(p.day)}</td>
                <td>{ctx.time(p.start)} – {ctx.time(p.end)}</td>
                <td>{nameOf(data.batches, p.batchId)}</td>
                <td>{p.teacherId ? nameOf(data.teachers, p.teacherId) : '—'}</td></tr>))}
          </Table>
        </>)}
    </div>
  );
}

// ---------------- Transfers & recheck ----------------
function TransfersTab() {
  const ctx = useLang();
  const [sub, setSub] = useState('batchTransfers');
  const { data } = useRows(['batchTransfers', 'batches', 'enrollments', 'recheckRequests']);
  const rc = recheckSummary(data.recheckRequests ?? []);
  const pending = (data.batchTransfers ?? []).filter(x => String(x.status ?? 'Pending') === 'Pending');
  return (
    <div className="pg-stack">
      <Kpis items={[
        [L(ctx, 'Pending transfers', 'অপেক্ষমাণ বদলি'), ctx.n(pending.length)],
        [L(ctx, 'Recheck pending', 'পুনঃনিরীক্ষা অপেক্ষমাণ'), ctx.n(rc.pending)],
        [L(ctx, 'Recheck changed', 'নম্বর বদলেছে'), ctx.n(rc.changed)],
        [L(ctx, 'Recheck fees', 'পুনঃনিরীক্ষা ফি'), ctx.money(rc.feePaisa)],
      ]} />
      {pending.length > 0 && (
        <Table head={[L(ctx, 'To batch', 'যে ব্যাচে'), L(ctx, 'Capacity check', 'আসন যাচাই')]}>
          {pending.map(x => {
            const to = (data.batches ?? []).find(b => String(b.id) === String(x.to_batch_id));
            const active = (data.enrollments ?? []).filter(e =>
              String(e.batch_id) === String(x.to_batch_id)
              && String(e.status ?? 'Active') === 'Active').length;
            const chk = to ? transferCheck(to, active) : null;
            return <tr key={x.id}><td className="strong">{to?.name ?? '—'}</td>
              <td>{chk?.ok
                ? `${L(ctx, 'Seat available', 'আসন খালি আছে')}${chk.seatsFree !== null ? ` (${ctx.n(chk.seatsFree)})` : ''}`
                : L(ctx, 'Target batch is full', 'লক্ষ্য ব্যাচ পূর্ণ')}</td></tr>;
          })}
        </Table>)}
      <p className="muted">{L(ctx,
        'Completing a transfer record does not move the enrollment by itself — update the enrollment batch (and any fee adjustment invoice) through the normal admission/finance flow so capacity and money stay exact.',
        'বদলির রেকর্ড সম্পন্ন করলেই এনরোলমেন্ট সরে যায় না — আসন ও অর্থ সঠিক রাখতে স্বাভাবিক ভর্তি/অর্থ-প্রবাহে এনরোলমেন্টের ব্যাচ (ও ফি সমন্বয়ের বিল) হালনাগাদ করুন।')}</p>
      <Tabs active={sub} onChange={setSub} tabs={[
        ['batchTransfers', L(ctx, 'Transfers', 'বদলি')],
        ['recheckRequests', L(ctx, 'Recheck', 'পুনঃনিরীক্ষা')],
      ]} />
      <CrudTab entityKey={sub} />
    </div>
  );
}

// ---------------- Money controls ----------------
function MoneyTab() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [sub, setSub] = useState('cheques');
  const [limit, setLimit] = useState('10'); const [pct, setPct] = useState('');
  const { data, load } = useRows(['cheques', 'purchaseOrders', 'discountApprovals',
    'recurringExpenses', 'budgets', 'expenses', 'assets']);
  const today = todayISO();
  const ch = chequeSummary(data.cheques ?? [], today);
  const po = purchaseSummary(data.purchaseOrders ?? []);
  const ap = approvalSummary(data.discountApprovals ?? []);
  const due = recurringDue(data.recurringExpenses ?? [], today);
  const budgets = budgetVsActual(data.budgets ?? [], data.expenses ?? []);
  const createExpense = async (r: Row) => {
    try {
      await call('expenses.create', { title: r.name, kind: 'Expense',
        category: r.category, amount: r.amount, date: today,
        account_id: r.account_id || undefined, branch_id: r.branch_id || undefined });
      await call('recurringExpenses.update', { id: r.id,
        next_due: nextDueDate(String(r.next_due || today), String(r.frequency || 'Monthly')) });
      app.toast(t('saved')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  return (
    <div className="pg-stack">
      <Kpis items={[
        [L(ctx, 'Cheques in hand', 'হাতে থাকা চেক'), `${ctx.n(ch.live)} · ${ctx.money(ch.livePaisa)}`],
        [L(ctx, 'Bounced cheques', 'ফেরত চেক'), ctx.n(ch.bounced.length)],
        [L(ctx, 'Payable to vendors', 'বিক্রেতাদের পাওনা'), ctx.money(po.payablePaisa)],
        [L(ctx, 'Discount approvals pending', 'ছাড় অনুমোদন অপেক্ষমাণ'),
          `${ctx.n(ap.pending)} · ${ctx.money(ap.pendingPaisa)}`],
        [L(ctx, 'Recurring due (7 days)', 'নিয়মিত খরচ বাকি (৭ দিন)'), ctx.n(due.length)],
      ]} />
      <div className="card pad">
        <div className="card-title">{L(ctx, 'Discount authority check', 'ছাড়ের ক্ষমতা যাচাই')}</div>
        <div className="form-grid">
          <label className="form-field"><span>{L(ctx, 'Counsellor limit %', 'কাউন্সেলরের সীমা %')}</span>
            <input className="input" inputMode="decimal" value={limit}
              onChange={e => setLimit(e.target.value)} /></label>
          <label className="form-field"><span>{L(ctx, 'Requested discount %', 'চাওয়া ছাড় %')}</span>
            <input className="input" inputMode="decimal" value={pct}
              onChange={e => setPct(e.target.value)} /></label>
        </div>
        {pct !== '' && <p className="strong">{discountNeedsApproval(Number(pct), Number(limit))
          ? L(ctx, 'Above the limit — record it under Discount Approvals and get manager approval first.',
              'সীমার বেশি — ছাড় অনুমোদনে লিপিবদ্ধ করে আগে ব্যবস্থাপকের অনুমোদন নিন।')
          : L(ctx, 'Within the limit — counsellor may apply it directly.',
              'সীমার মধ্যে — কাউন্সেলর সরাসরি প্রয়োগ করতে পারেন।')}</p>}
      </div>
      {due.length > 0 && (
        <Table head={[L(ctx, 'Recurring expense', 'নিয়মিত খরচ'), L(ctx, 'Amount', 'পরিমাণ'),
          L(ctx, 'Next due', 'পরবর্তী তারিখ'), t('actions')]}>
          {due.map(r => (
            <tr key={r.id}><td className="strong">{r.name}</td>
              <td>{ctx.money(r.amount)}</td><td>{ctx.date(r.next_due)}</td>
              <td><button className="btn ghost small" disabled={app.readOnly}
                onClick={() => createExpense(r)}>
                {L(ctx, 'Record expense', 'খরচ লিপিবদ্ধ করুন')}</button></td></tr>))}
        </Table>)}
      {budgets.length > 0 && (
        <Table head={[L(ctx, 'Budget', 'বাজেট'), L(ctx, 'Month', 'মাস'),
          L(ctx, 'Budget', 'বাজেট'), L(ctx, 'Actual', 'প্রকৃত'),
          L(ctx, 'Used', 'ব্যবহৃত')]}>
          {budgets.map(b => (
            <tr key={b.id}><td className="strong">{b.name} · {ctx.opt(b.category)}</td>
              <td>{b.period}</td><td>{ctx.money(b.budgetPaisa)}</td>
              <td>{ctx.money(b.actualPaisa)}</td>
              <td>{ctx.n(b.usedPct, 1)}%{b.over
                ? ` — ${L(ctx, 'over budget', 'বাজেট ছাড়িয়েছে')}` : ''}</td></tr>))}
        </Table>)}
      {(data.assets ?? []).length > 0 && (
        <Table head={[L(ctx, 'Asset', 'সম্পদ'), L(ctx, 'Purchase cost', 'ক্রয়মূল্য'),
          L(ctx, 'Value today (5-yr straight line)', 'আজকের মূল্য (৫ বছরে সরলরেখা)')]}>
          {(data.assets ?? []).slice(0, 20).map(a => {
            const d = depreciatedValuePaisa(Number(a.purchase_cost ?? 0),
              String(a.purchase_date ?? ''), 5, today);
            return <tr key={a.id}><td className="strong">{a.name}</td>
              <td>{ctx.money(a.purchase_cost)}</td><td>{ctx.money(d.valuePaisa)}</td></tr>;
          })}
        </Table>)}
      <Tabs active={sub} onChange={setSub} tabs={[
        ['cheques', L(ctx, 'Cheques', 'চেক')],
        ['vendors', L(ctx, 'Vendors', 'বিক্রেতা')],
        ['purchaseOrders', L(ctx, 'Purchases', 'ক্রয়')],
        ['discountApprovals', L(ctx, 'Discount Approvals', 'ছাড় অনুমোদন')],
        ['recurringExpenses', L(ctx, 'Recurring', 'নিয়মিত খরচ')],
        ['budgets', L(ctx, 'Budgets', 'বাজেট')],
      ]} />
      <CrudTab entityKey={sub} />
    </div>
  );
}

// ---------------- People ops: visitors, leave, staff attendance, birthdays ----------------
function PeopleTab() {
  const ctx = useLang();
  const [sub, setSub] = useState('visitors');
  const { data } = useRows(['visitors', 'leaveAllocations', 'leave', 'attendance',
    'students', 'teachers', 'staff']);
  const today = todayISO(); const month = today.slice(0, 7);
  const vis = visitorSummary(data.visitors ?? [], today);
  const balances = leaveBalances(data.leaveAllocations ?? [], data.leave ?? [],
    Number(today.slice(0, 4)));
  const staffAtt = staffAttendanceSummary(data.attendance ?? [], month);
  const birthdays = upcomingBirthdays(data.students ?? [], today, 30);
  const personName = (type: string, id: string) =>
    nameOf(type === 'Teacher' ? data.teachers : data.staff, id);
  return (
    <div className="pg-stack">
      <Kpis items={[
        [L(ctx, 'Visitors inside', 'ভেতরে দর্শনার্থী'), ctx.n(vis.inside)],
        [L(ctx, 'Visitors today', 'আজকের দর্শনার্থী'), ctx.n(vis.today)],
        [L(ctx, 'Birthdays (30 days)', 'জন্মদিন (৩০ দিন)'), ctx.n(birthdays.length)],
      ]} />
      {vis.stillInsideFromBefore.length > 0 && <div className="card pad">
        <AlertTriangle size={15} />{' '}{L(ctx,
          `${vis.stillInsideFromBefore.length} visitor(s) from an earlier day are still marked Inside — check them out.`,
          `আগের দিনের ${ctx.n(vis.stillInsideFromBefore.length)} জন দর্শনার্থী এখনো ভেতরে হিসেবে আছেন — বের হওয়া লিপিবদ্ধ করুন।`)}</div>}
      {balances.length > 0 && (
        <Table head={[L(ctx, 'Person', 'ব্যক্তি'), L(ctx, 'Leave type', 'ছুটির ধরন'),
          L(ctx, 'Allocated', 'বরাদ্দ'), L(ctx, 'Used', 'ব্যবহৃত'), L(ctx, 'Balance', 'অবশিষ্ট')]}>
          {balances.map((b, i) => (
            <tr key={i}><td className="strong">{personName(b.personType, b.personId)}</td>
              <td>{ctx.opt(b.leaveType)}</td><td>{ctx.n(b.allocated)}</td>
              <td>{ctx.n(b.used)}</td><td>{ctx.n(b.balance)}</td></tr>))}
        </Table>)}
      {staffAtt.length > 0 && (
        <Table head={[L(ctx, `Staff attendance (${month})`, `স্টাফ উপস্থিতি (${month})`),
          L(ctx, 'Present', 'উপস্থিত'), L(ctx, 'Late', 'দেরি'),
          L(ctx, 'Absent', 'অনুপস্থিত'), L(ctx, 'Attendance %', 'উপস্থিতি %')]}>
          {staffAtt.map((s, i) => (
            <tr key={i}><td className="strong">{personName(s.personType, s.personId)}</td>
              <td>{ctx.n(s.present)}</td><td>{ctx.n(s.late)}</td>
              <td>{ctx.n(s.absent)}</td><td>{ctx.n(s.pct, 1)}%</td></tr>))}
        </Table>)}
      {birthdays.length > 0 && (
        <Table head={[L(ctx, 'Upcoming birthday', 'আসন্ন জন্মদিন'),
          L(ctx, 'In days', 'দিন বাকি'), L(ctx, 'Turning', 'বয়স হবে')]}>
          {birthdays.slice(0, 20).map((b, i) => (
            <tr key={i}><td className="strong">{b.student.name}</td>
              <td>{ctx.n(b.inDays)}</td><td>{ctx.n(b.turning)}</td></tr>))}
        </Table>)}
      <Tabs active={sub} onChange={setSub} tabs={[
        ['visitors', L(ctx, 'Visitors', 'দর্শনার্থী')],
        ['leaveAllocations', L(ctx, 'Leave Allocations', 'ছুটি বরাদ্দ')],
      ]} />
      <CrudTab entityKey={sub} />
    </div>
  );
}

// ---------------- WhatsApp click-to-chat ----------------
function WhatsAppTab() {
  const ctx = useLang();
  const [msg, setMsg] = useState('');
  const { data } = useRows(['students']);
  const students = (data.students ?? [])
    .filter(s => String(s.status ?? 'Active') === 'Active' && (s.guardian_phone || s.phone))
    .slice(0, 100);
  return (
    <div className="pg-stack">
      <p className="muted">{L(ctx,
        'Click-to-chat only: the link opens WhatsApp (app or web) with the message prefilled, and you press send there. MERQO CM sends nothing and uses no WhatsApp API — internet/WhatsApp is needed only at that click.',
        'শুধু ক্লিক-টু-চ্যাট: লিংকটি বার্তা সাজানো অবস্থায় হোয়াটসঅ্যাপ (অ্যাপ বা ওয়েব) খোলে, পাঠানোর বোতাম আপনি সেখানেই চাপেন। MERQO CM কিছুই পাঠায় না এবং কোনো হোয়াটসঅ্যাপ এপিআই ব্যবহার করে না — ইন্টারনেট/হোয়াটসঅ্যাপ লাগে শুধু ওই ক্লিকের মুহূর্তে।')}</p>
      <label className="form-field"><span>{L(ctx, 'Message', 'বার্তা')}</span>
        <textarea className="input" rows={3} value={msg}
          onChange={e => setMsg(e.target.value)} /></label>
      <Table head={[L(ctx, 'Student', 'শিক্ষার্থী'), L(ctx, 'Guardian phone', 'অভিভাবকের মোবাইল'),
        ctx.t('actions')]}>
        {students.map(s => {
          const link = whatsappLink(String(s.guardian_phone || s.phone),
            msg.replace('{student}', String(s.name ?? '')));
          return <tr key={s.id}><td className="strong">{s.name}</td>
            <td>{s.guardian_phone || s.phone}</td>
            <td>{link
              ? <a className="btn ghost small" href={link} target="_blank" rel="noreferrer">
                  <MessageCircle size={14} />{L(ctx, 'Open WhatsApp', 'হোয়াটসঅ্যাপ খুলুন')}</a>
              : <span className="muted">{L(ctx, 'Invalid number', 'ভুল নম্বর')}</span>}</td></tr>;
        })}
      </Table>
    </div>
  );
}

export function GrowthHub() {
  const ctx = useLang();
  const [tab, setTab] = useState('growth');
  return (
    <div className="page pg">
      <div className="page-head"><div>
        <h2>{L(ctx, 'Growth & Controls', 'বৃদ্ধি ও নিয়ন্ত্রণ')}</h2>
        <p className="muted">{L(ctx,
          'Coupons, referrals, trials, feedback, early warning, routine generator and money/people controls — all offline.',
          'কুপন, সুপারিশ, ট্রায়াল, মতামত, আগাম সতর্কতা, রুটিন জেনারেটর এবং অর্থ/জনবল নিয়ন্ত্রণ — সবই অফলাইন।')}</p>
      </div></div>
      <Tabs active={tab} onChange={setTab} tabs={[
        ['growth', L(ctx, 'Growth', 'বৃদ্ধি')],
        ['feedback', L(ctx, 'Feedback & Doubts', 'মতামত ও সন্দেহ')],
        ['risk', L(ctx, 'Early Warning', 'আগাম সতর্কতা')],
        ['routine', L(ctx, 'Routine Generator', 'রুটিন জেনারেটর')],
        ['transfers', L(ctx, 'Transfers & Recheck', 'বদলি ও পুনঃনিরীক্ষা')],
        ['money', L(ctx, 'Money Controls', 'অর্থ নিয়ন্ত্রণ')],
        ['people', L(ctx, 'People Ops', 'জনবল পরিচালনা')],
        ['whatsapp', L(ctx, 'WhatsApp Links', 'হোয়াটসঅ্যাপ লিংক')],
      ]} />
      {tab === 'growth' && <GrowthTab />}
      {tab === 'feedback' && <FeedbackTab />}
      {tab === 'risk' && <RiskTab />}
      {tab === 'routine' && <RoutineGenTab />}
      {tab === 'transfers' && <TransfersTab />}
      {tab === 'money' && <MoneyTab />}
      {tab === 'people' && <PeopleTab />}
      {tab === 'whatsapp' && <WhatsAppTab />}
    </div>
  );
}
