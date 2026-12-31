# AOC-4 XBRL instance document

Statutra writes the XBRL instance document for AOC-4 XBRL filings (standalone statements) in two taxonomies:
- **C&I taxonomy 2016** — companies following Accounting Standards (Schedule III Division I). The default.
- **Ind AS taxonomy 2017 (V1.2)** — companies following Ind AS (Schedule III Division II). Chosen by the client flag
  `indAs` ("XBRL: follows Ind AS", a detail of `xbrl`). See *Ind AS* below.

Each in two documents: **standalone**, and **consolidated** for a company with subsidiaries, associates or joint
ventures (client flag `consolidated`) — attachment 2 of the same AOC-4 XBRL filing. See *Consolidated* below.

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
- `services/xbrlNotes.ts` + routes `GET /api/obligations/:id/xbrl/notes`, `GET|PUT …/notes/:key`, `POST …/notes/read` (AI, `extract/notesReader.ts`, forced tool call, mock with `EXTRACT_DRIVER=mock`; nothing saved; PDF, images, Excel or Word — see docs/documents.md), `POST …/notes/apply`. Writes need `compliance.work` and are audited.
- Web: `components/XbrlNotes.tsx` on the form pack (list, note editor, AI read).

## Excel workbook (download, fill, upload)
`xbrl/workbook.ts` (pure) turns a document into an Excel workbook and back: a read-me sheet (with links to every sheet
and its status), the financial statements (AOC-4; `fs.*` / `cfs.*`, plus the opening column for Ind AS), and one sheet
per note that applies, prefilled with what the filing holds over what the records give. Column A is hidden and carries
the markers the upload reads (`#note:<key>`, `#part:<key>`, a hidden `#cols` row of column codes, `el:<Element>` on field
rows); table rows need no marker, so people can add rows. Dropdowns (members, enumerations, Yes / No) come from a very
hidden `_lists` sheet; `_meta` holds the filing, taxonomy pack and document (standalone / consolidated), checked on upload.
Grey cells (from the statements / records, or periods not reported) are not read back.

Upload (`POST /api/obligations/:id/xbrl/workbook`, `?doc=consolidated` for attachment 2) reads every cell, converts it as
the screen stores values (amounts — commas, brackets, ₹ —, dates dd/mm/yyyy or Excel dates, Yes / No, list labels back
to members), and checks each note with `encode` as saving it does. Any problem → 400 listing up to 20 cells by sheet and
cell address; nothing is saved. Otherwise the statements go through `saveInputs`, then each note in the workbook replaces
that note's values (values equal to the records' aren't stored; cleared ones are kept blank). Download:
`GET …/xbrl/workbook.xlsx`. Web: **Excel workbook** on the notes panel. Tests `tests/workbook.test.ts`.

## Taxonomy packs (`server/src/xbrl/pack.ts`)
Each taxonomy is a pack of generated data (`ci2016.*.generated.ts`, `indas2017.*.generated.ts`) with its schemaRef,
namespaces and current-year-only roles. The XBRL modules read the pack in use through `pack()`; a filing's work runs in
`withPack(id, fn)` (AsyncLocalStorage — concurrent requests never mix packs). Outside `withPack` the pack is C&I 2016.
`services/xbrl.ts` `packFor` / `inPack` pick the pack from the client's `indAs` flag; every XBRL service entry point
(report, XML, notes list / note / save / AI read / apply) runs inside it. Note overrides are per pack (`OVERRIDES` in
notes.ts) because role codes overlap with different meanings (e.g. 400100 is general information in C&I, equity share
capital in Ind AS).

Conditional rules are read for both packs: "Mandatory if "yes" is selected in "<question>"" becomes
`RULES.conditional[role] = [[element, gate], …]`; when the gate is Yes and the element is blank, the note gets a fix.

## Consolidated document (attachment 2 of AOC-4 XBRL)
MCA's AOC-4 XBRL instruction kit: field 8 "Whether consolidated financial statements required"; attachment 2 "XBRL
document in respect of consolidated financial statements" (mandatory when the company has a subsidiary). Companies not
filing in XBRL file **AOC-4 CFS** instead (calendar rule `AOC4_CFS`: flag `consolidated`, not `xbrl`; form pack with
the consolidated statements only).
- Which document is being written is the **nature** in the pack context (`pack.ts`: `withPack(id, fn, nature)`,
  `nature()`, `isConsolidated()`, `withNature` for routes; `perPack` caches per pack and nature). Routes take
  `?doc=consolidated` on `/xbrl`, `/xbrl.xml` and every `/xbrl/notes*` call; `inPack` refuses it unless the client is
  flagged `consolidated`.
