import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard, UserPlus, Users, BookOpen, FileQuestion, Wallet, LibraryBig,
  Building2, BarChart3, Settings as SettingsIcon, Search, Languages, Command,
  LogOut, ChevronLeft, ChevronRight, Menu, X, ClipboardCheck, PenLine, Timer,
  CalendarRange, Printer, AlertTriangle, Copy, Upload, GraduationCap,
} from 'lucide-react';
import { ApiError, bridgeAvailable, call, callAny, listEntity, rowLabel, setToken, getToken, type Row } from './api';
import { useLang, type TKey } from './i18n';
import { ENTITIES } from '../shared/entities';
import CrudPage from './components/CrudPage';
import Dashboard from './pages/Dashboard';
import Admin from './pages/Admin';
import { AttendanceGrid, MarksEntry, McqRunner, FeeCollection, RoutineGrid, Reports, PrintStudio } from './pages/Special';
import { Ctx, ToastHost, Spinner, entityByKey, entityLabel, clearRefCache } from './components/ui';
import { MerqoLockup, MerqoMark, BusinessLogo } from './components/brand';

interface NavItem { page: string; labelKey?: TKey; entity?: string; icon?: React.ReactNode }
interface NavGroup { module: string; labelKey: TKey; icon: React.ReactNode; items: NavItem[] }

const ent = (key: string): NavItem => ({ page: key, entity: key });
const NAV: NavGroup[] = [
  { module: 'dashboard', labelKey: 'dashboard', icon: <LayoutDashboard size={18} />,
    items: [{ page: 'dashboard', labelKey: 'dashboard' }] },
  { module: 'admission', labelKey: 'admission', icon: <UserPlus size={18} />,
    items: [ent('enquiries'), ent('enrollments'), { page: 'feeCollection', labelKey: 'feeCollection', icon: <Wallet size={15} /> }] },
  { module: 'people', labelKey: 'people', icon: <Users size={18} />,
    items: [ent('students'), ent('teachers'), ent('staff'), ent('guardians'), ent('leave')] },
  { module: 'academic', labelKey: 'academic', icon: <BookOpen size={18} />,
    items: [ent('courses'), ent('subjects'), ent('chapters'), ent('batches'),
      { page: 'routineGrid', labelKey: 'routineGrid', icon: <CalendarRange size={15} /> }, ent('routines'),
      { page: 'attendanceGrid', labelKey: 'attendanceGrid', icon: <ClipboardCheck size={15} /> }, ent('attendance'),
      ent('sessions'), ent('departments'), ent('levels'), ent('classrooms'),
      ent('assignments'), ent('submissions'), ent('materials')] },
  { module: 'exam', labelKey: 'exam', icon: <FileQuestion size={18} />,
    items: [ent('exams'), { page: 'marksEntry', labelKey: 'marksEntry', icon: <PenLine size={15} /> }, ent('marks'),
      ent('questions'), ent('papers'), ent('mcqTests'),
      { page: 'mcqRunner', labelKey: 'mcqRunner', icon: <Timer size={15} /> }, ent('mcqAttempts'), ent('gradeScales')] },
  { module: 'finance', labelKey: 'finance', icon: <Wallet size={18} />,
    items: [{ page: 'feeCollection', labelKey: 'feeCollection', icon: <Wallet size={15} /> },
      ent('feeStructures'), ent('invoices'), ent('payments'), ent('accounts'), ent('expenses'), ent('payroll')] },
  { module: 'library', labelKey: 'library', icon: <LibraryBig size={18} />,
    items: [ent('books'), ent('bookIssues')] },
  { module: 'admin', labelKey: 'admin', icon: <Building2 size={18} />,
    items: [ent('institutes'), ent('branches'), ent('certificates'), ent('notices'), ent('events'),
      { page: 'printStudio', labelKey: 'printStudio', icon: <Printer size={15} /> }] },
  { module: 'reports', labelKey: 'reports', icon: <BarChart3 size={18} />,
    items: [{ page: 'reports', labelKey: 'reports' }] },
  { module: 'settings', labelKey: 'settings', icon: <SettingsIcon size={18} />,
    items: [{ page: 'settings', labelKey: 'settings' }] },
];

