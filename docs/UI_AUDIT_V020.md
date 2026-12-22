# UI Audit v0.2.0 — print proofs + renderer geometry harness

Workstream C (print proofs + audit harness), 2026-12-21. Owner scored CM
v0.1.0 UI 10/100 including print margins. This doc records the print audit
against the Merqo ES print standard, the fixes in `src/main/print.ts`, and
the two repeatable harnesses. CM is A4-only: no thermal, no student/teacher
ID cards (unchanged).

## Harnesses

### `scripts/print-proofs.mjs`

```
node scripts/print-proofs.mjs [--lang en|bn|both] [--kind <kind>] [--out <dir>]
```

Compiles `src/main/print.ts` alone with the bundled TypeScript, renders all
32 documents × EN/BN (plus the protected answer-key refusal page = 66 docs)
with realistic + stress data (40-student × 31-day attendance grid, 14-row
due statement, 25-question paper, 40-row merit list, 12-subject marksheet),
prints each to PDF via the bundled Electron/Chromium
(`preferCSSPageSize: true`, `printBackground: true`, margins none — so the
exact `@page` geometry in print.ts decides paper size/margins), rasterises
every page with `pdftoppm`, and checks per document: exact A4 page size,
blank pages, orphan signature/footer page, horizontal overflow past the
printable edge (print-media probe at exact content width: portrait 186mm,
landscape 277mm), institute logo/mark, signature block, footer. Exit 1 on
any failure. Output: `design-shots-v020/print/{en,bn}/<kind>.{html,pdf,png}`
+ `report.json`.

### `scripts/ui-audit.mjs`

```
node scripts/ui-audit.mjs [--build] [--widths 1920,1366,1024,853]
  [--langs en,bn] [--nav expanded,collapsed] [--pages a,b,c]
  [--shots all|defects|none] [--keep-motion] [--out <dir>]
```

Drives the real app — Electron + production preload bridge + demo service
with seeded demo institute (same path the old `design-shots/` used; there is
no renderer mock). Every nav page (61 unique) × widths 1920/1366/1024/853
(heights 1080/768/768/640) × expanded/collapsed sidebar × EN/BN = 976
combos. Per combo it scans the live DOM for document horizontal overflow,
visible elements sticking out of the viewport horizontally (off-canvas
sidebar ≤980px and intentional `overflow-x:auto` scrollers excluded), and
text clipping (`scrollWidth > clientWidth` on text-bearing elements that do
not scroll; SVG internals excluded). Screenshots + `report.json` with
per-width/lang/nav/page defect counts under `design-shots-v020/ui/`.
Transitions/animations are disabled during the scan (`--keep-motion` to
keep them) so geometry is measured at rest. Without `--build` it audits the
existing `dist/` + `dist-electron/` and warns if `src/` is newer. Exit 1
when any defect is found. Nav discovery is selector-resilient
(`.nav-item, .sidebar nav button, .nav button, aside nav button`) and falls
back to DOM labels if a rebuild changes the nav count.

Note: both harnesses run Electron shown on a virtual display (xvfb) —
hidden windows throttle the renderer and `printToPDF`/`capturePage` hang;
Electron also keeps CLI switches in `process.argv`, which the harnesses
account for.

## Print audit vs Merqo ES standard

ES reference: `zorvian/src/main/print.ts` + `docs/THERMAL_PRINT.md` (A4
parts): exact `@page` 210×297mm with margins, business logo or MERQO mark,
20mm clear signing space above the signature line, embedded Hind Siliguri +
Source Serif `@font-face` (base64 from dist assets), `@media screen` preview
at exact paper width with margins as padding, `table-layout:fixed` with
colgroup widths, repeating `thead`, rows never split, footer identity.

### Baseline defects found (proofs before fixes)

1. **Table columns crushed to one character per line** — auto table layout
   + `overflow-wrap:anywhere` let every narrow column shrink to a single
   glyph. Attendance sheet (40 × 31 days) ran to **12 pages EN / 13 BN** at
   2 students per page with full-date column headers; exam routine, due
   statement and marksheet headers/cells broke mid-word ("Statu/s",
   "Assessmen/t", "10/1").
2. **No embedded fonts** — print HTML only named Hind Siliguri; on a
   Windows PC without it, Bengali fell back to whatever was installed
   (ES embeds the font).
