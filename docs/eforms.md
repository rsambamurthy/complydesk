# MCA form data packs

MCA V3 forms are web forms filled on the portal (enter the CIN and the portal pre-fills the registration details). For each filing that has a pack, Statutra lays out every field of the form in the form's own order and wording, filled from the records, so the team copies values in rather than looking them up.

Open it from the filing (**Open … form data**) or `/filings/:id/form`. Each field shows where its value comes from:
- **From records** — client details, directors & KMP, register of members, auditor, AGM dates, meetings held. A missing one links to where to fix it.
- **Client profile** — typed once and reused every year (PAN, telephone, website, business activity codes).
- **This filing** — typed for this filing only (turnover, net worth, reason for cessation, shares allotted…).

Tables (shareholders, directors & KMP at year end, changes in the year, meetings and attendance) have a **Copy** button that copies them tab-separated, ready to paste into MCA's Excel templates. **Download Excel** gives the whole pack; **Print** a clean copy. The attachments to upload are listed at the end. Empty fields show in the pre-filing check.

| Pack | Rule codes | Notes |
|---|---|---|
| MGT-7 / MGT-7A | MGT7, MGT7A, MGT7A_OPC | Parts I–XI; AGM due date (31 Dec for the first FY); MGT-8 flagged when paid-up ≥ ₹10 cr or turnover ≥ ₹50 cr |
| AOC-4 | AOC4, AOC4_OPC | Part A, auditor; Part B = every Schedule III line, current and previous year (`fs.<line>.cy/py`, read from the statements or typed); CSR annexure flagged on s.135 thresholds (net worth, turnover, profit from the lines) |
| AOC-4 XBRL | AOC4_XBRL | Same data + *XBRL details* parts (`xbrl.*`: employees, board meeting, rounding, revenue / depreciation splits, CSR, EPS, shares, signing auditor); table *XBRL working paper*; Statutra generates the instance document — see `docs/xbrl.md`. |
| DIR-12 | DIR12 | Purpose from the director's dates; category; reason for cessation; attachments by purpose |
| ADT-1 | ADT1 | Auditor, term, appointment date |
| PAS-3 | PAS3 | Allotment details; amount = shares × (nominal + premium); extra attachments for private placement / non-cash |

Not filled automatically (yet): uploading to MCA — V3 has no public filing API; a browser extension that fills the portal from the pack is the next step.

Code: specs as data in `server/src/eforms/forms.ts`; pure builder `eforms/build.ts` (tested in `tests/eforms.test.ts`); `services/eforms.ts` (context, save inputs, Excel); routes `GET/PUT /api/obligations/:id/form`, `GET /api/obligations/:id/form.xlsx`; web `pages/FormPack.tsx`. Add a form = one spec in forms.ts + a test.


## Packs added (Nov 2026)
| Form | Comes from |
|---|---|
| DPT-3 | Paid-up capital from records; net worth, reserves and each category of money not treated as deposits typed per filing (total worked out); auditor's certificate asked only when deposits were accepted |
| MSME-1 | Half-year from the due date; suppliers, amount due and reasons typed per filing |
| CHG-1 | The register of charges entry created / modified on the event date (holder, amount, type, property, terms); creation vs modification worked out |
| CHG-4 | The register of charges entry satisfied on the event date (charge ID, holder, amount) |
| MGT-14 | The meeting and passed resolution(s) that created the filing (`FormCtx.fromMeeting`); section typed |
| SH-7 | Meeting; authorised capital after from Details, before typed; increase worked out |
| INC-22 | New address from Details, effective date, premises (NOC asked when not owned), police station, geo-location |

`FormCtx` now carries `charges` (register of charges) and `fromMeeting` (the meeting item whose `createdObligationIds` holds the filing). Labels follow the forms as we know them — to be checked against MCA's current instruction kits by a practising CS.


