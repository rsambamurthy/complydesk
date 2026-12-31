/**
 * Ways to break the complete demo cost audit report, one MCA rule each. tests/costToolRules.test.ts checks Statutra
 * flags every one; scripts/mca-validator/compare-cost.ts writes them out so MCA's tool can be run on the same files.
 */
import { factKey } from '../../src/xbrl/notes.js';
import type { CostDefaultsIn } from '../../src/xbrl/costDefaults.js';

const S = [{ axis: 'IdentificationOfManufacturedProductOrServiceAxis', typed: '1' }];
const A = [{ axis: 'GeneralDetailsOfCostAuditorAxis', typed: '1' }];
const IGST = [{ axis: 'TypesOfIndirectTaxesOfCompanyAxis', member: 'IntegratedGoodsAndServiceTaxMember' }];
type Keys = Record<string, string>;
/** The demo company's records part (as tests/xbrlCost.test.ts). */
export const costInput = (): CostDefaultsIn => ({
  fy: 2025, firstYear: false, indAs: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', registeredOffice: '12, Anna Salai, Chennai 600002', corporateOffice: null, email: 'cs@kaveri.example' },
  filing: { rounding: 'Lakhs', boardDate: '2026-08-10', qualified: false, reportDate: '2026-08-12', place: 'Chennai', cra2Srn: 'A12345678' },
  auditor: { category: 'Firm of cost accountants', firmName: 'Iyer & Associates', frn: '000123', partner: 'Ravi Iyer', membership: '45678', pan: 'AAAFI1234K', address: 'Chennai', email: 'ravi@iyer.example', products: 'Software services' },
});

export interface Mutation { name: string; notes?: (k: Keys) => void; input?: (i: CostDefaultsIn) => void; expect: RegExp }
const drop = (k: Keys, el: string, p: 'CY' | 'PY' = 'CY', dims: any[] = []) => { delete k[factKey(el, p, dims)]; };
const set = (k: Keys, el: string, v: string, p: 'CY' | 'PY' = 'CY', dims: any[] = []) => { k[factKey(el, p, dims)] = v; };

export const MUTATIONS: Mutation[] = [
  { name: 'audit-committee-meetings', notes: (k) => drop(k, 'NumberOfAuditCommitteeMeetingsForWhichCostAuditorWasInvited', 'CY', A), expect: /audit committee meetings.*cost auditor was invited is required/i },
  { name: 'srn-format', input: (i) => { i.filing.cra2Srn = 'AB1234567'; }, expect: /not a valid SRN/ },
  { name: 'signed-before-board', input: (i) => { i.filing.reportDate = '2026-08-01'; }, expect: /can't be before the date of board/ },
  { name: 'policy-item', notes: (k) => drop(k, 'DisclosureRegardingBasisOfInventoryValuationExplanatory'), expect: /Cost accounting policy: every item is required/ },
  { name: 'service-code', notes: (k) => set(k, 'ServiceCode', '998314', 'CY', S), expect: /Service code must be left blank/ },
  // The company total is worked out from the rows when only the rows are given; with neither, it is required.
  { name: 'company-revenue-total', notes: (k) => { for (const p of ['CY', 'PY'] as const) { drop(k, 'NetOperationalRevenueOfManufacturedProductOrService', p); drop(k, 'NetOperationalRevenueOfManufacturedProductOrService', p, S); } }, expect: /Net operational revenue of manufactured product or service( \(previous year\))? is required/ },
  { name: 'revenue-breakup', notes: (k) => set(k, 'NetOperationalRevenueOfManufacturedProductOrService', '80000000', 'CY', S), expect: /should equal the sum of its break-up|parts add up/ },
  { name: 'sales-missing', notes: (k) => { drop(k, 'Sales', 'CY', S); drop(k, 'Margin', 'CY', S); drop(k, 'CostOfSales', 'CY', S); }, expect: /Sales is required/ },
  { name: 'sales-vs-cost-statement', notes: (k) => { set(k, 'Sales', '95000000', 'CY', S); set(k, 'Margin', '17000000', 'CY', S); }, expect: /sales in the profitability statement should equal/i },
  { name: 'margin-vs-reconciliation', notes: (k) => { set(k, 'ProfitLossForAuditedProductOrServices', '11000000'); set(k, 'ProfitLossAsPerFinancialAccounts', '12500000'); set(k, 'ProfitBeforeTax', '12500000'); }, expect: /should equal the total margin/ },
  { name: 'pbt-vs-financial-accounts', notes: (k) => set(k, 'ProfitBeforeTax', '14000000'), expect: /Profit before tax should equal/ },
  { name: 'distribution-vs-earnings', notes: (k) => { set(k, 'DistributionOfEarnings', '84000000'); set(k, 'FundsRetainedByCompany', '13500000'); }, expect: /Distribution of earnings should equal/ },
  { name: 'indirect-tax-table', notes: (k) => { for (const key of Object.keys(k)) if (key.includes('TypesOfIndirectTaxesOfCompanyAxis')) delete k[key]; }, expect: /indirect taxes of company: at least one row/i },
  { name: 'per-unit-missing', notes: (k) => drop(k, 'CostPerUnitOfDirectEmployees', 'CY', S), expect: /Cost per unit of direct employees is required because cost of direct employees is more than zero|parts add up/ },
  { name: 'incomes-breakup', notes: (k) => set(k, 'AmountOfIncomesNotConsideredInCostAccounts', '1500000', 'CY', [{ axis: 'DetailsOfIncomesNotConsideredInCostAccountsAxis', typed: '1' }]), expect: /should equal the sum of its break-up/ },
  { name: 'share-capital', notes: (k) => { drop(k, 'ShareCapital'); drop(k, 'ShareCapital', 'PY'); }, expect: /Share capital is required/ },
  { name: 'excise-under-gst', notes: (k) => set(k, 'ExciseDutyPayableForDomesticClearances', '1000', 'CY', IGST), expect: /can't be given under/ },
  { name: 'negative-quantity', notes: (k) => set(k, 'NumberOfAuditCommitteeMeetingAttendedByCostAuditorDuringYear', '-1', 'CY', A), expect: /negative|not a valid value/ },
];
