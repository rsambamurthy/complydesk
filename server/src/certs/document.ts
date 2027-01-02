/**
 * The text of the MGT-8 certificate and the MR-3 secretarial audit report, from the CS's answers on the form pack
 * (eforms/forms.ts mgt8 / mr3, values resolved by buildForm so suggestions count until changed) — pure. Layout follows
 * Form MGT-8 (rule 11(2), Management and Administration Rules) and Form MR-3 (rule 9, Appointment and Remuneration of
 * Managerial Personnel Rules), with MR-3's Annexure A (the auditor's letter). Printed by web pages/CertificatePrint.tsx.
 */
import { buildForm, type FormCtx } from '../eforms/build.js';
import { FORM_SPECS } from '../eforms/forms.js';
import { MGT8_ITEMS, MR3_LAWS, statusOf, fmt } from './items.js';

export interface DocItem { no: string; text: string; finding: string | null; remark: string | null }
export interface CertDoc {
  kind: 'MGT8' | 'MR3'; form: string; heading: string; pursuant: string; title: string;
  addressee: string[]; paras: string[]; itemsIntro?: string; items: DocItem[]; afterItems: string[];
  observations: string[]; events: string[];
  signature: { name: string | null; firm: string | null; category: string | null; membership: string | null; cop: string | null; peerReview: string | null; udin: string | null; place: string | null; date: string | null };
  annexure: { title: string; paras: string[] } | null;
  /** Answers still missing — the print shows a warning until they're given. */
  missing: string[];
}

