import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound, Lock, Unlock, ShieldCheck, ShieldX, Copy, Download, Search,
  RefreshCw, Upload, FileKey2, History, Languages, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import { useLicenseI18n } from './i18n';
import { MerqoLockup } from '../renderer/components/brand';

interface KeyStatus {
  hasKey: boolean; unlocked: boolean;
  publicKeyPem: string | null; createdAt: string | null; historyCount: number;
}
interface Payload {
  v?: number; licenseId?: string; instituteId?: string; businessId?: string;
  instituteName?: string; businessName?: string; ownerName?: string;
  deviceFingerprint?: string; deviceId?: string;
  type?: 'lifetime' | 'term'; issuedAt?: string; expiresAt?: string | null;
}
interface HistoryEntry extends Payload { licenseKey: string }

declare global {
  interface Window {
    licenseApi?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
    merqoLicense?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
    merqo?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
    api?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
  }
}
const bridge = () => window.licenseApi ?? window.merqoLicense ?? window.merqo ?? window.api;

async function invoke<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const b = bridge();
  if (!b?.invoke) throw new Error('BRIDGE_UNAVAILABLE');
  const res: any = await b.invoke(method, params);
  if (res && typeof res === 'object' && 'ok' in res) {
    if (res.ok) return res.data as T;
    throw new Error(typeof res.error === 'string' ? res.error : res.error?.message ?? 'Request failed');
  }
  return res as T;
}
async function invokeAny<T = any>(methods: string[], params: Record<string, unknown> = {}): Promise<T> {
  let last: any;
  for (const m of methods) {
    try { return await invoke<T>(m, params); }
    catch (e: any) {
      last = e;
      if (!/unknown|not found|unsupported|invalid method|not implemented/i.test(e.message ?? '')) throw e;
    }
  }
  throw last;
}

