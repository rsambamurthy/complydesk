/**
 * The compliance engine: pure functions, no database. Given a client's facts, the anchor dates of a financial
 * year and the rules, it lists what is due and when. sync.ts stores the result; tests in tests/engine.test.ts.
 */
import { byDueDate, eventObligation as kitEventObligation, inForce, ruleApplies, type Generated } from '@integrata/compliance-kit';
import type { RuleDef } from './types.js';
import { addDays, agmLastDate, firstFy, fixed, fyOf, iso } from './dates.js';
import { mgt8Applies, secretarialAuditApplies } from './thresholds.js';

export { lateFeeEstimate } from '@integrata/compliance-kit';
export type { Generated };

export interface EngineClient { companyType: string; smallCompany: boolean; incorporationDate: string | null; flags: Record<string, boolean>; paidUpCapital?: string | number | null }
export interface EnginePerson { id: string; name: string; designation: string; dinAllottedOn: string | null; kycLastFiledFy: number | null; ceasedOn: string | null }
export interface YearFacts { agmDate?: string | null; firstBoardMeetingDate?: string | null }
export interface EngineInput {
  client: EngineClient;
  people: EnginePerson[];
  /** FY whose AGM ends the current auditor's term. */
  auditorTermToFy?: number | null;
  year: YearFacts;
  rules: RuleDef[];
  fy: number;
}

/** Directors, and an LLP's designated partners (they hold a DIN and file DIR-3 KYC too). */
export const isDirector = (designation: string) => designation.includes('DIRECTOR') || designation === 'DESIGNATED_PARTNER';

/** Why a rule does or doesn't apply to this client in this FY (also used to explain it on screen). */
export function applies(rule: RuleDef, input: Omit<EngineInput, 'rules' | 'people' | 'year'>): boolean {
  const { client, fy } = input;
  return ruleApplies(rule, { type: client.companyType, flags: client.flags }, {
    extra: (a) => a.small === undefined || a.small === client.smallCompany,
    condition: (c) => (c === 'FIRST_FY' ? firstFy(client.incorporationDate) === fy : c === 'AUDITOR_TERM_ENDS' ? input.auditorTermToFy === fy
      : c === 'MGT8' ? mgt8Applies(client) : c === 'SECRETARIAL_AUDIT' ? secretarialAuditApplies(client) : false),
  });
}

/** Everything the client must do for one financial year. */
export function obligationsFor(input: EngineInput): Generated[] {
  const { client, fy, year } = input;
  const first = firstFy(client.incorporationDate);
  if (first !== null && fy < first) return []; // the company didn't exist yet
  const isFirst = first === fy;
  const agmLast = agmLastDate(fy, isFirst);
  const out: Generated[] = [];
  const push = (r: RuleDef, g: Omit<Generated, 'ruleCode' | 'form' | 'title' | 'fy'>) => {
    // Before incorporation nothing is due; rules not in force on the due date are skipped.
    if (client.incorporationDate && g.dueDate < client.incorporationDate) return;
    if (!inForce(r, g.dueDate)) return;
    out.push({ ruleCode: r.code, form: r.form, title: r.title, fy, ...g });
  };

  for (const r of input.rules) {
    if (!applies(r, input)) continue;
    const base = { key: `${r.code}:${fy}`, periodLabel: '', personId: null };
    const d = r.due;
    switch (d.kind) {
      case 'FIXED': push(r, { ...base, dueDate: fixed(fy, d.date), provisional: false }); break;
      case 'AGM_LAST_DATE': push(r, { ...base, dueDate: agmLast, provisional: false }); break;
      case 'PERIODS':
        d.periods.forEach((p, i) => push(r, { ...base, key: `${r.code}:${fy}:${i + 1}`, periodLabel: p.label, dueDate: fixed(fy, p.date), provisional: false }));
        break;
      case 'AFTER_ANCHOR': {
        if (d.anchor === 'INCORPORATION') {
          if (client.incorporationDate) push(r, { ...base, dueDate: addDays(client.incorporationDate, d.days), provisional: false });
          break;
        }
        const anchor = d.anchor === 'AGM' ? year.agmDate : year.firstBoardMeetingDate;
        if (anchor) { push(r, { ...base, dueDate: addDays(anchor, d.days), provisional: false }); break; }
        if (!d.fallback) break;
        const fb = d.fallback === 'AGM_LAST_DATE' ? addDays(agmLast, d.days) : fixed(fy, d.fallback);
        push(r, { ...base, dueDate: fb, provisional: true });
        break;
      }
      case 'KYC_CYCLE':
        for (const p of input.people) {
          if (!isDirector(p.designation)) continue;
          const due = nextKycFy(p, d.everyYears, fy);
          if (due !== fy) continue;
          const dueDate = iso(fy, d.date.month, d.date.day);
          if (p.ceasedOn && p.ceasedOn < dueDate) continue;
          push(r, { key: `${r.code}:${fy}:${p.id}`, periodLabel: p.name, personId: p.id, dueDate, provisional: false });
        }
        break;
      case 'AFTER_EVENT': break; // recorded by hand or from a meeting, see eventObligation()
    }
  }
  return out.sort(byDueDate);
}

/**
 * The FY (on or after `from`) in which a director's next DIR-3 KYC falls. Counted from the FY of the last
 * filing (+N), else from the FY of DIN allotment (+N+1, the first full cycle after holding the DIN on 31 March).
 * null when neither is known.
 */
export function nextKycFy(p: Pick<EnginePerson, 'dinAllottedOn' | 'kycLastFiledFy'>, every: number, from: number): number | null {
  let next = p.kycLastFiledFy != null ? p.kycLastFiledFy + every : p.dinAllottedOn ? fyOf(p.dinAllottedOn) + every + 1 : null;
  if (next === null) return null;
  while (next < from) next += every;
  return next;
}

/** An obligation started by an event (appointment, allotment, charge…). */
export function eventObligation(rule: RuleDef, eventDate: string, label: string, personId: string | null = null): Generated {
  if (rule.due.kind !== 'AFTER_EVENT') throw new Error(`${rule.code} is not an event rule`);
  return kitEventObligation(rule, rule.due.days, eventDate, label, fyOf, personId);
}
