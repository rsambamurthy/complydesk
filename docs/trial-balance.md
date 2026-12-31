# Trial balance → financial statements (AOC-4)

On an AOC-4 or AOC-4 XBRL filing (standalone statements), the firm uploads the client's trial balance for this year and,
if it wants, the previous year. Each ledger gets a Schedule III line; the ledgers add up into the statements, which are
checked and then used as the filing's financial statements (the same form data `fs.<line>.cy/py` that typing, the AI
reading of signed statements and the XBRL workbook fill).

## Reading the file (`financials/trialBalance.ts` `parseTrialBalance`, pure, tested)
- Excel (.xlsx) or CSV. Old .xls is refused with "save it as .xlsx". The first visible sheet with ledger balances is used.
- Header: a name column (particulars / ledger / account / name …) and Debit + Credit columns, anywhere in the first 30
  rows (two-row headers like Tally's "Closing Balance / Debit | Credit" work; closing columns are preferred over opening
  or transactions). Failing that, one balance column with Dr / Cr ("1,234.00 Dr") or signed amounts. An optional group
  column (group / under / parent).
- Totals rows ("Total", "Grand Total") and zero balances are skipped.
- Tally's detailed trial balance repeats each group with its total above its ledgers. Rows named like a known group
  (Tally's primary and common groups, `KNOWN_GROUPS`) are taken as headings when their balance equals the rows under
  them. Several readings can add up (siblings that happen to sum to a neighbour); the one chosen is the one where the
  top-level rows balance, searched headings-first (`markHeadings`). Ledgers under a heading get it as their group.
- Up to 5,000 ledgers (more → upload the condensed trial balance).

## Lines (`suggestLine`)
By ledger name for specific words (salaries → employee benefits, interest on loans → finance costs, depreciation,
income tax, GST / TDS, opening / closing stock …), then by group (Tally's groups → lines, with the balance's sign deciding
e.g. debtors with a credit balance → other current liabilities), then general words in the name (sales, computers …).
Nothing is guessed beyond that: the ledger shows "— choose —".

Extra targets: **Opening stock** (change in inventories = opening stock − closing inventories) and **Leave out**.

The firm's choices are saved per client in `tb_mappings` (ledger name folded by `ledgerKey`) and used before any
suggestion — next year's trial balance arrives mapped. "Confirm suggestions" saves all suggestions shown.

## Figures (`buildFigures`)
Balance = debit − credit. Assets and expenses are debit balances; equity, liabilities and income credit balances.
Totals are worked out; profit before tax = income − expenses − exceptional items; profit = PBT − current tax − deferred
tax; **closing reserves = the reserves ledgers + the year's profit** (the profit and loss ledgers are still open in a
trial balance). The statements' own checks (`checkStatements`) run on the result; the trial balance's own debit − credit
difference is shown.

## Using it
`POST /api/obligations/:id/tb/apply` refuses while any ledger has no line. It writes every line for the years uploaded
(blank where no ledger goes) through `services/eforms.ts` `saveInputs`; a year not uploaded is left as it is.

## API (firm staff; writes need `compliance.work`, audited)
`GET /api/obligations/:id/tb` · `POST …/tb?year=cy|py` (file) · `DELETE …/tb?year=` · `PUT …/tb/map {map: {ledger name: line | null}}` · `POST …/tb/apply`.
Stored: `obligations.tb` (per year: file name, ledgers, debits, credits). Web: `components/TrialBalance.tsx` on the form pack.

Smoke `scripts/smoke-import.ts`; tests `tests/trialBalance.test.ts`; e2e `e2e/import.spec.ts`.
