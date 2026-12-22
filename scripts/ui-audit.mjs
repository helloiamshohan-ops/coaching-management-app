// MERQO CM UI audit harness — drives the REAL app (Electron + demo service +
// seeded demo institute, same bridge as production) through every nav page x
// widths x expanded/collapsed sidebar x EN/BN, screenshots each combination
// and scans the live DOM for geometry defects:
//   - document horizontal overflow (scrollWidth > clientWidth)
//   - visible elements sticking out of the viewport horizontally
//     (off-canvas sidebar at <=980px and content inside intentional
//      overflow-x:auto scrollers are excluded)
//   - text clipping (scrollWidth > clientWidth on text-bearing elements
//     that do not scroll)
// Output: PNGs + report.json under design-shots-v020/ui/ (default).
//
// Usage:
//   node scripts/ui-audit.mjs [--build] [--out <dir>]
//     [--widths 1920,1366,1024,853] [--langs en,bn] [--nav expanded,collapsed]
//     [--pages dashboard,students,...] [--shots all|defects|none]
//     [--keep-motion]
// Without --build it audits the existing dist/ + dist-electron/ build and
// warns when src/ is newer. Exit code 1 when any defect is found.
// Requires node_modules (electron) and, on headless Linux, xvfb-run.

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const flag = (name) => args.includes(`--${name}`);
const OUT = path.resolve(ROOT, opt('out', 'design-shots-v020/ui'));
const WIDTHS = opt('widths', '1920,1366,1024,853').split(',').map(Number);
const LANGS = opt('langs', 'en,bn').split(',');
const NAVS = opt('nav', 'expanded,collapsed').split(',');
const PAGES = opt('pages', 'all');
const SHOTS = opt('shots', 'all');
const HEIGHTS = { 1920: 1080, 1366: 768, 1024: 768, 853: 640 };

// Nav order mirrors src/renderer/App.tsx NAV (feeCollection appears twice;
// first occurrence wins). The harness asserts the DOM nav count matches and
// falls back to DOM labels if a rebuild changed the nav.
const NAV_ORDER = [
  'dashboard',
  'enquiries', 'enrollments', 'waitlist', 'admissionInsights', 'feeCollection',
  'students', 'teachers', 'staff', 'guardians', 'leave', 'alumni',
  'courses', 'subjects', 'chapters', 'batches', 'routineGrid', 'routines',
  'attendanceGrid', 'attendance', 'sessions', 'departments', 'levels',
  'classrooms', 'assignments', 'submissions', 'materials', 'classDiary',
  'progressReport', 'academicHub',
  'exams', 'marksEntry', 'marks', 'questions', 'papers', 'mcqTests',
  'mcqRunner', 'mcqAttempts', 'gradeScales', 'examDay',
  'feeCollection', 'feeStructures', 'invoices', 'payments', 'accounts',
  'expenses', 'payroll', 'financePlans', 'scholarships',
  'books', 'bookIssues',
  'institutes', 'branches', 'certificates', 'notices', 'events',
  'guardianHub', 'operationsHub', 'dataHealth', 'printStudio',
  'reports', 'settings',
];

if (flag('build')) {
  console.log('Building renderer + electron (npm run build)...');
  const r = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) { console.error('build failed'); process.exit(2); }
} else {
  const newest = (dir) => fs.readdirSync(dir, { recursive: true })
    .map((f) => { try { return fs.statSync(path.join(dir, f)).mtimeMs; } catch { return 0; } })
    .reduce((a, b) => Math.max(a, b), 0);
  const distAt = fs.existsSync(path.join(ROOT, 'dist/index.html'))
    ? fs.statSync(path.join(ROOT, 'dist/index.html')).mtimeMs : 0;
  if (!distAt) { console.error('dist/ missing — run with --build'); process.exit(2); }
  if (newest(path.join(ROOT, 'src')) > distAt)
    console.warn('WARNING: src/ is newer than dist/ — auditing stale build. Use --build.');
}