- Data: consolidated statement lines in form data under `cfs.` (`financials/statements.ts` `fsKey(line, y, kind)`,
  `figuresFromFormData(fd, kind)`; three lines only group statements have, `cfs: true`: `minorityInterest`,
  `minorityProfit`, `associatesShare`; `pat` = profit attributable to the owners). Read with the same FIN_STATEMENTS
  reader — the reviewer picks "Consolidated" (the reader proposes it from the title / group lines); AOC-4 CFS always
  takes consolidated. Splits under `xbrl.cfs.*` (`XBRL_CFS_DETAILS`). Note values in `obligations.xbrl_notes_cfs`
  (migration 0023), same keys as `xbrl_notes`.
- MCA's generic rules, generated from both rule workbooks into `RULES` (`standaloneOnly`, `standaloneRoles`,
  `consolidatedMandatory`, `notInConsolidated`, `notInStandalone`, `consolidatedGeneral`) and applied by
  `taxonomy.ts` (`mandatoryIn`, `roleOffForNature`), `notes.ts` (`forNature`) and `aoc4.ts`:
  - not in a consolidated document — C&I: subsidiary information, KMP, signatories, directors' report, amalgamation,
    associates, joint ventures, secretarial audit, CSR; Ind AS: KMP, signatories, directors' report, secretarial audit,
    CSR (C&I rule 11 / Ind AS rule 10);
  - not in a standalone document — the consolidated FS note [202600] / [613400] (rule 14 / 13);
  - general information in a consolidated document: only the 14 listed elements, same values as standalone (rule 13 / 12);
  - mandatory only in a consolidated document: minority interest and its share of profit (C&I), non-controlling
    interest (Ind AS); mandatory only in a standalone one: proposed dividend, money raised by public offer, cost
    records, the employee benefits text block, whether a subsidiary company; Ind AS [611400] (separate FS).
- Statements: C&I `MinorityInterest` in the balance sheet, `ProfitLossOfMinorityInterest` (entered negative — the
  taxonomy adds it) and `ShareOfProfitLossOfAssociates` in the P&L; Ind AS `NonControllingInterest`,
  `ProfitOrLossAttributableToOwnersOfParent` / `…NonControllingInterests`, share of associates, and
  `ProfitLossForPeriod` = owners + non-controlling interests.
- Tests `server/tests/xbrlConsolidated.test.ts`; smoke (`smoke-xbrl.ts`) writes `/tmp/smoke-aoc4-xbrl-cfs.xml` and
  checks AOC-4 CFS for a non-XBRL group company; e2e `e2e/xbrl-consolidated.spec.ts`. The Ind AS consolidated
  instance passes `xbrl-schema-check.py` against MCA's validator copy.

## Ind AS (taxonomy 2017, V1.2)
- Sources (data only; nothing from them is run): the ICAI package `Taxonomy_for_IND-AS_V1.2_31-03-2017.zip` (sha256
  `24cbfaa6…ed84`, files dated Feb–Mar 2018, holds the taxonomy workbook `IndAS taxonomy As on 31.03.2017.xlsx`), the copy
  MCA's validation tool downloads `Taxonomy-2017-03-31.zip` (same concepts, calculation arcs and defaults; it adds the
  V3 SRN pattern — two letters + seven digits — so **generate from this copy**), the business rules
  `Business_Rules_IndAS_Taxonomy_V1.2.xlsx` (sha256 `8bd65e3b…0ce1`, 17 Feb 2018) and the Filing Manual Ind AS V1.0.
- Generate:
  `python3 -I server/scripts/xbrl-taxonomy.py --pack indas2017 <validator copy dir> server/src/xbrl/indas2017.generated.ts`
  `python3 -I server/scripts/xbrl-notes-taxonomy.py --pack indas2017 <validator copy dir> <business rules.xlsx> server/src/xbrl/indas2017.notes.generated.ts`
  The notes generator reads roles, labels and presentation from the workbook inside the folder and tables from the
  definition linkbase XMLs. Result: 60 roles, 205 tables, 241 mandatory and 111 conditional rules.
