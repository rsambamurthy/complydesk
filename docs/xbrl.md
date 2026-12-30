# AOC-4 XBRL instance document

Statutra writes the XBRL instance document for AOC-4 XBRL filings of companies following Accounting Standards
(MCA's **C&I taxonomy 2016**, Schedule III Division I). Ind AS companies (Ind AS taxonomy 2017) are not covered yet.

## Where the data comes from
| Part of the document | Source |
|---|---|
| [400100] General information | Client record (name, CIN, registered office, incorporation date), client profile (PAN, `xbrl.industry`, `xbrl.category`, `xbrl.booksElectronic`), filing (`xbrl.employees`, `xbrl.boardMeetingDate`, `xbrl.rounding`, `xbrl.cashFlow`) |
| [100100] Balance sheet, [100200] P&L | Financial statements read onto the filing (`fs.<line>.cy/py`); sub-totals and the profit chain computed; revenue / depreciation splits, CSR and EPS from `xbrl.*` |
| [200100] Share capital (one class of equity shares) | Register of members at year end (shares, face value), authorised capital; `xbrl.sharesPy`, `xbrl.sharesPyOpening` for the reconciliation |
| [400300] Signatories | Directors in office (or `xbrl.signingDins`), CS and CFO from Directors & KMP; dates = `xbrl.signingDate` or the board meeting |
| [400200] Auditor | Current auditor (firm, FRN) + `xbrl.auditor*`; ADT-1 SRN = `xbrl.adt1Srn` or the last ADT-1 filed |

## How it's built (`server/src/xbrl/`)
- `ci2016.generated.ts` — element names, types, period types, balances, typed domains, axis defaults, enumerations / patterns and calculation arcs, generated from MCA's package by `scripts/xbrl-taxonomy.py` (the package the MCA validator downloads, `Taxonomy-2016-03-31`). The package itself is not in the repo.
- `instance.ts` — pure. `checkFact` refuses elements not in the taxonomy, abstract ones, wrong types, values outside enumerations or patterns (CIN, PAN, DIN, SRN), wrong axes / members, and default members (never written). `checkCalculations` applies the calculation linkbase and MCA generic business rule 1 (a non-zero parent needs a part; parts need their parent). `writeInstance` writes contexts (CIN scheme, dimensions in the scenario, no unused or duplicate contexts), units (INR, shares, pure, INR per share) and facts (`decimals`, never `precision`); schemaRef `https://www.mca.gov.in/V3XBRL/2016/07/26/Taxonomy/CnI/in-ci-ent-2016-03-31.xsd`.
- `aoc4.ts` — pure. Statutra data → facts; MCA business rules for the statements (mandatory BS / P&L elements reported as 0 when nil, non-negative elements, equity and liabilities = assets, EPS, auditor and signatory fields); adds the notes' facts (`noteFacts.ts`); `coverageOf` (one line per note from its status and issues).
- `services/xbrl.ts` — gathers the data; `GET /api/obligations/:id/xbrl` (issues, coverage, fact count) and `GET /api/obligations/:id/xbrl.xml` (download, audited).

## Checking
- Unit tests `server/tests/xbrl.test.ts`; smoke `server/scripts/smoke-xbrl.ts` (writes the XML to `/tmp/smoke-aoc4-xbrl.xml`).
- Dev: `python3 -I server/scripts/xbrl-schema-check.py <taxonomy dir> <instance.xml>` validates against the official schemas (offline) and checks dimensional validity against the definition linkbases, unused / duplicate contexts and units. Needs `pip install xmlschema`.
- Not done here: MCA's XBRL validation tool (business rules in full, the PDF). Run it before filing.

## Notes to accounts (standalone, all notes)
Every note of the C&I 2016 taxonomy for standalone statements (44 notes, 80 tables) is built from the taxonomy itself, not hand-written:
- `scripts/xbrl-notes-taxonomy.py` reads MCA's taxonomy workbook (`Final_Taxonomy-2016-03-31.xlsx`) and business rules (`Final_Business_Rule_CI_Taxonomy_2016_*.xls`) into `ci2016.notes.generated.ts` (roles, labels, presentation, tables = hypercubes with axes / members / line items, not-all exclusions, mandatory / non-negative elements, rules per table). Never edit the generated file; rerun:
  `python3 -I server/scripts/xbrl-notes-taxonomy.py <taxonomy.xlsx> <business-rules.xls> server/src/xbrl/ci2016.notes.generated.ts [<taxonomy v1.3 export.xlsx>]`
  The fourth file is the later export of the taxonomy carrying the three elements MCA added in v1.3 (Oct 2019: number of employees, sustainability report, board approval for material related-party contracts); they are placed where that export puts them. The business rules are MCA's **V1.3** workbook (`Final_Business_Rule_CI_Taxonomy_2016_V1.3.xls`, saved 12 Oct 2019, sha256 `70faff6f5e33d5cfa58d3c9ffe13853b838e18bcb064d34e317b9a4d8d679648`; its "Changes to Business Rules" sheet lists the seven v1.3 changes). Notes on reading it: its element sheet has no serial-number column (found by header); "Mandatory if DateOfStartOfReportingPeriod is more than 01/04/2018" is treated as mandatory; the mandatory line items come from the sheet `Mandatory Line Items` (exact table names), not its older twin `Mandatory line-items`; a mandatory element that is a table line item is required on every row; cash and cash equivalents is mandatory in [200600] from the change log (MCA left the sheet's row blank). With older rules the published V1.3 changes (`V13_RULES`) are applied instead. A required amount left blank on a row is reported as 0 with a warning (e.g. CSR expenditure provision on each provision).
- `taxonomy.ts` — reading it: tables of an element, members of an axis (with parents), `checkDims` (dimensional validity, every fact is checked), mandatory items, rule exemptions.
- `notes.ts` — the notes: plain fields from the presentation linkbase and one table part per hypercube; `OVERRIDES` add what the taxonomy can't say (when a note is required, which members a row may pick, gross / accumulated layers → carrying amount, opening balances, totals that must agree with the balance sheet). Values are stored per filing in `obligations.xbrl_notes` as flat keys: `Element@CY`, `Element@PY|Axis=Member,Axis2=#3` (PY0 = start of last year, #n = typed row). `decode` / `encode` give the structured shape the screen edits.
- `noteDefaults.ts` — what the records give: share classes and reconciliation and holders over 5% (register of members), directors and KMP, board's report signers and meetings, profit to surplus, EPS numerator (and weighted shares when equity didn't change), yes/no answers that follow from the company type. Typed values win; a blank typed value clears a default.
- `noteFacts.ts` — facts and checks: carrying amounts and parent members worked out, calculation totals filled, mandatory amounts reported as 0, generic rule 2 (required items per row), sequential numbering, ties to the balance sheet (skipped until the statements are read), calculation consistency per context, rule 6 (previous year), non-negative and country checks.
- `services/xbrlNotes.ts` + routes `GET /api/obligations/:id/xbrl/notes`, `GET|PUT …/notes/:key`, `POST …/notes/read` (AI, `extract/notesReader.ts`, forced tool call, mock with `EXTRACT_DRIVER=mock`; nothing saved), `POST …/notes/apply`. Writes need `compliance.work` and are audited.
- Web: `components/XbrlNotes.tsx` on the form pack (list, note editor, AI read).

Ind AS (taxonomy 2015/2016 Ind AS) and consolidated statements are not covered.

## Updating the taxonomy
Download MCA's package, unzip, run `python3 -I server/scripts/xbrl-taxonomy.py <dir> server/src/xbrl/ci2016.generated.ts`, run the tests.
