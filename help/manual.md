# Statutra — User Manual

## 1. About Statutra

Statutra keeps every client company's Companies Act / MCA compliance on one calendar and moves each filing from "to do" to "approved by MCA" with a reviewer's check on the way. It is built for practices that look after private limited companies, OPCs, public companies and LLPs: company secretary (CS) firms, chartered accountant (CA) firms that handle their clients' company-law work, cost accountant firms, and in-house secretarial teams.

What it does for a firm:

- Works out every filing and meeting each client owes (AOC-4, MGT-7/7A, DIR-3 KYC, DPT-3, MSME-1, board meetings, AGM…) with due dates and late-fee estimates — and, when you switch them on for a client, GST, income-tax and TDS/TCS due dates too (tracked, not filed).

- Runs each filing through a fixed path: prepare → review → client approval (optional) → file → MCA approval.

- Reads company documents with AI (MCA master data, MGT-7, financials, challans, board minutes) so data is checked, not typed.

- Checks a filing against the records before approval, and prepares the MCA form data — with a Chrome extension that fills the MCA portal.

- Sends each person one reminder email a day.

Who signs is set by law, not by Statutra: most e-forms (AOC-4, DIR-12, PAS-3, SH-7, CHG-1, MGT-14 and others) can be certified by a practising CS, CA or CMA; MGT-8 and the secretarial audit report are for a practising CS. Every filing is signed by the professional with their own DSC.

### Who can do what

| Role                     | Who                             | Can                                                                                                              |
|--------------------------|---------------------------------|------------------------------------------------------------------------------------------------------------------|
| Firm Admin               | The firm's owner / lead partner | Everything in the workspace: settings, users, rules, clients, filings, approvals                                 |
| Partner / Reviewer       | Senior professional who signs off | Work on clients and filings; approve filings prepared by others; approve over the pre-filing check with a reason; billing |
| Executive                | Team member                     | Keep client records; prepare filings; read documents; use the MCA form filler                                    |
| Client Admin             | The client company's own person | See their company's calendar; approve filings for filing                                                         |
| Client Viewer            | The client company's own person | See their company's calendar (read-only)                                                                         |
| Integrata platform admin | Integrata                       | Approve firm sign-ups, manage trials, maintain the built-in compliance rules                                     |

A client user sees only the companies they are linked to. Whoever drafted a filing cannot approve it.

## 2. Process flow

A firm is set up once; clients' calendars then build themselves, events through the year add filings, and every filing follows one path to MCA approval.

![Statutra end to end · 4 stages](/help/image1.png)

Statutra end to end · 4 stages

Rows 1–2 are done once per firm and per client; rows 3–4 repeat all year.

### Each filing's stages

![Filing stages · 8 stages, 3 ways back](/help/image2.png)

Filing stages · 8 stages, 3 ways back

The reviewer can't be the person who drafted the filing; client approval is a firm setting.

### A meeting

Schedule → agenda → notice → attendance → held (calendar ticked off, AGM date recorded) → outcomes (passed items add their filings) → minutes signed. Details in section 7.

## 3. Getting started

