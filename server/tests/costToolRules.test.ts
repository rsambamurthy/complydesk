import { describe, it, expect } from 'vitest';
import { aoc4Instance, type XbrlData } from '../src/xbrl/aoc4.js';
import { costDefaults } from '../src/xbrl/costDefaults.js';
import { costDemoNotes } from '../src/xbrl/costDemo.js';
import { withPack } from '../src/xbrl/pack.js';
import { TOOL_RULES } from '../src/xbrl/cost2019.toolrules.generated.js';
import { COVERED_ELSEWHERE, EVALUATED } from '../src/xbrl/costToolRules.js';
import { MUTATIONS, costInput } from './fixtures/costMutations.js';

const data = (n: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', address: '', incorporationDate: '2015-06-10', category: '', listed: false, industry: '' },
  details: { rounding: 'Lakhs', employees: null, boardMeetingDate: null, cashFlowMethod: '', booksElectronic: false, sustainabilityReport: false },
  figures: {}, extra: {}, par: null, notes: n, size: { opc: false, small: false }, signatories: { directors: [], cs: null, cfo: null }, auditor: null,
});
const build = (mutate?: (typeof MUTATIONS)[number]) => withPack('cost2019', () => {
  const input = costInput();
  mutate?.input?.(input);
  const k = { ...costDefaults(input), ...costDemoNotes() };
  mutate?.notes?.(k);
  return aoc4Instance(data(k));
});
const fixes = (o: ReturnType<typeof build>) => o.issues.filter((i) => i.level === 'fix').map((i) => i.text);

describe('MCA’s costing tool rules', () => {
  it('every kind of rule in the tool’s script is evaluated or covered elsewhere', () => {
    const kinds = [...new Set(TOOL_RULES.map((r) => r.fn))];
    expect(kinds.filter((k) => !EVALUATED.has(k) && !COVERED_ELSEWHERE.has(k))).toEqual([]);
  });
  it('the complete demo report has nothing to fix (MCA’s tool v3.2 also reports no errors for it)', () => {
    expect(fixes(build())).toEqual([]);
  });
  for (const m of MUTATIONS) it(`flags: ${m.name}`, () => {
    const f = fixes(build(m));
    expect(f.some((t) => m.expect.test(t)), f.join('\n')).toBe(true);
  });
});
