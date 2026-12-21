# Printing — MERQO Coaching Management Suite

`src/main/print.ts` generates standalone A4 HTML documents (inline CSS,
fully offline) rendered through the print preview / PDF pipeline.

## Documents (16)

Admission form, admission receipt, payment receipt, fee invoice, due
statement, attendance sheet, class routine, exam routine, question paper,
answer sheet, answer key (protected), admit card, marksheet, merit list,
salary slip, certificate. **No student/teacher ID cards** — by product rule.

## Geometry

Exact `@page` sizes: portrait `210mm × 297mm`, margins `14mm 12mm 16mm`;
landscape (attendance, class routine, merit list, certificate)
`297mm × 210mm`, margins `10mm 10mm 12mm`. Tables repeat headers across
pages, rows do not split, long Bengali/English text wraps without overflow.

## Branding & language

Institute logo (validated `data:image/...;base64` only) or the MERQO
Ascending Ribbon fallback mark, institute name/branch/address/phone/email
header, signature blocks, and a footer carrying the software identity and
print date. বাংলা mode: Bengali labels, digits, dates and money; identifiers
(receipt/invoice/certificate numbers, rolls, admission IDs) stay Latin.
Money inputs are integer paisa; amounts in words use lakh/crore scale.

## Protected answer key

`renderPrintDocument('answer-key', …)` fails closed: without
`options.authorized === true` it emits a refusal page containing no
answers. The service layer must check the caller's exam permission before
setting `authorized`. Authorized keys carry a CONFIDENTIAL watermark.
Question papers never include answers or explanations.
