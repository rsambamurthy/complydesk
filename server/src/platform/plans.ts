/**
 * Statutra's own subscription plans and what a payment buys — pure. Plans are data (Integrata edits them in the
 * platform console; DEFAULT_PLANS until then). A quote says what kind of payment it is (new, renewal, upgrade), the
 * period it covers and the amount with GST (billing/calc.ts). Tested in tests/plans.test.ts.
 */
import { invoiceTotals } from '../billing/calc.js';

export interface Plan {
  code: string; name: string; clients: number | null; users: number | null; price: number; active: boolean; blurb?: string;
  /** AI reading of documents and AI drafting (meetings, XBRL notes). */
  ai: boolean;
  /** WhatsApp approvals, document requests and reminders. */
  whatsapp: boolean;
  /** XBRL filings (AOC-4 XBRL, CRA-4 XBRL) included per subscription year; null = unlimited. */
  xbrlIncluded: number | null;
  /** Price of each extra XBRL filing (excluding GST). */
  xbrlExtra: number;
}
export type Feature = 'ai' | 'whatsapp';
export interface Seller { legalName: string; gstin: string; address: string; stateCode: string; pan?: string; sac?: string; invoicePrefix?: string; email?: string }

/**
 * Launch pricing (per workspace per year, excluding GST). Client-portal users are free and not counted. Lite matches the
 * cheapest competitors without the features that cost money to run (AI, WhatsApp); XBRL filings are bought one by one.
 */
export const DEFAULT_PLANS: Plan[] = [
  { code: 'LITE', name: 'Lite', clients: 10, users: 2, price: 4999, active: true, blurb: 'Calendar, registers and forms', ai: false, whatsapp: false, xbrlIncluded: 0, xbrlExtra: 1999 },
  { code: 'STARTER', name: 'Starter', clients: 25, users: 5, price: 12000, active: true, blurb: 'A small practice', ai: true, whatsapp: true, xbrlIncluded: 5, xbrlExtra: 999 },
  { code: 'GROWTH', name: 'Growth', clients: 50, users: 10, price: 20000, active: true, blurb: 'A growing practice', ai: true, whatsapp: true, xbrlIncluded: 15, xbrlExtra: 999 },
  { code: 'PRACTICE', name: 'Practice', clients: 100, users: 20, price: 30000, active: true, blurb: 'Most practices', ai: true, whatsapp: true, xbrlIncluded: 40, xbrlExtra: 999 },
  { code: 'FIRM', name: 'Firm', clients: 300, users: 40, price: 75000, active: true, blurb: 'Larger firms', ai: true, whatsapp: true, xbrlIncluded: null, xbrlExtra: 999 },
];

/**
 * Plans as stored (the platform console) with the fields added later filled in: the default plan of the same code
 * gives them, else everything is included (plans saved before features existed keep working as before).
 */
