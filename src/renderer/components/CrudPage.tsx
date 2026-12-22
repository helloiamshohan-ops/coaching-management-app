import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Eye, Download, Upload, RefreshCw, ArrowUp, ArrowDown, X, Rows3, Rows2 } from 'lucide-react';
import { call, callAny, downloadText, listEntity, toCsv, type Row } from '../api';
import { useLang, toPaisa, toTaka, parseNumInput, toLatinDigits } from '../i18n';
import type { Entity, Field } from '../../shared/entities';
import { Empty, ErrorBox, FieldInput, Modal, Pagination, Spinner, entityLabel, useApp, useRefLabels, clearRefCache } from './ui';
import '../pages/pages.css';

const HIDDEN_COLS = new Set(['logo', 'question_ids', 'answers', 'rules', 'options', 'explanation', 'description', 'instructions', 'body']);

export function formatCell(field: Field, v: any, ctx: ReturnType<typeof useLang>, refMaps: Record<string, Record<string, string>>, full = false) {
  if (v === null || v === undefined || v === '') return '—';
  switch (field.type) {
    case 'money': return ctx.money(v);
    case 'date': return ctx.date(v);
    case 'time': return ctx.time(v);
    case 'number': return ctx.n(v, Number.isInteger(Number(v)) ? 0 : 2);
    case 'bool': return (v === 1 || v === true || v === '1') ? ctx.t('yes') : ctx.t('no');
    case 'select': return ctx.opt(v);
    case 'ref': return field.ref ? (refMaps[field.ref]?.[String(v)] ?? `#${v}`) : String(v);
    default: {
      const s = String(v);
      return !full && s.length > 60 ? s.slice(0, 60) + '…' : s;
    }
  }
}

function toForm(entity: Entity, row: Row | null): Row {
  const out: Row = {};
  for (const f of entity.fields) {
    const v = row?.[f.key];
    out[f.key] = f.type === 'money' ? (v === null || v === undefined ? '' : toTaka(v)) : (v ?? '');
  }
  return out;
}
function fromForm(entity: Entity, form: Row): Row {
  const out: Row = {};
  for (const f of entity.fields) {
    let v = form[f.key];
    if (v === '' || v === undefined) { out[f.key] = null; continue; }
    if (f.type === 'money') v = toPaisa(v);
    else if (f.type === 'number') v = parseNumInput(v);
    else if (f.type === 'bool') v = v ? 1 : 0;
    else if (f.type === 'ref') v = isNaN(Number(v)) ? v : Number(v);
    out[f.key] = v;
  }
  return out;
}

