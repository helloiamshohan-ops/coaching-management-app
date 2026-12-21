# MERQO ES — All Requirements, Start to Finish

**Owner:** Shohan Khan · **Product:** MERQO e-Commerce Suite (formerly Zorvian Commerce Suite)
**Compiled:** 2026-12-21 · **Purpose:** binding requirements baseline for MERQO CM
**Sources:** `~/MEMORY.md`, `~/memory/topics/zorvian-commerce-suite.md`, `~/memory/2026-12-20.md`,
`~/memory/2026-12-21.md`, all `~/workspace/projects/zorvian/docs/*.md`, project `README.md`, `CHANGELOG.md`.

**Rules of this record**

- [ ] Every requirement is a checkable line item; nothing is marked done without evidence.
- [ ] Where directives conflict, the **latest owner directive wins**; superseded items are marked explicitly in §3.
- [ ] Owner requirements, assistant-initiative additions, and competitor additions are distinguished (§4).
- [ ] No requirement may be dropped silently; deferred items are listed with reasons (§5).
- [ ] MERQO CM inherits all of this exactly (owner directive 2026-12-21), with MERQO CM branding (§6).

---

## 1. Chronological requirement evolution

### 2026-12-20 — Original commission (Zorvian Commerce Suite)

- [ ] Genuinely commercial Windows e-commerce business-management product, sold to real businesses, primarily Bangladesh; prototype/partial app unacceptable.
- [ ] "Functional completeness, data accuracy, security and reliability are more important than development speed or visual appearance."
- [ ] Business owner manages almost every important aspect of an e-commerce business from one centralized application.
- [ ] Fully offline core; no paid services; no mandatory external APIs.
- [ ] All courier, bKash, Nagad, Rocket, bank and other payment/financial information entered and managed manually.
- [ ] Scope: products/variants, inventory, orders, customers, suppliers, purchases, courier + COD, advance/partial payments, income, expenses, accounting + profit/loss, returns/refunds/exchanges, thermal + A4 printing, multi-PC LAN, multi-user RBAC, device licensing, separate License Generator, local database, backup/restore, reporting/analytics, dashboard, business customization, security, audit logs.
- [ ] Default currency Bangladeshi Taka (BDT / ৳); Bangladesh-focused workflows; configurable currency, date/time, number formatting, decimal precision.
- [ ] Interface originally English only — **superseded** by Bengali/English (see §3).
- [ ] "Do not confuse order revenue, collected cash and courier receivables" — revenue, collected cash, advances, COD, courier receivables separate, never double-counted.
- [ ] Profit accounts for product, packaging, courier, operational, discount, refund, return, damage and other costs; auditable transactions.
- [ ] "Printing is a critical feature": configurable thermal labels incl. 58mm + 80mm, separate A4 courier delivery slip, separate A4 customer invoice/memo, preview, printer selection, business customization, no clipping/overlap/incorrect scaling/missing content.
- [ ] "One PC will operate as the Host Server": one LAN Host centrally owns database, sessions, transactions, synchronization, permissions; clients keep no conflicting database and never write a shared SQLite file over a network share.
- [ ] "Each PC must have its own license": device-based, offline-verifiable, signed; multiple devices of one business share one Business Identity; hardware fingerprint survives Windows reinstall where feasible; only public verification key ships in main app.
- [ ] "The primary deliverable must be a properly packaged Windows executable" + separate standalone License Generator (originally owner-only — **superseded**, §3); customers install no dev runtimes/databases; no mandatory paid code-signing certificate; unsigned SmartScreen warnings never misrepresented.
- [ ] All development, docs, tests, CI/CD, releases through the connected GitHub repository; professional branching; GitHub Actions Windows builds; semantic versioning; production tags/releases with verified downloadable EXEs + docs, never placeholders.
- [ ] Source repository originally to remain private — **superseded** for MERQO ES (§3); private signing keys, production secrets, credentials, customer information, real customer databases never committed.
- [ ] About originally Shohan Khan / helloiamshohan@gmail.com — **superseded** by MERQO About (§3); never invent additional developer contact details.
- [ ] No placeholder buttons, fake statistics, permanent mock data, untested executables, false completion claims.
- [ ] "Do not repeatedly ask me to approve ordinary technical decisions": autonomous execution, preserve work in GitHub, document exact remaining tasks if interrupted.

### 2026-12-21 — Repository, hardening, first release

- [ ] Owner: "Push to the public repo anyway" — repo `helloiamshohan-ops/ecommerce-business-suite-app`, public, default branch `main`.
- [ ] Workflow files created via GitHub web UI at owner's instruction ("You make it with browser") because the GitHub App lacked workflows permission.
- [ ] Owner: "Put both EXEs on the public release" — main app + License Generator both public, knowing anyone can download the Generator (useless without the private key).
- [ ] Owner: "Harden more before any release" — security review fixes before first test release.
- [ ] License Generator fullscreen must not leave large empty space; premium polished UI.
- [ ] Key ceremony: owner generated production Ed25519 keypair on his Windows PC, supplied only the public key (repo variable `ZORVIAN_LICENSE_PUBLIC_KEY_PEM`); private key never left his PC.
- [ ] Owner: "Cut v0.1.0 test release now so activation works"; release assets must actually be verified attached (owner found no EXE on first attempt — never claim a release ready without verified assets).

### 2026-12-21 — Main UI rejection, definitive-version demand

- [ ] Owner liked License Generator UI; main UI rejected ("Boring and shit. Not Perfect, Not profesional"); main icon imperfect; Add Product not clickable — all Add buttons must work, deep button/function audit required.
- [ ] Next version must be "the best overall—something even more perfect, more premium, and superior… the absolute best—the definitive, final version": highly polished premium organized UI, wealth of additional features, flawless workflow.
- [ ] Separate Demo `.exe` for customers: all/sample data, no login, view everything, perform no actions — strictly view-only.
- [ ] Attaching logo to main `.exe` improved; EXE icon identical to in-app logo.
- [ ] Dual-language Bengali/English, user-selectable; input accepted in both languages regardless of UI language (supersedes English-only).

### 2026-12-21 — Design golden rule, print/payment corrections

