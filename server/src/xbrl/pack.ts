/**
 * Taxonomy packs: the generated data of each MCA taxonomy Statutra writes AOC-4 XBRL in, and which one is in use.
 *
 *   ci2016     C&I taxonomy 2016 — companies following Accounting Standards (Schedule III Division I)
 *   indas2017  Ind AS taxonomy V1.2 (2017-03-31) — companies following Ind AS (Schedule III Division II)
 *
 * The XBRL modules (taxonomy.ts, notes.ts, noteFacts.ts, instance.ts) read the pack in use through `pack()`; a filing's
 * work runs inside `withPack(id, fn)` (AsyncLocalStorage, so concurrent requests never see each other's pack). Outside
 * any `withPack` the pack is C&I 2016. Anything derived from a pack is cached per pack with `perPack`.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import * as CI from './ci2016.generated.js';
import * as CIN from './ci2016.notes.generated.js';
import * as IA from './indas2017.generated.js';
import * as IAN from './indas2017.notes.generated.js';

export type PackId = 'ci2016' | 'indas2017';
export interface Pack {
  id: PackId;
  title: string;
  schemaRef: string;
  ns: Record<string, string>;
  CONCEPTS: typeof CI.CONCEPTS; TYPES: typeof CI.TYPES; AXIS_DEFAULTS: typeof CI.AXIS_DEFAULTS; CALC: typeof CI.CALC;
  ROLES: typeof CIN.ROLES; LABELS: typeof CIN.LABELS; PRES: typeof CIN.PRES; CUBES: typeof CIN.CUBES; NOT_ALL: typeof CIN.NOT_ALL; RULES: typeof CIN.RULES;
  /** Roles reported for the current year only (no previous-year figures). */
  cyOnly: string[];
}

export const PACKS: Record<PackId, Pack> = {
  ci2016: {
    id: 'ci2016', title: 'C&I taxonomy 2016',
    schemaRef: 'https://www.mca.gov.in/V3XBRL/2016/07/26/Taxonomy/CnI/in-ci-ent-2016-03-31.xsd',
    ns: { 'in-gaap': 'http://www.icai.org/xbrl/taxonomy/2016-03-31/in-gaap', 'in-ca': 'http://www.icai.org/xbrl/taxonomy/2016-03-31/in-ca' },
    ...CI, ...CIN,
    cyOnly: ['400200', '202400', '202500', '400100', '202800', '300700', '400300', '400400', '202300', '400500', '301000'],
  },
  indas2017: {
    id: 'indas2017', title: 'Ind AS taxonomy 2017 (V1.2)',
    // Filing Manual Ind AS V1.0 gives http://www.mca.gov.in/XBRL/2017/07/16/Taxonomy/Ind/…; MCA V3 serves the same path under /V3XBRL.
    schemaRef: 'https://www.mca.gov.in/V3XBRL/2017/07/16/Taxonomy/Ind/in-ci-ent-2017-03-31.xsd',
    ns: { 'ind-as': 'http://www.icai.org/xbrl/taxonomy/2017-03-31/ind-as', 'in-ca': 'http://www.icai.org/xbrl/taxonomy/2017-03-31/in-ca' },
    ...IA, ...IAN,
    // General information, auditors, signatories, directors' report, KMP, CSR and the secretarial audit: current year only.
    cyOnly: ['700100', '700200', '700300', '700400', '700500', '700600', '700700'],
  },
};

const store = new AsyncLocalStorage<Pack>();
/** The pack in use (C&I 2016 outside `withPack`). */
export const pack = (): Pack => store.getStore() ?? PACKS.ci2016;
/** Runs `fn` with a pack in use; everything it calls (sync or async) sees that pack. */
export const withPack = <T>(id: PackId, fn: () => T): T => store.run(PACKS[id], fn);

/** A value derived from the pack in use, worked out once per pack. */
export function perPack<T>(make: (p: Pack) => T): () => T {
  const cache = new Map<PackId, T>();
  return () => {
    const p = pack();
    if (!cache.has(p.id)) cache.set(p.id, make(p));
    return cache.get(p.id)!;
  };
}