export default function CrudPage({ entity, initialSearch = '' }: { entity: Entity; initialSearch?: string }) {
  const ctx = useLang();
  const { t, lang } = ctx;
  const app = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState(initialSearch);
  const [searchText, setSearchText] = useState(initialSearch);
  const [density, setDensityState] = useState<'comfortable' | 'compact'>(() => {
    try { return localStorage.getItem('merqo-cm.density') === 'compact' ? 'compact' : 'comfortable'; }
    catch { return 'comfortable'; }
  });
  const setDensity = (d: 'comfortable' | 'compact') => {
    setDensityState(d);
    try { localStorage.setItem('merqo-cm.density', d); } catch { /* ignore */ }
  };
  const [filters, setFilters] = useState<Row>({});
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'id', dir: 'desc' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Row | null | 'new'>(null);
  const [form, setForm] = useState<Row>({});
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [scrolledX, setScrolledX] = useState(false);
  const searchTimer = useRef<any>(null);

  const columns = useMemo(() => {
    const visible = entity.fields.filter(f => f.type !== 'textarea' && !HIDDEN_COLS.has(f.key));
    const head = visible.slice(0, 7);
    // Status is the most-scanned column; never let it fall past the cut.
    const status = visible.find(f => f.key === 'status');
    if (status && !head.includes(status)) return [...visible.slice(0, 6), status];
    return head;
  }, [entity]);
  const filterFields = useMemo(
    () => entity.fields.filter(f => f.type === 'select').slice(0, 3), [entity]);
  const refEntities = useMemo(
    () => [...new Set(entity.fields.filter(c => c.type === 'ref' && c.ref).map(c => c.ref!))],
    [entity]);
  const refMaps = useRefLabels(refEntities);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true); setError('');
    try {
      const cleanFilters = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null));
      const res = await listEntity(entity.key, {
        page, pageSize, search: search || undefined,
        sortBy: sort.key, sortDir: sort.dir, filters: cleanFilters, ...cleanFilters,
      });
      if (seq !== loadSeq.current) return; // a newer load superseded this one
      let r = res.rows;
      // If the service ignored paging, page locally so the UI stays correct.
      if (r.length > pageSize) r = r.slice((page - 1) * pageSize, page * pageSize);
      // Deleting/filtering past the last page: step back instead of
      // showing an empty page while records exist.
      const pages = Math.max(1, Math.ceil(res.total / pageSize));
      if (r.length === 0 && res.total > 0 && page > pages) { setPage(pages); return; }
      setRows(r); setTotal(res.total);
    } catch (e: any) { if (seq === loadSeq.current) setError(e.message || t('error')); }
    if (seq === loadSeq.current) setLoading(false);
  }, [entity.key, page, pageSize, search, filters, sort]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); setSearch(initialSearch); setSearchText(initialSearch); setFilters({}); }, [entity.key, initialSearch]);

  const onSearch = (v: string) => {
    setSearchText(v);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => { setSearch(v); setPage(1); }, 350);
  };

  const openForm = (row: Row | null) => {
    setForm(toForm(entity, row));
    setFormErr('');
    setEditing(row ?? 'new');
  };

  const save = async () => {
    for (const f of entity.fields) {
      const raw = form[f.key];
      const blank = raw === '' || raw == null
        || (typeof raw === 'string' && raw.trim() === '');
      const label = lang === 'bn' ? f.bn : f.en;
      if (f.required && blank) { setFormErr(`${label}: ${t('required')}`); return; }
      if (blank) continue;
      if (f.type === 'money' || f.type === 'number') {
        const n = parseNumInput(raw);
        if (!Number.isFinite(n)) { setFormErr(`${label}: ${t('error')}`); return; }
        if (f.type === 'money' && n < 0) { setFormErr(`${label}: ${t('negativeValue')}`); return; }
      }
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toLatinDigits(raw).trim())) {
        setFormErr(`${label}: ${t('error')}`); return;
      }
      if (f.type === 'phone' && !/^[+\d][\d\s-]{5,18}$/.test(toLatinDigits(raw).trim())) {
        setFormErr(`${label}: ${t('error')}`); return;
      }
    }
    setSaving(true); setFormErr('');
    try {
      const payload = fromForm(entity, form);
      if (editing === 'new') await call(`${entity.key}.create`, payload);
      else await call(`${entity.key}.update`, { id: (editing as Row).id, ...payload });
      clearRefCache();
      setEditing(null);
      app.toast(t('saved'));
      load();
    } catch (e: any) { setFormErr(e.message || t('error')); }
    setSaving(false);
  };

  const doDelete = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await callAny([`${entity.key}.remove`, `${entity.key}.delete`], { id: deleting.id });
      clearRefCache();
      setDeleting(null);
      app.toast(t('deleted'));
      load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); setDeleting(null); }
    setDeleteBusy(false);
  };

  const exportCsv = async () => {
    try {
      const res: any = await call(`${entity.key}.exportCsv`, { search: search || undefined, filters });
      const csv = typeof res === 'string' ? res : res?.csv ?? res?.content;
      if (!csv) throw new Error('empty');
      downloadText(`${entity.key}.csv`, csv);
    } catch {
      // Fallback: export through the list API (all matching rows, capped).
      try {
        const { rows: all, total: allTotal } = await listEntity(entity.key, { page: 1, pageSize: 5000, search: search || undefined, filters });
        downloadText(`${entity.key}.csv`, toCsv(all, ['id', ...entity.fields.map(f => f.key)]));
        if (allTotal > all.length) {
          app.toast(`${t('exported')}: ${ctx.n(all.length)} / ${ctx.n(allTotal)}`, 'err');
          return;
        }
      } catch (e: any) { app.toast(e.message || t('error'), 'err'); return; }
    }
    app.toast(t('exported'));
  };

  const importCsv = async (file: File) => {
    try {
      const csv = await file.text();
      const res: any = await callAny([`${entity.key}.importCsv`, 'import.csv'], { entity: entity.key, csv });
      const n = res?.imported ?? res?.count ?? (res?.created !== undefined ? res.created + (res.updated ?? 0) : '');
      app.toast(`${t('imported')}${n !== '' ? `: ${ctx.n(n)}` : ''}`);
      clearRefCache(); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };

  const toggleSort = (key: string) =>
    setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });

  const canCreate = !app.readOnly && app.can(entity.module, 'create');
  const canEdit = !app.readOnly && app.can(entity.module, 'edit');
  const canDelete = !app.readOnly && app.can(entity.module, 'delete');
  const canWrite = canCreate;

  return (
    <div className="page pg">
      <div className="page-head">
        <div>
          <h2>{entityLabel(entity, lang)}</h2>
          <p className="muted">{t('total')}: {ctx.n(total)}</p>
        </div>
        <div className="head-actions">
          <button className="btn ghost" onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
          <button className="btn ghost" onClick={exportCsv}><Download size={15} />{t('exportCsv')}</button>
          {canWrite && <button className="btn ghost" onClick={() => fileRef.current?.click()}>
            <Upload size={15} />{t('importCsv')}</button>}
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden
            onChange={e => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
          {canWrite && <button className="btn primary" onClick={() => openForm(null)}>
            <Plus size={16} />{t('add')}</button>}
        </div>
      </div>

      <div className="toolbar card">
        <div className="search-box">
          <Search size={16} />
          <input className="input" placeholder={`${t('search')}…`} aria-label={t('search')} value={searchText}
            onChange={e => onSearch(e.target.value)} />
        </div>
        {filterFields.map(f => (
          <label key={f.key} className="filter-item">
            <select className="input" value={filters[f.key] ?? ''}
              aria-label={lang === 'bn' ? f.bn : f.en}
              onChange={e => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }}>
              <option value="">{lang === 'bn' ? f.bn : f.en} — {t('all')}</option>
              {(f.options ?? []).map(o => <option key={o} value={o}>{ctx.opt(o)}</option>)}
            </select>
          </label>
        ))}
        {(search || Object.values(filters).some(Boolean)) && (
          <button className="btn ghost small" onClick={() => { setSearch(''); setSearchText(''); setFilters({}); setPage(1); }}>
            <X size={14} />{t('clear')}</button>
        )}
        <div className="pg-density" role="group" aria-label={lang === 'bn' ? 'ঘনত্ব' : 'Density'}>
          <button type="button" className={density === 'comfortable' ? 'sel' : ''}
            aria-pressed={density === 'comfortable'} onClick={() => setDensity('comfortable')}>
            <Rows2 size={14} />{lang === 'bn' ? 'স্বস্তি' : 'Comfortable'}</button>
          <button type="button" className={density === 'compact' ? 'sel' : ''}
            aria-pressed={density === 'compact'} onClick={() => setDensity('compact')}>
            <Rows3 size={14} />{lang === 'bn' ? 'ঘন' : 'Compact'}</button>
        </div>
      </div>

      <div className="card table-card" data-pg-density={density}>
        {loading ? <Spinner /> : error ? <ErrorBox msg={error} onRetry={load} />
          : rows.length === 0 ? <Empty /> : (
            <div className={`table-scroll${scrolledX ? ' is-scrolled-x' : ''}`}
              onScroll={e => setScrolledX(e.currentTarget.scrollLeft > 2)}>
              <table className="table pg-crud-table">
                <colgroup>
                  {columns.map((c, i) => <col key={c.key} className={i === 0 ? 'pg-col-first' : undefined} />)}
                  <col className="pg-col-actions" />
                </colgroup>
                <thead>
                  <tr>
                    {columns.map(c => (
                      <th key={c.key} className={c.type === 'money' || c.type === 'number' ? 'pg-num' : undefined}
                        title={lang === 'bn' ? c.bn : c.en}>
                        <button className="th-sort" onClick={() => toggleSort(c.key)}>
                          <span className="th-sort-lbl">{lang === 'bn' ? c.bn : c.en}</span>
                          {sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                        </button>
                      </th>
                    ))}
                    <th className="actions-col">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      {columns.map((c, i) => (
                        <td key={c.key}
                          className={`${i === 0 ? 'strong' : ''} ${c.type === 'money' || c.type === 'number' ? 'pg-num' : ''}`}
                          title={String(formatCell(c, r[c.key], ctx, refMaps))}>
                          {c.key === 'status' && r[c.key]
                            ? <span className={`pg-pill ${badgeTone(String(r[c.key]))}`}>{ctx.opt(r[c.key])}</span>
                            : formatCell(c, r[c.key], ctx, refMaps)}
                        </td>
                      ))}
                      <td className="actions-col">
                        <button className="icon-btn" title={t('view')} onClick={() => setViewing(r)}><Eye size={16} /></button>
                        {canEdit && <button className="icon-btn" title={t('edit')} onClick={() => openForm(r)}><Pencil size={15} /></button>}
                        {canDelete && <button className="icon-btn danger" title={t('delete')} onClick={() => setDeleting(r)}><Trash2 size={15} /></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <Pagination page={page} total={total} pageSize={pageSize}
          onPage={setPage} onPageSize={s => { setPageSize(s); setPage(1); }} />
      </div>

      {editing !== null && (
        <Modal wide title={`${editing === 'new' ? t('add') : t('edit')} — ${entityLabel(entity, lang)}`}
          onClose={() => setEditing(null)}>
          <div className="form-grid">
            {entity.fields.map(f => (
              <FieldInput key={f.key} field={f} value={form[f.key]}
                onChange={v => setForm({ ...form, [f.key]: v })} />
            ))}
          </div>
          {formErr && <p className="form-error">{formErr}</p>}
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setEditing(null)}>{t('cancel')}</button>
            <button className="btn primary" disabled={saving} onClick={save}>
              {saving ? t('loading') : t('save')}</button>
          </div>
        </Modal>
      )}

      {viewing && (
        <Modal wide title={entityLabel(entity, lang)} onClose={() => setViewing(null)}>
          <dl className="detail-grid">
            {entity.fields.map(f => (
              <div key={f.key}>
                <dt>{lang === 'bn' ? f.bn : f.en}</dt>
                <dd>{f.key === 'logo' && viewing[f.key]
                  ? <img src={viewing[f.key]} alt="" className="detail-logo" />
                  : formatCell(f, viewing[f.key], ctx, refMaps, true)}</dd>
              </div>
            ))}
          </dl>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setViewing(null)}>{t('close')}</button>
            {canEdit && <button className="btn primary" onClick={() => { const r = viewing; setViewing(null); openForm(r); }}>
              <Pencil size={15} />{t('edit')}</button>}
          </div>
        </Modal>
      )}

      {deleting && (
        <Modal title={t('delete')} onClose={() => setDeleting(null)}>
          <p>{t('confirmDelete')}</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setDeleting(null)}>{t('cancel')}</button>
            <button className="btn danger" disabled={deleteBusy} onClick={doDelete}>{deleteBusy ? t('loading') : t('delete')}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function badgeTone(s: string): string {
  if (/active|paid|present|approved|completed|published|available|issued|live|confirmed/i.test(s)) return 'ok';
  if (/pending|partial|late|upcoming|scheduled|draft|follow|leave|maintenance|new|contacted|interested/i.test(s)) return 'warn';
  if (/absent|unpaid|overdue|rejected|cancelled|lost|dropped|inactive|revoked|missing|unavailable/i.test(s)) return 'bad';
  return 'info';
}