export function normalisePlans(stored: Partial<Plan>[] | null | undefined): Plan[] {
  if (!stored?.length) return DEFAULT_PLANS;
  return stored.map((p) => {
    const d = DEFAULT_PLANS.find((x) => x.code === p.code);
    return { ai: d?.ai ?? true, whatsapp: d?.whatsapp ?? true, xbrlIncluded: d ? d.xbrlIncluded : null, xbrlExtra: d?.xbrlExtra ?? 999, ...p } as Plan;
  });
}
export const DEFAULT_SELLER: Seller = { legalName: 'Integratatech.ai Pvt Ltd', gstin: '', address: '', stateCode: '', invoicePrefix: 'CDX', email: 'info@integratatech.ai' };
export const GST_RATE = 18;

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY));
/** One year from `from`, inclusive: 2026-11-26 → 2027-11-25. */
export function yearEnd(from: string) {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return iso(new Date(d.getTime() - DAY));
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

export interface Current { plan: string | null; paidUntil: string | null; clients: number; users: number }
export type Quote =
  | { ok: true; kind: 'NEW' | 'RENEW' | 'UPGRADE'; plan: Plan; from: string; to: string; amount: number; note: string }
  | { ok: false; plan: Plan; reason: string };

/**
 * What paying for `plan` today buys.
 * - No paid period running (trial, lapsed): a year from today.
 * - Same plan, or a cheaper one within 30 days of the end: a year from the day after the current end.
 * - A dearer plan while a period runs: the difference for the days left (same end date).
 * - A cheaper plan with more than 30 days left: not now. A plan smaller than what's in use: never.
 */
export function quote(plan: Plan, cur: Current, plans: Plan[], today: string): Quote {
  if (!plan.active) return { ok: false, plan, reason: 'This plan is no longer offered.' };
  if (plan.clients !== null && cur.clients > plan.clients) return { ok: false, plan, reason: `You have ${cur.clients} client companies; ${plan.name} covers ${plan.clients}.` };
  if (plan.users !== null && cur.users > plan.users) return { ok: false, plan, reason: `You have ${cur.users} team members; ${plan.name} covers ${plan.users}.` };
  const running = !!cur.paidUntil && cur.paidUntil >= today;
  if (!running) return { ok: true, kind: cur.plan ? 'RENEW' : 'NEW', plan, from: today, to: yearEnd(today), amount: plan.price, note: 'One year from today' };
  const old = plans.find((p) => p.code === cur.plan) ?? null;
  const left = daysBetween(today, cur.paidUntil!) + 1;
  if (old && plan.code !== old.code && plan.price > old.price) {
    const amount = Math.max(1, Math.round(((plan.price - old.price) * left) / 365));
    return { ok: true, kind: 'UPGRADE', plan, from: today, to: cur.paidUntil!, amount, note: `Difference for the ${left} days left` };
  }
  if (old && plan.code !== old.code && left > 30) return { ok: false, plan, reason: `Move to a smaller plan at renewal (within 30 days of ${cur.paidUntil}).` };
  const from = addDays(cur.paidUntil!, 1);
  return { ok: true, kind: 'RENEW', plan, from, to: yearEnd(from), amount: plan.price, note: 'Renewal' };
}

/** GST on a subscription: CGST + SGST when Integrata and the firm are in the same state, else IGST. */
export function withGst(amount: number, sellerState?: string | null, buyerState?: string | null) {
  const t = invoiceTotals([{ amount, taxable: true }], GST_RATE, sellerState || null, buyerState || null);
  return { amount: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total };
}

/**
 * What a workspace may use. Trial and workspaces activated before plans: everything, XBRL unlimited (the trial's own
 * client limit keeps it small). A subscribed workspace: its plan's switches and included XBRL filings.
 */
export function entitlements(t: { status: string; plan: string | null }, plans: Plan[]) {
  const p = t.status === 'TRIAL' ? null : plans.find((x) => x.code === t.plan) ?? null;
  if (!p) return { plan: null as string | null, ai: true, whatsapp: true, xbrlIncluded: null as number | null, xbrlExtra: 0, metered: false };
  return { plan: p.code, ai: p.ai, whatsapp: p.whatsapp, xbrlIncluded: p.xbrlIncluded, xbrlExtra: p.xbrlExtra, metered: p.xbrlIncluded !== null };
}

/**
 * The subscription year running on `today`, counted back in whole years from the paid-until date (a renewal paid early
 * moves paid-until a year ahead without starting the new year): 2027-11-25 → 2026-11-26 .. 2027-11-25.
 */
export function periodOf(paidUntil: string, today?: string) {
  const back = (end: string) => {
    const d = new Date(`${end}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    return { from: iso(new Date(d.getTime() + DAY)), to: end };
  };
  let p = back(paidUntil);
  for (let i = 0; today && p.from > today && i < 10; i++) p = back(addDays(p.from, -1));
  return p;
}

/** Whether one more XBRL filing fits: included + bought this year, less used. */
export function xbrlRoom(included: number | null, bought: number, used: number) {
  if (included === null) return { unlimited: true, left: null as number | null, ok: true };
  const left = included + bought - used;
  return { unlimited: false, left, ok: left > 0 };
}

/** Limits of a workspace: its plan's, the trial limit while on trial, none for workspaces activated before plans. */
export function limitsFor(t: { status: string; plan: string | null }, plans: Plan[], trialClientLimit: number | null) {
  if (t.status === 'TRIAL') return { clients: trialClientLimit, users: null as number | null };
  const p = plans.find((x) => x.code === t.plan);
  return { clients: p?.clients ?? null, users: p?.users ?? null };
}

/** Days before the end on which the renewal reminder goes out (and the day after it lapses). */
export const RENEWAL_REMINDER_DAYS = [30, 7, 1, -1];
