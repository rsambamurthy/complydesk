# MCA Watch

Finds new MCA documents (notifications, circulars, notices, XBRL taxonomy / business rules / validation tool releases), has Claude read each one, and turns the reading into proposals that **Integrata applies or dismisses one by one**. Nothing reaches firms until a proposal is applied (a rule change) or a draft update is published under Regulatory updates. Console: Integrata platform → **MCA Watch** (`/platform/watch`, platform admins only).

## 1. Finding documents

MCA's site refuses requests from servers (tested from Railway, 29 Dec 2026: 403 Access Denied on every page). We don't disguise the server as a browser; documents come in three ways:

| Way | How | Code |
|---|---|---|
| Chrome extension | On an MCA listing page, **Send MCA updates** in the extension panel: the page's links go to `POST /api/ext/mca-watch`; for new items Statutra lacks, the extension downloads the PDF in the user's browser and uploads it (`POST /api/ext/mca-watch/:id/document`, only while the item has no document). | `extension/content.js` `links()`, `extension/panel.js` (MCA updates card), `routes/ext.ts` |
| Server check | Daily job `watch.daily` at 07:00 IST (pg-boss) checks `WATCH_SOURCES` — XBRL India (in.xbrl.org) on; e-Gazette off until its incomplete certificate chain is handled (`NODE_EXTRA_CA_CERTS`). Also **Check server sources now** in the console. | `services/watch.ts` `checkSources`, `jobs.ts` |
| By hand | **Add a document**: title, link, pasted text and/or PDF. Also: drop the PDF on an item that has only its link. | `routes/watch.ts` |

Which links are documents is pure and shared by both: `watch/items.ts` — `linksFromHtml` (server pages → links with their row text), `pickItems` (watched hosts only: mca.gov.in, egazette, in.xbrl.org; document links or notice-like titles; navigation dropped; title from the row when the link just says "Download"; date in Indian formats), `itemKey` (the same document always has the same key, so a page sent twice adds nothing). Table `watch_items` (platform-wide, unique `key`).

## 2. Reading

`analyse(id)` sends the PDF (or the text, or — with neither — only the title and link, said so in the reading) to Claude with the list of built-in rules and their current values; one forced tool call (`watch/analyse.ts`: `WATCH_RULES`, `WATCH_TOOL`). Without an AI key (or `EXTRACT_DRIVER=mock`) a keyword stand-in reading, marked "stand-in". Daily limit `WATCH_AI_DAILY_LIMIT` (default 40). The job reads up to 15 waiting items a day, those with documents first.

## 3. Proposals

`toProposals` (pure) turns the reading into:

| Proposal | Applying it does | Safety |
|---|---|---|
| Update for firms (REG_UPDATE) | Creates a **draft** regulatory update (`services/regulatory.ts saveUpdate`) — published from Regulatory updates as before | Unknown forms / flags dropped |
| Rule change (RULE_CHANGE) | Changes the built-in rule for every firm through `services/rules.ts savePlatformRule` (history, re-sync, note "Changed from MCA Watch") | Only due date, late fee, dates in force, active; known rule codes only; the merged rule must pass `ruleInput` (the same validator as the rule screens) or it is refused; console asks to confirm; reversible under Built-in rules |
| Form change (FORM_CHANGE) | A developer brief (what changed, source, which files: `eforms/forms.ts`) to copy into an issue | No code is changed automatically |
| XBRL change (TAXONOMY) | A developer brief (rerun `xbrl-notes-taxonomy.py` / `xbrl-taxonomy.py`, tests, MCA validation tool) | No code is changed automatically |

Each apply / dismiss is stored on the item (`actions`, by whom, when) and in the audit log; when every proposal is handled the item is DONE. Items can be ignored or reopened.

Statuses: NEW (no document) → READY → ANALYSED (to review) → DONE; IGNORED; FAILED (reading failed — read again or attach the PDF).

## Next

- Pull requests for form and XBRL changes (an agent regenerates files and runs the tests; a person merges).
- e-Gazette once its certificate chain is handled.

Tests: `tests/watch.test.ts` (items, dates, keys, proposals, rule merge + validator). Smoke: `scripts/smoke-watch.ts`. E2E: `e2e/mca-watch.spec.ts`.
