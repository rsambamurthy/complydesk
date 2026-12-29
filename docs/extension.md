# Statutra Chrome extension — MCA form filler

Fills MCA V3 web forms from a filing's MCA form data (docs/eforms.md), in a side panel next to the portal.
The person checks every value, saves, signs with DSC and submits on the portal — the extension never clicks buttons, submits or signs.

## How it works
1. In Statutra: **MCA form filler** (left menu) → download, install (Load unpacked) and **Create a connection code** (one per browser; shown once; disconnect any time).
2. In the panel: Statutra address + code → pick the filing (open filings that have form data).
3. On the portal, open the form and enter the CIN, then **Find fields on this page**: the panel reads each field's label on the page (label tag, aria-label, or the nearest text before it — table cells included) and matches it to Statutra's fields by wording (`extension/lib/match.js`; aliases in `server/src/eforms/forms.ts`). Locked fields (pre-filled by MCA) are left alone.
4. Untick or re-point any match, **Fill**: values are set the way typing would (input/change events, so the portal's own checks run); dates stay dd/mm/yyyy (converted for date inputs); Indian commas are dropped from numbers; drop-downs are matched by option text. Filled fields get a green outline, failures a red one with the reason.
5. Anything unmatched: click into the portal field, then **Put in selected field**. Tables (shareholders, directors, meetings): **Copy for Excel** into MCA's templates.

## Security
- The connection code is a bearer token (`cdx_…`, stored as sha256 in `api_tokens`), usable only on `/api/ext` (who am I, filings with form data, a filing's form data) — read-only, the user's own client scope, firm staff only. Revoked codes stop at once.
- The extension can run only on `*.mca.gov.in` and on the Statutra address the user grants when connecting.

## Code and tests
`extension/` (manifest V3, `panel.*`, `content.js`, `lib/match.js`) — served zipped at `/api/extension.zip`; `server/src/routes/ext.ts`; `requireExtension` in `auth/session.ts`; web `pages/Extension.tsx`.
Tests: `server/tests/extension.test.ts` (matching), `server/scripts/smoke-ext.ts` (API), `extension-test/` (mock MCA form + panel harness with a `chrome.*` stub, for Playwright).

The portal's real labels aren't published: the matching was built on MCA's instruction-kit wording and a mock form. Check it on the live portal and add aliases in forms.ts where a field isn't matched.

Next: publish on the Chrome Web Store (so firms install with one click instead of Developer mode).


## Filing status (SRNs) from the portal

- Pure `extension/lib/srn.js` (tested in `server/tests/extension.test.ts`): SRN tokens, status phrases in order (rejected / not approved → resubmission → pending → approved), latest date on the row, one SRN per row, whole-page reads marked not `sure`.
- `content.js` `rows()` returns visible rows (tr, role=row, li, cards) that contain an SRN — read only.
- API: `GET /api/ext/filed` (stage FILED with an SRN) and the extension's one write, `POST /api/ext/srn-status` (compliance.work; SRN must match the filing; applied through `services/workflow.move` — `approved`, or `resubmit` for resubmission / rejection — with a note saying it was read from the portal; audit `obligation.mca_status`). CORS for the extension allows GET and POST.
- Harness: `extension-test/mock-mca-history.html?rows=SRN|FORM|STATUS,…` with `harness.html?mca=…`.

## MCA master data from the portal

- Pure `extension/lib/master.js` (tested in `server/tests/master.test.ts`): `readMasterData({ lines, tables })` reads View Company/LLP Master Data (company label/value pairs — tab, colon, next-line or same-line; directors table DIN/PAN; index of charges) or View Director Master Data (DIN, companies with begin / end dates). Labels are matched after normalising; the first occurrence wins.
- `content.js` `page()` returns the page's visible text lines and its tables (table, role=table/grid, mat-table) — read only.
- API: `POST /api/ext/mca-master` (`services/mcaMaster.ts`). Company page → matched to a client by CIN; stored as an MCA_MASTER read (`extractions`, `model = mca-portal`, no file, no AI) with notes from `portalNotes` (director in office here but not on MCA, ceased on MCA, appointment dates, open charges missing from the register of charges, company status / ACTIVE compliance) and MCA's last AGM / balance sheet date / charges; the panel opens `/clients/:id?mca=<read id>` (or `/clients?mca=…` for a new company) and the person saves in the usual review screen. Needs `clients.manage`. Director page → `compareDirector` against people with that DIN; read only.
- Harness: `extension-test/mock-mca-master.html?cin=…&name=…` with `harness.html?mca=…`.
- Smoke: `scripts/smoke-master.ts`.

## MCA updates for MCA Watch

- `content.js` `links()` returns every link on the page with the text of its row — read only. The panel's **MCA updates** card sends them from an MCA page (`POST /api/ext/mca-watch`); Statutra picks the documents (`server/src/watch/items.ts`) and answers which new items still need their PDF. The panel fetches those PDFs in the user's browser (MCA refuses servers) and uploads each once (`POST /api/ext/mca-watch/:id/document`).
- Items go to Integrata's MCA Watch console only; nothing changes in the user's workspace. See `docs/mca-watch.md`.