3. **No screen-preview geometry** — Print Studio iframe showed content
   edge-to-edge with no paper margins (the owner's print-margin complaint);
   ES shows exact page width + margins on screen.
4. **Signature space ~13.8mm** (`margin-top:52px` shared) vs ES/owner
   20mm clear space per signature; a single signature stretched full width.
5. **`tfoot` totals repeated on every page** (due-statement Total appeared
   on page 1 before all rows) — Chromium repeats `table-footer-group`.
6. **Exam routine portrait** — 10 columns cannot fit portrait A4.
7. **Certificate duplicated** "This is to certify that …" (line + body) and
   left-aligned meta inside the centred certificate.
8. **BN documents showed English payment methods** (Cash/Bank/Card).
9. **Orphan signature/footer pages** — signature block + footer alone on a
   final page for class routine, question paper, BN due statement and BN
   attendance at realistic row counts.
10. Logo forced into a 58×58px box instead of ES mm-based max dimensions.

### Fixes in `src/main/print.ts`

- `table-layout:fixed` + explicit colgroup percentage widths for every
  table (money, due, attendance, routines, marksheet, merit, salary);
  dense style (9pt) for ≥8-column tables; `overflow-wrap:break-word`
  everywhere instead of `anywhere`; `minmax(0,1fr)` grids.
- Attendance monthly grid: day-of-month headers (period is in the meta
  line; BN digits in BN mode).
- Embedded `@font-face`: Hind Siliguri 400/700 (Bengali + Latin subsets)
  and Source Serif 4 400/700, base64 from `dist/assets` with installed-font
  fallback when assets are absent (ported from ES). Headings/institute
  name/certificate name use the serif stack.
- `@media screen`: exact page width (210/297mm), margins as padding, white
  sheet on grey — preview matches paper.
- Signatures: 20mm clear space above each line, max 70mm wide, single
  signature right-aligned; certificate signature 16mm.
- `tfoot{display:table-row-group}` (totals print once, at the end);
  `thead` still repeats; `break-inside:avoid` on header, title, meta,
  field rows, totals, words, footer, certificate, admit card, bubbles.
- Exam routine is now landscape (with attendance, class routine, merit
  list, certificate). Portrait margins stay 14/12/16mm, landscape
  10/10/12mm — exact `@page` sizes unchanged.
- Certificate body no longer repeats the certify line; meta centred.
- BN payment-method labels (নগদ/ব্যাংক/কার্ড; bKash/Nagad/Rocket/Upay stay
  Latin brands, as in ES).
- Footer: "MERQO Coaching Management Suite — A Product Of MERQO Online".
- Compact header/title chrome on landscape sheets + tighter table/question
  spacing so realistic documents do not orphan their signature page.

### Proof results after fixes

`node scripts/print-proofs.mjs` → **34/34 pass** (16 kinds × EN/BN +
protected answer key ×2). Page counts at stress data: admission form/
receipts/invoice/admit card/marksheet/salary/certificate/answer sheet/
exam routine/class routine/due statement 1 page; attendance (40×31) 2,
merit (40) 2, question paper (25 MCQ) 3, answer key 4–5. No blank or
orphan pages, no overflow past the printable edge, exact A4 sizes.
Evidence: `design-shots-v020/print/` (HTML + PDF + per-page PNG +
`report.json`), visually inspected (attendance, exam routine, due
statement, marksheet, certificate EN/BN, BN payment receipt, answer sheet).

Known remaining print notes:

- Amount-in-words stays English in BN mode (common on BD receipts; ES does
  the same). Status/category values print as entered.
- `tests/print.test.ts` now fails 1/18: the "html must not contain 'NaN'"
  assertion trips on the substring `NaN` inside the embedded-font base64.
  The test (not owned by this workstream) should strip `@font-face` rules
  before that assertion. All other print tests pass; electron typecheck
  (`tsc -p tsconfig.electron.json --noEmit`) passes.
- Physical A4 printing on the owner's printer is still unverified; proofs
  are Chromium print-to-PDF at exact `@page` geometry. The print dialog
  must use 100% scale / no extra margins (ES rule) — `@page` already
  carries the margins.

## UI audit baseline

Run 2026-12-21 against the then-current `dist/` build (built 20:27 Dhaka;
renderer source was still being edited by the rebuild workstream, so treat
counts as a baseline of that build, not of final v0.2.0 — rerun with
`--build` after the rebuild lands). Full matrix, `--shots defects`:

- **784 combos** (49 pages × 4 widths × expanded/collapsed × EN/BN):
  **539 clean, 393 defects** — all 393 are text clipping; **0 document
  horizontal overflow, 0 out-of-bounds elements** at any width.
- By width: 853 → 0 defects (196/196 clean), 1024 → 0 (196/196),
  1366 → 295, 1920 → 98. The small-width rail/off-canvas layouts are
  geometrically clean; truncation lives in the desktop chrome.
- By language: EN 344 defects, BN 49. By nav: expanded 295, collapsed 98.
- Every page is affected roughly equally (dashboard worst at 9) because
  the defects are in the shell chrome, repeated on all 49 pages:
  1. Topbar business crumb "Uttaran Academic Coaching" ellipsised
     (160px text in a 150px box) — EN, expanded + collapsed, 1366 + 1920
     (196 occurrences).
  2. Sidebar lockup sub "MERQO COACHING MANAGEMENT SUITE" ellipsised
     (158–168px in 140px) — expanded, 1366, EN + BN (98).
  3. Sidebar greeting "Good evening, Demo Viewer" ellipsised
     (166px in 137px) — EN expanded 1366 (49).
  4. "Collapse menu" label ellipsised (90px in 72px) — EN expanded 1366
     (49).
  5. Dashboard widget title "Attendance · In selected range" ellipsised
     at 1366 EN expanded (1).
- Evidence: `design-shots-v020/ui/report.json` (full per-combo scan) +
  defect screenshots under `design-shots-v020/ui/<lang>-<nav>/`.

Fix direction for the renderer workstream: widen/allow wrap for the crumb,
lockup sub, greeting and collapse label at 1366 (or shorten the strings);
the audit should then report 784/784 clean. Rerun:
`node scripts/ui-audit.mjs --build --shots defects`.

## Final integration results (v0.2.0, 2026-12-21)

Chrome clipping fixes (styles.css §19 + pages.css; the duplicated
shell-polish tail rules were replaced by one layer, and pages.css
duplicates of base `.muted` / `.btn.danger` / `.link-btn` nowrap were
removed so §18/base is the single source):

1. Topbar institute crumb max-width 150px → 240px (demo name fits at
   1366/1920, expanded + collapsed).
2. Sidebar lockup sub "MERQO COACHING MANAGEMENT SUITE": footer mark
   40px → 34px, tighter gap/padding, sub 8px/0.02em (7.5px/0.01em
   below 1400px) — fits one line at 1366 EN+BN.
3. Sidebar greeting wraps to a second line instead of ellipsising.
4. "Collapse menu": Ctrl+B hint chip hidden below 1500px, label never
   ellipsises.
5. Dashboard widget titles wrap and "View all" is flex-none (never
   squeezed); hero clock + range controls fit one row at 1366;
   at-a-glance strip stays 6-across down to 900px container width;
   KPI/glance cards compacted (less empty height, values wrap).
6. CRUD toolbar aligned to ES: filter names inline in the select
   ("Gender — All"), no label void above filters.
7. Long BN action labels wrap inside buttons; picker labels, nav
   labels, table headers, mini-list and donut labels wrap instead of
   ellipsising.

Print suite extended 16 → 32 A4 documents (defaulter list, progress
card, batch progress, seat plan, duty chart, waitlist, class diary,
scholarship letter, guardian meeting schedule + slip, online class
sheet, item analysis, alumni list, OMR bubble sheet, hostel
occupancy, transport route), wired to live data in Print Studio and
from the gap screens; admit card and OMR sheet carry a Code 39
barcode (mod-43 checksum) with the plain-text admission ID under the
bars. Signature max-width 72mm → 70mm (A4-only rule). Orphan
signature/footer pages fixed with `break-before: avoid` plus an
extra-dense table style for ≥9-column lists. Print Studio field
population fixed (nested service rows flattened to print fields).

Verification (final build):

- `npm run typecheck` — pass (renderer + electron).
- `npm test` — **160/160 pass** (5 files; print tests strip embedded
  `@font-face` base64 before the NaN/undefined assertions).
- `npm run build` — pass.
- `node scripts/ui-audit.mjs --build --shots defects` — **976/976
  combos clean, 0 defects** (61 pages × 1920/1366/1024/853 ×
  expanded/collapsed × EN/BN; 0 document overflow, 0 out-of-bounds,
  0 clipped text). Baseline was 539/784 clean with 393 clipping
  defects. Evidence: `design-shots-v020/ui/report.json`.
- `node scripts/print-proofs.mjs` — **66/66 documents pass** (32 kinds
  × EN/BN + protected answer key ×2; 37 one-page, 25 two-page,
  2 three-page, answer key 4–5 pages; exact A4 sizes, no blank/orphan
  pages, no overflow). Evidence: `design-shots-v020/print/`.
- Visual spot-check vs ES v1.0.1 equivalents (dashboard, students,
  fee collection, exams, settings; EN+BN collapsed 1920):
  `design-shots-v020/spot/` — same shell, hero/glance/KPI structure,
  toolbar/table styling, BN digits/dates; no glaring gaps found
  after the toolbar fix above.

Still unverified (owner/hardware): physical A4 printing on the
owner's printer (100% scale, no extra margins), barcode scanner
hardware (Code 39 encoding + plain-text fallback are implemented),
real multi-PC LAN (plaintext HTTP, trusted network only), activation
on the final packaged build, packaged-EXE demo isolation, and
MERQO trademark/domain clearance. No push/tag/release was performed
for v0.2.0 in this integration pass.