A firm signs up, verifies its email and starts a free trial straight away (or waits for Integrata's approval, if that switch is on).

### Sign up and sign in

1.  Open Statutra and choose **Sign up**. Enter the firm name, a short workspace code (e.g. raoassociates), city, your practice (Company Secretaries, Chartered Accountants, Cost Accountants or in-house) and membership number, your name, email, mobile and a password.

2.  Open the verification email and click the link. If it doesn't arrive, use **Resend link** on the banner.

3.  Sign in with the **workspace code**, your email and password.

4.  The trial bar at the top shows the days left and the client limit. **Subscribe** on it opens **Administration → Plan & payment** (section 12).

![Sign-up page: create your firm's workspace](/help/image3.png)

*Sign up: the firm's workspace, the first admin, and the free trial.*

When a trial ends or a subscription lapses (7 days after its end date), the workspace becomes read-only: everything can be seen, nothing can be changed — except **Plan & payment**, so you can renew at once.

### Getting help

Click **?** at the top right of any page to ask Statutra a question. The assistant answers from this manual, knows which page you are on, and links to the sections it used; press 👍 or 👎 so Integrata can improve the answers. **Help** in the menu opens this manual inside Statutra, with a search box.

### Add your team

1.  **Administration → Users → Add user**: name, email, role (Firm Admin, Partner / Reviewer, Executive).

2.  For a client's own people, choose Client Admin or Client Viewer and pick their companies (type to search by name or CIN) — or add them from the client's **Client users** tab.

3.  Each user can switch their own daily reminder email off.

![Administration → Users](/help/image4.png)

*Administration → Users: the team, their roles and when they last signed in.*

### Firm settings (Administration → Settings)

| Setting                                                            | Default  | What it does                                                       |
|--------------------------------------------------------------------|----------|--------------------------------------------------------------------|
| A reviewer checks every filing before it is filed                  | On       | Maker-checker: a Partner / Firm Admin approves; the preparer can't |
| The client approves every filing before it is filed                | Off      | Adds a "With client" step for the client's admin                   |
| No approval or filing while the pre-filing check has things to fix | On       | Red items hold back approval; partners can override with a reason  |
| Remind this many days before the due date                          | 15, 7, 1 | Days the daily email mentions an item                              |
| Include overdue items every day                                    | On       | Overdue items stay in the email until done                         |
| Also email client users about their own company                    | Off      | Client users get their own digest                                  |

The same page shows today's reminder email and can send it to you now.

![Administration → Settings](/help/image5.png)

*Settings: filing workflow switches and the daily reminder email.*

## 4. Clients

Each client company's record drives its compliance calendar: change a record and the calendar is worked out again at once.

A client can be a **private limited company**, a **One Person Company**, a **public limited company** or an **LLP**. Pick the type on the client form; the calendar follows it:

- **Public company** (CIN with PLC): four board meetings a year, AGM, AOC-4, MGT-7 and ADT-1 as for a private company that isn't small. Tick *Listed* for a listed company — it gets MGT-15 (report on the AGM, within 30 days of it). Tick *Shares in demat* for the half-yearly PAS-6 (unlisted public companies, and private companies that aren't small).
- **MGT-8 and secretarial audit (MR-3)**: MGT-8 (the practising CS's certificate on the annual return, attached to MGT-7) is added for listed companies and companies with paid-up capital of ₹10 crore or more — tick *Turnover ₹50 crore or more* for the turnover case. MR-3 (the secretarial audit report, annexed to the board's report) is added for listed companies and public companies with paid-up capital of ₹50 crore or more — tick *Secretarial audit* for a public company with turnover of ₹250 crore or more, or any company with bank / financial institution borrowings of ₹100 crore or more. Listed companies also get the annual secretarial compliance report to the stock exchanges (SEBI LODR Reg 24A, within 60 days of the year end).
- **LLP** (enter the LLPIN, such as AAB-1234, in the CIN field): LLP Form 11 by 30 May and LLP Form 8 by 30 October; LLP Form 3, 4 and 15 when the agreement, partners or registered office change; DIR-3 KYC for each designated partner. Add partners on the **Partners** tab (it replaces Directors & KMP for an LLP) with the designation *Designated Partner* or *Partner*, their DIN / DPIN, and each partner's **obligation of contribution** and **contribution received** — Form 11 and Form 8 total them. Tick *Body corporate partner* for a company or LLP that is a partner. With income tax tracked, the LLP's return is due 31 July (31 October with a tax audit).
- **Directors appointed during the year**: enter the date the DIN was allotted; the first DIR-3 KYC then falls by 30 June of the third financial year after the one in which the DIN was allotted (for example, a DIN allotted in 2025-26 files first by 30 June 2029).

### Adding clients — three ways

| Way                  | Where                                  | Best for                                                                                             |
|----------------------|----------------------------------------|------------------------------------------------------------------------------------------------------|
| Add client           | Clients → **Add client**               | One company, typed in                                                                                |
| From MCA master data | Clients → **Add from MCA master data**, or the Chrome extension on the MCA page | Upload the master data page (PDF / screenshot), or read it straight from the portal with the extension; company and directors are filled in for you to check |
| Excel import         | Clients → **Import from Excel**        | Many companies at once — download the template, fill it, upload                                      |

The CIN must match the company type (PTC for private, OPC for one person companies). A CIN can be added only once.

### The client page

- **Compliance** — the client's filings and meetings (To do / Done / Everything), AGM date per year, **Add event-based filing**, **Find filings in board papers**.

- **Meetings** — board meetings, AGM and EGM of this client.

- **Directors & KMP** — name, designation, DIN / PAN, appointment and cessation dates, DSC expiry, last DIR-3 KYC year. **Read DSC files** fills DSC expiry from certificate files.

- **Shareholders** — the register of members; holdings and paid-up value add up automatically.

- **Auditor** — firm, FRN, appointment date, term (first and last FY). ADT-1 follows the term.

- **Details** — registered office, RoC, email, capital, and the applicability ticks (owes MSME suppliers \> 45 days → MSME-1; outstanding loans / money received → DPT-3), plus the tax ticks below.

#### GST, income-tax and TDS dates (tracked, not filed)

Statutra can put a client's tax due dates on the same calendar, with reminders, assignees and status — the returns themselves are still prepared and filed in your tax software or on the GST and income-tax portals. Nothing is added until you tick it on the client's **Details**:

| Tick | Adds |
| --- | --- |
| **GST: registered** | Quarterly GSTR-1 (13th) and GSTR-3B (22nd; 24th in Category Y states) and PMT-06 (25th) under QRMP |
| … **files monthly** | Monthly GSTR-1 (11th) and GSTR-3B (20th) instead |
| … **composition scheme** | CMP-08 (18th after each quarter) and GSTR-4 (30 April) instead |
| … **GSTR-9** / **GSTR-9C** | Annual return / reconciliation (31 December) |
| **Income tax: track** | Advance tax (15 June, September, December, March) and the return (31 October) |
| … **tax audit** | Form 26 (30 September; Forms 3CA/3CB/3CD up to FY 2025-26) |
| … **transfer pricing** | Accountant's report and tax audit by 31 October, return by 30 November |
| **TDS: deducts tax** | Deposit by the 7th (March: 30 April), Form 140 returns (31 July, 31 October, 31 January, 31 May), Form 131 certificates |
| … **salaries** / **non-residents** | Form 138 returns and Form 130 certificates (15 June) / Form 144 returns |
| **TCS: collects tax** | Form 143 returns (same dates as TDS) |

The detail ticks appear once the main tick is on. Income-tax forms follow the Income-tax Act, 2025 from tax year 2026-27; the form names show the old form for earlier years. When a date is extended by notification, change it under **Administration → Compliance rules**.

- **Registers** — the statutory registers (section 4, Statutory registers).

- **Documents** — company records; documents read by AI are kept here.

- **Client users** — the company's own people who can log in.

![Client page — Compliance tab](/help/image6.png)

*A client's page: tiles, tabs and the Compliance tab with the year's filings.*

![Client page — Directors & KMP tab](/help/image7.png)

*Directors & KMP: DIN, appointment, DSC expiry and last KYC year; Read DSC files fills expiry dates.*

**Edit details** changes the company record. **Read a document** updates the record from a document (section 8).

Tip: record the AGM date as soon as it is held (or mark the AGM held in Meetings). AOC-4 and MGT-7 due dates are estimates until then.

### Client compliance report

**Compliance report** at the top of a client's page opens a one-page report for the company: its status (on track / due soon / needs attention), what is overdue with late-fee estimates, what is waiting for the client's approval, what is due in the next 60 days, what was filed recently with SRNs, and DSCs to renew.

- **Print / save as PDF** for a meeting or a file.
- **Email this report to the client** sends it now — to the client's accounts email (Billing details), company email and client users, or to addresses you type.
- To send it to every client automatically on the 1st of each month, switch on **Administration → Settings → Client compliance report**.

Client users can open the same report for their own company.

### Statutory registers

The client's **Registers** tab keeps the registers the Act requires: members (MGT-1), allotments and transfers of shares, directors and KMP with their shareholding, charges (CHG-7), contracts in which directors are interested (MBP-4) and loans, guarantees, security and investments (MBP-2).

- Members and directors & KMP are built from the **Shareholders** and **Directors & KMP** tabs — fill in the particulars there (address, father's / spouse's name, date of birth…).
- The others take entries: open the register and press **Add entry**. Recording a charge adds CHG-1 to the calendar, its satisfaction adds CHG-4, an allotment adds PAS-3 and a special resolution for a loan or investment adds MGT-14.
- **To check before printing** lists missing particulars and holdings that the allotments and transfers don't add up to.
- **Print** opens the register on A4 landscape for printing or saving as PDF; **Excel** downloads it.
- A member or director named in a register can't be deleted — enter the date they ceased instead.

## 5. Dashboard and compliance calendar

The dashboard shows where every client stands today; the calendar lists every filing and meeting across clients.

**Dashboard:** tiles for Overdue, Due in 7 days, Due in 30 days, Open in all, Done (this and last FY); a banner for filings waiting for your review or approval; the overdue and next-7-days lists; clients needing attention.

![Dashboard](/help/image8.png)

*Dashboard: today's numbers, what's waiting for you, overdue and due-soon lists.*

**Compliance calendar:** filter by bucket (Overdue, This week, This month, Open, Waiting for review, With client, Done), client, form and year. Each row shows:

- **Due** — the date and how far away it is (red when late, amber within a week). "est." means the date depends on a date not yet recorded (usually the AGM).

- **Filing / meeting**, **Period**, **Status** (the stage), **With** (assignee) and **Late fee** (estimated additional fee so far, or "Fee applies").

![Compliance calendar](/help/image9.png)

*Compliance calendar: every client's filings and meetings, with stage, assignee and late fee.*

Click a row to work on it (section 6).

### Event-based filings

Filings triggered by an event (DIR-12, PAS-3, MGT-14, SH-7, CHG-1, CHG-4, INC-22, DIR-3 KYC change) are added when the event happens, due 30 days after it:

- **By hand** — client → Compliance → **Add event-based filing**: pick the filing, the event date, a description and (for DIR-12) the person.

- **From a meeting** — an agenda item marked passed adds its filing (section 7).

- **From board papers** — **Find filings in board papers** reads minutes and proposes them (section 8).

Recurring filings (AOC-4, MGT-7/7A, DPT-3, MSME-1, DIR-3 KYC, ADT-1, board meetings, AGM) appear on their own, from the rules and the client's records.

## 6. Working a filing

Every filing moves through the same stages; the buttons on the filing show only the steps you may take now, and every step is kept in its History (diagram in section 2).

| Stage                        | Who moves it on                                       | Button                                       |
|------------------------------|-------------------------------------------------------|----------------------------------------------|
| To do                        | Executive                                             | Start collecting data / Form drafted         |
| Collecting data              | Executive                                             | Form drafted                                 |
| Drafted                      | Executive                                             | Send for review                              |
| With reviewer                | Partner / Firm Admin (not the preparer)               | Approve (reviewed) / Return for changes      |
| With client (if switched on) | Client Admin, or the firm recording an email approval | Approve for filing / Send back with comments |
| Ready to file                | Executive                                             | Uploaded on MCA (enter SRN)                  |
| Filed                        | Executive                                             | Approved by MCA / MCA asked for resubmission |
| Approved by MCA              | —                                                     | Done                                         |

**Not applicable** (with a reason) closes a filing that doesn't apply; **Reopen** brings it back.

### Steps for the preparer

1.  Open the filing from the calendar or the client. Set **Assigned to** and notes if needed.

2.  **Start collecting data**, then prepare the form. **Open … form data** shows every field of the MCA form filled from the records (section 9).

3.  Attach documents (resolutions, financials, the draft form) under **Documents**.

4.  Look at the **Pre-filing check** and fix what's red. Attach the filled-in draft and press **Check the draft against records**.

5.  **Form drafted → Send for review** (add a note for the reviewer if useful).

6.  After approval: file on the MCA portal, then **Uploaded on MCA** with the SRN (9 letters and digits, e.g. AB1234567) and the date — or **Read the SRN and date from it** using the challan.

7.  When MCA approves: **Approved by MCA**. If MCA asks for changes: **MCA asked for resubmission** (with the reason) and the filing goes back to drafting.

### Pre-filing check

The check sits on every filing (open from Drafted to Ready to file):

- **Against the records** (always): a director who can sign (DIN, KYC up to date, DSC valid), late filing, documents attached, AGM date, auditor and FRN, MGT-7 vs MGT-7A, board meetings held (4, or 2 for small companies / OPCs), shares × face value = paid-up capital, DIR-12 dates and minimum directors, ADT-1 term, DPT-3 / MSME-1 ticks, and empty MCA form fields.

- **Draft form against the records** (on request): AI reads the attached draft; Statutra compares CIN, name, year, AGM date, capital, shares, directors, auditor FRN, event dates and DIN.

Red = to fix; amber = to look at; green = matched. While anything is red, **Approve** and **Uploaded on MCA** stay closed. A Partner or Firm Admin can still approve by writing why — it's kept in the History, and holds until the filing is sent back. Executives can't override.

![A filing with the reviewer](/help/image10.png)

*A filing with the reviewer: the stages, the MCA form data link, and the pre-filing check with 2 things to fix.*

### Client approval

With client approval switched on, a reviewed filing waits for the client. The client's Client Admin approves (or sends back with comments) from their own login; or the firm presses **Record client's approval** and notes how it was given (e.g. "by email on 24 Nov").

## 7. Meetings

A meeting goes schedule → agenda → notice → attendance → held → outcomes → minutes signed; marking it held ticks off the calendar and puts its filings on it (diagram in section 2).

1.  **Schedule** — Meetings (or the client's Meetings tab) → **Schedule a meeting**: board meeting, AGM or EGM; date, time, mode (in person / video / hybrid), venue or link. Standard items are added for you (the first board meeting of the year also gets MBP-1 / DIR-8 disclosures).

2.  **Agenda** — add items from about 20 templates (appointment of an additional director, allotment of shares, borrowing and charge, change of registered office…) or your own wording. Items about a person need the person picked.

3.  **Notice** — record when the notice went out; tick shorter-notice consent if that applies. **Print** gives the notice.

4.  **Attendance** — present, by video, leave of absence or absent for each director; members present for a general meeting.

5.  **Held** — mark it held on the date. The AGM / board meeting on the calendar is ticked off, and the AGM date feeds AOC-4, MGT-7 and ADT-1 due dates.

6.  **Outcomes** — mark each item passed, noted, deferred or not passed. A passed item adds its filings (DIR-12, PAS-3, CHG-1, MGT-14, SH-7, INC-22…) dated the meeting day. Changing an outcome back removes filings nobody has started.

7.  **Minutes** — drafted from attendance and outcomes; edit, print, then **Sign minutes** (this locks the outcomes).

![A board meeting](/help/image11.png)

*A scheduled board meeting: status steps, the notice warning, agenda items and attendance.*

The checks are warnings — the CS decides:

| Check                      | Rule                                                                                                                                        |
|----------------------------|---------------------------------------------------------------------------------------------------------------------------------------------|
| Notice                     | Board: 7 days (s.173(3)). General meeting: 21 clear days (s.101); shorter notice can be recorded                                            |
| Quorum                     | Board: one-third of directors or 2, whichever is higher; video counts (s.174). Private company general meeting: 2 members in person (s.103) |
| Gap between board meetings | Not more than 120 days (s.173(1)); small companies and OPCs exempt                                                                          |
| Minutes                    | Signed within 30 days of the meeting (SS-1 / SS-2)                                                                                          |

Template wording is a starting draft for the CS to adapt.

### Drafting with AI

When the AI is switched on for your workspace:

- **Add an item → ✦ Describe it — AI drafts it**: write a sentence with the names, numbers and dates you have ("allot 5,000 equity shares of ₹10 at ₹100 each to Anita Rao on private placement"). The AI drafts the title, the resolution, the kind (board / ordinary / special), the filings it will create and — for a general meeting — the explanatory statement. Anything missing is left as ___ and listed; figures you didn't give are flagged. You check and edit before **Add to agenda**.
- **Explanatory statement**: on a general meeting item without one, **draft it with AI**; it opens in the item for you to edit. It prints with the notice under Section 102.
- **Minutes → ✦ Write with AI**: put your rough notes in **Your notes from the meeting** (and per item under **Edit → What was discussed**), then press the button. The AI writes the minutes in the Secretarial Standards style from the meeting record and your notes. Statutra then checks the draft: every passed resolution word for word, everyone present and the Chairperson named, the date, the quorum, and no figures that aren't in the record or your notes. Put right anything marked ✗, then **Save**.
- **Certified true copy**: each passed resolution has a **Certified true copy** link that prints it, ready to sign once the minutes are signed.

Nothing the AI writes is saved until you save it. Without the AI, **Draft from the agenda** still writes the minutes from the agenda wording.

## 8. Reading documents with AI

Upload a PDF, a photo / screenshot, an Excel file (.xlsx, .csv) or a Word file (.docx); Statutra reads it, shows the values in a form with anything unclear highlighted in amber, and saves nothing until you press Save.

| Document                            | Where                                                                | What it fills in                                                                                     |
|-------------------------------------|----------------------------------------------------------------------|------------------------------------------------------------------------------------------------------|
| MCA company master data             | Clients → **Add from MCA master data**; client → **Read a document** | New client (or changes to one) with directors / KMP                                                  |
| Certificate of Incorporation / MOA  | same                                                                 | CIN, date, RoC, authorised capital                                                                   |
| Last annual return (MGT-7 / MGT-7A) | client → **Read a document**                                         | Register of members (replace or add), new directors, auditor, AGM date                               |
| Audited financial statements        | client → **Read a document**                                         | Paid-up capital, small company (≤ ₹10 crore paid-up and ≤ ₹100 crore turnover), MSME-1 / DPT-3 ticks |
| Auditor consent letter / ADT-1      | client → **Read a document**                                         | New current auditor (old one kept as former)                                                         |
| MCA challan / SRN acknowledgment    | filing → **Uploaded on MCA** → **Read the SRN and date from it**     | SRN and filed date; kept on the filing                                                               |
| Signed financial statements          | AOC-4 filing → **Read the financial statements**                     | Balance sheet and P&L lines, this year and last, into the AOC-4 form data — with the totals checked  |
| Board / general meeting papers      | client → Compliance → **Find filings in board papers**               | Event filings with due dates; adds new directors, marks resigned ones ceased                         |
| DSC certificate files (.cer)        | client → Directors → **Read DSC files**                              | DSC expiry, matched to directors — read directly, no AI                                              |

![New client from MCA master data](/help/image12.png)

*A new client read from the MCA master data: company details and directors to check; amber = check this value.*

![Find filings in board papers](/help/image13.png)

*Board minutes read: five filings with due dates, director changes, and decisions that need no filing.*

Good to know:

- Existing directors (same DIN) are shown but not ticked, so nothing is added twice.

- A document for another company (different CIN) or for another form is called out before you save.

- With board papers you see the words of the minutes behind each filing, the decisions that need no filing (e.g. a board approval to borrow) and anything already on the calendar.

- The document is kept in the client's Documents (or on the filing). Documents read but never saved are deleted after 3 days.

- Each read counts towards the firm's daily limit (200 a day). Reading is switched on only when Integrata has set up the AI key.

## 9. MCA form data and the form filler

For MGT-7, MGT-7A, AOC-4, DIR-12, ADT-1, PAS-3, LLP Form 11, LLP Form 8 and more, Statutra lays out every field of the MCA V3 form in order, filled from the records, and a Chrome extension can type them into the portal for you.

### MCA form data

Packs exist for MGT-7 / MGT-7A, AOC-4, DIR-12, ADT-1, PAS-3, DPT-3, MSME-1, CHG-1, CHG-4, MGT-14, SH-7, INC-22 and, for LLPs, LLP Form 11, LLP Form 8 and LLP Form 4. CHG-1 and CHG-4 take the charge from the client's register of charges; MGT-14, SH-7 and INC-22 take the meeting and resolution that created the filing.

1.  Open the filing → **Open … form data**.

2.  Each field shows its value and where it came from: **From records** (fix it in the client record if missing), **Client profile** (typed once — PAN, phone, activity codes — reused every year) or **This filing** (turnover, net worth, reason for cessation, shares allotted…).

3.  Type the missing values and **Save values**. The bar shows how many fields are ready; empty ones also show in the pre-filing check.

4.  Tables (shareholders, directors at year end, changes, meetings and attendance) have **Copy** — paste into MCA's Excel templates.

5.  The **Attachments to upload** list shows what MCA needs for this case (e.g. MGT-8 for larger companies, CSR report, DIR-12 documents by purpose).

6.  **Download Excel** or **Print** for the team or the client.

![MCA form data for MGT-7](/help/image14.png)

*MCA form data for an MGT-7: every field in order, its source, and a Copy button.*

### MGT-8 certificate and MR-3 secretarial audit report

Open the MGT-8 or MR-3 filing → **Open … form data**. Each item the company secretary certifies (MGT-8) or each law audited (MR-3) shows **what Statutra's records show** — filings on time, late or not filed, board meetings and gaps over 120 days, changes in directors with their DIR-12, charges, allotments, contracts and loans from the registers, the board's composition against the independent director and KMP requirements — and a **suggested finding**. Check the papers, confirm or change each finding (*Complied*, *Complied, with observations* or *Not applicable*) and add a remark where there are observations. Items Statutra can't see (dividends, closure of the register, approvals, FEMA) are left for you. For MR-3, add other laws specifically applicable, the board-process answers, observations and the specific events (suggested from the registers). Enter your name, membership and C.P. numbers, UDIN, place and date, then **Print certificate** / **Print report** — the print shows anything still unanswered, and MR-3 includes Annexure A.

### LLP Form 11 and Form 8

- **LLP Form 11** (annual return, by 30 May): the partners in office on 31 March, their contribution and the totals come from the Partners tab; the changes during the year are listed. Type the turnover, and Statutra says who certifies — a practising company secretary when the obligation of contribution exceeds ₹50 lakh or the turnover exceeds ₹5 crore, otherwise a designated partner.
- **LLP Form 8** (statement of account and solvency, by 30 October): Part B has every head of the statement of assets and liabilities and of income and expenditure, for this year and the previous year. Type them, or upload the LLP's **trial balance** below the form: each ledger gets a Form 8 head (partners' capital → contribution received, current accounts and drawings → reserves, rent → administrative expenses, audit fee → payment to auditors…), the figures add up and are checked — including that contribution received matches Form 11 — and **Use as the financial statements** fills Part B. The turnover and contribution declarations and who certifies (the auditor when turnover exceeds ₹40 lakh or the obligation of contribution exceeds ₹25 lakh) are worked out.
- **LLP Form 4** (partner admitted or ceased): add the event from the calendar with the partner; the pack takes the partner's details and contribution. When Statutra reads an LLP's papers, a partner change is proposed as Form 4.

### MCA form filler (Chrome extension)

Install once per computer:

1.  **MCA form filler** (left menu) → **Download the extension**, unzip it.

2.  Chrome → chrome://extensions → switch on **Developer mode** → **Load unpacked** → pick the statutra-extension folder. Pin the Statutra icon.

3.  Back in Statutra → **Create a connection code** (shown once). Click the Statutra icon in Chrome, paste the Statutra address and the code, **Connect**.

![MCA form filler page](/help/image15.png)

*MCA form filler page: download, install steps and connection codes.*

Fill a form:

1.  On the MCA portal, log in, open the form and enter the CIN.

2.  Click the Statutra icon; pick the filing in the panel.

3.  **Find fields on this page** — the panel matches the portal's fields to Statutra's by their labels. Untick or re-point any wrong match.

4.  **Fill** — filled fields get a green outline; any that couldn't be filled get a red one with the reason. Fields the portal fills itself are left alone.

5.  Anything not matched: click into the portal field, then **Put in selected field**. Tables: **Copy for Excel**.

6.  Check every value, then save, sign with DSC and submit on the portal as usual. The extension never clicks, submits or signs.

![The form filler panel next to an MCA form](/help/image16.png)

*The Statutra panel (right) after Fill: filled fields outlined in green. The form on the left is a stand-in for the MCA portal page.*

A connection code can only read form data of the clients you can see. Disconnect a browser on the MCA form filler page when you no longer use it.

### Financial statements for AOC-4

On an AOC-4 (or AOC-4 XBRL) filing, press **Read the financial statements** and upload the signed balance sheet and statement of profit and loss.

1. Statutra reads every Schedule III line, for this year and the previous year, into rupees (it notes when the statements are in lakhs or thousands).
2. It then checks the arithmetic itself: each section adds up to its total, total assets equal total equity and liabilities, total income less total expenses gives profit before tax, and tax gives profit for the year. Share capital is compared with the paid-up capital on file. Differences within rounding are not flagged.
3. Lines that don't add up are shown in red, values to look at in amber. Correct a figure and the checks run again.
4. **Save to the filing** puts the figures into the AOC-4 form data (Part B), ready for the form filler.

**From the trial balance instead.** On the AOC-4 (or AOC-4 XBRL) form pack, under **Trial balance**, upload the client's trial balance as Excel or CSV for this year — and for the previous year if you want both columns from it. From Tally: Display → Trial Balance, show ledgers (Alt+F5 for detailed), then export to Excel. Statutra reads each ledger and its closing balance (group rows above their ledgers are recognised), and suggests the balance sheet or profit and loss line for each. Check the suggestions — change any line from the drop-down, or press **Confirm suggestions** — and they are remembered for this client, so next year's trial balance arrives matched. Use **Opening stock** for the opening stock ledger (the change in inventories is worked out) and **Leave out** for a ledger that shouldn't count. The statements from the trial balance are shown with the same checks; the year's profit is added to reserves. Press **Use as the financial statements** when every ledger has a line.

**Notes from the trial balance (AOC-4 XBRL).** On an AOC-4 XBRL filing there is a second column, **Note item (XBRL)**, for ledgers on employee benefits, finance costs, other expenses and other income — for example Salary → *Salaries and wages*, Audit fee → *Payment to auditor: audit*, Interest on term loan → *Interest on term loans from banks*. Statutra suggests the item from the ledger's name; change it from the drop-down and it is remembered for this client. Once one ledger on a line has a note item, the line's other ledgers go to that line's miscellaneous item, so the break-up always adds up to the statement. When you press **Use as the financial statements**, these break-ups replace whatever the notes had for those lines (for the years uploaded) — you don't type them again on the notes.

If the figures show the company must file in XBRL (paid-up capital ₹5 crore or more, turnover ₹100 crore or more, Ind AS, a listed company's subsidiary, or filed in XBRL before), you're told, and can mark the client as filing in XBRL as you save.

### Cost audit (CRA-2, CRA-4)

If the company must keep cost records, tick **Maintains cost records** on the client (Edit details); if cost audit applies too, tick **Cost audit applies**. The calendar then shows **CRA-2** (appointment of the cost auditor — by 27 September, or within 30 days of the board meeting if that is earlier) and **CRA-4** (the cost audit report — within 30 days of receiving it, 27 October at the latest). Type the cost auditor's details and the products covered once on the CRA-2 form pack; they are kept on the client and reused on CRA-4 and in AOC-4 XBRL, where the cost records and cost audit questions are answered for you.

For **CRA-4**, Statutra prepares the cost audit report's XBRL instance document (MCA's Costing Taxonomy 2019). On the CRA-4 form pack, fill the report dates, rounding and the CRA-2 SRN; the company and the cost auditor are already in. Then fill the sections under **Cost audit report (XBRL)** — products and services (numbered 1, 2, 3 … the same in every section), quantities, abridged cost statements, profitability, reconciliations, ratios, related party transactions and indirect taxes — or press **Read the cost audit report with AI** (PDF, Excel or Word) and check what it proposes, or use **Excel workbook** to fill every section in Excel and upload it back. Sections for services or manufactured products drop out by the sector you pick for each product. The checks on the form pack follow MCA's own costing validation tool (version 3.2) rule for rule — mandatory items, per-product items, totals that must match across sections, SRN and date checks — so what it lists is what MCA's tool would report. Note that MCA's tool doesn't accept a service code: leave it blank. **Download XML** and attach it to CRA-4 (you can still open it in MCA's tool to make the human-readable PDF).

### AOC-4 XBRL

Tick **Files financial statements in XBRL** on a client (Edit details) and the calendar shows **AOC-4 XBRL** in place of AOC-4.

Statutra prepares the XBRL instance document in MCA's C&I taxonomy 2016 (companies following Accounting Standards) or, when you also tick **XBRL: follows Ind AS** on the client, in the Ind AS taxonomy 2017. For Ind AS companies the balance sheet, profit and loss and cash flow are notes too — they're filled from the statements read where the lines mean the same, and you add the rest (for example loans and other financial assets). If this is the company's first year under Ind AS, tick **First Ind AS financial statements** when you review the statements read (the balance sheet's third column, at the date of transition, is then kept) and answer Yes to "Whether company has adopted Ind AS first time" in the first-time adoption note, with equity as per Indian GAAP — MCA then needs the opening balance sheet too (not in the company's first or second year). Each Ind AS note starts with a yes/no question ("Whether there are any …"); any you leave unanswered is filed as No and flagged, so check them.

If the company has subsidiaries, associates or joint ventures, tick **Has subsidiaries, associates or joint ventures** on the client. AOC-4 XBRL then carries a second document: switch to **Consolidated XBRL document** on the form pack, read the consolidated statements (choose **Consolidated financial statements** in the review), fill the consolidated splits and notes, and download its XML for attachment 2. MCA leaves signatories, the directors' report, KMP, CSR and the secretarial audit out of the consolidated document. A group company that doesn't file in XBRL gets **AOC-4 CFS** on the calendar instead.

The steps:

1. Read the financial statements on the AOC-4 XBRL filing (as for AOC-4).
2. Open the form data and fill the **XBRL details**: number of employees, the board meeting that approved the accounts, the level of rounding, revenue split into products / services / other, depreciation and amortisation, CSR spend, earnings per share, and the signing auditor's name, membership number, PAN, address and report date. Company details, directors who signed, the company secretary and CFO, the register of members (for the share capital note) and the ADT-1 SRN come from your records.
3. Fill the **Notes to accounts (XBRL)** below it. Each note shows whether MCA requires it for this company. Share capital, shareholders over 5%, directors and KMP, the board's report details and the yes/no questions are already filled from your records (shaded fields) — check them. Open a note, type the values for this year and last year, and press **Save note**; tables (borrowings, fixed assets, related parties and so on) take one row per item. Totals that must agree with the balance sheet are checked when you save. To save typing, press **Read the notes with AI**, upload the audited accounts with their notes, pick the notes to apply and check them afterwards. The accounts can be a PDF, images, or the Excel workbook or Word file they were prepared in. Or press **Excel workbook**: download every note (and the statements) as one Excel file, already filled with what Statutra holds, send it to the client's accountant or auditor or fill it yourself, and upload it back — every cell is checked first, problems are listed by sheet and cell, and nothing is saved until all of it is right. Point at any line of a note to see the XBRL tag behind it (element name, data type, periods, and whether MCA requires it).
4. The **XBRL instance document** box lists what MCA's business rules still need and which notes are still empty.
5. **Download XML** and check it with MCA's XBRL validation tool (which also makes the human-readable PDF) before attaching it to the form.

The document covers general information, the balance sheet, the statement of profit and loss, the cash flow statement, every note to accounts, the directors' report, CARO remarks, signatories and auditor details — for standalone and consolidated statements, under Accounting Standards (C&I taxonomy 2016) or Ind AS (taxonomy 2017).

### MCA master data from the portal

Instead of saving the master data page as a PDF:

1. On the MCA portal open **View Company/LLP Master Data**, enter the CIN and the captcha.
2. In the Statutra panel, under **MCA master data**, press **Read this page**.
3. The panel shows the company, its directors and charges, and anything that differs from your records — a director in office here but not on MCA's list, a cessation on MCA not recorded here, an open charge missing from your register of charges, a company status other than Active.
4. Press **Review changes** (or **Add it**, for a company that isn't a client yet). Statutra opens with the same review screen as an uploaded document: tick the changes and new directors to save.

On **View Director Master Data** (a DIN), the panel lists the director's companies as MCA shows them against your records: appointed or ceased on MCA but not here, different dates, or in office here but not on MCA. Nothing is changed from a director page.

Reading a page doesn't count towards the daily limit for AI reads.

### Sending new MCA notices to Statutra

On an MCA page that lists notifications, circulars, notices or XBRL releases, press **Send MCA updates** in the Statutra panel. Statutra keeps the ones it hasn't seen (and their PDFs) for Integrata to read and check; when one affects your clients, it reaches you as a regulatory update. Nothing in your workspace changes when you send.

### Filing status from the MCA portal

Filings marked **Uploaded on MCA** wait for MCA's decision. Instead of checking each SRN by hand:

1. On the MCA portal, open **Application History** (or **Track SRN status**).
2. In the Statutra panel, under **MCA filing status**, press **Read this page**.
3. The panel lists your filings awaiting MCA whose SRN is on the page, with the status beside it — approved, resubmission, rejected, or still pending.
4. Tick the ones to update and press **Update in Statutra**. Approved filings move to **Approved by MCA**; resubmission or rejection moves them back to **MCA asked for resubmission**. The filing's history notes that the status was read from the portal, by whom and when.

Nothing changes until you press Update, and the extension never clicks anything on the portal. A status read from a whole page (not a table row) is left unticked for you to check.

### Regulatory updates

**Regulatory updates** in the menu lists changes in company law and MCA procedure that Integrata has summarised — what changed, from when, what to do, which forms it touches — with **the clients of yours it affects** (by company type, small-company status and flags such as MSME dues). Firm Admins get an email when an update affecting their clients is published, and the dashboard shows a banner until someone presses **Mark reviewed** (with an optional note for the team). Always read the notification itself (the link) before acting.

## 10. Billing

**Billing** in the menu (Firm Admins and Partners) turns filed work into GST invoices and tracks what clients owe.

### Set up once

1. **Billing → Firm details**: name on invoices, address, state, GSTIN (leave empty if not registered — then no GST is charged), PAN, SAC code and GST rate (confirm with your tax adviser), invoice prefix, payment days, bank details and terms. **Bill work filed from** keeps older filings off the list.
2. **Billing → Fees**: your fee for each kind of filing. A client with a different fee gets its own on the client's **Billing** tab, where you also enter its GSTIN, billing address and any retainer.

### Raise an invoice

1. **To be billed** lists every filing marked filed (or approved by MCA) that is not on an invoice yet, by client, at its fee.
2. Tick the filings and press **Create invoice** — a draft opens. Add items, or **Add government fee** for MCA fees paid on the client's behalf (no GST on those).
3. **Issue invoice** gives it the next number (e.g. RAO/26-27/004) and locks it. CGST + SGST apply when the client is in your state, IGST otherwise — the place of supply comes from the client's GSTIN, the state you entered, or the CIN.
4. **Print / PDF** gives the tax invoice with amount in words and your bank details.

### Payments

**Record payment** on the invoice: amount received and any TDS the client deducted (both settle the invoice). The Billing page shows what is outstanding, overdue and its age, and what was collected this year.

An issued invoice can't be edited. **Cancel invoice** (with a reason) keeps the number used and puts its filings back on the to-be-billed list; if it was already in your GST return, issue a credit note through your accountant.

## 11. Reminders and daily emails

Each person gets at most one email a day, at 08:30 IST, and only when something needs them.

| In the email              | When                                                                                                                                 |
|---------------------------|--------------------------------------------------------------------------------------------------------------------------------------|
| Filings due soon          | On the firm's reminder days before the due date (default 15, 7 and 1) — for the person handling the client or assigned to the filing |
| Overdue filings           | Every day until done (if switched on)                                                                                                |
| Waiting for your review   | Filings sent for review (Partners / Firm Admins)                                                                                     |
| Waiting for your approval | Filings with the client (Client Admins)                                                                                              |
| DSC expiring              | 30, 15, 7 and 1 days before a director's DSC expires                                                                                 |
| Minutes to sign           | Meetings held whose minutes aren't signed, up to the 30-day limit                                                                    |

Each item links straight to the client or filing. Anyone can turn their own email off (Administration → Users, "Daily reminder email"); a Firm Admin changes the days in Settings and can preview today's email there or send it to themselves now.

Calendars are also re-worked every night, so a new financial year, director KYC cycles and estimated dates move on their own.

### WhatsApp

When Integrata has connected the WhatsApp Business number and you switch on **Administration → Settings → WhatsApp**, client users who agreed to it get WhatsApp messages:

- **Approval request** — when a filing reaches the client for approval.
- **Document request** — from the client's **Documents** tab → **Request documents** (list the documents and the date needed). It also goes by email. The client uploads in the same tab; press **Received** when you have them.
- **Reminders** — approvals waiting 2 days or more, and documents due within 2 days or late (at most once every 3 days each).

Record each person's mobile and their consent under **Users** (or when adding a client user). WhatsApp requires consent — tick it only when the person has given it. **Settings → WhatsApp messages** shows what was sent.

### Team and time

**Team** in the menu (Firm Admins and Partners) shows, for this month, last month or the FY: each person's open work (click through to their list), overdue, due in 7 days, stuck (being worked on, no step in 14 days), reviews waiting, filings they filed, and hours logged; plus filings nobody is assigned to. **Time by client** shows hours per client and who spent them, next to what you invoiced in the period — ₹ per hour.

Log time on a filing (**Time spent** at the bottom of the filing window) or with **Log time** on the Team page. Everyone sees their own time; Firm Admins and Partners see everyone's.

## 12. Administration

Firm Admins run the workspace from the Administration menu; Integrata runs the platform from its own console.

| Page             | What you do there                                                                                                                                                                           |
|------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Settings         | Filing workflow switches, reminder days, preview / send today's email (section 3); require two-factor authentication for every team member                                                  |
| Plan & payment   | Your Statutra plan, clients and team members used against its limits, pay or renew online, Integrata's tax invoices (below)                                                               |
| Compliance rules | See every rule (form, law, due date, who it applies to, late fee); make the firm's own version of a built-in rule or add a rule; each change keeps a history; **Built-in** puts a rule back |
| Users            | Add users, roles, client access for client users, switch off daily email, disable accounts; see who has two-factor on and reset it for someone who lost their phone                       |
| Integrations     | API keys for other systems to read clients and filings (`/api/v1`), and webhooks that post events (filed, approved, client added, meeting held) to your address, with a delivery log |
| Audit log        | Who changed what and when: client records, filings, moves, documents, settings                                                                                                              |
| MCA form filler  | Download the extension; create or disconnect connection codes (every staff user, for themselves)                                                                                            |

![Administration → Compliance rules](/help/image17.png)

*Compliance rules: each form, who it applies to, its due date and late fee.*

Changing a rule re-works every client's calendar at once. The rules guide on that page explains each due-date kind (fixed date, after AGM / first board meeting, per period, after an event, KYC cycle, AGM last date).

### Two-factor authentication (My account)

Click your name at the top right → **My account** → **Set up two-factor authentication**. Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password), type the 6-digit code, and save the ten recovery codes it shows once — each signs you in once if you lose your phone. From then on, sign-in asks for the app's code after your password.

A Firm Admin can make it compulsory for the whole team under **Administration → Settings → Sign-in security** (turn it on for yourself first). Team members without it are taken to My account at their next sign-in. Lost phone and no recovery codes? A Firm Admin opens the person under **Administration → Users** and presses **Reset it**; they set it up again at their next sign-in. Client users can turn it on too but are never forced.

Too many wrong passwords or codes for one account make it wait 15 minutes.

**Personal data (DPDP Act).** When someone asks for their data, open them under **Administration → Users** (team and client users) or on the client's **Directors & KMP** / **Shareholders** tab, and **Download their personal data**. A user who has left can be erased once their account is disabled: their name, email, mobile and sign-in details are removed and their past actions show as “Former user”. Directors' and shareholders' entries are statutory registers and stay.

### Plan & payment (your Statutra subscription)

**Administration → Plan & payment** (Firm Admins). Each plan is a yearly price per workspace (plus 18% GST) with a limit on client companies and team members; client-portal users are free.

| Plan | Client companies | Team members | XBRL filings a year | What's included |
|---|---|---|---|---|
| Lite | 10 | 2 | None (₹1,999 each) | Calendar, filings, registers, MCA forms, the form filler, invoices, trial balance |
| Starter | 25 | 5 | 5 (then ₹999 each) | Everything in Lite, plus AI reading and drafting, and WhatsApp |
| Growth | 50 | 10 | 15 (then ₹999 each) | As Starter |
| Practice | 100 | 20 | 40 (then ₹999 each) | As Starter |
| Firm | 300 | 40 | Unlimited | As Starter |

An XBRL filing (AOC-4 XBRL or CRA-4 XBRL) counts once a year, when its XBRL file is first downloaded; downloading it again is free. The meter on this page shows how many are used. To buy more, enter how many next to **Buy more** and press **Pay** — they can be used until your plan's end date. The free trial includes everything.

1.  Under **Details for our invoice**, enter your billing address and state, and your GSTIN if you have one (to claim input tax credit). Save.

2.  Each plan shows what paying today buys: a year from today (first time or after a lapse), a year from your current end date (renewal), or — for a bigger plan — just the difference for the days left, ending on the same date.

3.  Press **Subscribe / Renew / Upgrade — pay ₹…**. Razorpay's window opens: pay by UPI, card, net banking or wallet. When it closes, the plan and paid-up date update at once, the tax invoice appears under **Payments and invoices** (open it to print or save as PDF), and a receipt is emailed.

If the window closes before Statutra hears back, Razorpay tells us directly and the payment is still recorded. Prefer a bank transfer? Write to info@integratatech.ai — Integrata records it and your invoice appears here the same way.

Reminders are emailed 30, 7 and 1 day before the end date and the day after. A smaller plan can be chosen within 30 days of renewal, and only if your clients and team fit in it.

### Integrata platform console (Integrata only)

- **Firms & sign-up** — every firm with status (pending approval, trial, active, trial ended, payment due, suspended), clients and users; approve, extend a trial, mark paid, suspend; the switch that makes new sign-ups wait for approval; trial length and trial client limit; a test email.

- **Plans & payments** — the plans (name, client and team limits, yearly price, on sale or not), Integrata's invoice details (legal name, GSTIN, address, state, SAC, invoice prefix), and every payment with its invoice. On a firm's row in **Firms & sign-up**, **Record a payment** enters a bank transfer or cheque (UTR, date, plan; amount optional) — it numbers the invoice and extends the subscription exactly like an online payment. Online payment switches on when the Razorpay keys are set on the server.

- **Built-in rules** — Integrata's version of each compliance rule, used by every firm that hasn't made its own. Software updates never overwrite Integrata's edits.

### Regulatory updates (Integrata only)

**Integrata platform → Regulatory updates**: paste a notification's text or attach its PDF and press **Summarise** — the AI fills the headline, summary, actions, who it applies to, forms and impact. Check every line against the source, save, then **Publish**: every firm sees it with its affected clients, and their Firm Admins get an email.

## 13. FAQ and troubleshooting

| Question                                  | Answer                                                                                                                                                                                                                                 |
|-------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| A due date shows "est."                   | It depends on a date not recorded yet — usually the AGM. Record it (client → Compliance → FY button) or mark the AGM held in Meetings.                                                                                                 |
| A filing I expected isn't on the calendar | Check the client's Details: company type, small company, and the MSME-1 / DPT-3 / GST / income-tax / TDS ticks decide which rules apply. The Compliance tab lists forms that don't apply. Event filings are added by hand, from a meeting or from board papers. |
| I can't approve a filing                  | You prepared it (someone else must review), or the pre-filing check has red items (fix them, or a Partner approves with a reason).                                                                                                     |
| "Uploaded on MCA" says the SRN is wrong   | An SRN has 9 letters and digits, e.g. AB1234567.                                                                                                                                                                                       |
| The workspace is read-only                | The trial has ended or a payment is due — write to info@integratatech.ai.                                                                                                                                                              |
| I didn't get the verification email       | Use **Resend link** on the banner; check spam.                                                                                                                                                                                         |
| No "Read a document" button               | Reading documents is off until Integrata sets up the AI key.                                                                                                                                                                           |
| The AI read a value wrongly               | Correct it in the form before saving — nothing is saved until you press Save.                                                                                                                                                          |
| The form filler didn't match a field      | Click into the portal field and use **Put in selected field**, and send a screenshot to Integrata so the field's wording can be added.                                                                                                 |
| The extension says "Connect again"        | Its connection code was disconnected. Create a new code on the MCA form filler page.                                                                                                                                                   |
| A client user can't see a company         | Link the company to them in the client's Client users tab or Administration → Users.                                                                                                                                                   |

Support: info@integratatech.ai.
