import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck, Save, Timer, Wallet, CalendarRange, BarChart3, Printer,
  Download, Play, Send, AlertTriangle, Plus, Search, X, FileText,
} from 'lucide-react';
import { call, callAny, downloadText, listEntity, rowLabel, toCsv, type Row } from '../api';
import { useLang, todayISO, toPaisa, parseNumInput, bnDigits } from '../i18n';
import { PAYMENT_METHODS } from '../../shared/entities';
import { Empty, ErrorBox, RefPicker, Spinner, fetchRefs, useApp, useRefLabels } from '../components/ui';
import { badgeTone } from '../components/CrudPage';
import { DefaulterBoard } from './GapPages';
import './pages.css';

async function batchStudents(batchId: any): Promise<Row[]> {
  if (!batchId) return (await listEntity('students', { page: 1, pageSize: 500, filters: { status: 'Active' }, status: 'Active' })).rows;
  const enr = (await listEntity('enrollments', { page: 1, pageSize: 500, filters: { batch_id: batchId }, batch_id: batchId })).rows
    .filter(e => String(e.batch_id) === String(batchId));
  if (!enr.length) return [];
  const students = await fetchRefs('students');
  const byId = new Map(students.map(s => [String(s.id), s]));
  const seen = new Set<string>();
  return enr.filter(e => {
    const k = String(e.student_id);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).map(e => ({ ...(byId.get(String(e.student_id)) ?? { id: e.student_id, name: `#${e.student_id}` }), roll: e.roll ?? byId.get(String(e.student_id))?.roll, enrollment_id: e.id }));
}
const parseIds = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  try { const p = JSON.parse(v ?? '[]'); return Array.isArray(p) ? p : []; } catch {
    return String(v ?? '').split(/[,\s]+/).filter(Boolean);
  }
};

