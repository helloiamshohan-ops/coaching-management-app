import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard, UserPlus, Users, BookOpen, FileQuestion, Wallet, LibraryBig,
  Building2, BarChart3, Settings as SettingsIcon, Search, Languages, Command,
  LogOut, ChevronRight, ClipboardCheck, PenLine, Timer,
  CalendarRange, Printer, AlertTriangle, Copy, Upload, GraduationCap,
  Eye, BadgeCheck, PanelLeftClose, PanelLeftOpen, WifiOff, DatabaseBackup,
  ShieldCheck, Keyboard, ClipboardList, UserRound, UsersRound, HeartHandshake,
  CalendarClock, BookMarked, Layers, DoorOpen, ListChecks, FileCheck2,
  NotebookPen, FolderOpen, FileText, Scale, Receipt, Landmark, Banknote,
  HandCoins, Award, Megaphone, CalendarDays, BookCopy, BookmarkCheck,
  MonitorPlay, ScrollText, Briefcase, Presentation, Shapes,
  MessageSquare, ScanBarcode, TrendingUp, LayoutGrid, Repeat, PiggyBank,
  Ticket, Share2, ArrowLeftRight, TicketCheck, ReceiptText, Store,
  ShoppingCart, BadgePercent, CircleHelp, UserCheck, FileSearch,
  type LucideIcon,
} from 'lucide-react';
import { ApiError, bridgeAvailable, call, callAny, listEntity, rowLabel, setToken, getToken, type Row } from './api';
import { useLang, type TKey } from './i18n';
import { ENTITIES } from '../shared/entities';
import CrudPage from './components/CrudPage';
import Dashboard from './pages/Dashboard';
import Admin from './pages/Admin';
import { AttendanceGrid, MarksEntry, McqRunner, FeeCollection, RoutineGrid, Reports, PrintStudio } from './pages/Special';
import { GuardianHub, ProgressReportPage, ExamDay, AcademicHub, AdmissionInsights, FinancePlans, OperationsHub, DataHealth } from './pages/GapPages';
import { GrowthHub } from './pages/GrowthPages';
import { Ctx, ToastHost, entityByKey, entityLabel, clearRefCache } from './components/ui';
import { MerqoLockup, MerqoMark, BusinessLogo, businessInitials } from './components/brand';

interface NavItem { page: string; labelKey?: TKey; entity?: string; icon: LucideIcon }
interface NavGroup { module: string; labelKey: TKey; items: NavItem[] }