- [ ] Golden rule: every single element perfect; no excessive empty space above/below/besides sections; uniform equal-height sections; long lists get internal scrollbars, never extend indefinitely.
- [ ] No text breaks, overlapping, clipping, or text extending out of boundaries — app and print.
- [ ] "There is much more for you to discover and fix": proactively discover/fix defects beyond owner's examples; exhaustive audit → fix → re-audit until a full pass finds zero defects.
- [ ] Bengali font Hind Siliguri (owner wrote "Hind Shiliguri"); Bengali wording natural Dhaka business Bengali, not literal translation.
- [ ] Print refined to perfection: nothing cut off or beyond boundaries, precise margins all sides, premium quality, business logo included in print documents.
- [ ] Courier tracking IDs as plain text in addition to/instead of barcode only — plain-text primary, barcode secondary.
- [ ] Payment methods exact order: Cash, Bank, Card, bKash, Nagad, Rocket, Upay, Other MFS — everywhere.

### 2026-12-21 — MERQO rebrand and expansion

- [ ] Renamed MERQO e-Commerce Suite, a product of MERQO; About: MERQO Online, owner Shohan Khan, merqoonline@gmail.com, exact line "A Product Of MERQO Online", all software/branding details; repo/account unchanged.
- [ ] Sidebar top (above navigation) shows purchaser business's own name + logo with greeting; software name below/in footer; MERQO only in footer, About, demo banner.
- [ ] Light Mode only, refined premium professional palette; left navigation collapsible.
- [ ] Premium dashboard widgets incl. time-based greetings; refined grid; smooth seamless performance; dashboard default time filter Today (options Today / 7 Days / 30 Days / Custom).
- [ ] English serif: Source Serif 4 / Times New Roman / Playfair Display (final: Source Serif 4 + Playfair Display); Bengali Hind Siliguri.
- [ ] Meaningful letter-M logo created; owner reference image style only, not copied, not its colours; palette aligns with software theme.
- [ ] Main app license-file upload: `.txt` plain-text key (also `.lic`/`.json`, drag-and-drop).
- [ ] Comprehensive audit all buttons/functions (e.g. Orders Print options must be visible and work).
- [ ] Multi-device connectivity thoroughly tested/refined; all printing specs verified incl. thermal dimensions and A4, nothing cut off.
- [ ] Research competitor features excluding paid APIs/services; incorporate necessary missing ones.
- [ ] High-end perfectly smooth effects/animations for premium feel.
- [ ] Release v1.0.0 (supersedes v0.3.0 plan); fulfil 100% of all requirements; assistant-initiative advanced/premium features; best on market; buy-on-sight value for money for Bangladesh owners.
- [ ] Generous signature space wherever designated on printed documents; final rule: A4 yes, thermal no signature.
- [ ] Owner chose logo Variant 3 — Ascending Ribbon (emerald/teal/gold), centered "Merqo ES" lockup below mark; optically centre-aligned after owner flagged rightward shift.

### 2026-12-21 — v1.0.0 defects, perfection pass, v1.0.1