## LLP packs (Jan 2027)
| Form | Comes from |
|---|---|
| LLP Form 11 | Partners in office on 31 March (designation, DIN / DPIN, individual or body corporate, obligation of contribution, contribution received — on the person record); counts of designated partners / partners; totals worked out (blank until every partner has both amounts); changes during the year (admitted / ceased); turnover, penalties and compounding typed; certification: a practising CS when the obligation of contribution exceeds ₹50 lakh or turnover exceeds ₹5 crore (rule 25(2)), else a designated partner other than the signatory |
| LLP Form 8 | LLP details and the partners' total obligation; Part A solvency (books kept, able to pay debts); the turnover (> ₹40 lakh) and contribution (> ₹25 lakh) declarations worked out from Part B and the partners; Part B heads `llp.<head>.cy/py` (typed or from a trial balance — docs/trial-balance.md); contingent liabilities; certification by the auditor when either limit is crossed (MCA's instruction kit), with a note when only one is (rule 24(8)'s proviso reads "or") |
| LLP Form 4 | The partner and the event date, like DIR-12: purpose from the person's dates, DIN / DPIN, individual or body corporate, obligation of contribution, designated partners after the change |

Heads, checks and thresholds are pure in `server/src/financials/llpStatements.ts` (`LLP_BALANCE`, `LLP_INCOME`, `checkLlp`, `form8Certifier`, `form11Certifier`); tests `tests/llp.test.ts`; smoke `scripts/smoke-llp.ts`. Partner amounts: `people.contribution_agreed`, `contribution_received`, `body_corporate` (validators: a designated partner needs a DIN unless a body corporate; received ≤ obligation; amounts only for partners). Reading board papers for an LLP offers only the LLP's event filings, and a DIR-12 / INC-22 read from its papers becomes LLP Form 4 / Form 15 (`EQUIVALENT` in `extract/normalise.ts`).


## MGT-8 and MR-3 (Jan 2027)
Not MCA web forms but documents by a practising CS — the pack is the working paper and the print is the document.
- Who needs them: `server/src/compliance/thresholds.ts` (`mgt8Reasons`, `secretarialAuditReasons`, `boardNeeds`), used by the engine
  conditions `MGT8` / `SECRETARIAL_AUDIT` (catalogue rules `MGT8` — due with MGT-7; `MR3` — 31 Aug working target; `SEBI_SCR` — Reg 24A,
  listed, 30 May), by the packs and by MGT-7's attachment list. Flags `mgt8` (turnover ≥ ₹50 crore) and `secretarialAudit` (turnover /
  borrowings) cover what the client record doesn't hold.
- Items as data: `certs/items.ts` — `MGT8_ITEMS` (the 18 matters of Form MGT-8 part B), `MR3_LAWS` (Form MR-3 paras (i)–(v); SEBI
  regulations and LODR only for listed companies; SCRA / Depositories Act for listed or demat), `boardEvidence`, `specificEvents`,
  `filingsOfYear`, `meetingsOfYear`, `directorChanges`. Each item: evidence text, a suggested finding (or none when the records can't
  tell), an optional table. `FormCtx` carries `filings` (due or arising in the FY), `registerEntries` and `flags` for these packs.
- Packs `MGT8` / `MR3` in `eforms/forms.ts`: per item `mgt8.<key>.records` / `.status` (default = suggestion, via a function default in
  `build.ts`) / `.remark`; MR-3 `mr3.<law>.*`, `mr3.board.*`, `mr3.notice|majority|systems`, `mr3.otherLaws`, `mr3.observations`,
  `mr3.events`; signatory `pcs.*` (name, firm, ACS/FCS, membership, C.P., peer review, UDIN, place, date).
- Text: pure `certs/document.ts` `buildCertificate` (Form MGT-8 / Form MR-3 wording, "I" or "We" by whether a firm is named, Annexure A for
  MR-3, `missing` = unanswered items and observations without a remark); `GET /api/obligations/:id/certificate`; web `pages/CertificatePrint.tsx`
  (`/filings/:id/certificate`). Tests `tests/certs.test.ts`; smoke `scripts/smoke-certs.ts`.