const lines = (v: string | null | undefined) => (v ?? '').split(/\r?\n/).map((x) => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
const roman = (n: number) => ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi'][n - 1] ?? String(n);

export function buildCertificate(kind: 'MGT8' | 'MR3', c: FormCtx): CertDoc {
  const built = buildForm(FORM_SPECS[kind], c);
  const val: Record<string, string | null> = {};
  for (const p of built.parts) for (const f of p.fields) val[f.key] = f.value;
  const yearEnd = fmt(`${c.ob.fy + 1}-03-31`);
  const we = val['pcs.firm'] ? 'We' : 'I'; const our = we === 'We' ? 'our' : 'my'; const us = we === 'We' ? 'us' : 'me';
  const signature = { name: val['pcs.name'], firm: val['pcs.firm'], category: val['pcs.category'], membership: val['pcs.membership'], cop: val['pcs.cop'], peerReview: val['pcs.peerReview'], udin: val['pcs.udin'], place: val['pcs.place'], date: val['pcs.date'] ? fmt(val['pcs.date']) : null };
  const addressee = ['To,', 'The Members,', c.client.name, ...(c.client.registeredOffice ? [c.client.registeredOffice] : []), `CIN: ${c.client.cin}`];
  const finding = (key: string) => val[key] ?? null;
  const withObs = (items: DocItem[]) => items.some((i) => statusOf(i.finding) === 'OBSERVATIONS' && !i.remark);

  if (kind === 'MGT8') {
    const items = MGT8_ITEMS.map((it, i) => ({ no: String(i + 1), text: it.text, finding: finding(`mgt8.${it.key}.status`), remark: val[`mgt8.${it.key}.remark`] ?? null }));
    const missing = [...built.progress.missing, ...(withObs(items) ? ['A remark for each item “with observations”'] : [])];
    return {
      kind, form: 'Form No. MGT-8', heading: 'Certificate by a company secretary in practice',
      pursuant: '[Pursuant to section 92(2) of the Companies Act, 2013 and rule 11(2) of the Companies (Management and Administration) Rules, 2014]',
      title: `Annual return for the financial year ended ${yearEnd}`, addressee: [],
      paras: [
        `${we} have examined the registers, records and books and papers of ${c.client.name} (the Company) as required to be maintained under the Companies Act, 2013 (the Act) and the rules made thereunder for the financial year ended on ${yearEnd}. In ${our} opinion and to the best of ${our} information and according to the examinations carried out by ${us} and explanations furnished to ${us} by the Company, its officers and agents, ${we} certify that:`,
        `A. The annual return states the facts as at the close of the aforesaid financial year correctly and adequately${val['cert.returnCorrect'] === 'Subject to the observations below' ? ', subject to the observations below' : ''}.`,
      ],
      itemsIntro: 'B. During the aforesaid financial year the Company has complied with the provisions of the Act and the rules made thereunder in respect of:',
      items, afterItems: [], observations: lines(val['cert.observations']), events: [], signature, annexure: null, missing,
    };
  }

  // MR-3
  const laws = MR3_LAWS.filter((l) => l.applies(c));
  const items = laws.map((l, i) => ({ no: roman(i + 1), text: l.text, finding: finding(`mr3.${l.key}.status`), remark: val[`mr3.${l.key}.remark`] ?? null }));
  const other = lines(val['mr3.otherLaws']);
  const yes = (k: string) => val[k] === 'Yes';
  const observations = [
    ...lines(val['mr3.observations']),
    ...items.filter((i) => statusOf(i.finding) === 'OBSERVATIONS' && i.remark).map((i) => `${i.text}: ${i.remark}`),
  ];
  const afterItems = [
    `${we} further report that ${yes('mr3.board.status') ? 'the Board of Directors of the Company is duly constituted with proper balance of Executive Directors, Non-Executive Directors and Independent Directors. The changes in the composition of the Board of Directors that took place during the period under review were carried out in compliance with the provisions of the Act.' : 'the constitution of the Board of Directors is subject to the observations above.'}`,
    yes('mr3.notice') ? 'Adequate notice is given to all directors to schedule the Board Meetings, agenda and detailed notes on agenda were sent at least seven days in advance, and a system exists for seeking and obtaining further information and clarifications on the agenda items before the meeting and for meaningful participation at the meeting.' : 'Notice of board meetings and circulation of the agenda are subject to the observations above.',
    yes('mr3.majority') ? 'Majority decision is carried through while the dissenting members’ views are captured and recorded as part of the minutes.' : 'Decision-making at board meetings is subject to the observations above.',
    `${we} further report that ${yes('mr3.systems') ? 'there are adequate systems and processes in the Company commensurate with the size and operations of the Company to monitor and ensure compliance with applicable laws, rules, regulations and guidelines.' : 'the systems and processes to monitor and ensure compliance with applicable laws are subject to the observations above.'}`,
  ];
  const events = lines(val['mr3.events']);
  const missing = [...built.progress.missing, ...(withObs(items) ? ['A remark for each law “with observations”'] : [])];
  return {
    kind, form: 'Form No. MR-3', heading: 'Secretarial audit report',
    pursuant: '[Pursuant to section 204(1) of the Companies Act, 2013 and rule No. 9 of the Companies (Appointment and Remuneration of Managerial Personnel) Rules, 2014]',
    title: `For the financial year ended ${yearEnd}`, addressee,
    paras: [
      `${we} have conducted the secretarial audit of the compliance of applicable statutory provisions and the adherence to good corporate practices by ${c.client.name} (hereinafter called the Company). Secretarial audit was conducted in a manner that provided ${us} a reasonable basis for evaluating the corporate conducts / statutory compliances and expressing ${our} opinion thereon.`,
      `Based on ${our} verification of the Company’s books, papers, minute books, forms and returns filed and other records maintained by the Company and also the information provided by the Company, its officers, agents and authorised representatives during the conduct of the secretarial audit, ${we} hereby report that in ${our} opinion, the Company has, during the audit period covering the financial year ended on ${yearEnd}, complied with the statutory provisions listed hereunder and also that the Company has proper Board-processes and compliance-mechanism in place to the extent, in the manner and subject to the reporting made hereinafter:`,
    ],
    itemsIntro: `${we} have examined the books, papers, minute books, forms and returns filed and other records maintained by the Company for the financial year ended on ${yearEnd} according to the provisions of:`,
    items: [...items, ...(other.length ? [{ no: roman(items.length + 1), text: `The other laws specifically applicable to the Company: ${other.join('; ')}`, finding: null, remark: null }] : [])],
    afterItems: [
      observations.length ? 'During the period under review the Company has complied with the provisions of the Act, Rules, Regulations, Guidelines, Standards, etc. mentioned above subject to the following observations:' : 'During the period under review the Company has complied with the provisions of the Act, Rules, Regulations, Guidelines, Standards, etc. mentioned above.',
      ...afterItems,
    ],
    observations,
    events,
    signature,
    annexure: { title: 'Annexure A', paras: [
      `To, The Members, ${c.client.name}. ${we === 'We' ? 'Our' : 'My'} report of even date is to be read along with this letter.`,
      `1. Maintaining the secretarial records is the responsibility of the management of the Company. ${we === 'We' ? 'Our' : 'My'} responsibility is to express an opinion on these records based on ${our} audit.`,
      `2. ${we} followed audit practices and processes appropriate to obtain reasonable assurance about the correctness of the contents of the secretarial records. Verification was done on a test basis to ensure that correct facts are reflected in the records. ${we} believe that the processes and practices followed provide a reasonable basis for ${our} opinion.`,
      `3. ${we} have not verified the correctness and appropriateness of the financial records and books of accounts of the Company.`,
      `4. Where required, ${we} obtained the management’s representation about compliance with laws, rules and regulations and the happening of events.`,
      `5. Compliance with corporate and other applicable laws, rules, regulations and standards is the responsibility of the management. ${we === 'We' ? 'Our' : 'My'} examination was limited to verifying procedures on a test basis.`,
      '6. This report is neither an assurance as to the future viability of the Company nor of the efficacy or effectiveness with which the management has conducted the affairs of the Company.',
    ] },
    missing,
  };
}

