# Cost audit (CRA-2, CRA-4)

Companies (Cost Records and Audit) Rules, 2014, under section 148.

## On the calendar
- Client flags `costRecords` (rule 3: cost records in CRA-1 — nothing to file) and `costAudit` (rule 4, a detail of
  `costRecords`). Applicability is the CS's call: it depends on the industry (Table A regulated / Table B
  non-regulated) and turnover (cost records ₹35 crore; cost audit ₹50 crore overall and ₹25 crore for the products in
  Table A, ₹100 crore and ₹35 crore in Table B), with exemptions (e.g. exports over 75%, SEZ units).
- `CRA2` — appointment of the cost auditor: within 180 days of the start of the year (rule 6(1)); CRA-2 within 30 days
  of the board meeting or 180 days from the start of the year, whichever is earlier (rule 6(2)). Calendar date
  27 September of the year; earlier when the board met before 28 August (the form pack has the meeting date).
- `CRA4` — the cost audit report in XBRL: within 30 days of receiving the cost auditor's report (CRA-3, due 180 days
  after the year end) — rule 6(6). Calendar date 27 October after the year (the latest); file earlier when the report
  comes earlier.
- Late fees: as the Registration Offices and Fees Rules' table says (not computed).

## Form packs (`eforms/forms.ts`)
- The cost auditor (`cost.firmName`, `cost.frn`, `cost.partner`, `cost.membership`, `cost.pan`, `cost.address`,
  `cost.email`, `cost.category`) and the products covered (`cost.sector`, `cost.products` with CETA / CTH headings) are
  on the client profile — typed once, reused by CRA-2, CRA-4 and AOC-4 XBRL.
- CRA-2: board meeting date, nature of appointment, remuneration, date the cost auditor was told.
- CRA-4: SRN of CRA-2, report date, date received, board meeting, reservations and the board's explanation.

## AOC-4 XBRL
The cost records / cost audit questions ([200700] C&I, [401200] Ind AS) and the CETA headings default from the flags
and `cost.products` (`noteDefaults.ts`, `cost`).

## XBRL instance for CRA-4
To come: MCA's Costing Taxonomy 2019 V1.1 and its business rules V1.1 as a third taxonomy pack (`xbrl/pack.ts`),
generated the same way as C&I and Ind AS once the files are in hand.

Smoke `server/scripts/smoke-cost.ts`; engine test in `server/tests/engine.test.ts`.