const ent = (key: string, icon: LucideIcon): NavItem => ({ page: key, entity: key, icon });
/* Every item carries its own icon tile (ES nav-ic) — expanded and rail. */
const NAV: NavGroup[] = [
  { module: 'dashboard', labelKey: 'dashboard',
    items: [{ page: 'dashboard', labelKey: 'dashboard', icon: LayoutDashboard }] },
  { module: 'admission', labelKey: 'admission',
    items: [ent('enquiries', ClipboardList), ent('enrollments', UserPlus), ent('waitlist', ListChecks),
      ent('coupons', Ticket), ent('referrals', Share2), ent('trialClasses', MonitorPlay),
      ent('batchTransfers', ArrowLeftRight),
      { page: 'admissionInsights', labelKey: 'enquiryFunnel', icon: BarChart3 },
      { page: 'feeCollection', labelKey: 'feeCollection', icon: Wallet }] },
  { module: 'people', labelKey: 'people',
    items: [ent('students', GraduationCap), ent('teachers', Presentation),
      ent('staff', Briefcase), ent('guardians', HeartHandshake), ent('leave', CalendarClock),
      ent('leaveAllocations', CalendarDays),
      ent('alumni', Award)] },
  { module: 'academic', labelKey: 'academic',
    items: [ent('courses', BookOpen), ent('subjects', BookMarked), ent('chapters', ListChecks),
      ent('batches', UsersRound),
      { page: 'routineGrid', labelKey: 'routineGrid', icon: CalendarRange }, ent('routines', CalendarDays),
      { page: 'attendanceGrid', labelKey: 'attendanceGrid', icon: ClipboardCheck }, ent('attendance', UserRound),
      ent('sessions', CalendarClock), ent('departments', Building2), ent('levels', Layers),
      ent('classrooms', DoorOpen), ent('assignments', NotebookPen), ent('submissions', FileCheck2),
      ent('materials', FolderOpen), ent('classDiary', NotebookPen),
      ent('achievementBadges', Award), ent('feedbackResponses', MessageSquare),
      ent('doubtTickets', CircleHelp),
      { page: 'progressReport', labelKey: 'progressReport', icon: TrendingUp },
      { page: 'academicHub', labelKey: 'substitutionPlanner', icon: CalendarClock }] },
  { module: 'exam', labelKey: 'exam',
    items: [ent('exams', FileQuestion),
      { page: 'marksEntry', labelKey: 'marksEntry', icon: PenLine }, ent('marks', BarChart3),
      ent('questions', Shapes), ent('papers', FileText), ent('mcqTests', MonitorPlay),
      { page: 'mcqRunner', labelKey: 'mcqRunner', icon: Timer }, ent('mcqAttempts', ClipboardList),
      ent('gradeScales', Scale), ent('recheckRequests', FileSearch),
      { page: 'examDay', labelKey: 'examDay', icon: ScanBarcode }] },
  { module: 'finance', labelKey: 'finance',
    items: [{ page: 'feeCollection', labelKey: 'feeCollection', icon: Wallet },
      ent('feeStructures', Receipt), ent('invoices', ScrollText), ent('payments', HandCoins),
      ent('accounts', Landmark), ent('expenses', Banknote), ent('payroll', Users),
      { page: 'financePlans', labelKey: 'installments', icon: HandCoins },
      ent('scholarships', Award), ent('recurringExpenses', Repeat), ent('budgets', PiggyBank),
      ent('couponRedemptions', TicketCheck), ent('cheques', ReceiptText),
      ent('vendors', Store), ent('purchaseOrders', ShoppingCart),
      ent('discountApprovals', BadgePercent)] },
  { module: 'library', labelKey: 'library',
    items: [ent('books', BookCopy), ent('bookIssues', BookmarkCheck)] },
  { module: 'admin', labelKey: 'admin',
    items: [ent('institutes', Building2), ent('branches', Layers), ent('certificates', Award),
      ent('notices', Megaphone), ent('events', CalendarDays), ent('visitors', UserCheck),
      { page: 'guardianHub', labelKey: 'guardianHub', icon: MessageSquare },
      { page: 'operationsHub', labelKey: 'operationsHub', icon: LayoutGrid },
      { page: 'growthHub', labelKey: 'growthHub', icon: TrendingUp },
      { page: 'dataHealth', labelKey: 'dataHealth', icon: ShieldCheck },
      { page: 'printStudio', labelKey: 'printStudio', icon: Printer }] },
  { module: 'reports', labelKey: 'reports',
    items: [{ page: 'reports', labelKey: 'reports', icon: BarChart3 }] },
  { module: 'settings', labelKey: 'settings',
    items: [{ page: 'settings', labelKey: 'settings', icon: SettingsIcon }] },
];

type Phase = 'loading' | 'bridge-error' | 'boot-error' | 'setup' | 'activation' | 'login' | 'app';

