# Trial balance → financial statements (AOC-4, LLP Form 8)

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

## Note items (AOC-4 XBRL) — `financials/tbNotes.ts`
On an AOC-4 XBRL filing, a ledger on **employee benefits, finance costs, other expenses or other income** can also go to a
note item: Salaries and wages, Salary to directors, Contribution to PF, Gratuity, Interest on term loans from banks, Rent,
Power and fuel, Legal and professional, Payment to auditor (audit / taxation / other), Interest on fixed deposits… (`NOTE_ITEMS`,
the element per taxonomy where C&I 2016 and Ind AS differ). Items are suggested from the ledger name (`suggestItem`) and
saved per client with the line (`tb_mappings.note_item`; `-` = no break-up). Changing a ledger's line clears its item.

A line is all or nothing: once any of its ledgers has an item, its ledgers without one go to the line's **rest** item
(Other employee related expenses, Other borrowing costs, Miscellaneous expenses, Miscellaneous other income), so the parts
always add up to the statement figure (MCA's "Expected value" rule). On **Use as the financial statements**, for each year
uploaded, every plain (non-dimensional) value under those lines' totals in the calculation linkbase is replaced
(`replaceUnder`, via `services/xbrlNotes.ts` `replaceBreakups`) — an earlier AI read can't leave a total unequal. Lines
with no item are left as they are. Every item is a leaf under its total on a notes screen in both packs (tested);
the complete C&I and Ind AS demos with their P&L break-ups from a trial balance (`tests/fixtures/tbDemo.ts`) pass every rule.

## API (firm staff; writes need `compliance.work`, audited)
`GET /api/obligations/:id/tb` · `POST …/tb?year=cy|py` (file) · `DELETE …/tb?year=` · `PUT …/tb/map {map?: {ledger name: line | null}, notes?: {ledger name: note item | "-" | null}}` · `POST …/tb/apply`.
Stored: `obligations.tb` (per year: file name, ledgers, debits, credits). Web: `components/TrialBalance.tsx` on the form pack.

Smoke `scripts/smoke-import.ts`; tests `tests/trialBalance.test.ts`, `tests/tbNotes.test.ts`; e2e `e2e/import.spec.ts`.


## LLP Form 8
On an LLP Form 8 filing the same screen maps ledgers to the **Part B heads** (`financials/llpStatements.ts`: `LLP_TARGETS`,
`suggestLlpLine`, `buildLlpFigures`) instead of Schedule III lines. The suggestion starts from the Schedule III suggestion and
moves it to the Form 8 head (share capital → contribution received, borrowings → secured / unsecured loans by the ledger or
group name, other expenses → administrative / selling / power and fuel / payment to auditors / insurance / stores by name);
partners' capital accounts → contribution received, current accounts and drawings → reserves and surplus, accumulated
depreciation → less: depreciation. Net fixed assets, net turnover, totals, profit before and after tax are worked out; the
year's profit goes to reserves (profit transferred to reserves = profit after tax). Checks (`checkLlp`) include the contribution
against the partners' total received on record (Form 11 must match Form 8). Using it writes `llp.<head>.cy/py`.
Which statements a filing gets is `kitFor(ruleCode)` in `services/trialBalance.ts`; a saved ledger choice that isn't one of the
filing's heads falls back to the suggestion. Note items are AOC-4 XBRL only.