export default function App() {
  const { lang, setLang, t } = useLicenseI18n();
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [bridgeError, setBridgeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [form, setForm] = useState({
    instituteName: '', ownerName: '', instituteId: '', deviceToken: '',
    type: 'lifetime' as 'lifetime' | 'term', expiresAt: '',
  });
  const [generated, setGenerated] = useState<{ licenseKey: string; payload: Payload } | null>(null);
  const [validateKey, setValidateKey] = useState('');
  const [validateResult, setValidateResult] = useState<any>(null);
  const [historyQ, setHistoryQ] = useState('');

  const notify = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setMsg({ text, kind });
    setTimeout(() => setMsg(null), 5000);
  };

  const load = useCallback(async () => {
    if (!bridge()?.invoke) { setBridgeError(true); return; }
    try {
      const [s, h] = await Promise.all([
        invoke<KeyStatus>('key.status'),
        invokeAny<any>(['history.list', 'license.history']).catch(() => ({ entries: [] })),
      ]);
      setStatus(s);
      setHistory(Array.isArray(h) ? h : h?.entries ?? []);
      setBridgeError(false);
    } catch (e: any) {
      if (/BRIDGE_UNAVAILABLE/.test(e.message ?? '')) setBridgeError(true);
      else notify(e.message, 'err');
    }
  }, []); // eslint-disable-line
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e: any) { notify(e.message || 'Error', 'err'); }
    setBusy(false);
  };

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); notify(t('copied')); } catch { /* ignore */ }
  };
  const downloadKey = (key: string, name: string) => {
    const blob = new Blob([key + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MERQO-CM-License-${(name || 'institute').replace(/[^\w-]+/g, '-')}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const createKey = () => run(async () => {
    if (!pass) throw new Error(t('required'));
    if (pass !== pass2) throw new Error(t('passMismatch'));
    setStatus(await invoke<KeyStatus>('key.create', { passphrase: pass }));
    setPass(''); setPass2(''); notify(t('hasKey')); load();
  });
  const unlock = () => run(async () => {
    setStatus(await invoke<KeyStatus>('key.unlock', { passphrase: pass }));
    setPass(''); notify(t('unlocked')); load();
  });
  const lock = () => run(async () => {
    setStatus(await invoke<KeyStatus>('key.lock'));
    setGenerated(null); setHistory([]); notify(t('locked'));
  });
  const newId = () => run(async () => {
    const r: any = await invokeAny(['institute.newId', 'business.newId', 'license.newId']);
    setForm(f => ({ ...f, instituteId: r?.instituteId ?? r?.businessId ?? r?.id ?? '' }));
  });
  const issue = () => run(async () => {
    if (!form.instituteName.trim() || !form.ownerName.trim() || !form.deviceToken.trim()
      || (form.type === 'term' && !form.expiresAt)) throw new Error(t('required'));
    const r: any = await invokeAny(['license.generate', 'license.issue'], {
      instituteName: form.instituteName.trim(), businessName: form.instituteName.trim(),
      ownerName: form.ownerName.trim(),
      instituteId: form.instituteId.trim() || undefined,
      businessId: form.instituteId.trim() || undefined,
      deviceToken: form.deviceToken.trim(), deviceId: form.deviceToken.trim(),
      deviceFingerprint: form.deviceToken.trim(),
      type: form.type,
      expiresAt: form.type === 'term' ? new Date(form.expiresAt + 'T23:59:59').toISOString() : null,
    });
    setGenerated({ licenseKey: r.licenseKey ?? r.key, payload: r.payload ?? {} });
    notify(t('issued')); load();
  });
  const validate = () => run(async () => {
    const r: any = await invokeAny(['license.validate', 'license.verify'],
      { licenseKey: validateKey.trim(), key: validateKey.trim() });
    setValidateResult(r);
  });
  const importKey = (file: File) => run(async () => {
    // Replacing the signing key is destructive: confirm first, and tell the
    // backend the replacement was confirmed (it refuses otherwise).
    const confirmReplace = !!status?.hasKey;
    if (confirmReplace && !window.confirm(t('importReplace'))) return;
    const content = await file.text().catch(() => '');
    const r: any = await invokeAny(['key.import'], { path: (file as any).path ?? file.name, name: file.name, content, confirmReplace });
    if (r && typeof r === 'object' && 'hasKey' in r) setStatus(r);
    notify(t('hasKey')); load();
  });
  const exportKey = () => run(async () => {
    const r: any = await invokeAny(['key.export'], {});
    if (r?.content) {
      const blob = new Blob([r.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'merqo-cm-keystore-backup.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    notify(r?.path ? `${t('exportKey')}: ${r.path}` : t('exportKey'));
  });

  const filteredHistory = history.filter(h =>
    !historyQ || JSON.stringify(h).toLowerCase().includes(historyQ.toLowerCase()));

  if (bridgeError) {
    return (
      <div className="lic-wrap"><div className="lic-card center">
        <MerqoLockup size={64} sub="MERQO COACHING MANAGEMENT SUITE" />
        <AlertTriangle size={30} className="warn" />
        <p>{t('bridgeError')}</p>
        <button className="btn primary" onClick={load}>{t('refresh')}</button>
        <p className="muted small">{t('productOf')} · Shohan Khan · merqoonline@gmail.com</p>
      </div></div>
    );
  }

  return (
    <div className="lic-shell">
      <header className="lic-head">
        <MerqoLockup size={46} sub="MERQO COACHING MANAGEMENT SUITE" />
        <div className="lic-head-text">
          <h1>{t('title')}</h1>
          <p>{t('sub')}</p>
        </div>
        <button className="btn ghost" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}>
          <Languages size={15} />{t('language')}</button>
      </header>

      {msg && <div className={`lic-msg ${msg.kind}`}>
        {msg.kind === 'err' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}{msg.text}</div>}

      <main className="lic-grid">
        <section className="lic-card">
          <h2><KeyRound size={18} />{t('keyStatus')}</h2>
          {!status ? <p className="muted">{t('loading')}</p> : (
            <>
              <div className="lic-status">
                <span className={`badge ${status.hasKey ? 'ok' : 'warn'}`}>
                  {status.hasKey ? t('hasKey') : t('noKey')}</span>
                {status.hasKey && <span className={`badge ${status.unlocked ? 'ok' : 'bad'}`}>
                  {status.unlocked ? t('unlocked') : t('locked')}</span>}
                {status.createdAt && <span className="muted small">{status.createdAt.slice(0, 10)}</span>}
              </div>
              <p className="muted small">{t('passHint')}</p>
              {!status.unlocked && (
                <div className="form-grid">
                  <label className="form-field"><span>{t('passphrase')}</span>
                    <input type="password" className="input" value={pass}
                      onChange={e => setPass(e.target.value)} /></label>
                  {!status.hasKey && (
                    <label className="form-field"><span>{t('confirmPass')}</span>
                      <input type="password" className="input" value={pass2}
                        onChange={e => setPass2(e.target.value)} /></label>
                  )}
                </div>
              )}
              <div className="row-actions">
                {!status.hasKey
                  ? <button className="btn primary" disabled={busy} onClick={createKey}>
                      <KeyRound size={15} />{t('createKey')}</button>
                  : !status.unlocked
                    ? <button className="btn primary" disabled={busy || !pass} onClick={unlock}>
                        <Unlock size={15} />{t('unlock')}</button>
                    : <button className="btn ghost" disabled={busy} onClick={lock}>
                        <Lock size={15} />{t('lock')}</button>}
                <label className="btn ghost file-btn">
                  <Upload size={15} />{t('importKey')}
                  <input type="file" hidden onChange={e => {
                    const f = e.target.files?.[0]; e.target.value = '';
                    if (f) importKey(f);
                  }} />
                </label>
                {status.hasKey && <button className="btn ghost" disabled={busy} onClick={exportKey}>
                  <Download size={15} />{t('exportKey')}</button>}
                <button className="btn ghost" disabled={busy} onClick={load}>
                  <RefreshCw size={15} />{t('refresh')}</button>
              </div>
              {status.publicKeyPem && (
                <div className="pubkey">
                  <span>{t('publicKey')}</span>
                  <code>{status.publicKeyPem}</code>
                  <button className="btn ghost small" onClick={() => copy(status.publicKeyPem!)}>
                    <Copy size={13} />{t('copy')}</button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="lic-card">
          <h2><FileKey2 size={18} />{t('generate')}</h2>
          <div className="form-grid">
            <label className="form-field"><span>{t('instituteName')} *</span>
              <input className="input" value={form.instituteName}
                onChange={e => setForm({ ...form, instituteName: e.target.value })} /></label>
            <label className="form-field"><span>{t('ownerName')} *</span>
              <input className="input" value={form.ownerName}
                onChange={e => setForm({ ...form, ownerName: e.target.value })} /></label>
            <label className="form-field"><span>{t('instituteId')}</span>
              <span className="inline-field">
                <input className="input mono" value={form.instituteId}
                  onChange={e => setForm({ ...form, instituteId: e.target.value })} />
                <button className="btn ghost small" disabled={busy} onClick={newId}>{t('newId')}</button>
              </span></label>
            <label className="form-field"><span>{t('type')}</span>
              <select className="input" value={form.type}
                onChange={e => setForm({ ...form, type: e.target.value as any })}>
                <option value="lifetime">{t('lifetime')}</option>
                <option value="term">{t('term')}</option>
              </select></label>
            {form.type === 'term' && (
              <label className="form-field"><span>{t('expires')} *</span>
                <input type="date" className="input" value={form.expiresAt}
                  onChange={e => setForm({ ...form, expiresAt: e.target.value })} /></label>
            )}
            <label className="form-field span2"><span>{t('deviceToken')} *</span>
              <textarea className="input mono" rows={3} value={form.deviceToken}
                onChange={e => setForm({ ...form, deviceToken: e.target.value })} /></label>
          </div>
          <div className="row-actions">
            <button className="btn primary" disabled={busy || !status?.unlocked} onClick={issue}>
              <FileKey2 size={15} />{busy ? t('loading') : t('issue')}</button>
            {!status?.unlocked && <span className="muted small">{t('locked')}</span>}
          </div>
          {generated && (
            <div className="generated">
              <strong><CheckCircle2 size={16} />{t('issued')}
                {generated.payload.instituteName ?? generated.payload.businessName
                  ? ` — ${generated.payload.instituteName ?? generated.payload.businessName}` : ''}</strong>
              <code>{generated.licenseKey}</code>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => copy(generated.licenseKey)}>
                  <Copy size={13} />{t('copy')}</button>
                <button className="btn ghost small"
                  onClick={() => downloadKey(generated.licenseKey, form.instituteName)}>
                  <Download size={13} />{t('download')}</button>
              </div>
            </div>
          )}
        </section>

        <section className="lic-card">
          <h2><ShieldCheck size={18} />{t('validate')}</h2>
          <label className="form-field"><span>{t('validate')}</span>
            <textarea className="input mono" rows={4} value={validateKey}
              onChange={e => setValidateKey(e.target.value)} /></label>
          <div className="row-actions">
            <button className="btn primary" disabled={busy || !validateKey.trim()} onClick={validate}>
              {t('validateBtn')}</button>
          </div>
          {validateResult && (
            <div className={`validate-result ${validateResult.valid ? 'ok' : 'bad'}`}>
              {validateResult.valid ? <ShieldCheck size={20} /> : <ShieldX size={20} />}
              <div>
                <strong>{validateResult.valid ? t('valid') : t('invalid')}</strong>
                {validateResult.reason && <p className="muted small">{validateResult.reason}</p>}
                {validateResult.payload && (
                  <p className="small">
                    {validateResult.payload.instituteName ?? validateResult.payload.businessName ?? ''}
                    {validateResult.payload.ownerName ? ` · ${validateResult.payload.ownerName}` : ''}
                    {' · '}{validateResult.payload.type === 'lifetime' || !validateResult.payload.expiresAt
                      ? t('lifetime') : `${t('expires')}: ${String(validateResult.payload.expiresAt).slice(0, 10)}`}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="lic-card span2">
          <h2><History size={18} />{t('history')}
            <span className="muted small"> ({history.length})</span></h2>
          <div className="search-box">
            <Search size={15} />
            <input className="input" placeholder={t('searchHistory')} value={historyQ}
              onChange={e => setHistoryQ(e.target.value)} />
          </div>
          {!status?.unlocked ? <p className="muted">{t('historyLocked')}</p>
          : filteredHistory.length === 0 ? <p className="muted">{t('noHistory')}</p> : (
            <div className="table-scroll"><table className="table">
              <thead><tr>
                <th>{t('instituteName')}</th><th>{t('ownerName')}</th><th>{t('type')}</th>
                <th>{t('issuedAt')}</th><th>{t('device')}</th><th>{t('actions')}</th>
              </tr></thead>
              <tbody>
                {filteredHistory.map((h, i) => (
                  <tr key={h.licenseId ?? i}>
                    <td className="strong">{h.instituteName ?? h.businessName ?? '—'}
                      <small className="muted block mono">{h.instituteId ?? h.businessId ?? ''}</small></td>
                    <td>{h.ownerName ?? '—'}</td>
                    <td>{h.type === 'lifetime' || !h.expiresAt ? t('lifetime')
                      : `${t('term')} · ${String(h.expiresAt).slice(0, 10)}`}</td>
                    <td>{h.issuedAt ? String(h.issuedAt).slice(0, 10) : '—'}</td>
                    <td className="mono small">{String(h.deviceFingerprint ?? h.deviceId ?? '').slice(0, 16)}…</td>
                    <td className="actions-col">
                      <button className="btn ghost small" onClick={() => copy(h.licenseKey)}>
                        <Copy size={13} />{t('copy')}</button>
                      <button className="btn ghost small"
                        onClick={() => downloadKey(h.licenseKey, h.instituteName ?? h.businessName ?? '')}>
                        <Download size={13} />.txt</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      </main>

      <footer className="lic-foot">
        {t('productOf')} · Shohan Khan · helloiamshohan@gmail.com · merqoonline@gmail.com
      </footer>
    </div>
  );
}
