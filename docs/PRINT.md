# Printing — MERQO Coaching Management Suite

`src/main/print.ts` generates standalone A4 HTML documents (inline CSS,
embedded Hind Siliguri / Source Serif 4 / Playfair Display fonts, fully offline) rendered
through the print preview / PDF pipeline. **A4 only — there is no thermal
(58mm/80mm) printing in MERQO CM**, by product rule.

## Documents (32)

Admission form, admission receipt, payment receipt, fee invoice, due
statement, attendance sheet, class routine, exam routine, question paper,
answer sheet, answer key (protected), admit card, marksheet, merit list,
salary slip, certificate, fee defaulter list, progress card, batch
progress report, exam seat plan, invigilation duty chart, batch waitlist,
class diary, scholarship letter, guardian meeting schedule, guardian
meeting slip, online class sheet, question item analysis, alumni list, OMR
bubble sheet, hostel occupancy, transport route list.
**No student/teacher ID cards** — by product rule; `renderPrintDocument`
throws on any unknown kind, including `id-card`.

## Geometry

Exact `@page` sizes: portrait `210mm × 297mm`, margins `14mm 12mm 16mm`;
landscape (attendance sheet, class routine, exam routine, merit list,
certificate, defaulter list, batch progress, seat plan, class diary,
online class sheet, item analysis, alumni list, hostel occupancy,
transport route) `297mm × 210mm`, margins `10mm 10mm 12mm`. The on-screen
Print Studio preview uses the same paper width and margins as padding, so
preview geometry matches paper. Tables use fixed layout with explicit
column widths, repeat headers across pages, and rows do not split; long
Bengali/English text, emails and URLs wrap without overflow
(`overflow-wrap:anywhere` in table cells and the header).

## Branding & language — classic premium design system

Printed documents are a brand surface: every sheet must look classic,
premium and flawless on paper. One system across all 32 kinds
(`src/main/print.ts` `css()`):

- **Palette:** deep navy `#101736` / indigo `#232a63` (bright accent
  `#4653c7`) with amber/gold `#C9A227` rules and diamonds, ivory
  `#f6f8fc` panels, zebra `#f2f4fb` table rows, gold-soft `#fbf0d3`
  totals/answer panels. The logo mark itself is never recoloured: the
  institute logo (validated `data:image/...;base64` only) or the MERQO
  Ascending Ribbon fallback — the same emerald/teal/gold mark and tile
  as the EXE icon (`build/icon.svg` / `scripts/make-icon.mjs`) — sits in
  a gold-framed box in the masthead.
- **Typography:** Playfair Display (700/800) display headings and
  institute name, Source Serif 4 body/totals in English, Hind Siliguri
  for Bengali — all embedded as base64 `@font-face` from the bundled
  @fontsource files (latin-only unicode-ranges, so Bengali glyphs fall
  through to Hind Siliguri). Letter-spacing/small-caps are disabled in
  বাংলা mode (they would break Bengali shaping).
- **Masthead & title:** institute name (Playfair), gold branch eyebrow,
  address/phone/email/website, closed by a double rule (navy over
  gold). The document title is centred serif capitals between hairlines
  with gold diamonds — no pill/badge.
- **Body:** ivory meta panel with gold spine and small-cap labels;
  dotted-leader field grid; tables with indigo-gradient headers, gold
  header rule, zebra rows, navy outer border, gold-soft footer rows;
  money totals as an ivory panel whose grand rows are navy bands with
  gold amounts; amount-in-words in an italic gold-spine panel;
  instruction boxes with a navy spine.
- **Per type:** certificate is the most ornate (triple navy/gold frame,
  corner diamonds, flourish rule, Playfair name over a gold rule,
  double-ring gold seal, its own in-frame title — no duplicate generic
  title); receipt/invoice clean premium (totals bands + words panel);
  question paper exam-formal (marks chips, gold option letters, hairline
  question separators, gold answer boxes on the key); marksheet and
  progress card carry a navy summary stat band (obtained/grade/GPA/
  rank/result; overall/attendance/fees) with gold values; admit card is
  a framed card with plain-text admission ID large under its Code 39
  barcode.
- **Footer & signatures:** double rule (gold over navy), `MERQO CM ·
  MERQO Coaching Management Suite — A Product Of MERQO Online`, the
  document reference (receipt/invoice/certificate/admission ID, else
  the document title) in gold, and the print date — one line in both
  orientations. 20mm clear signature space above every signature line.
- **Language:** বাংলা mode: Bengali labels, digits, dates, money,
  canonical enum values (status/stage/role/gender/payment
  method/attendance marks/option letters) and Bengali amount-in-words
  (lakh/crore scale); identifiers (receipt/invoice/certificate numbers,
  rolls, admission IDs, phone numbers as entered, grades) stay Latin.
  Money inputs are integer paisa.

## Protected answer key

`renderPrintDocument('answer-key', …)` fails closed: without
`options.authorized === true` it emits a refusal page containing no
answers. The service layer checks the caller's exam approve/manage
permission before setting `authorized` (the view-only Demo therefore
cannot print answer keys). Authorized keys carry a CONFIDENTIAL
watermark. Question papers never include answers or explanations.

## Verification

`node scripts/print-proofs.mjs --out design-shots-v021/print-gallery`
renders all 32 documents in English and বাংলা (plus the protected
answer-key refusal, 66 documents) with realistic/stress data through
Electron `printToPDF`, rasterises every page, and fails on wrong page
size, blank or orphan pages, horizontal overflow past the paper edge,
or a missing signature/footer/logo. Contact sheets
(`contact-en.png` / `contact-bn.png`, split `-1/-2/-3`) in the gallery
are read visually after every redesign pass. Physical A4 printing on
the owner's printer is still a separate, unverified step.