export default function App() {
  const ctx = useLang(); const { t, lang, setLang } = ctx;
  const [phase, setPhase] = useState<Phase>('loading');
  const [bootError, setBootError] = useState('');
  const [status, setStatus] = useState<Row>({});
  const [me, setMe] = useState<Row>({});
  const [page, setPage] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('merqo-cm.nav') === 'collapsed'; } catch { return false; }
  });
  /* Fluid responsive (ES): auto icon-rail at <=1100px effective width
     (covers 1024 and 853 = 1280 @150% Windows scaling). */
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 1100);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth <= 1100);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const rail = collapsed || narrow;
  /* Rail tooltip is position:fixed (styles.css) so the nav scroll box
     can never clip it; anchored to the hovered/focused button. */
  const [railTip, setRailTip] = useState<{ label: string; top: number } | null>(null);
  const showRailTip = (e: React.SyntheticEvent, label: string) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setRailTip({ label, top: r.top + r.height / 2 });
  };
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
  const searchSeq = useRef(0);
  const [pendingSearch, setPendingSearch] = useState<{ page: string; q: string }>({ page: '', q: '' });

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
      const target = e.target as HTMLElement | null;
      const typing = !!target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (!typing && e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        toast(lang === 'bn'
          ? 'শর্টকাট: Ctrl+K কমান্ড, Ctrl+B নেভিগেশন, Ctrl+P প্রিন্ট স্টুডিও, Ctrl+F খুঁজুন'
          : 'Shortcuts: Ctrl+K commands, Ctrl+B navigation, Ctrl+P print studio, Ctrl+F search');
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'k') {
        e.preventDefault();
        setPaletteQ(''); setPaletteIdx(0); setPaletteOpen(open => !open);
      } else if (k === 'b') {
        e.preventDefault();
        toggleCollapsed();
      } else if (k === 'p') {
        e.preventDefault();
        setPage('printStudio');
      } else if (k === 'f') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
      }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [phase, toggleCollapsed, lang, toast]);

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
      if (Array.isArray(p)) return p.includes('*') || p.includes(`${module}:*`)
        || p.includes(`${module}:manage`) || p.includes(`${module}:${action}`)
        || p.includes(`${module}.${action}`)
        || (action === 'view' && p.includes(module));
      const entry = p[module] ?? p['*'];
      if (!entry) return false;
      if (entry === true) return true;
      const list = Array.isArray(entry) ? entry
        : typeof entry === 'object'
          ? Object.keys(entry).filter(k => entry[k] === true) : [];
      // 'view' alone never grants create/edit/delete (server is fail-closed;
      // the UI must not offer buttons that can only fail).
      return list.includes('*') || list.includes(action) || list.includes('manage')
        || (action === 'view' && list.length > 0);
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
      else { setBootError(e.message || t('error')); setPhase('boot-error'); }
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

  const nav = useCallback((p: string) => { setPendingSearch({ page: '', q: '' }); setPage(p); setRailTip(null); }, []);

  const logout = async () => {
    try { await call('auth.logout', {}); } catch { /* session gone */ }
    setToken(null); setMe({}); clearRefCache();
    setPage('dashboard'); setSearchQ(''); setSearchResults([]); setSearchOpen(false);
    setPaletteOpen(false); setPhase('login');
  };

  const runSearch = (q: string) => {
    setSearchQ(q);
    clearTimeout(searchTimer.current);
    if (!q.trim()) { setSearchResults([]); setSearchOpen(false); return; }
    setSearchOpen(true); setSearching(true);
    const seq = ++searchSeq.current;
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
        if (seq !== searchSeq.current) return;
        setSearchResults(results.slice(0, 20));
      } catch { if (seq === searchSeq.current) setSearchResults([]); }
      if (seq === searchSeq.current) setSearching(false);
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

  useEffect(() => {
    if (!paletteOpen) return;
    document.querySelector('.palette-item.active')
      ?.scrollIntoView({ block: 'nearest' });
  }, [paletteIdx, paletteOpen]);
  if (phase === 'loading') {
    return (
      <div className="auth">
        <div className="auth-loading">
          <MerqoLockup size={72} dark />
          <div className="spinner" role="status" aria-label={t('loading')} />
        </div>
        <ToastHost toasts={toasts} />
      </div>
    );
  }
  if (phase === 'bridge-error') {
    return (
      <AuthLayout tagline={t('tagline')}>
        <div className="page-eyebrow">{t('appName')}</div>
        <h1>{t('bridgeError')}</h1>
        <p className="auth-sub">{t('bridgeErrorSub')}</p>
        <div className="banner warn"><AlertTriangle size={16} />
          <span className="grow">{t('bridgeErrorSub')}</span></div>
        <button className="btn primary" onClick={bootstrap}>{t('retry')}</button>
        <ToastHost toasts={toasts} />
      </AuthLayout>
    );
  }
  if (phase === 'boot-error') {
    return (
      <AuthLayout tagline={t('tagline')}>
        <div className="page-eyebrow">{t('appName')}</div>
        <h1>{t('error')}</h1>
        <div className="banner warn"><AlertTriangle size={16} />
          <span className="grow">{bootError}</span></div>
        <button className="btn primary" onClick={bootstrap}>{t('retry')}</button>
        <ToastHost toasts={toasts} />
      </AuthLayout>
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
      case 'guardianHub': return <GuardianHub />;
      case 'progressReport': return <ProgressReportPage />;
      case 'examDay': return <ExamDay />;
      case 'academicHub': return <AcademicHub />;
      case 'admissionInsights': return <AdmissionInsights />;
      case 'financePlans': return <FinancePlans />;
      case 'operationsHub': return <OperationsHub />;
      case 'growthHub': return <GrowthHub />;
      case 'dataHealth': return <DataHealth />;
      case 'settings': return <Admin />;
      default: {
        const e = entityByKey(page);
        return e ? <CrudPage key={e.key} entity={e}
          initialSearch={pendingSearch.page === e.key ? pendingSearch.q : ''} /> : <Dashboard />;
      }
    }
  };

  const commands = (() => {
    const seen = new Set<string>();
    const out: { id: string; label: string; group: string; icon: LucideIcon; run: () => void }[] = [];
    for (const group of visibleNav) {
      for (const item of group.items) {
        if (seen.has(item.page)) continue;
        seen.add(item.page);
        const e = item.entity ? entityByKey(item.entity) : undefined;
        out.push({
          id: `page:${item.page}`,
          label: e ? entityLabel(e, lang) : t(item.labelKey!),
          group: group.module === 'dashboard' ? (lang === 'bn' ? 'ওভারভিউ' : 'Overview') : t(group.labelKey),
          icon: item.icon,
          run: () => nav(item.page),
        });
      }
    }
    const quick: [string, string, string, LucideIcon][] = [
      ['feeCollection', lang === 'bn' ? 'ফি নিন' : 'Collect Fee', 'collect fee payment', Wallet],
      ['attendanceGrid', lang === 'bn' ? 'হাজিরা নিন' : 'Take Attendance', 'attendance present absent', ClipboardCheck],
      ['guardianHub', lang === 'bn' ? 'বকেয়া তালিকা ও বার্তা কপি' : 'Defaulter Board & Copy Message', 'defaulter due copy message guardian', MessageSquare],
      ['examDay', lang === 'bn' ? 'আসন পরিকল্পনা ও বারকোড প্রবেশ' : 'Seat Plan & Barcode Entry', 'seat plan barcode admit duty omr', ScanBarcode],
      ['printStudio', lang === 'bn' ? 'প্রিন্ট স্টুডিও (Ctrl+P)' : 'Print Studio (Ctrl+P)', 'print admit marksheet', Printer],
      ['dataHealth', lang === 'bn' ? 'ডেটা স্বাস্থ্য পরীক্ষা' : 'Run Data Health Check', 'data health duplicate merge', ShieldCheck],
    ];
    for (const [pageId, label, keywords, icon] of quick) {
      if (!seen.has(pageId)) continue;
      out.push({ id: `action:${pageId}:${keywords}`, label,
        group: t('commandPalette'), icon, run: () => nav(pageId) });
    }
    out.push(
      { id: 'action:shortcuts', label: lang === 'bn' ? 'কীবোর্ড শর্টকাট (?)' : 'Keyboard Shortcuts (?)',
        group: t('commandPalette'), icon: Keyboard,
        run: () => toast(lang === 'bn'
          ? 'শর্টকাট: Ctrl+K কমান্ড, Ctrl+B নেভিগেশন, Ctrl+P প্রিন্ট স্টুডিও, Ctrl+F খুঁজুন'
          : 'Shortcuts: Ctrl+K commands, Ctrl+B navigation, Ctrl+P print studio, Ctrl+F search') },
      { id: 'action:language', label: lang === 'en' ? 'বাংলা' : 'English',
        group: t('language'), icon: Languages,
        run: () => setLang(lang === 'en' ? 'bn' : 'en') },
      { id: 'action:nav', label: collapsed ? t('expand') : t('collapse'),
        group: t('commandPalette'), icon: collapsed ? PanelLeftOpen : PanelLeftClose,
        run: toggleCollapsed },
    );
    // Demo is a no-login session: no Sign Out anywhere (topbar/palette).
    if (!demo) out.push({ id: 'action:logout', label: t('logout'), group: t('profile'),
      icon: LogOut, run: () => { void logout(); } });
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

  const instituteName = institute?.name ?? t('appName');
  const userName = me?.name ?? me?.fullName ?? me?.username ?? t('profile');
  const roleName = me?.roleName ?? me?.role_name ?? me?.role ?? '';
  const overviewLabel = lang === 'bn' ? 'ওভারভিউ' : 'Overview';
  const groupLabel = (g: NavGroup) => (g.module === 'dashboard' ? overviewLabel : t(g.labelKey));
  const activeGroup = visibleNav.find(g => g.items.some(i => i.page === page));

  return (
    <Ctx.Provider value={appCtx}>
      <div className={`shell${rail ? ' sidebar-collapsed' : ''}`}>
        <aside className={`sidebar${rail ? ' collapsed' : ''}`}>
          {/* Institute-first brand (ES): logo + name + greeting lead;
              MERQO CM branding lives in the sidebar footer + About. */}
          <div className="brand biz-brand" title={rail ? instituteName : undefined}>
            <BusinessLogo logo={institute?.logoDataUrl ?? institute?.logo ?? status.logoDataUrl}
              name={instituteName} size={rail ? 42 : 46} />
            {!rail && (
              <div className="brand-text">
                <b title={instituteName}>{instituteName}</b>
                <span className="biz-brand-sub"
                  title={`${greeting}${me?.name || me?.username ? `, ${me.name ?? me.username}` : ''}`}>
                  <span className="greet-line">{greeting}{me?.name || me?.username ? ',' : ''}</span>
                  {(me?.name || me?.username) && (
                    <span className="greet-name">{me.name ?? me.username}</span>)}
                </span>
              </div>
            )}
          </div>
          {!rail && (demo
            ? <span className="side-chip demo-chip"><Eye size={13} />
                {lang === 'bn' ? 'ডেমো · শুধু দেখার জন্য' : 'Demo · View only'}</span>
            : <span className="side-chip"><BadgeCheck size={13} />
                {lang === 'bn' ? 'লাইসেন্সকৃত · অফলাইন' : 'Licensed · Offline'}</span>)}
          <nav className="nav" aria-label={t('appName')} onScroll={() => setRailTip(null)}>
            {visibleNav.map((group, gi) => (
              <div key={group.module} style={{ display: 'contents' }}>
                {!rail && <div className="nav-group">{groupLabel(group)}</div>}
                {rail && gi > 0 && <div className="nav-group-sep" aria-hidden="true" />}
                {group.items.map(item => {
                  const e = item.entity ? entityByKey(item.entity) : undefined;
                  const label = e ? entityLabel(e, lang) : t(item.labelKey!);
                  const Icon = item.icon;
                  return (
                    <button key={item.page + label}
                      className={page === item.page ? 'active' : ''}
                      onClick={() => nav(item.page)}
                      title={rail ? undefined : label}
                      aria-label={label}
                      aria-current={page === item.page ? 'page' : undefined}
                      onMouseEnter={rail ? ev => showRailTip(ev, label) : undefined}
                      onMouseLeave={rail ? () => setRailTip(null) : undefined}
                      onFocus={rail ? ev => showRailTip(ev, label) : undefined}
                      onBlur={rail ? () => setRailTip(null) : undefined}>
                      <span className="nav-ic"><Icon size={17} /></span>
                      {!rail && <span className="lbl">{label}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          {rail && railTip && (
            <span className="nav-tooltip-fixed" role="tooltip" style={{ top: railTip.top }}>
              {railTip.label}
            </span>
          )}
          <div className="side-card">
            {!rail && (
              <div className="side-biz">
                <span className="avatar gold">{demo ? <Eye size={15} /> : businessInitials(String(userName))}</span>
                <div className="side-biz-text grow">
                  <b title={String(userName)}>{userName}</b>
                  <span title={String(roleName)}>{roleName}</span>
                </div>
              </div>
            )}
            <div className="side-meta">
              <span className="pill-dot" />
              {!rail && <span>{demo
                ? (lang === 'bn' ? 'ডেমো মোড' : 'Demo mode')
                : (lang === 'bn' ? 'অফলাইন মোড' : 'Offline mode')}</span>}
            </div>
            <button className="side-collapse-btn" onClick={toggleCollapsed}
              title={`${collapsed ? t('expand') : t('collapse')} (Ctrl+B)`}
              aria-label={collapsed ? t('expand') : t('collapse')}
              aria-expanded={!rail}>
              {rail ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              {!rail && <span>{t('collapse')}</span>}
              {!rail && <span className="kbd side-kbd">Ctrl+B</span>}
            </button>
          </div>
          {rail
            ? <div className="merqo-foot collapsed" title="Merqo CM — MERQO COACHING MANAGEMENT SUITE">
                <MerqoMark size={36} /></div>
            : <div className="merqo-foot">
                <MerqoLockup size={34} dark sub="MERQO COACHING MANAGEMENT SUITE" /></div>}
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="top-context">
              <nav className="breadcrumbs top-crumbs" aria-label={lang === 'bn' ? 'অবস্থান' : 'Breadcrumb'}>
                <span className="crumb">{activeGroup ? groupLabel(activeGroup) : overviewLabel}</span>
                <ChevronRight size={12} style={{ flex: 'none' }} />
                <span className="crumb crumb-current" title={pageTitle}>{pageTitle}</span>
              </nav>
            </div>
            <div className="search grow topbar-search" ref={searchBoxRef}>
              <Search size={16} />
              <input id="global-search" placeholder={t('searchAll')} value={searchQ} aria-label={t('searchAll')}
                onChange={e => runSearch(e.target.value)}
                onFocus={() => { if (searchQ) setSearchOpen(true); }}
                onKeyDown={e => {
                  if (e.key === 'Escape') setSearchOpen(false);
                  else if (e.key === 'Enter' && searchResults.length) {
                    const r = searchResults[0];
                    const ent = entityByKey(r._entity ?? r.entity ?? r.type ?? '');
                    if (ent) { setPendingSearch({ page: ent.key, q: searchQ.trim() }); setPage(ent.key); }
                    setSearchOpen(false); setSearchQ('');
                  }
                }} />
              <span className="kbd">Ctrl K</span>
              {searchOpen && (
                <div className="search-menu">
                  {searching ? <p className="muted pad-sm">{t('searching')}</p>
                    : searchResults.length === 0 ? <p className="muted pad-sm">{t('searchNoResult')}</p>
                    : searchResults.map((r, i) => {
                      const e = entityByKey(r._entity ?? r.entity ?? r.type ?? '');
                      return (
                        <button key={i} className="search-item" onClick={() => {
                          if (e) { setPendingSearch({ page: e.key, q: searchQ.trim() }); setPage(e.key); }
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
            <LangSwitch />
            <button className="icon-btn topbar-btn" title={`${t('commandPalette')} (Ctrl+K)`}
              aria-label={t('commandPalette')}
              onClick={() => { setPaletteQ(''); setPaletteIdx(0); setPaletteOpen(true); }}>
              <Command size={17} /></button>
            <button className="icon-btn topbar-btn topbar-shortcuts-btn"
              title={t('paletteHint')} aria-label={t('commandPalette')}
              onClick={() => { setPaletteQ(''); setPaletteIdx(0); setPaletteOpen(true); }}>
              <Keyboard size={17} /></button>
            <div className="user-chip" title={`${userName}${roleName ? ` · ${roleName}` : ''}`}>
              <span className="avatar">{demo ? <Eye size={15} /> : businessInitials(String(userName))}</span>
              <div className="u-text">
                <div className="u-name">{userName}</div>
                <div className="u-role">{roleName}</div>
              </div>
            </div>
            {!demo && (
              <button className="btn topbar-logout" onClick={logout} title={t('logout')}>
                <LogOut size={15} /> <span className="logout-lbl">{t('logout')}</span></button>
            )}
          </header>

          {demo && (
            <div className="demo-banner" role="note">
              <span className="demo-banner-ic"><Eye size={17} /></span>
              <span className="grow">{t('demoBanner')}</span>
            </div>
          )}
          <main className="content">
            <div className="page-enter" key={page}>{renderPage()}</div>
          </main>
          <footer className="app-footer">
            <span title={instituteName}>{instituteName}</span>
            <span>{t('productOf')} · Shohan Khan · merqoonline@gmail.com</span>
          </footer>
        </div>
      </div>
      {paletteOpen && (
        <div className="overlay palette-overlay" role="dialog" aria-modal="true"
          aria-label={t('commandPalette')}
          onMouseDown={e => { if (e.target === e.currentTarget) setPaletteOpen(false); }}>
          <div className="palette">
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
              <span className="kbd">Esc</span>
            </div>
            <div className="palette-list" role="listbox" aria-label={t('commandPalette')}>
              {commands.length === 0
                ? <p className="muted pad-sm">{t('searchNoResult')}</p>
                : commands.map((c, i) => {
                  const Icon = c.icon;
                  return (
                    <button key={c.id} role="option" aria-selected={i === paletteIdx}
                      className={`palette-item ${i === paletteIdx ? 'active sel' : ''}`}
                      onMouseEnter={() => setPaletteIdx(i)}
                      onClick={() => runCommand(i)}>
                      <span className="nav-ic palette-ic"><Icon size={16} /></span>
                      <span className="palette-label">{c.label}</span>
                      <span className="palette-group-lbl">{c.group}</span>
                      {i === paletteIdx && <span className="kbd">Enter</span>}
                    </button>
                  );
                })}
            </div>
            <p className="palette-hint">{t('paletteHint')}</p>
          </div>
        </div>
      )}
      <ToastHost toasts={toasts} />
    </Ctx.Provider>
  );
}

/** EN / বাংলা segmented toggle (ES lang-switcher). */
function LangSwitch() {
  const { t, lang, setLang } = useLang();
  return (
    <div className="lang-switcher" role="group" aria-label={t('language')} title={t('language')}>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
      <button type="button" aria-pressed={lang === 'bn'} onClick={() => setLang('bn')}>বাংলা</button>
    </div>
  );
}

/** Two-panel auth layout (ES): emerald brand panel + form panel.
 *  Institute-first when known (login), MERQO CM lockup leads otherwise;
 *  collapses to a brand strip on narrow windows. */
function AuthLayout({ wide, tagline, children, logo, instituteName }: {
  wide?: boolean;
  tagline: React.ReactNode;
  children: React.ReactNode;
  logo?: string | null;
  instituteName?: string | null;
}) {
  const { t, lang } = useLang();
  return (
    <div className="auth">
      <div className={`auth-shell ${wide ? 'wide' : ''}`}>
        <aside className="auth-brand">
          {instituteName ? (
            <div className="brand biz-brand auth-biz-brand">
              <BusinessLogo logo={logo} name={instituteName} size={56} />
              <div className="brand-text"><b title={instituteName}>{instituteName}</b>
                <span className="biz-brand-sub">Merqo CM · MERQO COACHING MANAGEMENT SUITE</span></div>
            </div>
          ) : (
            <div className="brand auth-merqo-brand">
              <MerqoLockup size={60} dark />
            </div>
          )}
          <div className="auth-tagline">{tagline}</div>
          <ul className="auth-points">
            <li><span className="pt-ic"><WifiOff size={15} /></span>
              {lang === 'bn' ? 'সম্পূর্ণ অফলাইন — ইন্টারনেট ছাড়াই সব কাজ' : 'Fully offline — everything works without internet'}</li>
            <li><span className="pt-ic"><Wallet size={15} /></span>
              {lang === 'bn' ? 'বিকাশ, নগদ, রকেট ও ব্যাংক পেমেন্টের হিসাব' : 'bKash, Nagad, Rocket and bank payment records'}</li>
            <li><span className="pt-ic"><Printer size={15} /></span>
              {lang === 'bn' ? 'A4 প্রিন্ট — রসিদ, রিপোর্ট, সার্টিফিকেট' : 'A4 printing — receipts, reports, certificates'}</li>
            <li><span className="pt-ic"><DatabaseBackup size={15} /></span>
              {lang === 'bn' ? 'আপনার ডেটা আপনার কম্পিউটারেই থাকে' : 'Your data stays on your own computer'}</li>
          </ul>
          <div className="auth-foot">
            <MerqoLockup size={34} dark />
            <span className="auth-foot-product">{t('productOf')} · Shohan Khan · merqoonline@gmail.com</span>
          </div>
        </aside>
        <section className="auth-form">
          <div className="auth-lang"><LangSwitch /></div>
          {children}
        </section>
      </div>
    </div>
  );
}

function LoginScreen({ status, institute, toast, onDone }: any) {
  const { t } = useLang();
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
    <AuthLayout tagline={t('tagline')}
      logo={institute?.logoDataUrl ?? institute?.logo}
      instituteName={institute?.name ?? null}>
      <form onSubmit={submit}>
        <div className="page-eyebrow">{t('login')}</div>
        <h1>{t('welcomeBack')}</h1>
        <p className="auth-sub">{t('loginSub')}</p>
        {status?.demo && <p className="demo-note">{t('demoBanner')}</p>}
        <div className="form-field"><span>{t('username')}</span>
          <input autoFocus value={username} onChange={e => setUsername(e.target.value)} required /></div>
        <div className="form-field"><span>{t('password')}</span>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
        {error && <div className="error-box" role="alert"><AlertTriangle size={16} />
          <span className="grow">{error}</span></div>}
        <button className="btn primary" disabled={busy}>{busy ? t('loading') : t('login')}</button>
        <p className="auth-note"><WifiOff size={15} /><span>{t('tagline')}</span></p>
      </form>
    </AuthLayout>
  );
}

function SetupScreen({ status, toast, onDone }: any) {
  const { t, lang, opt } = useLang();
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
    <AuthLayout wide tagline={t('tagline')}>
      <form onSubmit={submit}>
        <div className="page-eyebrow">{t('setup')}</div>
        <h1>{t('setup')}</h1>
        <p className="auth-sub">{t('setupSub')}</p>
        <div className="section-title">{t('instituteProfile')}</div>
        <div className="form-grid">
          <div className="form-field span2"><span>{t('instituteName')} *</span>
            <input autoFocus required value={form.name} onChange={e => set('name', e.target.value)} /></div>
          <div className="form-field"><span>{lang === 'bn' ? 'ধরন' : 'Category'}</span>
            <select value={form.category} onChange={e => set('category', e.target.value)}>
              {categories.map(c => <option key={c} value={c}>{opt(c)}</option>)}
            </select></div>
          <div className="form-field"><span>{t('ownerName')} *</span>
            <input required value={form.owner_name} onChange={e => set('owner_name', e.target.value)} /></div>
          <div className="form-field"><span>{lang === 'bn' ? 'মোবাইল' : 'Phone'}</span>
            <input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} /></div>
          <div className="form-field"><span>{lang === 'bn' ? 'ইমেইল' : 'Email'}</span>
            <input type="email" value={form.email} onChange={e => set('email', e.target.value)} /></div>
          <div className="form-field span2"><span>{lang === 'bn' ? 'ঠিকানা' : 'Address'}</span>
            <textarea rows={2} value={form.address} onChange={e => set('address', e.target.value)} /></div>
        </div>
        <div className="section-title">{t('adminAccount')}</div>
        <div className="form-grid">
          <div className="form-field"><span>{t('fullName')}</span>
            <input value={form.adminName} onChange={e => set('adminName', e.target.value)} /></div>
          <div className="form-field"><span>{t('username')} *</span>
            <input required value={form.username} onChange={e => set('username', e.target.value)} /></div>
          <div className="form-field span2"><span>{t('password')} *</span>
            <input type="password" required minLength={6} value={form.password}
              onChange={e => set('password', e.target.value)} /></div>
        </div>
        <label className="seed-choice">
          <input type="checkbox" checked={form.seedDemo} onChange={e => set('seedDemo', e.target.checked)} />
          <span><strong>{t('seedDemo')}</strong><small>{t('seedDemoHint')}</small></span>
        </label>
        {!form.seedDemo && <p className="auth-note"><ShieldCheck size={15} /><span>{t('startFresh')}</span></p>}
        {error && <div className="error-box" role="alert"><AlertTriangle size={16} />
          <span className="grow">{error}</span></div>}
        <button className="btn primary" disabled={busy}>{busy ? t('loading') : t('createInstitute')}</button>
      </form>
    </AuthLayout>
  );
}

function ActivationScreen({ status, toast, onDone }: any) {
  const { t, lang } = useLang();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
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
    <AuthLayout tagline={t('tagline')}>
      <div className="page-eyebrow">{t('activation')}</div>
      <h1>{t('activation')}</h1>
      <p className="auth-sub">{t('activationSub')}</p>
      {deviceToken && (
        <div className="device-token">
          <span>{t('deviceToken')}</span>
          <code>{deviceToken}</code>
          <button type="button" className="btn outline sm" onClick={async () => {
            try { await navigator.clipboard.writeText(String(deviceToken)); toast(t('copied')); }
            catch { toast(t('error'), 'err'); }
          }}><Copy size={14} />{t('copy')}</button>
          <small>{t('deviceTokenHint')}</small>
        </div>
      )}
      <div className={`licence-drop${dragOver ? ' drag-over' : ''}`} role="button" tabIndex={0}
        onClick={() => fileRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async e => {
          e.preventDefault(); setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) setKey((await f.text()).trim());
        }}>
        <span className="licence-drop-ic"><Upload size={20} /></span>
        <span className="grow">
          <b>{t('uploadKeyFile')}</b>
          <span className="licence-drop-hint">
            {lang === 'bn' ? 'লাইসেন্স ফাইলটি এখানে টেনে আনুন বা ক্লিক করে বাছুন' : 'Drag the licence file here or click to choose it'}
          </span>
        </span>
        <span className="btn outline sm">{t('chooseFile')}</span>
      </div>
      <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (f) setKey((await f.text()).trim());
      }} />
      <div className="auth-or"><span>{lang === 'bn' ? 'অথবা কী পেস্ট করুন' : 'Or paste the key'}</span></div>
      <div className="form-field"><span>{t('licenseKey')}</span>
        <textarea className="mono" rows={4} value={key} onChange={e => setKey(e.target.value)}
          placeholder="MERQ…" /></div>
      {error && <div className="error-box" role="alert"><AlertTriangle size={16} />
        <span className="grow">{error}</span></div>}
      <button type="button" className="btn primary" disabled={busy} onClick={activate}>
        {busy ? t('loading') : t('activate')}</button>
      <p className="auth-note"><ShieldCheck size={15} />
        <span>{t('productOf')} · merqoonline@gmail.com</span></p>
    </AuthLayout>
  );
}

// Ensure every registered entity is reachable from nav (guard against drift).
export const NAV_ENTITY_KEYS = NAV.flatMap(g => g.items.map(i => i.entity).filter(Boolean));
export const UNREACHABLE_ENTITIES = ENTITIES.map(e => e.key).filter(k => !NAV_ENTITY_KEYS.includes(k));
