import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Settings as SettingsIcon, LayoutGrid, Users, DatabaseBackup, Network, Info,
  Save, Plus, Trash2, Upload, Languages, ShieldCheck, RefreshCw,
} from 'lucide-react';
import { call, callAny, downloadText, listEntity, rowsOf, type Row } from '../api';
import { useLang, bnDigits } from '../i18n';
import { MODULES } from '../../shared/entities';
import { Empty, ErrorBox, FieldInput, Modal, RefPicker, Spinner, useApp, entityByKey } from '../components/ui';
import { MerqoLockup, BusinessLogo } from '../components/brand';
import './pages.css';

type Tab = 'general' | 'modules' | 'users' | 'backup' | 'lan' | 'about';
const ACTIONS = ['view', 'create', 'edit', 'delete', 'print', 'export', 'approve', 'manage'];

export default function Admin({ initialTab = 'general' }: { initialTab?: Tab } = {}) {
  const ctx = useLang(); const { t, lang, setLang } = ctx; const app = useApp();
  const [tab, setTab] = useState<Tab>(initialTab);
  const tabs: [Tab, string, React.ReactNode][] = [
    ['general', t('general'), <SettingsIcon size={16} />],
    ['modules', t('modules'), <LayoutGrid size={16} />],
    ['users', t('users'), <Users size={16} />],
    ['backup', t('backup'), <DatabaseBackup size={16} />],
    ['lan', t('lan'), <Network size={16} />],
    ['about', t('about'), <Info size={16} />],
  ];
  return (
    <div className="page pg">
      <div className="page-head"><div><h2>{t('settings')}</h2>
        <p className="muted">{app.institute?.name ?? t('appName')}</p></div></div>
      <div className="range-bar wrap">
        {tabs.map(([k, label, icon]) => (
          <button key={k} className={`chip ${tab === k ? 'sel' : ''}`} onClick={() => setTab(k)}>{icon}{label}</button>
        ))}
      </div>
      {tab === 'general' && <General lang={lang} setLang={setLang} />}
      {tab === 'modules' && <Modules />}
      {tab === 'users' && <UsersRoles />}
      {tab === 'backup' && <Backup />}
      {tab === 'lan' && <Lan />}
      {tab === 'about' && <About />}
    </div>
  );
}

