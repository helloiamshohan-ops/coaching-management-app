import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { X, ChevronDown, ChevronLeft, ChevronRight, Inbox, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { call, listEntity, rowLabel, type Row } from '../api';
import { useLang } from '../i18n';
import { ENTITY_MAP, type Entity, type Field } from '../../shared/entities';

// ---------- App context (provided by App shell) ----------
export interface AppCtx {
  me: Row;
  institute: Row | null;
  status: Row;
  nav: (page: string) => void;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  can: (module: string, action?: string) => boolean;
  refreshStatus: () => Promise<void>;
  modules: Record<string, boolean>;
  demo: boolean;
  readOnly: boolean;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

// ---------- Toasts ----------
export function ToastHost({ toasts }: { toasts: { id: number; msg: string; kind: string }[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.kind === 'err' ? 'err error' : ''}`} role="status">
          <span className="toast-ic">
            {t.kind === 'err' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          </span>
          <span className="toast-msg">{t.msg}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ title, onClose, children, wide }: {
  title: string; onClose: () => void; children: React.ReactNode; wide?: boolean;
}) {
  const { t } = useLang();
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Move focus into the dialog (first field, else the close button).
    const el = modalRef.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]), select, textarea, button');
    el?.focus();
  }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="overlay modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={modalRef} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2 className="grow">{title}</h2>
          <button className="icon-btn ghost" onClick={onClose} aria-label={t('close')}><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Spinner() {
  const { t } = useLang();
  return (
    <div className="loading-state" role="status" aria-label={t('loading')}>
      <div className="spinner" />
    </div>
  );
}
export function Empty({ msg }: { msg?: string }) {
  const { t } = useLang();
  return (
    <div className="empty-state">
      <div className="empty-ic"><Inbox size={28} /></div>
      <p className="empty-msg">{msg || t('noData')}</p>
    </div>
  );
}
export function ErrorBox({ msg, onRetry }: { msg: string; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <div className="error-box" role="alert">
      <AlertTriangle size={17} />
      <span className="grow">{msg}</span>
      {onRetry && <button className="btn sm outline" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
}

// ---------- Reference picker (searchable select over another entity) ----------
const refCache = new Map<string, { at: number; rows: Row[] }>();
export async function fetchRefs(entity: string, force = false): Promise<Row[]> {
  const hit = refCache.get(entity);
  if (!force && hit && Date.now() - hit.at < 60_000) return hit.rows;
  const { rows } = await listEntity(entity, { page: 1, pageSize: 500 });
  refCache.set(entity, { at: Date.now(), rows });
  return rows;
}
export const clearRefCache = () => refCache.clear();

export function RefPicker({ entity, value, onChange, placeholder, allowEmpty = true, id }: {
  entity: string; value: any; onChange: (v: any) => void; placeholder?: string; allowEmpty?: boolean; id?: string;
}) {
  const { t } = useLang();
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const searchSeq = useRef(0);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try { setRows(await fetchRefs(entity)); }
    catch { setRows([]); setLoadError(true); }
    setLoading(false);
  }, [entity]);
  // The initial list is capped (500); searching also queries the service
  // so records beyond the cap stay reachable in large institutes.
  useEffect(() => {
    if (!open || !q.trim()) return;
    const seq = ++searchSeq.current;
    const timer = setTimeout(async () => {
      try {
        const { rows: found } = await listEntity(entity,
          { page: 1, pageSize: 60, search: q.trim() });
        if (seq !== searchSeq.current) return;
        setRows(prev => {
          const byId = new Map(prev.map(r => [String(r.id), r]));
          for (const r of found) byId.set(String(r.id), r);
          return [...byId.values()];
        });
      } catch { /* local filtering still applies */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [open, q, entity]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const selected = rows.find(r => String(r.id) === String(value));
  const filtered = rows.filter(r => !q || rowLabel(r).toLowerCase().includes(q.toLowerCase())
    || String(r.phone ?? '').includes(q) || String(r.roll ?? '').toLowerCase().includes(q.toLowerCase())).slice(0, 60);

  return (
    <div className="ref-picker" ref={boxRef}>
      <button type="button" id={id} className="input ref-btn" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { setOpen(o => !o); setQ(''); }}>
        <span className={selected ? '' : 'muted'}>{selected ? rowLabel(selected) : (placeholder || t('select'))}</span>
        <ChevronDown size={15} className="muted" />
      </button>
      {open && (
        <div className="ref-menu">
          <input autoFocus className="input" placeholder={t('search') + '…'} value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} />
          <div className="ref-list">
            {loading && <div className="ref-item muted">{t('loading')}</div>}
            {loadError && !loading && (
              <button type="button" className="ref-item" onClick={load}>{t('error')} — {t('retry')}</button>)}
            {allowEmpty && (
              <button type="button" className="ref-item" onClick={() => { onChange(''); setOpen(false); }}>—</button>
            )}
            {filtered.map(r => (
              <button type="button" key={r.id} className={`ref-item ${String(r.id) === String(value) ? 'sel' : ''}`}
                onClick={() => { onChange(r.id); setOpen(false); }}>
                <span>{rowLabel(r)}</span>
                {(r.phone || r.roll) && <small>{[r.roll, r.phone].filter(Boolean).join(' · ')}</small>}
              </button>
            ))}
            {!loading && !loadError && filtered.length === 0 && <div className="ref-item muted">{t('searchNoResult')}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Field input driven by entity registry ----------
export function FieldInput({ field, value, onChange }: {
  field: Field; value: any; onChange: (v: any) => void;
}) {
  const { lang, t, opt } = useLang();
  const label = lang === 'bn' ? field.bn : field.en;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = `f-${uid}-${field.key}`;
  let control: React.ReactNode;
  if (field.type === 'ref' && field.ref) {
    control = <RefPicker id={id} entity={field.ref} value={value ?? ''} onChange={onChange} />;
  } else if (field.type === 'select') {
    control = (
      <select id={id} className="input" value={value ?? ''} onChange={e => onChange(e.target.value)}>
        <option value="">{t('select')}</option>
        {(field.options ?? []).map(o => <option key={o} value={o}>{opt(o)}</option>)}
      </select>
    );
  } else if (field.type === 'bool') {
    control = (
      <label className="switch-row">
        <input id={id} type="checkbox" checked={!!value && value !== '0'}
          onChange={e => onChange(e.target.checked ? 1 : 0)} />
        <span>{value && value !== '0' ? t('yes') : t('no')}</span>
      </label>
    );
  } else if (field.type === 'textarea') {
    control = <textarea id={id} className="input" rows={field.key === 'logo' ? 2 : 3}
      value={value ?? ''} onChange={e => onChange(e.target.value)} />;
  } else {
    const numeric = field.type === 'number' || field.type === 'money';
    const type = field.type === 'date' ? 'date' : field.type === 'time' ? 'time'
      : field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text';
    // Numeric fields are text+inputMode so Bengali digits can be typed in
    // either UI language; conversion happens in fromForm (parseNumInput).
    control = (
      <input id={id} className="input" type={type}
        inputMode={numeric ? 'decimal' : undefined}
        value={value ?? ''} onChange={e => onChange(e.target.value)} />
    );
  }
  return (
    <div className={`form-field ${field.type === 'textarea' ? 'span2' : ''}`}>
      <label htmlFor={id}>{label}{field.required && <em className="req"> *</em>}
        {field.type === 'money' && <small className="muted"> (৳)</small>}</label>
      {control}
    </div>
  );
}

// ---------- Pagination ----------
export function Pagination({ page, total, pageSize, onPage, onPageSize }: {
  page: number; total: number; pageSize: number;
  onPage: (p: number) => void; onPageSize: (s: number) => void;
}) {
  const { t, n } = useLang();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  return (
    <div className="pagination">
      <span className="muted">{t('total')}: {n(total)} · {t('page')} {n(page)} {t('of')} {n(pages)}</span>
      <div className="pager">
        <select className="input small" value={pageSize} onChange={e => onPageSize(Number(e.target.value))}
          aria-label={t('perPage')}>
          {[10, 20, 50, 100].map(s => <option key={s} value={s}>{n(s)} {t('perPage')}</option>)}
        </select>
        <button className="icon-btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('prev')}>
          <ChevronLeft size={17} /></button>
        <button className="icon-btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('next')}>
          <ChevronRight size={17} /></button>
      </div>
    </div>
  );
}

// ---------- Charts (dependency-free SVG) ----------
export function BarChart({ data, format }: { data: { label: string; value: number }[]; format?: (v: number) => string }) {
  const { n } = useLang();
  if (!data.length) return <Empty />;
  const max = Math.max(...data.map(d => d.value), 1);
  return (
    <div className="bar-chart">
      {data.map((d, i) => (
        <div className="bar-col" key={i} title={`${d.label}: ${format ? format(d.value) : n(d.value)}`}>
          <span className="bar-val">{format ? format(d.value) : n(d.value)}</span>
          <div className="bar-track"><div className="bar-fill" style={{ height: `${Math.max(3, (d.value / max) * 100)}%` }} /></div>
          <span className="bar-label">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Donut({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const { n, t } = useLang();
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <Empty />;
  let acc = 0;
  const R = 52, C = 2 * Math.PI * R;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" className="donut" role="img">
        <circle cx="70" cy="70" r={R} className="donut-bg" />
        {parts.filter(p => p.value > 0).map((p, i) => {
          const frac = p.value / total;
          const el = (
            <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="20"
              strokeDasharray={`${frac * C} ${C}`} strokeDashoffset={-acc * C}
              transform="rotate(-90 70 70)" />
          );
          acc += frac;
          return el;
        })}
        <text x="70" y="66" textAnchor="middle" className="donut-total">{n(total)}</text>
        <text x="70" y="84" textAnchor="middle" className="donut-sub">{t('total')}</text>
      </svg>
      <ul className="donut-legend">
        {parts.map((p, i) => (
          <li key={i}><i style={{ background: p.color }} />{p.label}<b>{n(p.value)}</b></li>
        ))}
      </ul>
    </div>
  );
}

export function StatCard({ icon, label, value, sub, tone, onClick }: {
  icon: React.ReactNode; label: string; value: string; sub?: string;
  tone?: 'navy' | 'amber' | 'teal' | 'rose'; onClick?: () => void;
}) {
  const inner = (<>
    <span className="stat-icon">{icon}</span>
    <span className="stat-text"><small>{label}</small><strong>{value}</strong>{sub && <em>{sub}</em>}</span>
  </>);
  if (!onClick) return <div className={`stat-card ${tone ?? 'navy'}`}>{inner}</div>;
  return (
    <button type="button" className={`stat-card ${tone ?? 'navy'} clickable`} onClick={onClick}>
      {inner}
    </button>
  );
}

export const entityLabel = (e: Entity, lang: string) => (lang === 'bn' ? e.bn : e.en);
export const entityByKey = (key: string): Entity | undefined => (ENTITY_MAP as any)[key];

/** Resolve ref ids to labels for table display (cached). */
export function useRefLabels(entities: string[]) {
  const [maps, setMaps] = useState<Record<string, Record<string, string>>>({});
  const key = entities.join(',');
  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Record<string, Record<string, string>> = {};
      await Promise.all(entities.map(async e => {
        try {
          const rows = await fetchRefs(e);
          out[e] = Object.fromEntries(rows.map(r => [String(r.id), rowLabel(r)]));
        } catch { out[e] = {}; }
      }));
      if (alive) setMaps(out);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return maps;
}

export { call };