// ---------------- Attendance grid (bulk) ----------------
export function AttendanceGrid() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [batchId, setBatchId] = useState<any>('');
  const [date, setDate] = useState(todayISO());
  const [students, setStudents] = useState<Row[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const STATUSES = ['Present', 'Absent', 'Late', 'Leave', 'Excused'];

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [studs, att] = await Promise.all([
        batchStudents(batchId),
        listEntity('attendance', { page: 1, pageSize: 1000, filters: { date, ...(batchId ? { batch_id: batchId } : {}) }, date }).then(r => r.rows).catch(() => [] as Row[]),
      ]);
      const mine = att.filter(a => String(a.date).slice(0, 10) === date && (!batchId || String(a.batch_id ?? batchId) === String(batchId)));
      const ex: Record<string, Row> = {}; const mk: Record<string, string> = {};
      for (const a of mine) { ex[String(a.person_id)] = a; mk[String(a.person_id)] = a.status ?? 'Present'; }
      setStudents(studs); setExisting(ex); setMarks(mk);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, [batchId, date]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of students) { const m = marks[String(s.id)]; if (m) c[m] = (c[m] ?? 0) + 1; }
    return c;
  }, [students, marks]);

  const save = async () => {
    if (!date) { app.toast(`${t('date')}: ${t('required')}`, 'err'); return; }
    const records = students.filter(s => marks[String(s.id)]).map(s => ({
      person_type: 'Student', person_id: String(s.id), personId: String(s.id),
      batch_id: batchId || null, date, status: marks[String(s.id)],
    }));
    if (!records.length) { app.toast(t('markSomeone'), 'err'); return; }
    setSaving(true);
    try {
      await callAny(['academic.bulkAttendance', 'attendance.bulk'],
        { date, batchId: batchId || null, batch_id: batchId || null,
          personType: 'Student', entries: records, records });
    } catch (e: any) {
      if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) {
        app.toast(e.message, 'err'); setSaving(false); return;
      }
      try {
        for (const r of records) {
          const ex = existing[r.person_id];
          if (ex) await call('attendance.update', { id: ex.id, ...r });
          else await call('attendance.create', r);
        }
      } catch (e2: any) { app.toast(e2.message || t('error'), 'err'); setSaving(false); return; }
    }
    app.toast(t('saved')); setSaving(false); load();
  };

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('attendanceGrid')}</h2>
        <p className="muted">{STATUSES.map(s => `${ctx.opt(s)} ${ctx.n(counts[s] ?? 0)}`).join(' · ')}</p></div>
        <div className="head-actions">
          <button className="btn ghost" disabled={app.readOnly}
            onClick={() => setMarks(Object.fromEntries(students.map(s => [String(s.id), 'Present'])))}>
            {t('markAll')}: {t('present')}</button>
          <button className="btn primary" disabled={saving || app.readOnly} onClick={save}>
            <Save size={15} />{saving ? t('loading') : t('saveAttendance')}</button>
        </div>
      </div>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('batch')}</span>
          <RefPicker entity="batches" value={batchId} onChange={setBatchId} placeholder={t('all')} /></label>
        <label className="filter-item"><span>{t('date')}</span>
          <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} /></label>
      </div>
      <div className="card table-card">
        {loading ? <Spinner /> : error ? <ErrorBox msg={error} onRetry={load} />
          : students.length === 0 ? <Empty /> : (
            <div className="table-scroll"><table className="table">
              <thead><tr><th>{t('students')}</th><th>{t('status')}</th></tr></thead>
              <tbody>
                {students.map(s => (
                  <tr key={s.id}>
                    <td className="strong">{s.name}{s.roll ? <small className="muted"> · {s.roll}</small> : null}
                      {s.phone ? <small className="muted block">{s.phone}</small> : null}</td>
                    <td><div className="segmented" role="radiogroup" aria-label={s.name}>
                      {STATUSES.map(st => (
                        <button key={st} disabled={app.readOnly}
                          className={`seg ${st.toLowerCase()} ${marks[String(s.id)] === st ? 'sel' : ''}`}
                          onClick={() => setMarks({ ...marks, [String(s.id)]: st })}>{ctx.opt(st)}</button>
                      ))}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
      </div>
    </div>
  );
}

// ---------------- Marks entry ----------------
export function MarksEntry() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [examId, setExamId] = useState<any>('');
  const [exam, setExam] = useState<Row | null>(null);
  const [students, setStudents] = useState<Row[]>([]);
  const [entries, setEntries] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const PARTS = ['written', 'mcq', 'practical', 'viva', 'grace'] as const;

  const load = useCallback(async () => {
    if (!examId) { setStudents([]); setExam(null); return; }
    setLoading(true); setError('');
    try {
      const exams = await fetchRefs('exams');
      const ex = exams.find(e => String(e.id) === String(examId)) ?? null;
      setExam(ex);
      const [studs, mk] = await Promise.all([
        batchStudents(ex?.batch_id),
        listEntity('marks', { page: 1, pageSize: 1000, filters: { exam_id: examId }, exam_id: examId }).then(r => r.rows).catch(() => [] as Row[]),
      ]);
      const ent: Record<string, Row> = {};
      for (const m of mk.filter(m => String(m.exam_id) === String(examId))) ent[String(m.student_id)] = { ...m };
      setStudents(studs); setEntries(ent);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, [examId]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const totalOf = (e: Row) => PARTS.reduce((s, p) => s + (parseNumInput(e?.[p] ?? 0) || 0), 0);
  const ranked = useMemo(() => [...students]
    .map(s => {
      const e = entries[String(s.id)] ?? {};
      return { s, total: e.absent ? 0 : totalOf(e) };
    })
    .sort((a, b) => b.total - a.total), [students, entries]); // eslint-disable-line
  const meritOf = (id: any) => ranked.findIndex(r => String(r.s.id) === String(id)) + 1;

  const setPart = (sid: any, key: string, v: any) =>
    setEntries(prev => ({ ...prev, [String(sid)]: { ...(prev[String(sid)] ?? {}), [key]: v } }));

  const save = async () => {
    for (const stu of students) {
      const e = entries[String(stu.id)];
      if (!e || e.absent) continue;
      for (const part of PARTS) {
        const v = e[part];
        if (v === '' || v == null) continue;
        const n = parseNumInput(v);
        if (!Number.isFinite(n)) { app.toast(`${stu.name}: ${t(part)}`, 'err'); return; }
        if (n < 0) { app.toast(`${stu.name}: ${t('negativeValue')}`, 'err'); return; }
      }
      const full = Number(exam?.full_marks ?? 0);
      if (full > 0 && totalOf(e) > full) {
        app.toast(`${stu.name}: ${t('exceedFullMarks')}`, 'err'); return;
      }
    }
    const records = students
      .filter(s => entries[String(s.id)] && (PARTS.some(p => entries[String(s.id)][p] !== '' && entries[String(s.id)][p] != null) || entries[String(s.id)].absent))
      .map(s => {
        const e = entries[String(s.id)];
        return {
          id: e.id, exam_id: examId, student_id: s.id, studentId: s.id,
          written: parseNumInput(e.written ?? 0) || 0, mcq: parseNumInput(e.mcq ?? 0) || 0,
          practical: parseNumInput(e.practical ?? 0) || 0, viva: parseNumInput(e.viva ?? 0) || 0,
          grace: parseNumInput(e.grace ?? 0) || 0,
          correct: e.correct != null && e.correct !== '' ? parseNumInput(e.correct) : null,
          wrong: e.wrong != null && e.wrong !== '' ? parseNumInput(e.wrong) : null,
          absent: e.absent ? 1 : 0, approved: e.approved ? 1 : 0,
        };
      });
    if (!records.length) { app.toast(t('noData'), 'err'); return; }
    setSaving(true);
    try {
      await callAny(['academic.recordMarks', 'marks.bulk'],
        { examId, exam_id: examId, entries: records, records });
    } catch (e: any) {
      if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) {
        app.toast(e.message, 'err'); setSaving(false); return;
      }
      try {
        for (const r of records) {
          if (r.id) await call('marks.update', r);
          else { const { id, ...rest } = r; await call('marks.create', rest); }
        }
      } catch (e2: any) { app.toast(e2.message || t('error'), 'err'); setSaving(false); return; }
    }
    app.toast(t('saved')); setSaving(false); load();
  };

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('marksEntry')}</h2>
        <p className="muted">{exam ? `${exam.name} · ${ctx.date(exam.date)} · ${t('obtained')} / ${ctx.n(exam.full_marks ?? 0)}` : t('selectExam')}</p></div>
        <div className="head-actions">
          <button className="btn primary" disabled={saving || !examId || app.readOnly} onClick={save}>
            <Save size={15} />{saving ? t('loading') : t('saveMarks')}</button>
        </div>
      </div>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('exam')}</span>
          <RefPicker entity="exams" value={examId} onChange={setExamId} placeholder={t('selectExam')} allowEmpty={false} /></label>
      </div>
      <div className="card table-card">
        {!examId ? <Empty msg={t('selectExam')} /> : loading ? <Spinner />
          : error ? <ErrorBox msg={error} onRetry={load} /> : students.length === 0 ? <Empty /> : (
            <div className="table-scroll"><table className="table marks-table">
              <thead><tr>
                <th>{t('merit')}</th><th>{t('students')}</th>
                {PARTS.map(p => <th key={p}>{t(p)}</th>)}
                <th>{t('obtained')}</th><th>%</th><th>{t('absent')}</th><th>{t('approved')}</th>
              </tr></thead>
              <tbody>
                {students.map(s => {
                  const e = entries[String(s.id)] ?? {};
                  const total = totalOf(e);
                  const pct = exam?.full_marks ? Math.round((total / Number(exam.full_marks)) * 100) : null;
                  return (
                    <tr key={s.id} className={e.absent ? 'row-muted' : ''}>
                      <td>{e.absent ? '—' : ctx.n(meritOf(s.id))}</td>
                      <td className="strong">{s.name}{s.roll ? <small className="muted"> · {s.roll}</small> : null}</td>
                      {PARTS.map(p => (
                        <td key={p}><input type="text" inputMode="decimal" className="input small num" disabled={app.readOnly || !!e.absent}
                          value={e[p] ?? ''} onChange={ev => setPart(s.id, p, ev.target.value)} /></td>
                      ))}
                      <td className="strong">{ctx.n(total, Number.isInteger(total) ? 0 : 2)}</td>
                      <td>{pct !== null ? `${ctx.n(pct)}%` : '—'}</td>
                      <td><input type="checkbox" disabled={app.readOnly} checked={!!e.absent}
                        onChange={ev => setPart(s.id, 'absent', ev.target.checked ? 1 : 0)} /></td>
                      <td><input type="checkbox" disabled={app.readOnly} checked={!!e.approved}
                        onChange={ev => setPart(s.id, 'approved', ev.target.checked ? 1 : 0)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
      </div>
    </div>
  );
}

// ---------------- MCQ runner ----------------
export function McqRunner() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [testId, setTestId] = useState<any>('');
  const [studentId, setStudentId] = useState<any>('');
  const [test, setTest] = useState<Row | null>(null);
  const [questions, setQuestions] = useState<Row[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState(0);
  const [attemptId, setAttemptId] = useState<any>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const submittedRef = useRef(false);

  const submit = useCallback(async (auto = false) => {
    if (submittedRef.current) return;
    if (!auto && !window.confirm(t('confirmSubmit'))) return;
    submittedRef.current = true;
    setBusy(true);
    try {
      const payload = {
        attemptId, attempt_id: attemptId, testId, test_id: testId,
        studentId, student_id: studentId,
        answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, Number(v)])),
      };
      let res: Row;
      try {
        res = await callAny(['academic.submitMcqAttempt', 'mcq.submit'], payload);
      } catch (e: any) {
        if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) throw e;
        // Fallback scoring through CRUD attempt record (server remains source of truth when available).
        let correct = 0, wrong = 0;
        for (const q of questions) {
          const a = answers[String(q.id)];
          if (a === undefined || a === '') continue;
          const opts = Array.isArray(q.options) ? q.options : String(q.options ?? '').split('\n');
          if (String(opts[Number(a)] ?? a).trim().toLowerCase() === String(q.answer ?? '').trim().toLowerCase()) correct++;
          else wrong++;
        }
        const neg = Number(test?.negative_mark ?? 0);
        const score = correct - wrong * neg;
        res = { correct, wrong, unanswered: questions.length - correct - wrong, score };
        await call('mcqAttempts.create', {
          test_id: testId, student_id: studentId,
          answers: JSON.stringify(answers), score, correct, wrong, status: 'Submitted',
        }).catch(() => { /* result still shown */ });
      }
      setResult(res); setRunning(false);
    } catch (e: any) {
      submittedRef.current = false;
      app.toast(e.message || t('error'), 'err');
    }
    setBusy(false);
  }, [attemptId, testId, studentId, answers, questions, test]); // eslint-disable-line

  const deadlineRef = useRef<number | null>(null);
  useEffect(() => {
    if (!running) { deadlineRef.current = null; return; }
    if (deadlineRef.current === null && secondsLeft !== null)
      deadlineRef.current = Date.now() + secondsLeft * 1000;
    const id = setInterval(() => {
      if (deadlineRef.current === null) return;
      const left = Math.max(0, Math.round((deadlineRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) submit(true);
    }, 500);
    return () => clearInterval(id);
  }, [running]); // eslint-disable-line

  const start = async () => {
    if (!testId || !studentId) { app.toast(`${t('selectTest')} · ${t('selectStudent')}`, 'err'); return; }
    setBusy(true); setResult(null); submittedRef.current = false;
    try {
      let started: Row | null = null;
      try {
        started = await callAny(['academic.startMcqAttempt', 'mcq.start'],
          { testId, test_id: testId, studentId, student_id: studentId });
      } catch (e: any) {
        if (/not live|TEST_NOT_LIVE/i.test(e.message ?? '')) {
          // Staff-run test on the institute PC: allow starting a Draft test.
          started = await call('academic.startMcqAttempt',
            { testId, studentId, allowDraft: true });
        } else if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) throw e;
      }
      const tests = await fetchRefs('mcqTests');
      const tst = started?.test ?? tests.find(x => String(x.id) === String(testId)) ?? null;
      setTest(tst);
      setAttemptId(started?.attempt_id ?? started?.attempt?.id ?? started?.id ?? null);
      let qs: Row[] = started?.questions ?? [];
      if (!qs.length) {
        const ids = parseIds(tst?.question_ids);
        const all = await fetchRefs('questions', true);
        const byId = new Map(all.map(q => [String(q.id), q]));
        qs = ids.map(id => byId.get(String(id))).filter(Boolean) as Row[];
        if (!qs.length && tst?.subject_id)
          qs = all.filter(q => String(q.subject_id) === String(tst.subject_id));
        if (tst?.randomize) qs = [...qs].sort(() => Math.random() - 0.5);
      }
      if (!qs.length) { app.toast(t('noData'), 'err'); setBusy(false); return; }
      setQuestions(qs); setAnswers({}); setCurrent(0);
      setSecondsLeft(Math.max(60, Number(started?.durationMin ?? tst?.duration_min ?? 30) * 60));
      setRunning(true);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };

  const q = questions[current];
  const options = q ? (Array.isArray(q.options) ? q.options.map(String) : String(q.options ?? '').split('\n').map(s => s.trim()).filter(Boolean)) : [];
  const answeredCount = Object.keys(answers).filter(k => answers[k] !== undefined && answers[k] !== '').length;
  const mmss = secondsLeft === null ? '' :
    `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('mcqRunner')}</h2>
        <p className="muted">{test?.negative_mark ? `${t('negativeMarking')}: ${ctx.n(test.negative_mark, 2)}` : t('tagline')}</p></div>
        {running && <div className={`timer ${secondsLeft !== null && secondsLeft < 120 ? 'danger' : ''}`}>
          <Timer size={18} />{t('timeLeft')}: <strong>{ctx.lang === 'bn' ? mmss.replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[Number(d)]) : mmss}</strong></div>}
      </div>

      {!running && !result && (
        <div className="card pad">
          <div className="form-grid">
            <label className="form-field"><span>{t('mcqRunner')}</span>
              <RefPicker entity="mcqTests" value={testId} onChange={setTestId} placeholder={t('selectTest')} allowEmpty={false} /></label>
            <label className="form-field"><span>{t('students')}</span>
              <RefPicker entity="students" value={studentId} onChange={setStudentId} placeholder={t('selectStudent')} allowEmpty={false} /></label>
          </div>
          <div className="modal-actions">
            <button className="btn primary" disabled={busy || app.readOnly} onClick={start}><Play size={15} />{t('startTest')}</button>
          </div>
        </div>
      )}

      {running && q && (
        <div className="mcq-layout">
          <section className="card pad mcq-main">
            <p className="muted">{t('question')} {ctx.n(current + 1)} / {ctx.n(questions.length)}
              {q.marks ? ` · ${ctx.n(q.marks)}` : ''}</p>
            <h3 className="mcq-question">{q.question}</h3>
            <div className="mcq-options">
              {(options.length ? options : [ctx.opt('True'), ctx.opt('False')]).map((o, i) => (
                <label key={i} className={`mcq-option ${answers[String(q.id)] === String(i) ? 'sel' : ''}`}>
                  <input type="radio" name={`q-${q.id}`} checked={answers[String(q.id)] === String(i)}
                    onChange={() => setAnswers({ ...answers, [String(q.id)]: String(i) })} />
                  <span className="opt-letter">{'ABCD'[i] ?? ctx.n(i + 1)}</span>{o}
                </label>
              ))}
            </div>
            <div className="modal-actions spread">
              <button className="btn ghost" disabled={current === 0} onClick={() => setCurrent(current - 1)}>←</button>
              {current < questions.length - 1
                ? <button className="btn primary" onClick={() => setCurrent(current + 1)}>{t('question')} {ctx.n(current + 2)} →</button>
                : <button className="btn primary" disabled={busy} onClick={() => submit()}><Send size={15} />{t('submitTest')}</button>}
            </div>
          </section>
          <aside className="card pad mcq-side">
            <p className="muted">{t('answered')}: {ctx.n(answeredCount)} / {ctx.n(questions.length)}</p>
            <div className="q-palette">
              {questions.map((qq, i) => (
                <button key={qq.id} className={`q-dot ${i === current ? 'cur' : ''} ${answers[String(qq.id)] !== undefined ? 'done' : ''}`}
                  onClick={() => setCurrent(i)}>{ctx.n(i + 1)}</button>
              ))}
            </div>
            <button className="btn danger block" disabled={busy} onClick={() => submit()}>
              <Send size={15} />{t('submitTest')}</button>
          </aside>
        </div>
      )}

      {result && (
        <div className="card pad result-card">
          <h3>{t('result')}</h3>
          <div className="finance-mini">
            <div><small>{t('score')}</small><strong>{ctx.n(result.score ?? 0, 2)}</strong></div>
            <div><small>{t('correct')}</small><strong className="teal">{ctx.n(result.correct ?? 0)}</strong></div>
            <div><small>{t('wrong')}</small><strong className="rose">{ctx.n(result.wrong ?? 0)}</strong></div>
            <div><small>{t('unanswered')}</small><strong>{ctx.n(result.unanswered ?? Math.max(0, questions.length - (result.correct ?? 0) - (result.wrong ?? 0)))}</strong></div>
            {result.rank !== undefined && <div><small>{t('rank')}</small><strong>{ctx.n(result.rank)}</strong></div>}
          </div>
          <div className="modal-actions">
            <button className="btn primary" onClick={() => { setResult(null); setQuestions([]); }}>{t('startTest')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Fee collection & dues ----------------
export function FeeCollection() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [studentId, setStudentId] = useState<any>('');
  const [invoices, setInvoices] = useState<Row[]>([]);
  const [dueRows, setDueRows] = useState<Row[]>([]);
  const [tab, setTab] = useState<'collect' | 'dues' | 'defaulter'>('collect');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [accountId, setAccountId] = useState<any>('');
  const [date, setDate] = useState(todayISO());
  const [reference, setReference] = useState('');
  const [period, setPeriod] = useState(todayISO().slice(0, 7));
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const studentLabels = useRefLabels(['students']);

  const dueOf = (inv: Row) =>
    Math.max(0, Number(inv.amount ?? 0) + Number(inv.fine ?? 0) - Number(inv.discount ?? 0) - Number(inv.paid ?? 0));

  const loadStudent = useCallback(async () => {
    if (!studentId) { setInvoices([]); return; }
    setLoading(true);
    try {
      const { rows } = await listEntity('invoices', {
        page: 1, pageSize: 200, filters: { student_id: studentId }, student_id: studentId,
        sortBy: 'due_date', sortDir: 'asc',
      });
      setInvoices(rows.filter(r => String(r.student_id) === String(studentId)));
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setLoading(false);
  }, [studentId]); // eslint-disable-line
  useEffect(() => { loadStudent(); }, [loadStudent]);

  const loadDues = useCallback(async () => {
    setLoading(true);
    try {
      let rows: Row[] = [];
      try {
        const res: any = await callAny(['finance.dueList', 'finance.dues'], {});
        rows = Array.isArray(res) ? res : res?.items ?? res?.rows ?? res?.dues ?? [];
      } catch { /* fall through */ }
      if (!rows.length) {
        const { rows: inv } = await listEntity('invoices', { page: 1, pageSize: 1000, sortBy: 'due_date', sortDir: 'asc' });
        rows = inv.filter(i => dueOf(i) > 0 && !/paid|waived|cancelled/i.test(String(i.status ?? '')));
      }
      setDueRows(rows);
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setLoading(false);
  }, []); // eslint-disable-line
  useEffect(() => { if (tab === 'dues') loadDues(); }, [tab, loadDues]);

  const totalDue = invoices.reduce((s, i) => s + dueOf(i), 0);

  const collect = async () => {
    const paisa = toPaisa(amount);
    if (!studentId || paisa <= 0) { app.toast(`${t('selectStudent')} · ${t('amount')}`, 'err'); return; }
    if (!date) { app.toast(`${t('date')}: ${t('required')}`, 'err'); return; }
    setBusy(true);
    const payload = {
      student_id: studentId, studentId, amount: paisa, method,
      account_id: accountId || null, accountId: accountId || null,
      date, reference: reference || null,
    };
    try {
      await callAny(['finance.collectPayment', 'finance.collect'], payload);
    } catch (e: any) {
      if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) {
        app.toast(e.message, 'err'); setBusy(false); return;
      }
      try {
        // Allocate oldest-due first through plain CRUD.
        let remaining = paisa;
        for (const inv of invoices.filter(i => dueOf(i) > 0)) {
          if (remaining <= 0) break;
          const alloc = Math.min(remaining, dueOf(inv));
          await call('payments.create', { ...payload, invoice_id: inv.id, amount: alloc, status: 'Completed' });
          const newPaid = Number(inv.paid ?? 0) + alloc;
          const settled = dueOf(inv) - alloc <= 0;
          await call('invoices.update', { id: inv.id, paid: newPaid, status: settled ? 'Paid' : 'Partial' });
          remaining -= alloc;
        }
        if (remaining > 0) // advance payment, not tied to an invoice
          await call('payments.create', { ...payload, amount: remaining, status: 'Completed', notes: 'Advance' });
      } catch (e2: any) { app.toast(e2.message || t('error'), 'err'); setBusy(false); return; }
    }
    app.toast(t('saved')); setAmount(''); setReference(''); setBusy(false); loadStudent();
  };

  const generate = async () => {
    if (!/^\d{4}-\d{2}$/.test(period)) { app.toast(`${t('period')}: ${t('required')}`, 'err'); return; }
    if (!window.confirm(t('confirmGenerate'))) return;
    setBusy(true);
    try {
      const res: any = await callAny(['finance.generateMonthlyInvoices', 'finance.generateInvoices'], { period });
      app.toast(`${t('saved')}${(res?.created ?? res?.generated ?? res?.count) !== undefined ? `: ${ctx.n(res.created ?? res.generated ?? res.count)}` : ''}`);
      loadStudent(); if (tab === 'dues') loadDues();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };

  const invoiceTable = (rows: Row[], showStudent: boolean) => (
    <div className="table-scroll"><table className="table">
      <thead><tr>
        <th>{t('invoice')}</th>{showStudent && <th>{t('students')}</th>}
        <th>{ctx.lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</th><th>{t('period')}</th>
        <th>{t('amount')}</th><th>{t('paid')}</th><th>{t('due')}</th><th>{t('dueDate')}</th><th>{t('status')}</th>
      </tr></thead>
      <tbody>
        {rows.map(inv => (
          <tr key={inv.id} className={inv.due_date && inv.due_date < todayISO() && dueOf(inv) > 0 ? 'row-overdue' : ''}>
            <td className="strong">{inv.invoice_no ?? `#${inv.id}`}</td>
            {showStudent && <td>{inv.student_name ?? studentLabels.students?.[String(inv.student_id)] ?? `#${inv.student_id}`}</td>}
            <td>{ctx.opt(inv.category)}</td><td>{inv.period ? (ctx.lang === 'bn' ? bnDigits(String(inv.period)) : inv.period) : '—'}</td>
            <td>{ctx.money(inv.amount)}</td><td>{ctx.money(inv.paid)}</td>
            <td className="strong">{ctx.money(inv.due !== undefined ? inv.due : dueOf(inv))}</td>
            <td>{ctx.date(inv.due_date)}</td>
            <td>{inv.status ? <span className={`badge ${badgeTone(String(inv.status))}`}>{ctx.opt(inv.status)}</span> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('feeCollection')}</h2>
        <p className="muted">{t('due')}: {ctx.money(tab === 'dues'
          ? dueRows.reduce((s, i) => s + (i.due !== undefined ? Number(i.due) : dueOf(i)), 0) : totalDue)}</p></div>
        <div className="head-actions">
          <input type="month" className="input small" value={period} onChange={e => setPeriod(e.target.value)} aria-label={t('period')} />
          <button className="btn ghost" disabled={busy || app.readOnly} onClick={generate}>
            <Plus size={15} />{t('generateInvoices')}</button>
        </div>
      </div>
      <div className="range-bar">
        <button className={`chip ${tab === 'collect' ? 'sel' : ''}`} onClick={() => setTab('collect')}>{t('collectFee')}</button>
        <button className={`chip ${tab === 'dues' ? 'sel' : ''}`} onClick={() => setTab('dues')}>{t('dueList')}</button>
        <button className={`chip ${tab === 'defaulter' ? 'sel' : ''}`} onClick={() => setTab('defaulter')}>{t('defaulterBoard')}</button>
      </div>

      {tab === 'defaulter' ? <DefaulterBoard /> : tab === 'collect' ? (
        <>
          <div className="card pad">
            <div className="form-grid">
              <label className="form-field span2"><span>{t('students')}</span>
                <RefPicker entity="students" value={studentId} onChange={setStudentId} placeholder={t('selectStudent')} allowEmpty={false} /></label>
              <label className="form-field"><span>{t('amount')} (৳)</span>
                <input type="text" inputMode="decimal" className="input" value={amount}
                  onChange={e => setAmount(e.target.value)} placeholder={totalDue ? String(totalDue / 100) : ''} /></label>
              <label className="form-field"><span>{t('method')}</span>
                <select className="input" value={method} onChange={e => setMethod(e.target.value)}>
                  {PAYMENT_METHODS.map(m => <option key={m} value={m}>{ctx.opt(m)}</option>)}
                </select></label>
              <label className="form-field"><span>{t('account')}</span>
                <RefPicker entity="accounts" value={accountId} onChange={setAccountId} /></label>
              <label className="form-field"><span>{t('date')}</span>
                <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} /></label>
              <label className="form-field"><span>{t('reference')}</span>
                <input className="input" value={reference} onChange={e => setReference(e.target.value)} /></label>
            </div>
            <div className="modal-actions">
              {totalDue > 0 && <button className="btn ghost" onClick={() => setAmount(String(totalDue / 100))}>
                {t('due')}: {ctx.money(totalDue)}</button>}
              <button className="btn primary" disabled={busy || app.readOnly} onClick={collect}>
                <Wallet size={15} />{busy ? t('loading') : t('collect')}</button>
            </div>
          </div>
          <div className="card table-card">
            <div className="card-title">{t('outstanding')}</div>
            {loading ? <Spinner /> : !studentId ? <Empty msg={t('selectStudent')} />
              : invoices.length === 0 ? <Empty /> : invoiceTable(invoices, false)}
          </div>
        </>
      ) : (
        <div className="card table-card">
          <div className="card-title">{t('dueList')}
            <button className="btn ghost small" onClick={() =>
              downloadText('dues.csv', toCsv(dueRows.map(r => ({ ...r, due: r.due ?? dueOf(r) })),
                ['invoice_no', 'student_id', 'category', 'period', 'amount', 'paid', 'due', 'due_date', 'status']))}>
              <Download size={14} />CSV</button>
          </div>
          {loading ? <Spinner /> : dueRows.length === 0 ? <Empty /> : invoiceTable(dueRows, true)}
        </div>
      )}
    </div>
  );
}

// ---------------- Weekly routine grid ----------------
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export function RoutineGrid() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [batchId, setBatchId] = useState<any>('');
  const [teacherId, setTeacherId] = useState<any>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const labels = useRefLabels(['batches', 'subjects', 'teachers', 'classrooms']);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { rows: r } = await listEntity('routines', { page: 1, pageSize: 1000, sortBy: 'start_time', sortDir: 'asc' });
      setRows(r);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const filtered = rows.filter(r =>
    (!batchId || String(r.batch_id) === String(batchId)) &&
    (!teacherId || String(r.teacher_id) === String(teacherId)) &&
    !/cancelled/i.test(String(r.status ?? '')));

  const conflicts = useMemo(() => {
    const bad = new Set<any>();
    for (let i = 0; i < filtered.length; i++) for (let j = i + 1; j < filtered.length; j++) {
      const a = filtered[i], b = filtered[j];
      if (a.day !== b.day) continue;
      const overlap = String(a.start_time) < String(b.end_time) && String(b.start_time) < String(a.end_time);
      if (overlap && ((a.teacher_id && String(a.teacher_id) === String(b.teacher_id))
        || (a.room_id && String(a.room_id) === String(b.room_id))
        || String(a.batch_id) === String(b.batch_id))) { bad.add(a.id); bad.add(b.id); }
    }
    return bad;
  }, [filtered]);

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('routineGrid')}</h2>
        <p className="muted">{conflicts.size > 0
          ? `${t('routineConflict')}: ${ctx.n(conflicts.size)}` : `${t('total')}: ${ctx.n(filtered.length)}`}</p></div>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => {
            try { sessionStorage.setItem('merqo-cm.printDoc', 'class-routine'); } catch { /* ignore */ }
            app.nav('printStudio');
          }}><Printer size={15} />{t('print')}</button>
          {!app.readOnly && <button className="btn primary" onClick={() => app.nav('routines')}><Plus size={15} />{t('add')}</button>}
        </div>
      </div>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('batch')}</span>
          <RefPicker entity="batches" value={batchId} onChange={setBatchId} placeholder={t('all')} /></label>
        <label className="filter-item grow"><span>{t('teacher')}</span>
          <RefPicker entity="teachers" value={teacherId} onChange={setTeacherId} placeholder={t('all')} /></label>
      </div>
      {loading ? <Spinner /> : error ? <ErrorBox msg={error} onRetry={load} /> : (
        <div className="routine-grid">
          {DAYS.map(day => {
            const dayRows = filtered.filter(r => r.day === day)
              .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
            const isToday = day === ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
            return (
              <section key={day} className={`card routine-day ${isToday ? 'today' : ''}`}>
                <header>{ctx.opt(day)}{isToday && <span className="badge ok">{t('today')}</span>}</header>
                <div className="routine-cells">
                  {dayRows.length === 0 ? <p className="muted small">{t('noClasses')}</p>
                    : dayRows.map(r => (
                      <article key={r.id} className={`routine-cell ${conflicts.has(r.id) ? 'conflict' : ''}`}>
                        <strong>{ctx.time(r.start_time)}–{ctx.time(r.end_time)}</strong>
                        <span>{labels.subjects?.[String(r.subject_id)] ?? labels.batches?.[String(r.batch_id)] ?? `#${r.batch_id}`}</span>
                        <small>{[labels.batches?.[String(r.batch_id)], labels.teachers?.[String(r.teacher_id)],
                          labels.classrooms?.[String(r.room_id)]].filter(Boolean).join(' · ')}</small>
                        {conflicts.has(r.id) && <small className="conflict-note"><AlertTriangle size={12} />{t('routineConflict')}</small>}
                      </article>
                    ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- Reports & analytics ----------------
const REPORT_TYPES: [string, string][] = [
  ['due-list', 'duesReport'], ['collection', 'collected'], ['attendance-summary', 'attendanceReport'],
  ['students', 'students'], ['expenses', 'expenses'],
  ['profitAndLoss', 'profitLoss'], ['balanceSheet', 'balanceSheet'],
  ['trialBalance', 'trialBalance'], ['cashflow', 'cashFlow'],
  ['financeSummary', 'financeSummary'], ['payrollList', 'payrollReport'],
  ['collectionEfficiency', 'performance'], ['courseProfitability', 'courses'],
  ['enquiry-funnel', 'enquiryFunnel'], ['defaulter-ageing', 'defaulterBoard'],
  ['absence-streaks', 'atRisk'], ['syllabus-coverage', 'syllabusCoverage'],
];
export function Reports() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [type, setType] = useState('due-list');
  const [from, setFrom] = useState(todayISO().slice(0, 8) + '01');
  const [to, setTo] = useState(todayISO());
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const run = useCallback(async () => {
    if (from && to && from > to) { setError(t('invalidRange')); return; }
    setLoading(true); setError('');
    try {
      const res = await callAny(['reports.run'], { name: type, report: type, type, from, to })
        .catch(async (e: any) => {
          if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) throw e;
          return call('dashboard.summary', { from, to });
        });
      setResult(res);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, [type, from, to]); // eslint-disable-line
  useEffect(() => { run(); }, []); // eslint-disable-line

  const tables: { title: string; rows: Row[] }[] = [];
  const scalars: [string, any][] = [];
  const walk = (obj: any, title: string, depth: number) => {
    if (!obj || typeof obj !== 'object' || depth > 2) return;
    if (Array.isArray(obj)) {
      if (obj.length && typeof obj[0] === 'object') tables.push({ title, rows: obj });
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined) continue;
      if (Array.isArray(v)) { if (v.length && typeof v[0] === 'object') tables.push({ title: k, rows: v }); }
      else if (typeof v === 'object') walk(v, k, depth + 1);
      else scalars.push([k, v]);
    }
  };
  if (result) walk(result, type, 0);

  const LABEL_KEYS: Record<string, string> = {
    collected: 'collected', billed: 'billed', due: 'due', expenses: 'expenses',
    income: 'income', net: 'net', total: 'total', students: 'students',
    teachers: 'teachers', batches: 'batches', courses: 'courses', amount: 'amount',
    paid: 'paid', balance: 'balance', status: 'status', date: 'date', name: 'students',
    category: 'category', period: 'period',
    present: 'present', absent: 'absent', late: 'late', attendance: 'attendanceReport',
    payroll: 'payrollReport', profit: 'profitLoss', loss: 'profitLoss',
    advance: 'advance', discount: 'discount', fine: 'fine', salary: 'payrollReport',
  };
  const labelOf = (k: string) => {
    const key = k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    const last = key.split('_').pop() ?? key;
    const tk = LABEL_KEYS[key] ?? LABEL_KEYS[last];
    return tk ? t(tk as any) : k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ');
  };
  const fmtScalar = (k: string, v: any) =>
    /amount|collected|billed|due|expense|income|balance|paid|salary|revenue|profit|loss|cash|receivable|advance|total.*(taka|money)/i.test(k) && Number(v) >= 100
      ? ctx.money(v)
      : typeof v === 'number' ? ctx.n(v, Number.isInteger(v) ? 0 : 2) : String(v);

  const exportAll = async () => {
    try {
      const res: any = await callAny(['reports.exportCsv'], { name: type, report: type, type, from, to });
      const csv = typeof res === 'string' ? res : res?.csv;
      if (!csv) throw new Error('empty');
      downloadText(`report-${type}.csv`, csv);
    } catch {
      if (tables.length) {
        const first = tables[0];
        downloadText(`report-${type}.csv`, toCsv(first.rows, Object.keys(first.rows[0])));
      } else {
        downloadText(`report-${type}.csv`, toCsv(scalars.map(([k, v]) => ({ metric: k, value: v })), ['metric', 'value']));
      }
    }
    app.toast(t('exported'));
  };

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('reports')}</h2>
        <p className="muted">{ctx.date(from)} — {ctx.date(to)}</p></div>
        <div className="head-actions">
          <button className="btn ghost" disabled={!result} onClick={exportAll}><Download size={15} />{t('exportCsv')}</button>
          <button className="btn ghost" onClick={() => window.print()}><Printer size={15} />{t('print')}</button>
        </div>
      </div>
      <div className="toolbar card">
        <label className="filter-item grow"><span>{t('reportType')}</span>
          <select className="input" value={type} onChange={e => setType(e.target.value)}>
            {REPORT_TYPES.map(([v, k]) => <option key={v} value={v}>{t(k as any)}</option>)}
          </select></label>
        <label className="filter-item"><span>{t('from')}</span>
          <input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="filter-item"><span>{t('to')}</span>
          <input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn primary" disabled={loading} onClick={run}>
          <BarChart3 size={15} />{loading ? t('loading') : t('runReport')}</button>
      </div>

      {loading && !result ? <Spinner /> : error ? <ErrorBox msg={error} onRetry={run} /> : !result ? <Empty /> : (
        <>
          {scalars.length > 0 && (
            <div className="stat-grid small">
              {scalars.slice(0, 16).map(([k, v], i) => (
                <div key={i} className="kpi-card"><small>{labelOf(k)}</small>
                  <strong>{fmtScalar(k, v)}</strong></div>
              ))}
            </div>
          )}
          {tables.map((tb, ti) => {
            const keys = Object.keys(tb.rows[0]).filter(k => !/id$/.test(k) || k === 'id').slice(0, 9);
            return (
              <div key={ti} className="card table-card">
                <div className="card-title">{labelOf(tb.title)}
                  <span className="muted">{ctx.n(Math.min(tb.rows.length, 200))} / {ctx.n(tb.rows.length)}</span></div>
                <div className="table-scroll"><table className="table">
                  <thead><tr>{keys.map(k => <th key={k}>{labelOf(k)}</th>)}</tr></thead>
                  <tbody>
                    {tb.rows.slice(0, 200).map((r, i) => (
                      <tr key={i}>{keys.map(k => (
                        <td key={k}>{typeof r[k] === 'number' ? fmtScalar(k, r[k])
                          : /date/.test(k) ? ctx.date(r[k])
                          : /status|stage|category|method|kind|type/.test(k) ? ctx.opt(r[k])
                          : String(r[k] ?? '—')}</td>
                      ))}</tr>
                    ))}
                  </tbody>
                </table></div>
              </div>
            );
          })}
          {scalars.length === 0 && tables.length === 0 && <div className="card"><Empty /></div>}
        </>
      )}
    </div>
  );
}

// ---------------- Print studio (A4; NO ID cards) ----------------
// Print kinds are the service contract (print.render {kind, ...ids}); NO ID cards.
const PRINT_DOCS: { type: string; en: string; bn: string; entity?: string; second?: string }[] = [
  { type: 'admission-form', en: 'Admission Form', bn: 'ভর্তি ফরম', entity: 'students' },
  { type: 'admission-receipt', en: 'Admission Receipt', bn: 'ভর্তির রসিদ', entity: 'students', second: 'enrollments' },
  { type: 'payment-receipt', en: 'Payment Receipt', bn: 'পেমেন্ট রসিদ', entity: 'payments' },
  { type: 'fee-invoice', en: 'Fee Invoice', bn: 'ফি বিল', entity: 'invoices' },
  { type: 'due-statement', en: 'Due Statement', bn: 'বকেয়া বিবরণী', entity: 'students' },
  { type: 'attendance-sheet', en: 'Attendance Sheet', bn: 'উপস্থিতির শিট', entity: 'batches' },
  { type: 'class-routine', en: 'Class Routine', bn: 'ক্লাস রুটিন', entity: 'batches' },
  { type: 'exam-routine', en: 'Exam Routine', bn: 'পরীক্ষার রুটিন', entity: 'exams' },
  { type: 'question-paper', en: 'Question Paper', bn: 'প্রশ্নপত্র', entity: 'papers' },
  { type: 'answer-sheet', en: 'Answer Sheet', bn: 'উত্তরপত্র', entity: 'papers' },
  { type: 'answer-key', en: 'Answer Key', bn: 'উত্তরমালা', entity: 'papers' },
  { type: 'admit-card', en: 'Admit Card', bn: 'প্রবেশপত্র', entity: 'students', second: 'exams' },
  { type: 'marksheet', en: 'Marksheet', bn: 'মার্কশিট', entity: 'students', second: 'exams' },
  { type: 'merit-list', en: 'Merit List', bn: 'মেধাতালিকা', entity: 'exams' },
  { type: 'salary-slip', en: 'Salary Slip', bn: 'বেতনের স্লিপ', entity: 'payroll' },
  { type: 'certificate', en: 'Certificate', bn: 'সার্টিফিকেট', entity: 'certificates' },
  { type: 'defaulter-list', en: 'Fee Defaulter List', bn: 'বকেয়া আদায় তালিকা' },
  { type: 'progress-card', en: 'Progress Card', bn: 'অগ্রগতি কার্ড', entity: 'students' },
  { type: 'batch-progress', en: 'Batch Progress Report', bn: 'ব্যাচ অগ্রগতি প্রতিবেদন', entity: 'batches' },
  { type: 'seat-plan', en: 'Exam Seat Plan', bn: 'পরীক্ষার আসন পরিকল্পনা', entity: 'exams' },
  { type: 'duty-chart', en: 'Invigilation Duty Chart', bn: 'পরিদর্শক দায়িত্ব তালিকা', entity: 'exams' },
  { type: 'waitlist', en: 'Batch Waitlist', bn: 'ব্যাচের অপেক্ষমাণ তালিকা', entity: 'batches' },
  { type: 'class-diary', en: 'Class Diary', bn: 'ক্লাস ডায়েরি', entity: 'batches' },
  { type: 'scholarship-letter', en: 'Scholarship Letter', bn: 'বৃত্তির চিঠি', entity: 'scholarshipAwards' },
  { type: 'meeting-schedule', en: 'Guardian Meeting Schedule', bn: 'অভিভাবক সভার সময়সূচি', entity: 'meetings' },
  { type: 'meeting-slip', en: 'Guardian Meeting Slip', bn: 'অভিভাবক সভার স্লিপ', entity: 'meetingSlots' },
  { type: 'online-class-sheet', en: 'Online Class Sheet', bn: 'অনলাইন ক্লাসের তালিকা', entity: 'batches' },
  { type: 'item-analysis', en: 'Question Item Analysis', bn: 'প্রশ্ন বিশ্লেষণ', entity: 'mcqTests' },
  { type: 'alumni-list', en: 'Alumni List', bn: 'প্রাক্তন শিক্ষার্থী তালিকা' },
  { type: 'omr-sheet', en: 'OMR Bubble Sheet', bn: 'ওএমআর বাবল শিট', entity: 'mcqTests' },
  { type: 'hostel-occupancy', en: 'Hostel Occupancy', bn: 'হোস্টেল আসন অবস্থা' },
  { type: 'transport-route', en: 'Transport Route List', bn: 'পরিবহন রুট তালিকা', entity: 'transportRoutes' },
];
// All 32 A4 documents grouped for the picker (no ID cards, no thermal).
const PRINT_GROUPS: { en: string; bn: string; types: string[] }[] = [
  { en: 'Admission & Fees', bn: 'ভর্তি ও ফি', types: ['admission-form', 'admission-receipt',
    'payment-receipt', 'fee-invoice', 'due-statement', 'defaulter-list', 'scholarship-letter'] },
  { en: 'Class & Routine', bn: 'ক্লাস ও রুটিন', types: ['attendance-sheet', 'class-routine',
    'class-diary', 'online-class-sheet', 'waitlist'] },
  { en: 'Examinations', bn: 'পরীক্ষা', types: ['exam-routine', 'question-paper', 'answer-sheet',
    'answer-key', 'admit-card', 'seat-plan', 'duty-chart', 'item-analysis', 'omr-sheet'] },
  { en: 'Results & Progress', bn: 'ফলাফল ও অগ্রগতি', types: ['marksheet', 'merit-list',
    'progress-card', 'batch-progress'] },
  { en: 'People & Operations', bn: 'জনবল ও পরিচালনা', types: ['salary-slip', 'certificate',
    'meeting-schedule', 'meeting-slip', 'alumni-list', 'hostel-occupancy', 'transport-route'] },
];
const PRINT_ID_PARAM: Record<string, string> = {
  students: 'studentId', enrollments: 'enrollmentId', payments: 'paymentId',
  invoices: 'invoiceId', batches: 'batchId', exams: 'examId', papers: 'paperId',
  payroll: 'payrollId', certificates: 'certificateId',
  scholarshipAwards: 'awardId', meetings: 'meetingId', meetingSlots: 'slotId',
  mcqTests: 'testId', transportRoutes: 'routeId',
};
export function PrintStudio() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [docType, setDocType] = useState(() => {
    try {
      const preset = sessionStorage.getItem('merqo-cm.printDoc');
      sessionStorage.removeItem('merqo-cm.printDoc');
      if (preset && PRINT_DOCS.some(d => d.type === preset)) return preset;
    } catch { /* ignore */ }
    return PRINT_DOCS[2].type;
  });
  const [recordId, setRecordId] = useState<any>('');
  const [secondId, setSecondId] = useState<any>('');
  const [printDate, setPrintDate] = useState(todayISO());
  const [html, setHtml] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const frameRef = useRef<HTMLIFrameElement>(null);
  const doc = PRINT_DOCS.find(d => d.type === docType)!;
  const bn = ctx.lang === 'bn';
  const q = query.trim().toLowerCase();
  const groups = PRINT_GROUPS.map(g => ({
    ...g,
    docs: g.types.map(tp => PRINT_DOCS.find(d => d.type === tp)!)
      .filter(d => !q || d.en.toLowerCase().includes(q) || d.bn.includes(query.trim())
        || d.type.includes(q)),
  })).filter(g => g.docs.length);
  const shown = groups.reduce((s, g) => s + g.docs.length, 0);

  const generate = async () => {
    if (doc.entity && !recordId) { setError(t('selectRecord')); return; }
    if ((docType === 'admit-card' || docType === 'marksheet') && !secondId) {
      setError(t('selectExam')); return;
    }
    setBusy(true); setError(''); setHtml('');
    try {
      const params: Row = { kind: docType, type: docType, lang: ctx.lang, date: printDate };
      if (recordId) {
        params.id = recordId;
        if (doc.entity && PRINT_ID_PARAM[doc.entity]) params[PRINT_ID_PARAM[doc.entity]] = recordId;
      }
      if (secondId && doc.second && PRINT_ID_PARAM[doc.second])
        params[PRINT_ID_PARAM[doc.second]] = secondId;
      const res: any = await call('print.render', params);
      const out = typeof res === 'string' ? res : res?.html ?? res?.content;
      if (out) setHtml(out);
      else if (res?.path || res?.file) app.toast(`${t('saved')}: ${res.path ?? res.file}`);
      else app.toast(t('saved'));
    } catch (e: any) { setError(e.message || t('error')); }
    setBusy(false);
  };

  const printFrame = () => {
    const w = frameRef.current?.contentWindow;
    if (w) { w.focus(); w.print(); } else window.print();
  };

  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('printStudio')}</h2>
        <p className="muted">{t('printHint')}</p></div>
      </div>
      <div className="print-layout">
        {/* Left: search pinned at top, grouped documents scroll internally,
            selected-document controls pinned at the bottom — nothing stranded. */}
        <section className="card pad print-picker"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 480,
            maxHeight: 'calc(100dvh - 175px)' }}>
          <div className="search-box" style={{ flex: 'none', maxWidth: 'none', width: '100%' }}>
            <Search size={16} />
            <input className="input" value={query} onChange={e => setQuery(e.target.value)}
              placeholder={bn ? 'নথি খুঁজুন…' : 'Search documents…'}
              aria-label={bn ? 'নথি খুঁজুন' : 'Search documents'}
              style={query ? { paddingRight: 38 } : undefined} />
            {query && (
              <button type="button" aria-label={t('clear')} onClick={() => setQuery('')}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: 99,
                  color: 'var(--pg-muted, #64748b)' }}>
                <X size={15} /></button>
            )}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 12.5, flex: 'none' }}>
            {bn ? `${ctx.n(shown)}টি নথি · সব এ-ফোর (A4)` : `${ctx.n(shown)} documents · all A4`}
          </p>
          <div style={{ overflowY: 'auto', flex: '1 1 auto', minHeight: 120,
            display: 'flex', flexDirection: 'column', gap: 16, paddingRight: 4 }}>
            {groups.map(g => (
              <div key={g.en}>
                <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.07em',
                  textTransform: 'uppercase', color: 'var(--pg-muted, #64748b)', marginBottom: 8 }}>
                  {bn ? g.bn : g.en}
                </div>
                <div className="doc-grid" style={{ gridAutoRows: '1fr' }}>
                  {g.docs.map(d => (
                    <button key={d.type} title={bn ? d.bn : d.en}
                      className={`doc-btn ${docType === d.type ? 'sel' : ''}`}
                      aria-pressed={docType === d.type}
                      onClick={() => { setDocType(d.type); setRecordId(''); setSecondId('');
                        setHtml(''); setError(''); }}>
                      <FileText size={16} />
                      <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3,
                        overflowWrap: 'break-word' }}>{bn ? d.bn : d.en}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {shown === 0 && <Empty msg={t('searchNoResult')} />}
          </div>
          {/* Selected document controls — always visible under the list. */}
          <div style={{ flex: 'none', borderTop: '1px solid var(--pg-border, #e2e8f0)',
            paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Printer size={16} style={{ flex: 'none' }} />
              <strong style={{ flex: 1, minWidth: 0, overflowWrap: 'break-word' }}>
                {bn ? doc.bn : doc.en}</strong>
              <span className="badge info" style={{ flex: 'none' }}>A4</span>
            </div>
            {doc.entity && (
              <label className="form-field"><span>{doc.entity === 'students' ? t('students')
                : doc.entity === 'exams' ? t('exam') : doc.entity === 'batches' ? t('batch')
                : (bn ? doc.bn : doc.en)}</span>
                <RefPicker entity={doc.entity} value={recordId} onChange={setRecordId} /></label>
            )}
            {doc.second && (
              <label className="form-field"><span>{doc.second === 'exams' ? t('exam') : t('admission')}</span>
                <RefPicker entity={doc.second} value={secondId} onChange={setSecondId} /></label>
            )}
            {['attendance-sheet', 'defaulter-list', 'class-diary',
              'online-class-sheet'].includes(docType) && (
              <label className="form-field"><span>{t('date')}</span>
                <input type="date" className="input" value={printDate}
                  onChange={e => setPrintDate(e.target.value)} /></label>
            )}
            <button className="btn primary block" disabled={busy} onClick={generate}>
              {busy ? t('loading') : t('generate')}</button>
            {error && <p className="form-error" style={{ margin: 0 }}>{error}</p>}
          </div>
        </section>
        {/* Right: preview with header + print action; tinted pane with a
            sheet-shaped empty state instead of a blank white void. */}
        <section className="card print-preview"
          style={{ flexDirection: 'column', minHeight: 480, maxHeight: 'calc(100dvh - 175px)',
            background: 'var(--pg-soft, #f6f8f7)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none',
            padding: '12px 16px', borderBottom: '1px solid var(--pg-border, #e2e8f0)',
            background: '#fff', minWidth: 0 }}>
            <FileText size={16} style={{ flex: 'none' }} />
            <strong style={{ flex: 1, minWidth: 0, overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t('preview')} — {bn ? doc.bn : doc.en}</strong>
            <span className="badge info" style={{ flex: 'none' }}>A4</span>
            <button className="btn primary" disabled={!html} onClick={printFrame}
              style={{ flex: 'none' }}>
              <Printer size={15} />{t('print')}</button>
          </div>
          {html
            ? <iframe ref={frameRef} title={t('preview')} srcDoc={html} className="print-frame"
                style={{ flex: 1, minHeight: 0 }} />
            : (
              <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center',
                padding: 24, overflowY: 'auto' }}>
                <div className="empty-state" style={{ width: 'min(440px, 100%)',
                  border: '1.5px dashed var(--pg-border, #cbd5e1)', borderRadius: 18,
                  background: '#fff', padding: '36px 28px' }}>
                  <div className="empty-ic"><Printer size={28} /></div>
                  <p className="empty-title">
                    {bn ? 'এ-ফোর প্রিভিউ এখানে দেখা যাবে' : 'Your A4 preview will appear here'}</p>
                  <p className="empty-msg">{busy ? t('loading') : t('printHint')}</p>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center',
                    flexWrap: 'wrap', marginTop: 18 }}>
                    {(bn ? ['নথি বাছুন', 'রেকর্ড বাছুন', 'তৈরি করুন']
                      : ['Choose a document', 'Pick a record', 'Generate']).map((step, i) => (
                      <span key={step} className="badge" style={{ padding: '5px 11px' }}>
                        {ctx.n(i + 1)}. {step}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
        </section>
      </div>
    </div>
  );
}

export { ClipboardCheck, CalendarRange, rowLabel };