- What's different from C&I: the balance sheet, P&L and cash flow are **notes** ([110000], [210000], [310000] direct /
  [320000] indirect — only the method chosen in general information is filed); general information, auditor and
  signatories are [700300], [700400], [700500] (same element names as C&I, built by `aoc4.ts` from the records; the
  employees / sustainability elements don't exist in Ind AS); 58 standalone notes (consolidated [613400] left out).
- Defaults (`noteDefaults.ts`): statement lines read on the filing that mean the same in Division II go to the
  [110000] / [210000] notes (`INDAS_LINE`: share capital → EquityShareCapital, reserves → OtherEquity, borrowings →
  BorrowingsNoncurrent / Current, …); lines without a Division II equivalent (loans and advances, other financial
  assets / liabilities) are typed or read with AI. Share capital: equity classes only (`ClassesOfEquityShareCapitalAxis`;
  preference shares are usually financial liabilities under Ind AS). Totals (Equity, Assets…) come from the
  calculation linkbase.
- **First-time adoption (Ind AS business rule 16).** When "Whether company has adopted Ind AS first time" ([610900])
  is Yes, every [110000] balance-sheet figure given for this year or last year needs one at the date of transition
  (PY0 = start of last year), not in the company's first or second financial year. Statement lines carry a third
  balance-sheet column `py0` (`Figures`, `fs.<line>.py0`; read by the FIN_STATEMENTS reader as the transition column;
  the reviewer ticks "First Ind AS financial statements"; Ind AS form packs show the column). [110000] items are marked
  `transition` (PY0 shown and filed only for first-time adopters); totals at PY0 come from the calculation linkbase,
  mandatory blanks at PY0 are 0 once opening figures are entered, and a missing opening figure or "Equity as per
  Indian GAAP" is a fix (`noteFacts.ts`, `adoptsIndAsFirstTime`). The opening balance sheet must balance
  (`checkStatements`).
- Every Ind AS note asks "Whether there are any …" (mandatory). Unanswered, it is reported as **No** with a warning on
  the note, so the CS confirms it.
- Tests `server/tests/xbrlIndAs.test.ts`; the smoke (`smoke-xbrl.ts`) switches the demo client to Ind AS and writes
  `/tmp/smoke-aoc4-xbrl-indas.xml`, which `xbrl-schema-check.py` validates against the validator copy (the checker tells
  the two packages apart by their folders).

## Updating the taxonomy
Download MCA's package, unzip, run `python3 -I server/scripts/xbrl-taxonomy.py <dir> server/src/xbrl/ci2016.generated.ts`
(or `--pack indas2017 <dir> server/src/xbrl/indas2017.generated.ts`), rerun the notes generator, run the tests.


## Checked against MCA's validation tool v5.1 (31 Dec 2026)

Complete demo documents pass MCA's XBRL validation tool v5.1 (02-12-2025) with 0 errors: C&I standalone and
consolidated (C&I 2016 as revised 2024), Ind AS standalone, consolidated and first-time adoption (Ind AS 2017). What
the tool asks for beyond the business-rule workbooks, and Statutra now checks:

- every statement total needs at least one of its parts in each role (cash flow: only the method chosen; C&I: not the
  discontinuing operations split), and parts add up — the notes' arithmetic includes the statement figures;
- previous-year amounts and yes/no answers outside the current-year-only roles; movements entered for one year only get
  0 for the other (flagged);
- tables that must be given (generated from the tool's rule files): for each date a line is > 0 / ≠ 0, when a question
  is Yes, or every year;
- an amount at an axis's total needs a member under it (e.g. owned / leased assets); required items on table rows roll
  up to the totals; row descriptions go up to the parent members;
- items only valid inside a table are never written without their dimensions (statement lines and their calculation
  break-ups may be); axes whose default member isn't usable need a member;
- shareholder PAN / CIN for India, auditor firm FRN, employees in the consolidated document, subsidiaries and entities
  consolidated, Ind AS tax on continuing operations, the first-time adoption reconciliations for the current year and
  the opening balance sheet for every line given.
