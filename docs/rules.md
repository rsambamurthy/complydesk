# How Statutra works out compliance dates

The compliance calendar is generated from **rules stored as data**. Nothing about a due date is hard-coded.

## Layers
1. **As shipped** — `server/src/compliance/catalogue.ts`, loaded on every deploy.
2. **Integrata** — the platform console (Integrata platform → Built-in rules) can change any shipped rule or add new ones. These rows are marked `PLATFORM` and a deploy never overwrites them. "Back to the rule as shipped" undoes a change.
3. **A firm** — Administration → Compliance rules. A firm can change any rule for itself (its version wins for that firm only) or add its own rules. "Back to the built-in rule" undoes it.

Every change is recorded in `rule_history` (who, when, before, after) and shown on the rule's History tab. Saving recalculates the calendars straight away (a firm's change: that firm; Integrata's change: every firm, in the background) and again nightly.

## A rule
| Part | Meaning |
|---|---|
| Form / description / law | What it is (e.g. AOC-4, Financial statements, Sec 137) |
| Applies to | All conditions must hold: company type (Private / OPC / Public / LLP), small company or not, client ticks (MSME dues, outstanding loans), first financial year only, auditor's term ends that year, MGT-8 applies, secretarial audit applies (`compliance/thresholds.ts`: listed, paid-up capital from the client, or the `mgt8` / `secretarialAudit` ticks for turnover and borrowings). Nothing ticked = all companies. |
| Kind of due date | See below. How often it recurs follows from the kind. |
| Late fee | ₹ per day (shown as an estimate when late) or a note |
| In force from / until | Due dates outside these are ignored — a change in law is a new rule from a date, the old one ending the day before |
| Use this rule | Switch off without deleting |

## Kinds of due date
- **Fixed date** — day and month, in the FY or the year after (DPT-3: 30 June after the FY).
- **Several dates** — one item per period (board meetings by quarter; MSME-1 by half-year).
- **Days after an anchor** — the AGM held, the first board meeting of the FY, or incorporation. AGM and board-meeting dates come from marking the meeting held. Until known the date is *estimated* from the last permitted AGM date or a fixed date (or not shown).
- **Last AGM date** — 6 months after the FY ends; 9 months for the first FY.
- **Each director, every N years** — DIR-3 KYC: from the FY of the last filing + N, else the FY of DIN allotment + N + 1, by the set day.
- **Days after an event** — added by hand from a client's Compliance tab (appointment, allotment, charge…).

## Years and edge cases
- The calendar covers last FY (its annual filings fall due this year) and the current FY.
- Nothing is due before incorporation. A company incorporated in January–March has a first FY ending the next 31 March.
- Items already filed or held keep their dates when rules change; untouched items the rules no longer produce are hidden; items someone worked on stay.

The engine is `server/src/compliance/engine.ts` (pure, unit-tested in `server/tests/engine.test.ts`).

## Not when a flag is set
`applies.notFlags`: the rule applies only when none of these client flags are on. AOC-4 has `notFlags: ['xbrl']` and AOC-4 XBRL (`AOC4_XBRL`) has `flags: ['xbrl']`, so ticking *Files financial statements in XBRL* on a client swaps one for the other (the old filing is marked stale unless work started).

## Tax dates (GST, income tax, TDS/TCS)

Built-ins in `server/src/compliance/taxCatalogue.ts`, spread into `CATALOGUE`. Tracked, not filed. Every rule needs a client flag (`gstRegistered`, `incomeTax`, `tdsDeductor`, `tcsCollector`), with detail flags (`gstMonthly`, `gstComposition`, `gstAnnual`, `gst9c`, `taxAudit`, `transferPricing`, `tdsSalary`, `tdsNonResident`) choosing between variants through `flags` / `notFlags`. `FLAG_PARENT` (lib/validators.ts) hides a detail flag on the client form until its parent is ticked. Monthly rules are `PERIODS` with 12 (PMT-06: 8) periods; `frequencyFor` calls 8+ periods MONTHLY. Income tax follows the Income-tax Act 2025 / Rules 2026 (form numbers 26, 130, 131, 138, 140, 143, 144); FY 2025-26 obligations name the old forms. Tests: `tests/engine.test.ts` ("GST, income tax and TDS").
