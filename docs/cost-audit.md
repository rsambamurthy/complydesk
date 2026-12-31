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

## XBRL instance for CRA-4 (Costing Taxonomy 2019 V1.1)
- Sources (data only): MCA's "Costing Taxonomy 2019 Version 1.1" zip (sha256 `a688beb7…53c3`; inner package
  `Costing Taxonomy 2019.zip`, entry point `in-cost-aud-2018-04-01.xsd`, ICMAI / IRIS, 29 Nov 2019; with the workbook
  `CostingTaxonomy2019_Cost Audit.xlsx`), "Business rule based on Costing taxonomy 2019 V1.1" (sha256 `868791b3…bb60`,
  `Final_BusinessRules_based_on_CostingTaxonomy2019_V1.1.xlsx`, 2 Dec 2019) and the Filing Manual for Costing Taxonomy
  2019 (v3.0, 25 Oct 2019) for the schemaRef `http://www.mca.gov.in/XBRL/2018/04/01/Taxonomy/CAR/in-cost-aud-2018-04-01.xsd`.
- Generate (third taxonomy pack `cost2019`, `xbrl/pack.ts`):
  `python3 -I server/scripts/xbrl-taxonomy.py --pack cost2019 <inner package dir> server/src/xbrl/cost2019.generated.ts`
  `python3 -I server/scripts/xbrl-notes-taxonomy.py --pack cost2019 <inner package dir> <business rules.xlsx> server/src/xbrl/cost2019.notes.generated.ts`
  The notes generator reads roles, labels, presentation and tables straight from the package's linkbases
  (`read_cost`) and the rules sheets: specific rules, mandatory line items (tables named by label), parent-member
  exemptions, and generic rules 12–14 (`offForManufactured`, `offForService`, `cyOnlyRoles`). 23 sections, 452
  elements, 19 tables, 112 mandatory items.
- Every section is a note (`notes.ts` `OVERRIDES_COST`): the cost auditor's report [100100] and the cost auditor
  [100300] are one row per cost auditor (row 1 = the lead cost auditor); products / services are numbered rows of one
  typed axis, the same numbers in every product section; sections for services are left out when every product is a
  manufactured product, and the other way round (generic rules 12, 13); [100100]–[100310], [100410], [100420] are for
  the current year only (rule 14). Related party transactions are required when the company has them. A section's
  count is of facts given (typed, read or from the records): blanks reported as 0 don't make it look done.
- Records (`xbrl/costDefaults.ts`): company, the year and the previous year, rounding, Ind AS, number of cost
  auditors, the board meeting that approved the annexure, whether the report is qualified; the cost auditor from the
  client profile with the CRA-2 SRN, report date and place from the CRA-4 form pack.
- Writer (`instance.ts`): typed domains in `in-cost-par`; string and text-block facts carry `xml:lang="en"` (filing
  manual rule 28; not on the taxonomy's restricted types, which don't allow it).
- Same pipeline as AOC-4 XBRL: `services/xbrl.ts` picks the pack from the filing (`CRA4` → `cost2019`), the same
  routes (`/xbrl`, `/xbrl.xml`, `/xbrl/notes*`), values in `obligations.xbrl_notes`, the form pack's XBRL panel and
  notes editor, and the AI reader (cost audit report wording).
- Checks: `server/tests/xbrlCost.test.ts`; the smoke writes `/tmp/smoke-cra4.xml`, which passes
  `xbrl-schema-check.py <inner package dir> <xml> <a folder with the XBRL standard schemas>` (the Costing package
  doesn't carry them; the Ind AS validator copy does). MCA's validation tool for costing (V3.2) not run yet.

Smoke `server/scripts/smoke-cost.ts`; engine test in `server/tests/engine.test.ts`.

## Checking with MCA's validation tool (dev / QA)
MCA's **XBRL Validation Tool for Costing Taxonomy, version 3.2** (`XBRL.exe`, a Java program in a JSmooth wrapper) runs
here without its window: `server/scripts/mca-validator/run.sh <XBRL.exe or its zip> <taxonomy package dir> CAR2019 <instance.xml>…`.
`extract.py` takes the jar out of the exe and lays out the taxonomy files the tool expects, checked against the SHA-512
hashes the tool carries (Statutra's Costing Taxonomy 2019 V1.1 package matches all 22 files byte for byte; the standard
XBRL schemas come from the Ind AS package). `RunValidator.java` runs the tool's own start-up with CAR2019 chosen and then
what its File → Open does: schema and calculation checks, then MCA's business rules (`customValidationsForCostAudit2019.txt`
inside the jar). `stubs/` holds empty JAX-WS / SAAJ types the tool's online pre-scrutiny client needs to load on Java 11+;
nothing online is called. The tool itself is MCA's: keep it outside the repo and never deploy it. This tool covers the
costing taxonomies only (CAR 2012 / 2015 / 2019, compliance report 2012) — AOC-4 XBRL needs MCA's main validation tool.