function General({ lang, setLang }: any) {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [settings, setSettings] = useState<Row>({});
  const [institute, setInstitute] = useState<Row>({ ...(app.institute ?? {}) });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);
  const instEntity = entityByKey('institutes')!;

  useEffect(() => {
    (async () => {
      try {
        const { theme: _legacyAppearance, ...rest } = await call('settings.get', {}) ?? {};
        void _legacyAppearance;
        setSettings(rest);
      } catch { /* optional */ }
      try {
        const { rows } = await listEntity('institutes', { page: 1, pageSize: 1 });
        if (rows[0]) setInstitute(rows[0]);
      } catch { /* keep status institute */ }
      setLoading(false);
    })();
  }, []);

  const saveInstitute = async () => {
    if (!String(institute.name ?? '').trim()) {
      app.toast(`${t('instituteName')}: ${t('required')}`, 'err'); return;
    }
    setBusy(true);
    try {
      if (institute.id) { const { logo, logoDataUrl, ...rest } = institute; void logo; void logoDataUrl; await call('institutes.update', rest); }
      await call('settings.update', { instituteName: institute.name, ...settings }).catch(() => {});
      app.toast(t('saved'));
      await app.refreshStatus();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };

  const onLogo = (file: File) => {
    if (!file.type.startsWith('image/')) { app.toast(t('error'), 'err'); return; }
    if (file.size > 2 * 1024 * 1024) { app.toast(t('logoTooLarge'), 'err'); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      setInstitute({ ...institute, logo: dataUrl, logoDataUrl: dataUrl });
      try {
        await call('settings.uploadLogo', { dataUrl, logo: dataUrl });
        app.toast(t('saved')); await app.refreshStatus();
      } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    };
    reader.readAsDataURL(file);
  };

  const changePassword = async () => {
    if (!pw.current) { app.toast(`${t('currentPassword')}: ${t('required')}`, 'err'); return; }
    if (pw.next.length < 6) { app.toast(t('passwordTooShort'), 'err'); return; }
    if (pw.next !== pw.confirm) { app.toast(t('passwordMismatch'), 'err'); return; }
    setPwBusy(true);
    try {
      await callAny(['auth.changePassword', 'users.changePassword'],
        { currentPassword: pw.current, newPassword: pw.next, password: pw.next });
      app.toast(t('saved')); setPw({ current: '', next: '', confirm: '' });
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setPwBusy(false);
  };

  if (loading) return <Spinner />;
  return (
    <div className="admin-grid">
      <section className="card pad">
        <h3>{t('instituteProfile')}</h3>
        <div className="logo-row">
          <BusinessLogo logo={institute.logoDataUrl ?? institute.logo} name={institute.name ?? 'MERQO'} size={64} />
          <div>
            <button className="btn ghost" disabled={app.readOnly} onClick={() => logoRef.current?.click()}>
              <Upload size={15} />{t('uploadLogo')}</button>
            {(institute.logoDataUrl ?? institute.logo) && <button className="btn ghost danger-text" disabled={app.readOnly}
              onClick={async () => {
                try {
                  await call('settings.removeLogo', {});
                  setInstitute({ ...institute, logo: null, logoDataUrl: null });
                  app.toast(t('saved'));
                } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
                await app.refreshStatus();
              }}>{t('removeLogo')}</button>}
            <input ref={logoRef} type="file" accept="image/*" hidden
              onChange={e => { const f = e.target.files?.[0]; if (f) onLogo(f); e.target.value = ''; }} />
          </div>
        </div>
        <div className="form-grid">
          {instEntity.fields.filter(f => f.key !== 'logo').map(f => (
            <FieldInput key={f.key} field={f} value={institute[f.key] ?? ''}
              onChange={v => setInstitute({ ...institute, [f.key]: v })} />
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn primary" disabled={busy || app.readOnly} onClick={saveInstitute}>
            <Save size={15} />{t('save')}</button>
        </div>
      </section>

      <section className="card pad">
        <h3>{t('general')}</h3>
        <div className="form-grid">
          <label className="form-field"><span>{t('language')}</span>
            <div className="segmented">
              <button className={`seg ${lang === 'en' ? 'sel' : ''}`} onClick={() => setLang('en')}>
                <Languages size={14} /> English</button>
              <button className={`seg ${lang === 'bn' ? 'sel' : ''}`} onClick={() => setLang('bn')}>
                <Languages size={14} /> বাংলা</button>
            </div></label>
        </div>
        <h3 className="mt">{t('changePassword')}</h3>
        <div className="form-grid">
          <label className="form-field"><span>{t('currentPassword')}</span>
            <input type="password" className="input" value={pw.current}
              onChange={e => setPw({ ...pw, current: e.target.value })} /></label>
          <label className="form-field"><span>{t('newPassword')}</span>
            <input type="password" className="input" value={pw.next}
              onChange={e => setPw({ ...pw, next: e.target.value })} /></label>
          <label className="form-field"><span>{t('confirmPassword')}</span>
            <input type="password" className="input" value={pw.confirm}
              onChange={e => setPw({ ...pw, confirm: e.target.value })} /></label>
        </div>
        <div className="modal-actions">
          <button className="btn primary" disabled={app.readOnly || pwBusy} onClick={changePassword}>
            <ShieldCheck size={15} />{t('changePassword')}</button>
        </div>
      </section>
    </div>
  );
}

function Modules() {
  const { t } = useLang(); const app = useApp();
  const [mods, setMods] = useState<Record<string, boolean>>({ ...app.modules });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call('settings.get', {}).then((s: any) => {
      const m = s?.modules ?? s?.moduleToggles;
      if (m && typeof m === 'object') setMods(prev => ({ ...prev, ...m }));
    }).catch(() => {});
  }, []);
  const save = async (next: Record<string, boolean>) => {
    const prev = mods;
    setMods(next); setBusy(true);
    try {
      await call('settings.update', { modules: next });
      app.toast(t('saved'));
      await app.refreshStatus();
    } catch (e: any) {
      setMods(prev); // never show a toggle the service rejected
      app.toast(e.message || t('error'), 'err');
    }
    setBusy(false);
  };
  return (
    <section className="card pad">
      <h3>{t('modules')}</h3>
      <p className="muted">{t('moduleHint')}</p>
      <div className="module-grid">
        {MODULES.filter(m => m !== 'dashboard' && m !== 'settings').map(m => (
          <label key={m} className="module-toggle">
            <span>{t(m as any) ?? m}</span>
            <input type="checkbox" disabled={busy || app.readOnly} checked={mods[m] !== false}
              onChange={e => save({ ...mods, [m]: e.target.checked })} />
          </label>
        ))}
      </div>
    </section>
  );
}

function UsersRoles() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [users, setUsers] = useState<Row[]>([]);
  const [roles, setRoles] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [userForm, setUserForm] = useState<Row | null>(null);
  const [roleForm, setRoleForm] = useState<Row | null>(null);

  const load = useCallback(async () => {
    if (app.readOnly) { setLoading(false); return; } // demo: not part of demo surface
    setLoading(true); setError('');
    try {
      const [u, r] = await Promise.all([
        call('users.list', { page: 1, pageSize: 200 }).then(rowsOf),
        call('roles.list', { page: 1, pageSize: 200 }).then(rowsOf),
      ]);
      setUsers(u.rows); setRoles(r.rows);
    } catch (e: any) { setError(e.message || t('error')); }
    setLoading(false);
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const saveUser = async () => {
    if (!userForm || !String(userForm.username ?? '').trim() || (!userForm.id && !userForm.password)) {
      app.toast(t('required'), 'err'); return;
    }
    if (userForm.password && userForm.password.length < 6) {
      app.toast(t('passwordTooShort'), 'err'); return;
    }
    try {
      if (userForm.id) await callAny(['users.update'], userForm);
      else await callAny(['users.create', 'auth.createUser'], userForm);
      app.toast(t('saved')); setUserForm(null); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const saveRole = async () => {
    if (!roleForm || !String(roleForm.name ?? '').trim()) { app.toast(t('required'), 'err'); return; }
    try {
      const payload = { ...roleForm, permissions: roleForm.permissions ?? {} };
      if (roleForm.id) await call('roles.update', payload);
      else await call('roles.create', payload);
      app.toast(t('saved')); setRoleForm(null); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };
  const remove = async (kind: 'users' | 'roles', row: Row) => {
    if (!window.confirm(t('confirmDelete'))) return;
    try {
      await callAny([`${kind}.remove`, `${kind}.delete`], { id: row.id });
      app.toast(t('deleted')); load();
    } catch (e: any) { app.toast(e.message || t('error'), 'err'); }
  };

  const permsOf = (r: Row): Record<string, string[]> => {
    const p = r.permissions;
    if (!p) return {};
    if (typeof p === 'string') { try { return JSON.parse(p); } catch { return {}; } }
    if (Array.isArray(p)) {
      const out: Record<string, string[]> = {};
      for (const item of p) {
        const [mod, act] = String(item).split(/[:.]/);
        if (mod) (out[mod] ??= []).push(act ?? 'view');
      }
      return out;
    }
    return p;
  };
  const togglePerm = (mod: string, act: string) => {
    let perms = { ...permsOf(roleForm ?? {}) };
    if ((perms['*'] ?? []).includes('*')) {
      // Expand the wildcard first, otherwise unchecking can never take effect.
      perms = Object.fromEntries(MODULES.map(m => [m, [...ACTIONS]]));
    }
    const list = new Set(perms[mod] ?? []);
    list.has(act) ? list.delete(act) : list.add(act);
    perms[mod] = [...list];
    setRoleForm({ ...(roleForm ?? {}), permissions: perms });
  };
  const actionLabel = (a: string) => ctx.lang === 'bn'
    ? ({ view: 'দেখুন', create: 'তৈরি', edit: 'সম্পাদনা', delete: 'মুছুন',
        print: 'প্রিন্ট', export: 'রপ্তানি', approve: 'অনুমোদন', manage: 'পরিচালনা' } as Row)[a] ?? a
    : a;

  if (loading) return <Spinner />;
  if (error) return <ErrorBox msg={error} onRetry={load} />;
  if (app.readOnly) return (
    <section className="card pad"><p className="muted">{t('demoBanner')}</p></section>);
  return (
    <div className="admin-grid">
      <section className="card table-card">
        <div className="card-title">{t('users')}
          {!app.readOnly && <button className="btn primary small" onClick={() => setUserForm({ role_id: roles[0]?.id ?? '' })}>
            <Plus size={14} />{t('createUser')}</button>}</div>
        {users.length === 0 ? <Empty /> : (
          <div className="table-scroll"><table className="table">
            <thead><tr><th>{t('username')}</th><th>{t('fullName')}</th><th>{t('role')}</th><th>{t('status')}</th><th /></tr></thead>
            <tbody>{users.map(u => (
              <tr key={u.id}><td className="strong">{u.username}</td><td>{u.name ?? u.fullName ?? '—'}</td>
                <td>{ctx.opt(u.role_name ?? u.role ?? '—')}</td><td>{ctx.opt(u.active === 0 || u.active === false ? 'Inactive' : 'Active')}</td>
                <td className="actions-col">
                  {!app.readOnly && <button className="btn ghost small" onClick={() => setUserForm({ ...u, password: '' })}>{t('edit')}</button>}
                  {!app.readOnly && <button className="icon-btn danger" onClick={() => remove('users', u)}><Trash2 size={15} /></button>}
                </td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card table-card">
        <div className="card-title">{t('role')} · {t('permissions')}
          {!app.readOnly && <button className="btn primary small" onClick={() => setRoleForm({ name: '', permissions: {} })}>
            <Plus size={14} />{t('createRole')}</button>}</div>
        {roles.length === 0 ? <Empty /> : (
          <div className="table-scroll"><table className="table">
            <thead><tr><th>{t('role')}</th><th>{t('permissions')}</th><th /></tr></thead>
            <tbody>{roles.map(r => (
              <tr key={r.id}><td className="strong">{r.name}</td>
                <td><small>{Object.entries(permsOf(r)).map(([m, a]) => `${m}: ${(a as string[]).join(', ')}`).join(' · ') || '—'}</small></td>
                <td className="actions-col">
                  {!app.readOnly && <button className="btn ghost small"
                    onClick={() => setRoleForm({ ...r, permissions: permsOf(r) })}>{t('edit')}</button>}
                  {!app.readOnly && <button className="icon-btn danger" onClick={() => remove('roles', r)}><Trash2 size={15} /></button>}
                </td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      {userForm && (
        <Modal title={t('createUser')} onClose={() => setUserForm(null)}>
          <div className="form-grid">
            <label className="form-field"><span>{t('username')} *</span>
              <input className="input" value={userForm.username ?? ''}
                onChange={e => setUserForm({ ...userForm, username: e.target.value })} /></label>
            <label className="form-field"><span>{t('fullName')}</span>
              <input className="input" value={userForm.name ?? ''}
                onChange={e => setUserForm({ ...userForm, name: e.target.value })} /></label>
            <label className="form-field"><span>{t('password')}{userForm.id ? ` (${t('optional')})` : ' *'}</span>
              <input type="password" className="input" value={userForm.password ?? ''}
                onChange={e => setUserForm({ ...userForm, password: e.target.value })} /></label>
            <label className="form-field"><span>{t('role')}</span>
              <select className="input" value={userForm.role_id ?? userForm.role ?? ''}
                onChange={e => setUserForm({ ...userForm, role_id: e.target.value || undefined, role: undefined })}>
                <option value="">{t('select')}</option>
                {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                {roles.length === 0 && ['admin', 'teacher', 'accountant', 'receptionist'].map(r =>
                  <option key={r} value={r}>{ctx.opt(r)}</option>)}
              </select></label>
            <label className="form-field"><span>{t('status')}</span>
              <select className="input" value={userForm.active === 0 || userForm.active === false ? 'Inactive' : 'Active'}
                onChange={e => setUserForm({ ...userForm, active: e.target.value === 'Active' })}>
                <option value="Active">{ctx.opt('Active')}</option>
                <option value="Inactive">{ctx.opt('Inactive')}</option>
              </select></label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setUserForm(null)}>{t('cancel')}</button>
            <button className="btn primary" onClick={saveUser}>{t('save')}</button>
          </div>
        </Modal>
      )}

      {roleForm && (
        <Modal wide title={t('createRole')} onClose={() => setRoleForm(null)}>
          <label className="form-field"><span>{t('role')} *</span>
            <input className="input" value={roleForm.name ?? ''}
              onChange={e => setRoleForm({ ...roleForm, name: e.target.value })} /></label>
          <div className="table-scroll rbac-scroll"><table className="table rbac">
            <thead><tr><th>{t('modules')}</th>{ACTIONS.map(a => <th key={a}>{actionLabel(a)}</th>)}</tr></thead>
            <tbody>
              {MODULES.map(m => {
                const perms = permsOf(roleForm);
                return (
                  <tr key={m}><td className="strong">{t(m as any) ?? m}</td>
                    {ACTIONS.map(a => (
                      <td key={a}><input type="checkbox"
                        checked={(perms[m] ?? []).includes(a) || (perms['*'] ?? []).includes('*')}
                        onChange={() => togglePerm(m, a)} aria-label={`${m} ${a}`} /></td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setRoleForm(null)}>{t('cancel')}</button>
            <button className="btn primary" onClick={saveRole}>{t('save')}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Backup() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [backups, setBackups] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [branchId, setBranchId] = useState<any>('');
  const [branchPass, setBranchPass] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const branchRef = useRef<HTMLInputElement>(null);

  const [loadError, setLoadError] = useState('');
  const load = useCallback(async () => {
    if (app.readOnly) { setLoading(false); return; }
    setLoading(true); setLoadError('');
    try {
      const res: any = await call('backup.list', {});
      setBackups(rowsOf(res).rows.length ? rowsOf(res).rows : (res?.backups ?? []));
    } catch (e: any) { setBackups([]); setLoadError(e.message || t('error')); }
    setLoading(false);
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<any>, after?: () => void) => {
    setBusy(true);
    try { await fn(); app.toast(t('saved')); after?.(); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };

  return (
    <section className="card pad">
      <h3>{t('backup')}</h3>
      <p className="muted">{t('backupHint')}</p>
      <div className="quick-row">
        <button className="btn primary" disabled={busy || app.readOnly}
          onClick={() => run(() => callAny(['backup.create', 'backups.create'], {}), load)}>
          <DatabaseBackup size={15} />{t('createBackup')}</button>
        <button className="btn ghost" disabled={busy || app.readOnly} onClick={() => fileRef.current?.click()}>
          <Upload size={15} />{t('restore')} ({t('chooseFile')})</button>
        <button className="btn ghost" disabled={busy || app.readOnly || !branchId || branchPass.length < 8}
          onClick={() => run(async () => {
            const res: any = await call('branch.export', { branch_id: branchId, passphrase: branchPass });
            if (res?.content) downloadText(res.filename ?? 'merqo-cm-branch.json', res.content, 'application/json');
          })}>
          {t('branchExport')}</button>
        <button className="btn ghost" disabled={busy || app.readOnly || branchPass.length < 8}
          onClick={() => branchRef.current?.click()}>
          {t('branchImport')}</button>
        <input ref={fileRef} type="file" hidden onChange={e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (f && window.confirm(t('backupHint')))
            run(async () => {
              const buf = new Uint8Array(await f.arrayBuffer());
              let bin = ''; for (let i = 0; i < buf.length; i += 8192)
                bin += String.fromCharCode(...buf.subarray(i, i + 8192));
              return call('backup.restore', { contentBase64: btoa(bin), filename: f.name });
            }, load);
        }} />
        <input ref={branchRef} type="file" hidden onChange={e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (f && window.confirm(t('backupHint'))) run(async () => {
            const content = await f.text();
            return call('branch.import', { content, passphrase: branchPass });
          }, load);
        }} />
      </div>
      <div className="form-grid mt">
        <label className="form-field"><span>{t('branchExport')} / {t('branchImport')} — {ctx.lang === 'bn' ? 'শাখা' : 'Branch'}</span>
          <RefPicker entity="branches" value={branchId} onChange={setBranchId} /></label>
        <label className="form-field"><span>{t('password')} (8+)</span>
          <input type="password" className="input" value={branchPass}
            onChange={e => setBranchPass(e.target.value)} /></label>
      </div>
      <h3 className="mt">{t('backups')}</h3>
      {loading ? <Spinner /> : loadError ? <ErrorBox msg={loadError} onRetry={load} />
        : backups.length === 0 ? <Empty /> : (
        <div className="table-scroll"><table className="table">
          <thead><tr><th>{t('backup')}</th><th>{t('date')}</th><th>{t('total')}</th><th /></tr></thead>
          <tbody>{backups.map((b, i) => (
            <tr key={b.id ?? b.path ?? i}>
              <td className="strong">{b.filename ?? b.name ?? b.path ?? `#${i + 1}`}</td>
              <td>{ctx.date(b.created_at ?? b.createdAt ?? b.date)}</td>
              <td>{(b.size_bytes ?? b.size) ? `${ctx.n(Math.round(Number(b.size_bytes ?? b.size) / 1024))} ${ctx.lang === 'bn' ? 'কেবি' : 'KB'}` : '—'}</td>
              <td className="actions-col">
                <button className="btn ghost small" disabled={busy || app.readOnly}
                  onClick={() => { if (window.confirm(t('backupHint')))
                    run(() => call('backup.restore', { id: b.id, filename: b.filename }), load); }}>
                  {t('restore')}</button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function Lan() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const [status, setStatus] = useState<Row | null>(null);
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setStatus(await callAny(['lan.status', 'system.lanStatus'], {})); }
    catch { setStatus({ mode: app.status?.mode ?? 'standalone' }); }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const run = async (methods: string[], params: Row = {}) => {
    setBusy(true);
    try { await callAny(methods, params); app.toast(t('saved')); await load(); await app.refreshStatus(); }
    catch (e: any) { app.toast(e.message || t('error'), 'err'); }
    setBusy(false);
  };
  const mode = String(status?.mode ?? app.status?.mode ?? 'standalone');

  return (
    <section className="card pad">
      <h3>{t('lan')}</h3>
      <p className="muted">{t('lanHint')}</p>
      <dl className="detail-grid">
        <div><dt>{t('mode')}</dt><dd>{t(mode as any) ?? mode}</dd></div>
        <div><dt>{t('status')}</dt><dd>{status?.connected || mode !== 'standalone' ? t('connected') : t('standalone')}</dd></div>
        <div><dt>{t('hostAddress')}</dt><dd>{status?.hostUrl ?? status?.host ?? status?.address ?? '—'}</dd></div>
        <div><dt>{t('port')}</dt><dd>{ctx.n(status?.port ?? 47822)}</dd></div>
        {status?.clients !== undefined && <div><dt>{t('client')}</dt><dd>{ctx.n(status.clients)}</dd></div>}
        {status?.latencyMs != null && <div><dt>{t('latency')}</dt><dd>{ctx.n(status.latencyMs)}{ctx.lang === 'bn' ? ' মি.সে.' : ' ms'}</dd></div>}
      </dl>
      <div className="quick-row mt">
        {mode !== 'host'
          ? <button className="btn primary" disabled={busy || app.readOnly}
              onClick={() => run(['lan.startHost', 'lan.host'], { port: 47822 })}>{t('startHost')}</button>
          : <button className="btn danger" disabled={busy || app.readOnly}
              onClick={() => run(['lan.stopHost'])}>{t('stopHost')}</button>}
        <button className="btn ghost" disabled={busy} onClick={load}><RefreshCw size={15} />{t('refresh')}</button>
      </div>
      <div className="form-grid mt">
        <label className="form-field"><span>{t('hostAddress')}</span>
          <input className="input" placeholder="192.168.0.10" value={host} onChange={e => setHost(e.target.value)} /></label>
      </div>
      <div className="quick-row">
        <button className="btn primary" disabled={busy || !host.trim() || app.readOnly}
          onClick={() => {
            const h = host.trim();
            if (!/^[a-zA-Z0-9.-]+$/.test(h) || h.startsWith('.') || h.includes('..')) {
              app.toast(t('invalidHost'), 'err'); return;
            }
            run(['lan.connect'], { host: h, address: h, port: 47822 });
          }}>{t('connectClient')}</button>
        {mode === 'client' && <button className="btn ghost" disabled={busy || app.readOnly}
          onClick={() => run(['lan.disconnect'])}>{t('disconnect')}</button>}
      </div>
    </section>
  );
}

function About() {
  const ctx = useLang(); const { t } = ctx; const app = useApp();
  const lic: Row = app.status?.license ?? {};
  return (
    <section className="card pad about-card">
      <MerqoLockup size={72} />
      <h3>{t('appName')}</h3>
      <p className="muted">{t('aboutText')}</p>
      <dl className="detail-grid">
        <div><dt>{t('productOf')}</dt><dd>MERQO Online</dd></div>
        <div><dt>{t('owner')}</dt><dd>Shohan Khan</dd></div>
        <div><dt>{t('developer')}</dt><dd>Shohan Khan · helloiamshohan@gmail.com</dd></div>
        <div><dt>{t('contact')}</dt><dd>merqoonline@gmail.com</dd></div>
        <div><dt>{t('version')}</dt><dd>{ctx.lang === 'bn' ? bnDigits(String(app.status?.version ?? '—')) : (app.status?.version ?? '—')}</dd></div>
        <div><dt>{t('license')}</dt><dd>{app.status?.licensed
          ? `${lic.type === 'lifetime' || !lic.expiresAt ? t('lifetime') : `${t('expires')}: ${ctx.date(lic.expiresAt)}`}`
          : t('notLicensed')}</dd></div>
        {(lic.instituteName ?? lic.businessName) &&
          <div><dt>{t('licensedTo')}</dt><dd>{lic.instituteName ?? lic.businessName}</dd></div>}
      </dl>
      <p className="muted small">© {ctx.n(new Date().getFullYear())} MERQO Online. {t('allRights')}</p>
    </section>
  );
}