const HARNESS = `
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const ARGV = process.argv.slice(process.argv.findIndex(a => a.endsWith('harness.cjs')) + 1);
const cfg = JSON.parse(fs.readFileSync(ARGV[0], 'utf8'));
app.disableHardwareAcceleration();
app.setPath('userData', cfg.userData);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const SCAN = \`(() => {
  const W = window.innerWidth;
  const out = { docOverflow: 0, outOfBounds: [], clippedText: [] };
  out.docOverflow = Math.max(0,
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
    document.body.scrollWidth - document.body.clientWidth);
  const sidebar = document.querySelector('.sidebar');
  const sidebarOffCanvas = sidebar && sidebar.getBoundingClientRect().right <= 1;
  const inScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    return false;
  };
  const describe = (el, r) => ({ tag: el.tagName.toLowerCase(),
    cls: String(el.className?.baseVal ?? el.className ?? '').slice(0, 60),
    left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width),
    text: (el.textContent || '').trim().replace(/\\\\s+/g, ' ').slice(0, 70) });
  const reported = new Set();
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    if (sidebarOffCanvas && sidebar.contains(el)) continue;
    if ((r.right > W + 1 || r.left < -1) && !inScroller(el)) {
      let covered = false;
      for (let p = el.parentElement; p; p = p.parentElement)
        if (reported.has(p)) { covered = true; break; }
      if (!covered) { reported.add(el); out.outOfBounds.push(describe(el, r)); }
    }
    // Text clipping: element holds direct text, content wider than box,
    // and the box itself does not scroll horizontally.
    if (el.namespaceURI && el.namespaceURI.includes('svg')) continue;
    const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (hasText && el.scrollWidth > el.clientWidth + 2
        && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll'
        && !inScroller(el)) {
      out.clippedText.push({ ...describe(el, r),
        scrollW: el.scrollWidth, clientW: el.clientWidth,
        whiteSpace: cs.whiteSpace, textOverflow: cs.textOverflow });
    }
  }
  out.outOfBounds = out.outOfBounds.slice(0, 25);
  out.clippedText = out.clippedText.slice(0, 25);
  return out;
})()\`;

app.whenReady().then(async () => {
  const { MerqoCmService } = require(path.join(cfg.root, 'dist-electron/main/service.js'));
  const service = new MerqoCmService({ dbPath: path.join(cfg.userData, 'audit-demo.db'),
    dataDir: cfg.userData, version: 'audit', demo: true });
  ipcMain.handle('api:invoke', async (_e, method, params) => {
    try { return { ok: true, data: await service.dispatch(method, params ?? {}) }; }
    catch (err) { return { ok: false, error: err.message, code: err.code }; }
  });
  // show:true on the virtual display (hidden windows throttle the renderer
  // and capturePage hangs); backgroundThrottling off for the same reason.
  const win = new BrowserWindow({ show: true, width: 1920, height: 1080,
    webPreferences: { preload: path.join(cfg.root, 'dist-electron/preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false } });
  const wc = win.webContents;
  const results = []; const warnings = [];
  const NAV_SEL = '.nav-item, .sidebar nav button, .nav button, aside nav button';
  const waitShell = async () => {
    for (let i = 0; i < 100; i++) {
      const ok = await wc.executeJavaScript(
        '!!document.querySelector(' + JSON.stringify(NAV_SEL) + ')').catch(() => false);
      if (ok) return true;
      await sleep(200);
    }
    return false;
  };
  for (const lang of cfg.langs) {
    for (const nav of cfg.navs) {
      await wc.loadFile(path.join(cfg.root, 'dist/index.html'));
      await wc.executeJavaScript(\`localStorage.setItem('merqo-cm.lang', '\${lang}');
        localStorage.setItem('merqo-cm.nav', '\${nav}');
        localStorage.removeItem('merqo-cm.token');\`);
      wc.reload();
      if (!await waitShell()) { warnings.push(lang + '/' + nav + ': shell never appeared'); continue; }
      await wc.executeJavaScript('document.fonts.ready.then(() => true)');
      if (!cfg.keepMotion) await wc.executeJavaScript(\`(() => {
        const s = document.createElement('style');
        s.textContent = '*{transition:none!important;animation:none!important}';
        document.head.appendChild(s); })()\`);
      const navLabels = await wc.executeJavaScript(
        '[...document.querySelectorAll(' + JSON.stringify(NAV_SEL) + ')]'
        + ".map(b => (b.getAttribute('aria-label') || b.textContent || '').trim())");
      let pageKeys = cfg.navOrder;
      if (navLabels.length !== cfg.navOrder.length) {
        warnings.push(lang + '/' + nav + ': DOM nav has ' + navLabels.length
          + ' items, harness expects ' + cfg.navOrder.length + ' — using DOM labels');
        pageKeys = navLabels.map((l, i) => 'nav' + i + '-' + l.replace(/[^a-z0-9]+/gi, '-'));
      }
      const seen = new Set(); const pages = [];
      pageKeys.forEach((key, idx) => {
        if (seen.has(key)) return; seen.add(key);
        if (cfg.pages !== 'all' && !cfg.pages.includes(key)) return;
        pages.push({ key, idx, label: navLabels[idx] || key });
      });
      for (const width of cfg.widths) {
        win.setContentSize(width, cfg.heights[width] || 800);
        await sleep(400);
        for (const page of pages) {
          await wc.executeJavaScript(
            'document.querySelectorAll(' + JSON.stringify(NAV_SEL) + ')['
            + page.idx + '].click()');
          // Settle: spinner gone + short grace for IPC-fed lists.
          for (let i = 0; i < 25; i++) {
            const busy = await wc.executeJavaScript(
              "!!document.querySelector('.spinner, .loading')").catch(() => false);
            if (!busy) break;
            await sleep(120);
          }
          await sleep(cfg.settleMs);
          const scan = await wc.executeJavaScript(SCAN);
          const defects = (scan.docOverflow > 1 ? 1 : 0)
            + scan.outOfBounds.length + scan.clippedText.length;
          let shot = null;
          if (cfg.shots === 'all' || (cfg.shots === 'defects' && defects > 0)) {
            const dir = path.join(cfg.out, lang + '-' + nav);
            fs.mkdirSync(dir, { recursive: true });
            shot = path.join(dir, page.key + '-' + width + '.png');
            const img = await wc.capturePage();
            fs.writeFileSync(shot, img.toPNG());
            shot = path.relative(cfg.root, shot);
          }
          results.push({ lang, nav, width, page: page.key, label: page.label,
            defects, ...scan, shot });
          console.log(lang + ' ' + nav.padEnd(9) + ' ' + width + ' '
            + page.key.padEnd(16) + ' defects=' + defects
            + (scan.docOverflow > 1 ? ' docOverflow=' + scan.docOverflow + 'px' : ''));
        }
      }
    }
  }
  fs.writeFileSync(cfg.reportPath, JSON.stringify({ results, warnings }, null, 2));
  service.close();
  app.quit();
}).catch((e) => { console.error(e); process.exit(1); });
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'merqo-cm-ui-audit-'));
try {
  fs.mkdirSync(OUT, { recursive: true });
  const cfg = {
    root: ROOT, out: OUT, widths: WIDTHS, heights: HEIGHTS, langs: LANGS,
    navs: NAVS, pages: PAGES === 'all' ? 'all' : PAGES.split(','),
    shots: SHOTS, keepMotion: flag('keep-motion'), settleMs: 300,
    navOrder: NAV_ORDER, userData: path.join(tmp, 'userData'),
    reportPath: path.join(tmp, 'raw-report.json'),
  };
  fs.mkdirSync(cfg.userData, { recursive: true });
  const harnessPath = path.join(tmp, 'harness.cjs');
  const cfgPath = path.join(tmp, 'cfg.json');
  fs.writeFileSync(harnessPath, HARNESS);
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  const electron = path.join(ROOT, 'node_modules/electron/dist/electron');
  let cmd = electron;
  let argv = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', harnessPath, cfgPath];
  if (process.platform === 'linux' && !process.env.DISPLAY) {
    cmd = 'xvfb-run'; argv = ['-a', '-s', '-screen 0 1920x1200x24', electron, ...argv];
  }
  const combos = LANGS.length * NAVS.length * WIDTHS.length;
  console.log(`UI audit: ${combos} lang/nav/width sets x pages (shots=${SHOTS})...`);
  const r = spawnSync(cmd, argv, { encoding: 'utf8',
    env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' }, timeout: 1800000 });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0) {
    console.error(r.stderr || '');
    console.error('ui-audit harness failed'); process.exit(2);
  }
  const { results, warnings } = JSON.parse(fs.readFileSync(cfg.reportPath, 'utf8'));
  const sum = (fn) => results.reduce((a, x) => a + fn(x), 0);
  const byKey = (fn) => Object.fromEntries([...new Set(results.map(fn))].map((k) => [
    k, { combos: results.filter((x) => fn(x) === k).length,
      defects: results.filter((x) => fn(x) === k).reduce((a, x) => a + x.defects, 0),
      clean: results.filter((x) => fn(x) === k && x.defects === 0).length }]));
  const summary = {
    generatedAt: new Date().toISOString(), warnings,
    combos: results.length,
    cleanCombos: results.filter((x) => x.defects === 0).length,
    totalDefects: sum((x) => x.defects),
    docOverflowCombos: results.filter((x) => x.docOverflow > 1).length,
    outOfBoundsTotal: sum((x) => x.outOfBounds.length),
    clippedTextTotal: sum((x) => x.clippedText.length),
    byWidth: byKey((x) => String(x.width)), byLang: byKey((x) => x.lang),
    byNav: byKey((x) => x.nav),
    worstPages: Object.entries(byKey((x) => x.page))
      .sort((a, b) => b[1].defects - a[1].defects).slice(0, 15)
      .map(([page, v]) => ({ page, ...v })),
  };
  fs.writeFileSync(path.join(OUT, 'report.json'),
    JSON.stringify({ summary, results }, null, 2));
  console.log(`\n${summary.cleanCombos}/${summary.combos} combos clean, `
    + `${summary.totalDefects} defects (docOverflow combos=${summary.docOverflowCombos}, `
    + `outOfBounds=${summary.outOfBoundsTotal}, clippedText=${summary.clippedTextTotal})`);
  for (const w of warnings) console.warn('WARNING:', w);
  console.log(`Report: ${path.relative(ROOT, path.join(OUT, 'report.json'))}`);
  process.exit(summary.totalDefects ? 1 : 0);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