type Phase = 'loading' | 'bridge-error' | 'setup' | 'activation' | 'login' | 'app';

export default function App() {
  const ctx = useLang(); const { t, lang, setLang } = ctx;
  const [phase, setPhase] = useState<Phase>('loading');
  const [status, setStatus] = useState<Row>({});
  const [me, setMe] = useState<Row>({});
  const [page, setPage] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('merqo-cm.nav') === 'collapsed'; } catch { return false; }
  });
  const [mobileNav, setMobileNav] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQ, setPaletteQ] = useState('');
  const [paletteIdx, setPaletteIdx] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<Row[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<any>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts(ts => [...ts.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts(ts => ts.filter(x => x.id !== id)), 4200);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('merqo-cm.nav', next ? 'collapsed' : 'expanded'); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Ctrl/Cmd+K command palette, Ctrl/Cmd+B collapsible navigation.
  useEffect(() => {
    if (phase !== 'app') return;
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'k') {
        e.preventDefault();
        setPaletteQ(''); setPaletteIdx(0); setPaletteOpen(open => !open);
      } else if (k === 'b') {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [phase, toggleCollapsed]);

  const institute: Row | null = status.institute ?? status.business ?? status.instituteProfile ?? null;
  const demo = !!(status.demo || status.readOnly);
  const modules: Record<string, boolean> = useMemo(() => {
    const m = status.modules ?? status.settings?.modules ?? {};
    return typeof m === 'object' && m ? m : {};
  }, [status]);

  const can = useCallback((module: string, action = 'view') => {
    const perms = me?.permissions;
    if (!perms) return true; // server remains authoritative (RBAC fail-closed there)
    const role = String(me?.roleName ?? me?.role_name ?? me?.role ?? '').toLowerCase();
    if (role.includes('admin') || role.includes('owner') || role.includes('super')) return true;
    try {
      const p = typeof perms === 'string' ? JSON.parse(perms) : perms;
      if (Array.isArray(p)) return p.includes('*') || p.includes(`${module}:*`) || p.includes(`${module}:${action}`)
        || p.includes(`${module}.${action}`) || p.includes(module);
      const list = p[module] ?? p['*'];
      if (!list) return false;
      return list.includes('*') || list.includes(action) || list.includes('manage') || list.includes('view');
    } catch { return true; }
  }, [me]);

  const bootstrap = useCallback(async () => {
    if (!bridgeAvailable()) { setPhase('bridge-error'); return; }
    setPhase('loading');
    try {
      const st: Row = await callAny(['system.status', 'system.health', 'auth.status'], {});
      setStatus(st ?? {});
      // Service license gate blocks everything except public methods, so
      // activation comes before setup/login (demo needs no activation).
      if (st?.licensed === false && !st?.demo) { setPhase('activation'); return; }
      const needsSetup = st?.needsSetup === true || st?.setupComplete === false;
      if (needsSetup) { setPhase('setup'); return; }
      if (st?.user || st?.me) { setMe(st.user ?? st.me); setPhase('app'); return; }
      if (getToken()) {
        try {
          const res: any = await call('auth.me', {});
          setMe(res?.user ?? res);
          if (res?.institute) setStatus(prev => ({ ...prev, institute: res.institute, modules: res.modules ?? prev.modules, demo: res.demo ?? prev.demo, readOnly: res.readOnly ?? prev.readOnly }));
          setPhase('app'); return;
        }
        catch { setToken(null); }
      }
      if (st?.demo) {
        // Demo build: try an automatic demo session, else show login.
        try {
          const res: any = await callAny(['auth.demoLogin', 'auth.login'], { username: 'demo', password: 'demo' });
          if (res?.token) setToken(res.token);
          setMe(res?.user ?? res ?? { name: 'Demo', role: 'admin' });
          setPhase('app'); return;
        } catch { /* fall to login */ }
      }
      setPhase('login');
    } catch (e: any) {
      if (e instanceof ApiError && e.code === 'BRIDGE_UNAVAILABLE') setPhase('bridge-error');
      else { toast(e.message || t('error'), 'err'); setPhase('login'); }
    }
  }, []); // eslint-disable-line

  useEffect(() => { bootstrap(); }, [bootstrap]);

  const refreshStatus = useCallback(async () => {
    try {
      const st: Row = await callAny(['system.status', 'system.health'], {});
      setStatus(prev => ({ ...prev, ...st }));
      // module toggles may live in settings
      try {
        const s: any = await call('settings.get', {});
        if (s?.modules) setStatus(prev => ({ ...prev, modules: s.modules }));
      } catch { /* optional */ }
    } catch { /* keep current */ }
  }, []);

  const nav = useCallback((p: string) => { setPage(p); setMobileNav(false); }, []);

  const logout = async () => {
    try { await call('auth.logout', {}); } catch { /* session gone */ }
    setToken(null); setMe({}); clearRefCache(); setPhase('login');
  };

  const runSearch = (q: string) => {
    setSearchQ(q);
    clearTimeout(searchTimer.current);
    if (!q.trim()) { setSearchResults([]); setSearchOpen(false); return; }
    setSearchOpen(true); setSearching(true);
    searchTimer.current = setTimeout(async () => {
      try {
        let results: Row[] = [];
        try {
          const res: any = await callAny(['search.global', 'global.search', 'search'], { query: q, q, search: q });
          results = Array.isArray(res) ? res : res?.results ?? res?.rows ?? [];
          // grouped shape {students:[...], courses:[...]}
          if (!results.length && res && typeof res === 'object') {
            for (const [k, v] of Object.entries(res)) {
              if (Array.isArray(v)) for (const r of v as Row[]) results.push({ ...r, _entity: k });
            }
          }
        } catch { /* fallback below */ }
        if (!results.length) {
          const targets = ['students', 'teachers', 'courses', 'batches', 'invoices', 'enquiries'];
          const found = await Promise.all(targets.map(async e => {
            try {
              const { rows } = await listEntity(e, { page: 1, pageSize: 5, search: q });
              return rows.map(r => ({ ...r, _entity: e }));
            } catch { return []; }
          }));
          results = found.flat();
        }
        setSearchResults(results.slice(0, 20));
      } catch { setSearchResults([]); }
      setSearching(false);
    }, 300);
  };

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const pageTitle = useMemo(() => {
    const e = entityByKey(page);
    if (e) return entityLabel(e, lang);
    const item = NAV.flatMap(g => g.items).find(i => i.page === page);
    return item?.labelKey ? t(item.labelKey) : t('dashboard');
  }, [page, lang]); // eslint-disable-line

  const appCtx = useMemo(() => ({
    me, institute, status, nav, toast, can, refreshStatus, modules,
    demo, readOnly: demo,
  }), [me, institute, status, nav, toast, can, refreshStatus, modules, demo]);

  if (phase === 'loading') {
    return <div className="auth-wrap"><div className="auth-card center">
      <MerqoLockup size={64} /><Spinner /></div><ToastHost toasts={toasts} /></div>;
  }
  if (phase === 'bridge-error') {
    return (
      <div className="auth-wrap"><div className="auth-card center">
        <MerqoLockup size={64} />
        <AlertTriangle size={30} className="warn-icon" />
        <h2>{t('bridgeError')}</h2>
        <p className="muted">{t('bridgeErrorSub')}</p>
        <button className="btn primary" onClick={bootstrap}>{t('retry')}</button>
        <AuthFooter />
      </div><ToastHost toasts={toasts} /></div>
    );
  }
  if (phase === 'setup') return <SetupScreen status={status} toast={toast} onDone={bootstrap} />;
  if (phase === 'activation') return <ActivationScreen status={status} toast={toast} onDone={bootstrap} />;
  if (phase === 'login') {
    return <LoginScreen status={status} institute={institute} toast={toast}
      onDone={async (user: Row) => { setMe(user); await refreshStatus(); setPhase('app'); }} />;
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('greetingMorning') : hour < 17 ? t('greetingAfternoon') : t('greetingEvening');
  const visibleNav = NAV.filter(g => modules[g.module] !== false && can(g.module));

  const renderPage = () => {
    switch (page) {
      case 'dashboard': return <Dashboard />;
      case 'attendanceGrid': return <AttendanceGrid />;
      case 'marksEntry': return <MarksEntry />;
      case 'mcqRunner': return <McqRunner />;
      case 'feeCollection': return <FeeCollection />;
      case 'routineGrid': return <RoutineGrid />;
      case 'reports': return <Reports />;
      case 'printStudio': return <PrintStudio />;
      case 'settings': return <Admin />;
      default: {
        const e = entityByKey(page);
        return e ? <CrudPage key={e.key} entity={e} /> : <Dashboard />;
      }
    }
  };

  const commands = (() => {
    const seen = new Set<string>();
    const out: { id: string; label: string; group: string; icon?: React.ReactNode; run: () => void }[] = [];
    for (const group of visibleNav) {
      for (const item of group.items) {
        if (seen.has(item.page)) continue;
        seen.add(item.page);
        const e = item.entity ? entityByKey(item.entity) : undefined;
        out.push({
          id: `page:${item.page}`,
          label: e ? entityLabel(e, lang) : t(item.labelKey!),
          group: t(group.labelKey),
          icon: item.icon ?? group.icon,
          run: () => nav(item.page),
        });
      }
    }
    out.push(
      { id: 'action:language', label: lang === 'en' ? 'বাংলা' : 'English',
        group: t('language'), icon: <Languages size={15} />,
        run: () => setLang(lang === 'en' ? 'bn' : 'en') },
      { id: 'action:nav', label: collapsed ? t('expand') : t('collapse'),
        group: t('commandPalette'), icon: collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />,
        run: toggleCollapsed },
      { id: 'action:logout', label: t('logout'), group: t('profile'),
        icon: <LogOut size={15} />, run: () => { void logout(); } },
    );
    const q = paletteQ.trim().toLowerCase();
    return q ? out.filter(c => c.label.toLowerCase().includes(q)
      || c.group.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) : out;
  })();
  const runCommand = (i: number) => {
    const cmd = commands[i];
    if (!cmd) return;
    setPaletteOpen(false); setPaletteQ('');
    cmd.run();
  };

  return (
    <Ctx.Provider value={appCtx}>
      <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
        {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)} />}
        <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
          <div className="side-head">
            <BusinessLogo logo={institute?.logoDataUrl ?? institute?.logo ?? status.logoDataUrl} name={institute?.name ?? 'MERQO'} size={collapsed ? 38 : 46} />
            {!collapsed && (
              <div className="side-identity">
                <strong title={institute?.name}>{institute?.name ?? t('appName')}</strong>
                <small>{greeting}{me?.name || me?.username ? `, ${me.name ?? me.username}` : ''}</small>
              </div>
            )}
            <button className="icon-btn side-close" onClick={() => setMobileNav(false)} aria-label={t('close')}>
              <X size={18} /></button>
          </div>

          <nav className="side-nav">
            {visibleNav.map(group => (
              <div key={group.module} className="nav-group">
                {!collapsed && <p className="nav-group-label">{group.icon}{t(group.labelKey)}</p>}
                {group.items.map(item => {
                  const e = item.entity ? entityByKey(item.entity) : undefined;
                  const label = e ? entityLabel(e, lang) : t(item.labelKey!);
                  return (
                    <button key={item.page + label}
                      className={`nav-item ${page === item.page ? 'sel' : ''}`}
                      title={collapsed ? label : undefined}
                      onClick={() => nav(item.page)}>
                      {collapsed ? (item.icon ?? group.icon) : item.icon}
                      {!collapsed && <span>{label}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="side-foot">
            {collapsed
              ? <MerqoMark size={34} />
              : <MerqoLockup size={36} sub="MERQO COACHING MANAGEMENT SUITE" />}
            <button className="icon-btn collapse-btn"
              aria-label={collapsed ? t('expand') : t('collapse')}
              title={collapsed ? t('expand') : t('collapse')}
              onClick={toggleCollapsed}>
              {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            </button>
          </div>
        </aside>

        <div className="main-col">
          <header className="topbar">
            <button className="icon-btn menu-btn" onClick={() => setMobileNav(true)} aria-label="Menu">
              <Menu size={20} /></button>
            <h1 className="top-title">{pageTitle}</h1>
            <div className="global-search" ref={searchBoxRef}>
              <Search size={16} />
              <input className="input" placeholder={t('searchAll')} value={searchQ}
                onChange={e => runSearch(e.target.value)}
                onFocus={() => { if (searchQ) setSearchOpen(true); }} />
              {searchOpen && (
                <div className="search-menu">
                  {searching ? <p className="muted pad-sm">{t('searching')}</p>
                    : searchResults.length === 0 ? <p className="muted pad-sm">{t('searchNoResult')}</p>
                    : searchResults.map((r, i) => {
                      const e = entityByKey(r._entity ?? r.entity ?? r.type ?? '');
                      return (
                        <button key={i} className="search-item" onClick={() => {
                          if (e) nav(e.key);
                          setSearchOpen(false); setSearchQ('');
                        }}>
                          <span>{r.name ?? r.title ?? rowLabel(r)}</span>
                          <small>{e ? entityLabel(e, lang) : (r._entity ?? '')}
                            {r.phone ? ` · ${r.phone}` : ''}{r.roll ? ` · ${r.roll}` : ''}</small>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
            <div className="top-actions">
              <button className="btn ghost small palette-btn" title={t('commandPalette')}
                onClick={() => { setPaletteQ(''); setPaletteIdx(0); setPaletteOpen(true); }}>
                <Command size={15} /><kbd>Ctrl K</kbd></button>
              <button className="btn ghost small lang-btn" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
                title={t('language')}>
                <Languages size={15} />{lang === 'en' ? 'বাংলা' : 'English'}</button>
              <div className="user-chip" title={me?.username ?? ''}>
                <span className="avatar"><GraduationCap size={16} /></span>
                <span className="user-text">
                  <strong>{me?.name ?? me?.fullName ?? me?.username ?? t('profile')}</strong>
                  <small>{me?.roleName ?? me?.role_name ?? me?.role ?? ''}</small>
                </span>
              </div>
              <button className="icon-btn" onClick={logout} title={t('logout')} aria-label={t('logout')}>
                <LogOut size={18} /></button>
            </div>
          </header>

          {demo && <div className="demo-banner" role="note">{t('demoBanner')}</div>}
          <main className="content">{renderPage()}</main>
          <footer className="app-footer">
            <span>Merqo CM · {t('appName')}</span>
            <span>{t('productOf')} · Shohan Khan · merqoonline@gmail.com</span>
          </footer>
        </div>
      </div>
      {paletteOpen && (
        <div className="modal-backdrop palette-backdrop" role="dialog" aria-modal="true"
          aria-label={t('commandPalette')} onClick={() => setPaletteOpen(false)}>
          <div className="modal palette" onClick={e => e.stopPropagation()}>
            <div className="palette-input">
              <Search size={18} />
              <input autoFocus value={paletteQ} placeholder={t('searchAll')}
                aria-label={t('commandPalette')}
                onChange={e => { setPaletteQ(e.target.value); setPaletteIdx(0); }}
                onKeyDown={e => {
                  if (e.key === 'Escape') setPaletteOpen(false);
                  else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPaletteIdx(i => Math.min(i + 1, Math.max(commands.length - 1, 0)));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPaletteIdx(i => Math.max(i - 1, 0));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    runCommand(paletteIdx);
                  }
                }} />
              <button className="icon-btn" aria-label={t('close')}
                onClick={() => setPaletteOpen(false)}><X size={17} /></button>
            </div>
            <div className="palette-list" role="listbox" aria-label={t('commandPalette')}>
              {commands.length === 0
                ? <p className="muted pad-sm">{t('searchNoResult')}</p>
                : commands.map((c, i) => (
                  <button key={c.id} role="option" aria-selected={i === paletteIdx}
                    className={`palette-item ${i === paletteIdx ? 'sel' : ''}`}
                    onMouseEnter={() => setPaletteIdx(i)}
                    onClick={() => runCommand(i)}>
                    {c.icon}<span>{c.label}</span><small>{c.group}</small>
                  </button>
                ))}
            </div>
            <p className="palette-hint">{t('paletteHint')}</p>
          </div>
        </div>
      )}
      <ToastHost toasts={toasts} />
    </Ctx.Provider>
  );
}

function AuthFooter() {
  const { t } = useLang();
  return <p className="auth-foot">{t('productOf')} · Shohan Khan · merqoonline@gmail.com</p>;
}

function LoginScreen({ status, institute, toast, onDone }: any) {
  const { t, lang, setLang } = useLang();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res: any = await call('auth.login', { username: username.trim(), password });
      if (res?.token) setToken(res.token);
      onDone(res?.user ?? res ?? { username });
    } catch (err: any) { setError(err.message || t('error')); }
    setBusy(false);
  };
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          {(institute?.logoDataUrl ?? institute?.logo)
            ? <BusinessLogo logo={institute.logoDataUrl ?? institute.logo} name={institute.name} size={58} />
            : <MerqoLockup size={58} />}
          {institute?.name && <h2>{institute.name}</h2>}
        </div>
        <h2>{t('welcomeBack')}</h2>
        <p className="muted">{t('loginSub')}</p>
        {status?.demo && <p className="demo-note">{t('demoBanner')}</p>}
        <label className="form-field"><span>{t('username')}</span>
          <input className="input" autoFocus value={username} onChange={e => setUsername(e.target.value)} required /></label>
        <label className="form-field"><span>{t('password')}</span>
          <input type="password" className="input" value={password} onChange={e => setPassword(e.target.value)} required /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? t('loading') : t('login')}</button>
        <button type="button" className="link-btn center" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}>
          <Languages size={14} /> {lang === 'en' ? 'বাংলা' : 'English'}</button>
        <AuthFooter />
      </form>
    </div>
  );
}

function SetupScreen({ status, toast, onDone }: any) {
  const { t, lang, setLang, opt } = useLang();
  const [form, setForm] = useState<Row>({
    name: '', category: 'Academic Coaching', owner_name: '', phone: '', email: '', address: '',
    adminName: '', username: 'admin', password: '', seedDemo: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: any) => setForm({ ...form, [k]: v });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    const payload = {
      // Service setup contract is flat: instituteName/ownerName/username/password.
      instituteName: form.name, name: form.name, ownerName: form.owner_name,
      category: form.category, phone: form.phone, email: form.email, address: form.address,
      language: lang,
      institute: { name: form.name, category: form.category, owner_name: form.owner_name,
        phone: form.phone, email: form.email, address: form.address },
      admin: { name: form.adminName || form.owner_name, username: form.username, password: form.password },
      username: form.username, password: form.password,
      seedDemo: !!form.seedDemo, demo: !!form.seedDemo, sampleData: !!form.seedDemo,
    };
    try {
      const res: any = await callAny(
        ['system.setup', 'system.setupInstitute', 'system.setupBusiness', 'setup.create'], payload);
      if (res?.token) setToken(res.token);
      toast(t('saved'));
      onDone();
    } catch (err: any) { setError(err.message || t('error')); }
    setBusy(false);
  };
  const categories = entityByKey('institutes')!.fields.find(f => f.key === 'category')!.options!;
  return (
    <div className="auth-wrap">
      <form className="auth-card wide" onSubmit={submit}>
        <div className="auth-brand"><MerqoLockup size={58} /></div>
        <h2>{t('setup')}</h2>
        <p className="muted">{t('setupSub')}</p>
        <div className="form-grid">
          <label className="form-field span2"><span>{t('instituteName')} *</span>
            <input className="input" autoFocus required value={form.name} onChange={e => set('name', e.target.value)} /></label>
          <label className="form-field"><span>{lang === 'bn' ? 'ধরন' : 'Category'}</span>
            <select className="input" value={form.category} onChange={e => set('category', e.target.value)}>
              {categories.map(c => <option key={c} value={c}>{opt(c)}</option>)}
            </select></label>
          <label className="form-field"><span>{t('ownerName')} *</span>
            <input className="input" required value={form.owner_name} onChange={e => set('owner_name', e.target.value)} /></label>
          <label className="form-field"><span>{lang === 'bn' ? 'মোবাইল' : 'Phone'}</span>
            <input className="input" type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} /></label>
          <label className="form-field"><span>{lang === 'bn' ? 'ইমেইল' : 'Email'}</span>
            <input className="input" type="email" value={form.email} onChange={e => set('email', e.target.value)} /></label>
          <label className="form-field span2"><span>{lang === 'bn' ? 'ঠিকানা' : 'Address'}</span>
            <textarea className="input" rows={2} value={form.address} onChange={e => set('address', e.target.value)} /></label>
        </div>
        <h3>{t('adminAccount')}</h3>
        <div className="form-grid">
          <label className="form-field"><span>{t('fullName')}</span>
            <input className="input" value={form.adminName} onChange={e => set('adminName', e.target.value)} /></label>
          <label className="form-field"><span>{t('username')} *</span>
            <input className="input" required value={form.username} onChange={e => set('username', e.target.value)} /></label>
          <label className="form-field span2"><span>{t('password')} *</span>
            <input type="password" className="input" required minLength={6} value={form.password}
              onChange={e => set('password', e.target.value)} /></label>
        </div>
        <label className="seed-choice">
          <input type="checkbox" checked={form.seedDemo} onChange={e => set('seedDemo', e.target.checked)} />
          <span><strong>{t('seedDemo')}</strong><small>{t('seedDemoHint')}</small></span>
        </label>
        {!form.seedDemo && <p className="muted small">{t('startFresh')}</p>}
        {error && <p className="form-error">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? t('loading') : t('createInstitute')}</button>
        <button type="button" className="link-btn center" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}>
          <Languages size={14} /> {lang === 'en' ? 'বাংলা' : 'English'}</button>
        <AuthFooter />
      </form>
    </div>
  );
}

function ActivationScreen({ status, toast, onDone }: any) {
  const { t, lang, setLang } = useLang();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deviceToken = status?.deviceToken ?? status?.deviceId ?? status?.fingerprint ?? '';
  const fileRef = useRef<HTMLInputElement>(null);

  const activate = async () => {
    if (!key.trim()) { setError(t('required')); return; }
    setBusy(true); setError('');
    try {
      await callAny(['system.activate', 'license.activate'], { licenseKey: key.trim(), key: key.trim() });
      toast(t('saved'));
      onDone();
    } catch (e: any) { setError(e.message || t('error')); }
    setBusy(false);
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand"><MerqoLockup size={58} /></div>
        <h2>{t('activation')}</h2>
        <p className="muted">{t('activationSub')}</p>
        {deviceToken && (
          <div className="device-token">
            <span>{t('deviceToken')}</span>
            <code>{deviceToken}</code>
            <button className="btn ghost small" onClick={async () => {
              try { await navigator.clipboard.writeText(String(deviceToken)); toast(t('copied')); } catch { /* ignore */ }
            }}><Copy size={14} />{t('copy')}</button>
            <small>{t('deviceTokenHint')}</small>
          </div>
        )}
        <label className="form-field"><span>{t('licenseKey')}</span>
          <textarea className="input mono" rows={4} value={key} onChange={e => setKey(e.target.value)}
            placeholder="MERQ…" /></label>
        <div className="quick-row">
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>
            <Upload size={15} />{t('uploadKeyFile')}</button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) setKey((await f.text()).trim());
          }} />
        </div>
        {error && <p className="form-error">{error}</p>}
        <button className="btn primary block" disabled={busy} onClick={activate}>
          {busy ? t('loading') : t('activate')}</button>
        <button type="button" className="link-btn center" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}>
          <Languages size={14} /> {lang === 'en' ? 'বাংলা' : 'English'}</button>
        <AuthFooter />
      </div>
    </div>
  );
}

// Ensure every registered entity is reachable from nav (guard against drift).
export const NAV_ENTITY_KEYS = NAV.flatMap(g => g.items.map(i => i.entity).filter(Boolean));
export const UNREACHABLE_ENTITIES = ENTITIES.map(e => e.key).filter(k => !NAV_ENTITY_KEYS.includes(k));