- [ ] বাংলা mode fully Bengali incl. digits/dates/money (owner's failure example: "10টি বিক্রি, 21 ডিসেম্বর 2026"); English mode fully English; identifiers (ORD codes, tracking IDs, SKUs, phone) stay Latin.
- [ ] Identical look/function at every screen size and every Windows display scaling, both nav states, smaller laptops included (owner's second-laptop Demo test: Comfortable/Compact broken, Orders invisible).
- [ ] Demo and main EXEs share UI; every fix applies to both; verify demo read-only + main editable.
- [ ] Products list (and every list) has internal scrolling.
- [ ] v1.0.0 screenshot defects fixed in v1.0.1: collapsed-nav hover/active clipping; Orders View/Print cut off; empty Today Sales Performance graph (→ hourly chart); Monthly Sales Goal void (→ pace chart/projection); Quick Actions wrap/spacing; topbar right void; Zorvian window title; "MERQO Demo" instead of Nokshi Online Shop; mixed Bengali digits; thermal signature removed; KPI/[Object Object]/Courier COD data errors.
- [ ] Review everything asked from the beginning before release, not only latest message.
- [ ] v1.0.1 live Latest, 225/225 tests, assets verified; owner: "Now All Perfect", moved to marketing (hardware/legal verification still outstanding, §5).

### 2026-12-21 — Marketing/video evolution (detail §2.19)

- [ ] 3–4 minute Bengali voiceover comprehensive demo video commissioned; v1 rejected as unprofessional slideshow; Netflix-promo standard demanded.
- [ ] Owner generates voiceover himself in ElevenLabs; script rules fixed (spoken-only, natural Bengali, hook-first, WhatsApp CTA, no email/number in video, never "shop").
- [ ] Subtitles first required, then explicitly not needed (v4 no subtitles, animated VFX/stamps, real software-generated print documents).
- [ ] Promo v4 scored 70/100; v5 plan-first, 100% premium/professional/accurate, no robotic feel, different Bengali font, fonts/icons perfect, every element exactly placed.

### 2026-12-21 — MERQO CM inheritance

- [ ] "This is also a product from Merqo. Everything will be the same as before—there are 4 .exe files, and the logos are identical, except that 'MERQO ES' has been replaced by 'MERQO CM.'"
- [ ] "Just like with Merqo ES, all the original requirements will apply to Merqo CM as well—exactly as they were."
- [ ] "Once the work on Merqo CM is finished, we will make a video for this as well."
- [ ] "Don't make any mistakes when it comes to Merqo CM" — zero-defect gate.

---

## 2. Consolidated FINAL requirements by category

### 2.1 Product, branding, logo, About

- [ ] Product name: MERQO e-Commerce Suite; lockup "Merqo ES" with letterspaced "MERQO E-COMMERCE SUITE" beneath; short form MERQO.
- [ ] Vendor MERQO Online; exact line "A Product Of MERQO Online"; owner Shohan Khan; product email merqoonline@gmail.com; About shows all software/branding details, version, licence status, offline operation, copyright; never invent extra contact details.
- [ ] Tools named MERQO License Generator and MERQO Demo; window titles MERQO (never Zorvian).
- [ ] Logo Variant 3 — Ascending Ribbon: one continuous emerald/teal-to-gold ribbon forming M, rising low-to-high with growth-arrow tail; "Merqo ES" below mark, optically centre-aligned (geometry centre ≈256.2,256.2 in 512 box).
- [ ] Identical mark/icon across EXE, taskbar, installer, uninstaller, shortcuts, sidebar, login, activation, print, Demo, License Generator; legible at 16px; clear space ≥¼ mark width; never stretch/rotate/recolour/outline/shadow/redraw freehand.
- [ ] Palette: deep emerald `#064E3B→#032E22`, emerald `#065F46`, teal `#0E9F8A`, ribbon heart `#04503C`, pale mint `#B2F0E4`, gold `#E8B33C/#E3B93E`, deep gold `#C98A1B/#8A6D1A`, ivory `#FFFEF9→#F5F1E6`, ink `#15241D`; light premium interface, deep-emerald sidebar, gold accents.
- [ ] Formal MERQO trademark/domain clearance still required; never claim legal uniqueness before clearance.
- [ ] Internal identifiers deliberately stable across rebrand (appId, userData, DB filenames, storage keys) so installs/data/preferences/activation survive upgrade; none surface in UI text.

### 2.2 Platform, offline, no paid APIs

- [ ] Windows 10/11 64-bit desktop product; customers install no Python/Node/database server/dev tools.
- [ ] Fully offline core: products, orders, inventory, customers, suppliers, purchases, expenses, accounting, reports, printing, users, licence verification, database, backup/restore — no internet.
- [ ] No paid services/APIs/SDKs/cloud/auth/printing services/subscriptions; free/open-source components only.
- [ ] No external API dependencies: no courier, bKash, Nagad, Rocket, bank, payment-gateway, SMS, WhatsApp, external-auth APIs; all such data manual; WhatsApp/SMS features copyable message text only, never claim sent.
- [ ] No mandatory paid code-signing certificate; unsigned builds, SmartScreen warnings stated honestly, never misrepresented.
- [ ] Local data ownership; no customer/business data transmitted externally.
- [ ] Architecture (assistant-chosen, proven): Electron + React + TypeScript + Vite, electron-builder; SQLite via Node built-in `node:sqlite`, WAL, foreign keys, versioned additive migrations; integer paisa money; FIFO stock layers; embedded LAN HTTP server; Ed25519 licensing.
- [ ] Default BDT / ৳, Bangladesh workflows; configurable currency/date/time/number/decimal formatting.
- [ ] No placeholder/dead buttons, fake stats, hardcoded business data, permanent mock data, ignored errors, duplicate records, wrong calculations, unauthorized access, exposed secrets, false completion/EXE claims.

### 2.3 Deliverables — 4 EXEs

- [ ] NSIS Setup EXE (choose folder, desktop shortcut, launch).
- [ ] Portable main EXE (no install/admin; data in app-data folder, moving EXE ≠ moving data).
- [ ] Separate portable License Generator EXE, opens directly standalone.
- [ ] Separate portable Demo EXE (sample data, no login/activation, view-only).
- [ ] Release also carries README + SHA256SUMS.txt; verify hashes before announcing; never move/re-tag/overwrite published tag/assets.
- [ ] Uninstall never auto-deletes business database/logo/backups (`deleteAppDataOnUninstall: false`).
- [ ] Update: backup first, verify checksum, install over/replace portable, migrations preserve data, licence remains on same PC.

### 2.4 Language, typography, Bengali digits

- [ ] UI languages English + Bengali/বাংলা, user-selectable in topbar, Settings, login/activation/setup; preference persists.
- [ ] Input accepted in both Bengali and English regardless of UI language (names, addresses, notes, product data, search).
- [ ] বাংলা mode fully Bengali: digits ০–৯, dates, money, counts, percentages, chart labels, print; English mode fully English; identifiers (ORD codes, tracking IDs, SKUs, phone numbers) stay Latin.
- [ ] Bengali digits normalized in amounts/quantities/phone fields; Bengali search finds Bengali records.
- [ ] Natural Bangladeshi/Dhaka business Bengali, not literal translation; dictionary exact EN/BN parity (1,562 keys at v1.0.0), parity enforced by tests; License Generator also bilingual; errors/notifications/report labels/print localized, no raw English fallback or enum/slug leakage in BN.
- [ ] Fonts bundled offline, no CDN: Hind Siliguri (Bengali + print embedded), Source Serif 4 + Playfair Display (English serif).
- [ ] CSV import/export preserves Bengali, UTF-8 BOM for Excel, formula-injection escaping.
- [ ] One money formatter screen/print; sign before ৳; missing money renders — not ৳0; proper pluralisation, no "(s)" hacks; consistent terminology (due/remaining, advance/paid, COD pending).

### 2.5 UI/design golden rule, responsive, scaling, nav, dashboard

- [ ] Light mode only premium palette (dark removed, stored dark prefs migrate to light); accessible contrast.
- [ ] Golden rule: every element perfect; no excessive empty space/voids; uniform equal-height sibling sections; consistent spacing; long lists/tables internal styled scrollbars with sticky headers/footers; single scroll container per list page.
- [ ] No text breaks, overlap, clipping, overflow, hidden/cut-off buttons or options anywhere, app or print, either language, either nav state.
- [ ] Identical structure/hierarchy/function at every screen size and Windows display scaling; audit effective widths 1920/1600/1440/1366/1280/1024/853/800 and scaling 100/125/150/175%; auto-rail below ~1100px effective width; minimum window 800px.
- [ ] Collapsible left navigation to icon rail, persisted, tooltips, Ctrl+B; collapsed rail premium, centred, hover/active fully inside bounds; topbar/demo banner fluid full-width, no right void.
- [ ] Density toggle Comfortable/Compact in table toolbar only, not sidebar; works at small sizes/scaling.
- [ ] Dashboard: time-based greeting, business/user name, live clock/date (local Asia/Dhaka date, not UTC), Today snapshot, monthly goal with pace chart/projection/remaining-per-day (no void), pending actions, courier COD, low stock, top products, recent activity/orders/transactions, notifications, sales chart.
- [ ] Dashboard time filter Today / 7 Days / 30 Days / Custom; Today default; Today chart hourly and never empty; 7/30-day daily; KPI numbers consistent, semantics labelled, percentages ≤100%.
- [ ] Smooth premium animations (transform/opacity), page/card/modal/dropdown/sidebar motion, KPI count-up, chart draw-in; reduced-motion support + Settings toggle.
- [ ] Global search/command palette (Ctrl+K), keyboard shortcuts, searchable pickers everywhere (no raw IDs/UUIDs in UI; order codes ORD-xxxxx), saved filters, column visibility, skeletons, empty/error/loading states, success notifications.
- [ ] Demo and main share UI; every fix applies to both and both modes verified.
- [ ] License Generator UI premium, fullscreen no dead space, bilingual, same design system.

### 2.6 Business identity and logo

- [ ] Sidebar top: purchaser business's own name + logo with greeting; software identity below/footer; MERQO only in footer, About, demo banner.
- [ ] Demo business Nokshi Online Shop (initials NS) in sidebar/greeting/breadcrumbs; never "MERQO Demo" as business name.
- [ ] Business logo upload/preview/replace/remove; PNG/JPG/WebP only, magic-byte validation, 2 MB cap, SVG/script rejected, aspect preserved (`contain`, no distortion); shown sidebar, login/activation, dashboard, About, thermal labels, A4 slips, invoices.
- [ ] Logo upload Owner/Administrator (`settings.manage`) only; demo blocks server-side; stored on host PC so LAN clients/print pick it up; never changes EXE icon.
- [ ] Without uploaded logo, MERQO Ascending Ribbon mark prints (gradient A4, solid grayscale thermal) with footer "A Product Of MERQO Online."

### 2.7 Modules and business/financial rules

- [ ] Modules: Dashboard; Products/variants/images/categories; Inventory/FIFO/movements/low-stock/reorder/stock aging; Orders (duplicate detection, timeline, bulk status + undo, draft autosave); Customers/suppliers/ledgers/due reminders/risk flags/khata limits/printable statements; Courier/shipments/tracking/COD/settlements/performance; Purchases/partial receiving/reorder drafts/supplier payments; Payments/expenses/income/accounts; Accounting/P&L/profit by order; Returns/refunds/exchanges; Reports + CSV export pack; Printing; Users/roles/permissions/audit viewer; Backup/restore/scheduled; LAN host/client; Licence activation/generator; Global search; CSV import/export; Business logo/print customization; Data health check; Notifications; Settings; About.
- [ ] Order statuses Pending → Confirmed → Processing → Ready to Ship → Shipped → In Transit → Delivered, plus Cancelled, Returned; stock reserved/deducted/released by status; cancellation releases.
- [ ] Duplicate detection by phone/address/products/date/amount with warning + explicit authorized override; nothing auto-deleted/merged; legitimate repeats allowed; duplicate-customer phone warning.
- [ ] Revenue recognized on delivery (items − discount + delivery charge); advances/COD are cash/receivable movements, never extra revenue; no double-counting revenue/collected cash/advances/COD/courier receivables.
- [ ] FIFO COGS on delivery; courier COD receivable on delivery; settlement converts receivable to cash; shortfall expense, overpayment income; settlement marks orders paid; customer due never double-counts courier-held/settled COD.
- [ ] Purchases increase inventory + supplier payable; supplier payments reduce payable/cash; payable recognized on receipt, not draft/order.
- [ ] Returns restock resalable at original COGS, reverse revenue/COGS proportionally; damaged/loss expensed at FIFO cost; refunds cash-out linked to return.
- [ ] Exchange returned value is non-cash customer credit applied as advance on replacement up to replacement total, no new cash/double revenue; leftover offsets original due; true surplus cash-refunded.
- [ ] Profit = revenue − COGS − courier charges − packaging/operational expenses − refunds/damage; never just selling − purchase price; every payment a transaction record; ledger auditable.
- [ ] Money integer paisa in storage/services, taka only at display; no floating-point money.
- [ ] FIFO valuation only, honestly labelled; weighted-average not implemented/advertised; core rejects non-FIFO valuation.
- [ ] Stock product-level, not per-variant (variants/images stored and synced) — stated limitation.
- [ ] Expense categories packaging, labelling, courier, delivery, salary, rent, electricity, internet, transport, advertising/marketing, damage, returns, printing, maintenance, other, customizable; income has separate income categories; product purchase via Purchases, not expenses.
- [ ] Competitor/initiative features (§4) are part of final scope: POS/barcode/split payments; order channel/tags/assignee/analytics/sales targets; delivery zone/charge rules; WhatsApp/SMS copy-only templates/follow-ups; khata limits/statements; purchase partial receiving/reorder draft; pick/dispatch sheets; day-end Z-report; coupons/wholesale pricing; customer risk flags/payment QR; data health check; audit viewer.
- [ ] Deferred by design (§5): multi-warehouse, batch/expiry, partial delivery, external APIs, backup encryption, LAN TLS, serial/warranty, double-entry balance sheet, storefront sync, mobile/cloud/AI, VAT/Mushak until verified research.

### 2.8 Payment methods — exact order

- [ ] Everywhere, in this order: 1 Cash, 2 Bank, 3 Card, 4 bKash, 5 Nagad, 6 Rocket, 7 Upay, 8 Other MFS.
- [ ] Full/partial advance, COD, partial collection, multiple payments per order, refunds, adjustments; POS split payments; every payment recorded manually against an account.

### 2.9 Printing — thermal/A4

- [ ] Kinds: thermal 58mm, thermal 80mm, thermal 80mm Z-report, A4 courier delivery slip, A4 customer invoice/memo, A4 barcode label sheet, pick/packing list, bulk dispatch sheet, customer/supplier statements, report print; preview + printer selection + customization (name/logo/header/footer/address/phone/email/website/font size/alignment/margins/paper/layout, invoice variants, payment-info QR).
- [ ] Precise margins, nothing cut off/overlapping/beyond boundaries, premium quality; business logo on print documents; print labels localized; Bengali digits in বাংলা print, identifiers Latin.
- [ ] Thermal researched geometry: 57.5±0.5mm paper → 48mm printable/384 dots; 79.5±0.5mm → 72mm/576 dots; 203dpi; content fixed exactly 48/72mm centred, 1mm internal safe padding, 3mm bottom cut margin; `@page 58mm/80mm × 297mm, margin 0` (Chromium ignores `auto`).
- [ ] Researched models: Xprinter XP-58IIH/XP-80, Epson TM-T20III/T82III, Rongta RP80, generic POS58/POS80; driver guidance documented (vendor driver, 58×297/80×297 paper, margins none, scale 100%, fit-to-page off, portrait, monochrome, cutter settings).
- [ ] Courier tracking ID large plain text primary, barcode secondary beneath with quiet zones; never barcode-only; auto internal ID `MRQ-…` when courier ID missing, stored/searchable; legacy `ZRV-…` searchable.
- [ ] Generous A4 signature space (20mm) kept with totals; **no signature provision on thermal prints** (no line/label/blank space, incl. Z-report).
- [ ] A4 210×297mm, 12mm margins (compact invoice/barcode sheet 10mm); multi-page header repeat; item lines column-aligned; empty phone/address rows suppressed; barcode human-readable code matches encoded value; one COD figure.
- [ ] Print HTML escapes all user fields; only validated logo data URLs embedded.
- [ ] Physical thermal/A4 output owner-verified before sale claims (§5).

### 2.10 LAN multi-PC

- [ ] One Host PC centrally manages database/sessions/transactions/permissions; clients proxy every operation to host, keep no own business DB, never open SQLite over network share/SMB.
- [ ] Embedded HTTP server in main process, `POST /rpc`, `GET /health`, default port 47821, manual host address, no auto-discovery; identical validation/RBAC/accounting code path local and LAN.
- [ ] Per-PC device licence still enforced; all PCs same Business Identity; different-business PC cannot join; each staff own account, host-enforced permissions.
- [ ] Idempotency keys; transaction-safe retries never duplicate orders/payments; auto-reconnect, background health probing, connection status/latency/last-error UI; host restart recovery; no silent caching/corruption.
- [ ] LAN blocklist even for owner token: `lan.*`, `system.activate`, `system.setupBusiness`, `backup.restore`, `backup.create` host-local only.
- [ ] Host guidance: reliable always-on wired PC, DHCP reservation/static IP, Windows Firewall Private only, no port-forwarding/internet exposure, shutdown clients before host, backups coordinated through host.
- [ ] Plaintext HTTP accepted only on trusted private network, warning in app + docs; TLS/host pairing future work; never market multi-PC as secure on shared networks until then.
- [ ] Tested in development host + 2 clients: concurrent orders no oversell, no lost payments, idempotency, RBAC, unlicensed rejected; real multi-PC hardware test outstanding (§5).

### 2.11 Licensing, Generator, key security

- [ ] Per-device offline licensing, no activation server/internet; each PC own signed key; same Business Identity across a business's PCs; key copied to another PC does not activate.
- [ ] Ed25519 signatures; format `MERQ1.<base64url payload>.<base64url signature>`, legacy `ZORV1.` accepted; device token `MDEV1.`, legacy `ZDEV1.` accepted; payload licenseId/businessId/businessName/ownerName/deviceFingerprint/type lifetime|term/issuedAt/expiresAt, signed over canonical JSON.
- [ ] Hardware fingerprint system UUID/motherboard/BIOS/TPM where available; fuzzy match requires ≥2 distinct strong components; no single spoofable identifier; survive reinstall where feasible; motherboard replacement may need reissue — never promise absolute persistence.
- [ ] Activation paste + file upload `.txt`/`.lic`/`.json` plain-text key + drag-and-drop + parse preview; Generator `.txt` export and file import/validation; lifetime vs term expiry; expired term data not deleted; rejects tampered/wrong-device/wrong-business/unsupported/expired.
- [ ] Separate standalone License Generator EXE; private key encrypted at rest scrypt + AES-256-GCM, held only in Generator main-process memory while unlocked; never committed, never in main app, never sent to assistant/renderer; only public key ships in main app; no runtime public-key override, build-time embedding only.
- [ ] Release workflow guards empty/malformed/private-key public-key variable and tag/version mismatch; dev/CI builds embed discarded dev key and cannot activate production licences — never sell/give CI artifacts to customers.
- [ ] Owner key ceremony on his PC; offline backups of encrypted store + passphrase in two places still his responsibility, completion unconfirmed; never ask him to send either; support never asks for private key/passphrase.
- [ ] Offline revocation impossible; deleting Generator history does not revoke issued licence; restore onto fresh install does not carry licence binding, re-activate.
- [ ] MERQO ES final: both EXEs on public GitHub Release by owner decision.

### 2.12 RBAC and security

- [ ] RBAC 16 modules × 8 actions (view/create/edit/delete/print/export/approve/manage); seed roles Owner, Administrator, Manager, Order Manager, Inventory Manager, Accountant, Sales Executive, Customer Support, Warehouse Staff + custom roles; Owner all permissions; financial data authorized roles only.
- [ ] Server-side enforcement every method, fail-closed method→permission mapping, unknown methods rejected; licence → authentication → RBAC order; renderer untrusted, no direct DB/Node, preload only `api.invoke`, contextIsolation, no nodeIntegration, sandbox, strict CSP, new windows denied.
- [ ] Scrypt password hashing, stronger password policy, generic login error, persisted login throttling (5 failures → 5 min lock doubling to 60 min, source-scoped), hashed session tokens, 12-hour idle timeout, logout/password-change/disable invalidation, deactivation/role change immediate.
- [ ] Privilege-escalation prevention: protected `roles.is_owner`, non-Owners cannot mint/edit Owner, assign beyond own permissions, edit higher-privilege users/roles, change own role, reset others' passwords without `users.manage`.
- [ ] SQL bound parameters; allowlisted identifiers/columns; mass-assignment fields ignored; settings writable-key allowlist (new UI setting keys must be added or saves reject); `settings.get`/`users.list` never disclose licence key/password hashes; unauthenticated LAN status minimal.
- [ ] CSV permission checks, import caps 5MB/10000 rows, formula-injection escaping; audit logs incl. login/activation/setup and mutations.
- [ ] Hardening history: LAN idempotency token-replay critical fixed (auth before cache, scoped, hashed, TTL/cap, token responses never cached), CSV/backup/settings/license tampering fixes.
- [ ] Open/deferred security items documented honestly (§5): LAN TLS/pairing, backup encryption, signed/HMAC external backups, remaining medium/low review findings.

### 2.13 Backup/restore

- [ ] Manual + scheduled automatic backups with rotation (manual untouched), editable settings, destination choice, external/pen-drive recommended; history with date/location/size/verification.
- [ ] Names `merqo-backup-<timestamp>.db`, `merqo-auto-backup-<timestamp>.db`; legacy `zorvian-*` restorable; rotation ages both prefixes.
- [ ] Integrity verified; restore checks SHA-256 (known backups), full schema, same business; sessions/idempotency/login-attempts purged from backup copies; staged verify + atomic rename + rollback to safety copy; explicit confirmation, never silently overwrites; restore replaces current data (not undo).
- [ ] LAN backups host-local/coordinated through host; never hand-copy live DB while running.
- [ ] Recommended routine daily automatic + weekly off-site + manual before update/bulk import/restore; periodically test restore; protect backup drives as full customer-data breach risk.
- [ ] Known gap: backups exclude business logo file, graceful degradation, re-upload after restore on new PC.

### 2.14 Demo EXE

- [ ] Separate EXE, rich realistic Bangladesh sample data, no login, no activation, strictly view-only, no actions; persistent demo banner, single pill.
- [ ] Build-time flag only; normal packaged build has no runtime demo toggle; distinct app ID; separate demo database reseeded on corrupt/schema/seed mismatch; never touches normal DB.
- [ ] Demo business Nokshi Online Shop; delivered revenue guaranteed today so dashboard sells value in 5 seconds (greeting, today money, pending actions, COD, profit, low stock).
- [ ] Server-side read-only allowlist; mutating methods return `DEMO_READ_ONLY`; forged token, LAN, backup, logo upload blocked; DB/audit/sessions unchanged.
- [ ] Search, filters, printing, exports, navigation, language switching work in demo.
- [ ] Bilingual EN/BN customer guide accompanies demo.

### 2.15 Data, import/export, search, performance

- [ ] Relational schema, PKs/FKs/unique constraints (SKU, order IDs, usernames), indexes phone/status/date/tracking; transactions wrap every multi-table operation; soft deletes where history must survive; images/attachments with business data.
- [ ] CSV import products/customers with per-row errors, re-import failed rows only, backup before large imports; CSV export lists/reports/export pack, Excel-openable; human taka headers, never internal paisa/UUID fields.
- [ ] Global search orders/customers/products/tracking IDs; advanced filters/sorting/pagination; searchable pickers, no raw IDs.
- [ ] Performance: indexed queries, SQL aggregation, pagination, lazy pages, async long ops; measured dashboard 5k orders ~17–19ms, tracking search ~6.5ms; errors surface, data never silently dropped; tens of thousands of records supported honestly, no unlimited-capacity claims.

### 2.16 GitHub, CI, release

- [ ] Repo `helloiamshohan-ops/ecommerce-business-suite-app` public, default `main`; professional branching main/develop/feature/fix/release; meaningful commits; main buildable; never merge failing critical tests.
- [ ] GitHub Actions Ubuntu + Windows: install, typecheck, lint/static checks, unit/integration/business-logic tests, build, package 4 EXEs, artifact verification, SHA256SUMS, release from CHANGELOG notes; failed tests never marked successful; no incomplete/placeholder releases.
- [ ] Semantic versioning; `package.json` version source of truth; tag exact `v`+version; every release CHANGELOG section; release guards key variable + tag match + embed production public key + verify compiled output.
- [ ] Verify published release before announcing: assets attached, sizes/hashes, clean Windows install, activation, first-run setup, product/order, thermal + A4 print, Generator opens/issues, About version.
- [ ] Never commit private keys, secrets, tokens, credentials, customer data, real databases; GitHub Secrets/variables appropriately; public key is a repo variable, private key never in GitHub in any form.
- [ ] Owner GitHub sign-in via Continue with Google (helloiamshohan@gmail.com); never ask passwords/codes in chat.
- [ ] Release history: v0.1.0–v0.2.1 test pre-releases → MERQO v1.0.0 Latest (195/195 tests) → v1.0.1 Latest 2026-12-21 (225/225 tests, Setup 130,855,981 B, Portable 117,197,520 B, Generator 117,197,538 B, Demo 117,227,584 B, README 8,352 B, SHA256SUMS 383 B).

### 2.17 Testing, audit, acceptance gates

- [ ] Nothing done without evidence: tests, screenshots, print proofs, measured geometry, verified release assets.
- [ ] Exhaustive audit → fix → re-audit repeatedly until full pass zero defects; proactively discover defects beyond owner examples; review all requirements from beginning before release.
- [ ] Verify the way owner experiences it: real screens, both languages fully (digits/dates), both nav states, several sizes + Windows scaling, demo + main + generator, print at exact paper size.
- [ ] Screenshot matrix pages × EN/BN × expanded/collapsed × widths; automated overflow scans (scrollWidth ≤ innerWidth, clipped text, DOM search Zorvian/`[object Object]`/UUID/western digits in BN); hover/active/menu captures.
- [ ] Deep button/function audit: static handler enumeration (186 handlers), headless harness, method tests, dead-code grep zero TODO/coming-soon; honest gap: final exhaustive click census sampled, not literal.
- [ ] Financial/academic calculation tests, RBAC/security/LAN/demo read-only tests, licensing crypto tests, backup/restore round-trip, i18n parity tests.
- [ ] Never claim perfect/complete/production-verified/sellable ahead of evidence; state exact remaining items and owner-hardware needs; short owner messages ("Check", "Failed") mean verify real state and report concrete stage.
- [ ] Autonomous execution of ordinary technical decisions; ask only genuine owner choices or owner-hardware steps; document exact remaining tasks if interrupted.

### 2.18 Working method and quality bar

- [ ] Commercial-grade, best on market, buy-on-sight value for money; fulfil 100% down to smallest detail; add advanced/premium features on assistant initiative.
- [ ] Functional completeness, data/financial accuracy, security, reliability over speed/visuals — and equally premium design golden rule.
- [ ] Direct brief steering from owner treated as orders to verify and act; own misses in one line, then fix; no flattery, defensiveness, or long apologies.

### 2.19 Marketing, video, script rules

- [ ] Promo standard Netflix/documentary-style, natural emotional voiceover, perfect editing/composition, background music, sound effects; instantly engaging, powerful sales trigger; never slideshow/screenshots-with-zoom, unnatural voice, missing music/SFX.
- [ ] Owner generates voiceover in ElevenLabs; current voice file 272.5s / 4:32; video built around his voice unchanged.
- [ ] Latest direction: no subtitles in video (SRT sidecar only); animated elements/VFX throughout (red stamp slam with sound, checkmarks, annotations, counters, coins, notifications, cursor ripples, barcode sweep, confetti, logo glow).
- [ ] Any invoices/parcel labels/print documents shown must be actual original software-generated documents (real thermal 58/80, A4 slip, A4 invoice).
- [ ] v5 plan-first: scene/animation/text/icon/music timing planned in advance; 100% premium/professional/accurate; no robotic feel; different Bengali font; Bengali + English fonts and icons render perfectly; every element exactly placed; self-score rubric, iterate before delivery.
- [ ] Logo in video must be true-transparent (SVG-rasterized, no white outline/halo; v4 lockup PNG had opaque white background baked in).
- [ ] Voiceover script on request: only exact spoken script, plain text — no plan, headings, visual directions, production notes, extra explanation ("nothing more, nothing less. Just the voiceover script").
- [ ] Script structure: strong pain-point hook first, daily pain, competitor weakness, solution, all key features, superiority, purchase-ready outro; logical + emotional, sales-oriented.
- [ ] Natural spoken Bangladeshi Bengali, never translated-sounding; call audience's business online business / e-commerce, never "shop".
- [ ] CTA WhatsApp; no email address or phone number mentioned/displayed in video/script itself; contact details in video description + pinned comment.
- [ ] Launch kit (teaser/thumbnail/captions) not presented as approved without owner verdict; captions revised to WhatsApp rule before use.

---

## 3. Conflicts resolved — superseded items (latest owner directive wins)

| Earlier | Later directive | FINAL |
|---|---|---|
| Zorvian Commerce Suite | Renamed 2026-12-21 | MERQO e-Commerce Suite, product of MERQO |
| About Shohan Khan / helloiamshohan@gmail.com | MERQO About | MERQO Online / Shohan Khan / merqoonline@gmail.com / "A Product Of MERQO Online" |
| Gold split-ribbon Z icon | Variant 3 chosen | Ascending Ribbon M emerald/teal/gold, "Merqo ES" lockup |
| English-only UI | Dual language 2026-12-21 | Bengali/English selectable, input both |
| Light + dark themes | Light Mode only | Light-only premium palette |
| Repo remains private | "Push to the public repo anyway" | MERQO ES repo public |
| Generator owner-only, not distributed | "Put both EXEs on the public release" | Both EXEs public for MERQO ES |
| v0.3.0 transformation plan | "This will provide v1.0.0" | v1.0.0, then v1.0.1 perfection pass |
| Literal Bengali translation | Natural Bengali required | Dhaka business Bengali, Hind Siliguri |
| Mixed BN/EN digits/dates | Bengali throughout or English throughout | বাংলা fully Bengali, English fully English, identifiers Latin |
| Barcode-oriented tracking | Plain text required | Plain-text tracking primary, barcode secondary |
| Signature space incl. 14mm thermal (old checklist/ARCHITECTURE) | A4/thermal clarification | Generous A4 signature, **no thermal signature** |
| Weighted-average placeholder | Removed in hardening | FIFO only, honestly labelled |
| No scheduled auto-backup | Added hardening | Scheduled auto-backups + rotation |
| Exchange value not auto-applied | Added hardening | Non-cash advance on replacement, no double-count |
| `ZORV1.`/`ZDEV1.`/`ZRV-`/`zorvian-*` | Rebrand | `MERQ1.`/`MDEV1.`/`MRQ-`/`merqo-*` new, legacy accepted/searchable/restorable |
| Demo business "MERQO Demo" | Owner screenshot defect | Nokshi Online Shop, NS tile |
| Zorvian window title | Owner defect | MERQO titles everywhere |
| Subtitles required (v2/v3 karaoke) | "I don't need subtitles" | No subtitles in video, VFX/stamps, SRT sidecar only |
| Email CTA in script/captions | WhatsApp rule | WhatsApp CTA, no email/number in video, details in description/pinned comment |
| Payment list variants (Cash/Bank/bKash…; Upay/Card order in 0.2.1 changelog) | Owner exact order | Cash, Bank, Card, bKash, Nagad, Rocket, Upay, Other MFS |
| README "no production release yet", USER_GUIDE English-only/3 print types | CHANGELOG + later docs | Stale docs; v1.0.1 released, bilingual, full print kinds |
| SECURITY_REVIEW M4/M9/H5 open vs CHANGELOG 0.2.0 claims fixed (password 10+/scrypt, session hash + idle) | Later hardening reports | Treated implemented per later reports; item-by-item closure of every review finding not documented — verify in code before relying |

**MERQO CM decision points (not silently assumed):** original coaching spec said private repo, Generator owner-only/not in customer package, light + dark mode, unique education brand, About Developer Shohan Khan / helloiamshohan@gmail.com, main + Generator only. Later owner directives (identical logo/4 EXEs, all ES requirements exactly) supersede brand and deliverables; whether they also override private-repo, Generator distribution, dark mode, and About email for CM is **not explicitly resolved** — flag to owner, default to CM spec's stricter privacy where safety differs. CM demo institute name and CM licence-key prefix are not yet specified.

---

## 4. Assistant-initiative / competitor additions vs owner requirements

Owner explicitly authorized initiative ("add advanced/premium features", "research competitors excluding paid APIs and incorporate necessary missing features"), but the following specifics were assistant-chosen, not owner-specified:

- [ ] Architecture choices: Electron/React/TypeScript/Vite, SQLite `node:sqlite`, integer paisa, FIFO layers, embedded LAN HTTP, Ed25519, fuzzy fingerprint ≥2 components, NSIS + portable packaging, Vitest.
- [ ] Hardening additions: scheduled auto-backups/rotation, exchange-credit accounting, searchable pickers, global search, security fix set (idempotency, RBAC fail-closed, CSV, throttling, hashed tokens, settings allowlist), Generator premium redesign.
- [ ] Competitor set implemented offline: POS + barcode scan + split payments; order channel/tags/assignee + analytics + sales targets; delivery zone/charge rules; WhatsApp/SMS copy-only templates + follow-ups; khata credit limits + statements; PO partial receiving + reorder drafts; pick/dispatch sheets; day-end Z-report; coupons + wholesale auto-pricing; customer risk flags + static payment-info QR.
- [ ] Initiative features: data health check, audit viewer, Alt+Q POS shortcut, Ctrl+K palette, Ctrl+B nav, motion system, lazy pages, demo seed with today revenue, bilingual demo guide, owner recheck checklist, launch kit.
- [ ] Design system specifics: palette hex values, logo geometry/gradient, typography pairing, auto-rail breakpoint, internal-scroll caps, status colour system, DA-001–DA-058 defect register fixes.
- [ ] Upgrade-safety design: stable internal IDs, legacy key/token/tracking/backup acceptance.
- [ ] Documentation set: architecture, contract, audits, competitor gap, branding, thermal research, security review, LAN/licence/backup/release/user guides, master plan, requirements checklist.
- [ ] Competitor research facts (vendor claims unverified): BD cloud SaaS POS/ERP monthly fees + paid courier/SMS APIs vs MERQO one-time offline; scored gaps 1–20 in COMPETITOR_GAP.md; deferred gaps §5.

---

## 5. Known limitations and outstanding verification

**Do not advertise production-verified/sellable until owner confirms:**

- [ ] Windows installation + activation with production licence (paste + file upload) on final build.
- [ ] Business logo in sidebar/print on owner PC.
- [ ] Physical thermal printing 58mm and 80mm; physical A4 slip/invoice printing.
- [ ] Real multi-PC LAN on owner hardware.
- [ ] Barcode-scanner hardware.
- [ ] MERQO trademark + domain clearance.
- [ ] Offline backups of encrypted private-key store + passphrase in two places.

**Known limitations (documented, owner-visible):**

- [ ] LAN plaintext HTTP, trusted private network only; no TLS/pairing, no auto-discovery (manual host, port 47821).
- [ ] FIFO only; stock product-level not per-variant; no general customer store-credit ledger beyond exchange/khata.
- [ ] Auto-backup single folder; backups exclude business logo file; no backup encryption; no signed/HMAC external backups.
- [ ] Offline licence revocation impossible; fingerprint persistence across motherboard replacement not guaranteed; dev/CI builds cannot activate production licences.
- [ ] Unsigned builds, SmartScreen expected; `develop` branch behind `main`.
- [ ] Deferred by design: multi-warehouse, batch/expiry/FEFO, partial delivery/backorder, serial/warranty, external APIs, storefront sync, double-entry balance sheet/trial balance, HR/payroll in ES, loyalty/gift cards, manufacturing/BOM, landed cost, mobile/cloud/AI, VAT/Mushak, backup encryption, LAN TLS.
- [ ] Evidence gaps honestly stated: final exhaustive click census sampled; some security-review medium/low findings without documented item closure; core-originated text localization and logo-in-backup gaps noted at v0.2.0 without explicit later closure.

---

## 6. How each category maps to MERQO CM

Owner rule: all original MERQO ES requirements apply to MERQO CM exactly as they were; identical logo with "MERQO CM" lockup; 4 EXEs; video after software finished; no mistakes.

| ES category | MERQO CM mapping |
|---|---|
| Product/branding/logo/About | MERQO Coaching Management Suite / MERQO CM; same Ascending Ribbon, lockup "MERQO CM"; MERQO footer/About/demo banner; About email decision point §3 |
| Platform/offline/no paid APIs | Fully offline coaching core; no cloud/SMS/WhatsApp/payment/biometric APIs required; manual records; copy-only messages |
| 4 EXEs | Setup, Portable, License Generator, Demo (sample institute, no login, view-only, shared UI) |
| Language/typography | Bengali/English selectable, input both, বাংলা fully Bengali digits/dates/money, identifiers Latin, Hind Siliguri + English serif, natural Dhaka Bengali |
| UI golden rule | Light premium (dark-mode conflict §3), collapsible nav, institute identity top, identical all sizes/scaling/nav states, no overflow/clipping/voids, internal scrollbars, dashboard Today default, premium motion |
| Business identity/logo | Institute name/logo + greeting sidebar top; logo upload validation/contain/print; demo institute identity, not "MERQO Demo" as institute |
| Modules/financial rules | Coaching modules per 53-part spec (admissions, students, guardians, courses, batches, teachers, staff, attendance, routine, exams, question bank, MCQ, results, fees, accounting, payroll, certificates, branches); finance separation billed/collected/receivable/advance/refund/waiver, no double-count, integer paisa |
| Payment order | Cash, Bank, Card, bKash, Nagad, Rocket, Upay, Other MFS for fee/other payments |
| Printing | A4 admission/receipt/invoice/due/attendance/routine/question paper/answer sheet/admit card/marksheet/merit/salary slip/certificate; precise margins, institute logo, exact geometry, no clipping; **no student/teacher ID cards anywhere** (CM exclusion); thermal rules apply if thermal receipts used |
| LAN | One Host PC owns DB, clients proxy, no shared SQLite, idempotency, RBAC, plaintext-HTTP trusted-network warning until TLS |
| Licensing/generator | Per-device Ed25519 offline, same institute identity across PCs, private key owner-only encrypted, public key embedded release builds, licence-file upload, key ceremony for CM |
| RBAC/security | Module/action permissions, teacher restricted to assigned scope, financials authorized only, audit logs, throttling, hashed tokens, fail-closed |
| Backup/restore | Manual + scheduled, integrity/SHA/schema checks, host-local, never silent overwrite, external-drive routine |
| Demo | Separate view-only demo EXE, rich sample institute, server-enforced read-only, bilingual guide |
| Data/import/search/performance | Relational integrity, CSV/Excel/PDF export, global search, pagination/indexes, thousands of students honestly tested |
| GitHub/CI/release | `helloiamshohan-ops/coaching-management-app`; CI typecheck/tests/build/package 4 EXEs, verified assets + SHA256SUMS before announcing; repo visibility decision §3 |
| Testing/audit gates | Requirement ledger with evidence, audit loops zero-defect, screens × languages × nav × sizes/scaling, print proofs, calculation tests, no early completion claims |
| Marketing/video/script | After CM finished: plan-first 100% promo, natural Bengali script spoken-only on request, hook-first, WhatsApp CTA, no email/number in video, real software-generated documents, fonts/icons perfect, no robotic feel |

---

*End of record. Any future owner directive supersedes the relevant line above and must be appended to §1 and §3, never silently edited away.*
