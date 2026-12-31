/**
 * Writes the complete demo CRA-4 file and one file per rule-breaking variant (tests/fixtures/costMutations.ts) to a
 * folder, with the issues Statutra reports for each, so MCA's tool can be run on the same files:
 *   npx tsx scripts/mca-validator/compare-cost.ts /tmp/cra4-cases
 *   scripts/mca-validator/run.sh <tool> <taxonomy dir> CAR2019 /tmp/cra4-cases/*.xml
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { aoc4Instance, type XbrlData } from '../../src/xbrl/aoc4.js';
import { costDefaults } from '../../src/xbrl/costDefaults.js';
import { costDemoNotes } from '../../src/xbrl/costDemo.js';
import { withPack } from '../../src/xbrl/pack.js';
import { MUTATIONS, costInput, type Mutation } from '../../tests/fixtures/costMutations.js';

const dir = process.argv[2] ?? '/tmp/cra4-cases';
mkdirSync(dir, { recursive: true });
const data = (n: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', address: '', incorporationDate: '2015-06-10', category: '', listed: false, industry: '' },
  details: { rounding: 'Lakhs', employees: null, boardMeetingDate: null, cashFlowMethod: '', booksElectronic: false, sustainabilityReport: false },
  figures: {}, extra: {}, par: null, notes: n, size: { opc: false, small: false }, signatories: { directors: [], cs: null, cfo: null }, auditor: null,
});
for (const m of [{ name: '00-complete', expect: /x/ } as Mutation, ...MUTATIONS]) {
  withPack('cost2019', () => {
    const input = costInput(); m.input?.(input);
    const k = { ...costDefaults(input), ...costDemoNotes() }; m.notes?.(k);
    const out = aoc4Instance(data(k));
    writeFileSync(`${dir}/${m.name}.xml`, out.xml);
    console.log(`${m.name}: Statutra ${out.issues.filter((i) => i.level === 'fix').length} to fix`);
  });
}
