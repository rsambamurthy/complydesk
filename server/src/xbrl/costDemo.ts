/**
 * A complete cost audit report (CRA-4, Costing Taxonomy 2019) for the demo company: a software services company with
 * one service under cost audit, current and previous year. With the records' part (costDefaults) it makes a file
 * that passes MCA's costing validation tool v3.2 with no errors — used by the demo's AI reading (mock), the tests,
 * and as the sample file MCA asks software vendors for. Figures in rupees; previous year = 90% of this year.
 */
import { factKey } from './notes.js';
import type { Dim } from './taxonomy.js';

const P = 'IdentificationOfManufacturedProductOrServiceAxis';
const AUD = 'GeneralDetailsOfCostAuditorAxis';
const row = (axis: string, n = 1): Dim[] => [{ axis, typed: String(n) }];
const TEXT = 'Complied with; no exceptions noted.';

export function costDemoNotes(): Record<string, string> {
  const k: Record<string, string> = {};
  const cy = (el: string, v: string | number, dims: Dim[] = []) => { k[factKey(el, 'CY', dims)] = String(v); };
  const both = (el: string, v: number, dims: Dim[] = [], perUnit = false) => { cy(el, v, dims); k[factKey(el, 'PY', dims)] = String(perUnit ? v : Math.round(v * 0.9 * 100) / 100); };

  // [100100] The cost auditor's report: each matter of the report, observations.
  const r1 = row(AUD);
  for (const el of [
    'DisclosureRegardingAuditOfCostRecordsInConformityWithCostAuditingStandardsExplanatory', 'DisclosureRelatingToAvailabilityOfInformationAndExplanationForPurposeOfCostAuditExplanatory',
    'DisclosureRelatingToMaintenanceOfCostRecordsAsPerRule5OfTheCompaniesCostRecordsAndAuditRules2014Explanatory', 'DisclosureRelatingToAvailabilityOfCostRecordsOfBranchesNotVisitedExplanatory',
    'DisclosureRegardingAvailabilityOfInformationAsPerCompaniesAct2013Explanatory', 'DisclosureRelatingToAdequacyOfInternalAuditOfCostRecordsExplanatory',
    'DisclosureRelatingToTrueAndFairViewOfCostOfProductionOrServiceCostOfSalesMarginAndOtherInformation', 'DisclosureRelatingToAvailabilityOfAuditedAndCertifiedCostStatementsAndSchedulesForEachUnitAndEachProductOrServiceExplanatory',
  ]) cy(el, TEXT, r1);
  cy('CostAuditorsObservationsOrSuggestionsExplanatory', 'Cost and financial records should be reconciled every quarter.', r1);

  // [100200] General information beyond the records.
  cy('ConsolidatedObservationsOrSuggestionsOfAllCostAuditorsExplanatory', 'Cost and financial records should be reconciled every quarter.');
  cy('WhetherCompanyHasRelatedPartyTransactionsForSaleOrPurchaseOfGoodsOrServices', 'false');

  // [100300] Cost auditor: audit committee meetings.
  cy('NumberOfAuditCommitteeMeetingsForWhichCostAuditorWasInvited', 2, r1);
  cy('NumberOfAuditCommitteeMeetingAttendedByCostAuditorDuringYear', 2, r1);

  // [100310] Cost accounting policy: every item.
  for (const el of [
    'CostAccountingPolicyExplanatory', 'DisclosureRegardingIdentificationOfCostCentresCostObjectsAndCostDriversExplanatory',
    'DisclosureRegardingAccountingForMaterialCostIncludingPackingMaterialsStoresAndSparesEmployeeCostUtilitiesAndOtherRelevantCostComponentsExplanatory',
    'DisclosureRegardingAccountingAllocationAndAbsorptionOfOverheadsExplanatory', 'DisclosuresRegardingAccountingForDepreciationOrAmortizationExplanatory',
    'DisclosureRegardingAccountingForByProductsJointProductsAndScrapsOrWastageExplanatory', 'DisclosureRegardingBasisOfInventoryValuationExplanatory',
    'DisclosureRegardingValuationOfInterUnitOrInterCompanyAndRelatedPartyTransactionExplanatory', 'DisclosureRegardingTreatmentOfAbnormalAndNonRecurringCostsIncludingClassificationOfNonCostItemsExplanatory',
    'DisclosureRegardingOtherRelevantCostAccountingPolicyExplanatory', 'DisclosureRegardingChangesInCostAccountingPolicyDuringReportingPeriodExplanatory',
    'DisclosureRegardingAdequacyOfBudgetaryControlSystemExplanatory',
  ]) cy(el, 'As per the cost accounting manual approved by the board; applied consistently.');

  // [100320] The service and the company's revenue.
  const s1 = row(P);
  cy('SelectSectorForClassifyingManufacturedProductOrService', 'Service', s1);
  cy('WhetherPreviousYearFiguresAreReported', 'true', s1);
  cy('NameOfManufacturedProductOrService', 'Software development services', s1);
  cy('UnitOfMeasurementForManufacturedProductOrService', 'Man hours', s1);
  cy('WhetherManufacturedProductOrServiceCoveredUnderCostAudit', 'true', s1);
  both('NetOperationalRevenueOfManufacturedProductOrService', 90_000_000, s1);
  both('NetOperationalRevenueOfManufacturedProductOrService', 90_000_000);
  both('OtherOperatingIncomesOfCompany', 1_000_000);
  both('OperatingIncomesOfCompany', 91_000_000);
  both('OtherIncomesOfCompany', 2_000_000);
  both('RevenueAsPerFinancialAccounts', 93_000_000);
  both('RevenueIncludingExceptionalExtraordinaryAndOtherComprehensiveIncome', 93_000_000);
  both('TurnoverAsPerExciseOrServiceTaxOrGSTRecords', 91_000_000);

  // [100341] Quantitative information of the service (man hours).
  cy('NameOfService', 'Software development services', s1);
  cy('UnitOfMeasurementForService', 'Man hours', s1);
  both('OwnServices', 100_000, s1);
  both('ActualServiceProvided', 100_000, s1);
  both('AvailableServicesForSale', 100_000, s1);
  both('DomesticServiceRendered', 100_000, s1);
  both('ActualServiceRendered', 100_000, s1);

  // [100342] Abridged cost statement of the service: amounts and per man hour.
  const cost: [string, string, number][] = [
    ['CostOfDirectEmployees', 'CostPerUnitOfDirectEmployees', 600], ['CostOfDirectExpenses', 'CostPerUnitOfDirectExpenses', 50],
    ['CostOfDepreciationOrAmortization', 'CostPerUnitOfDepreciationOrAmortization', 20], ['CostOfOtherOverheads', 'CostPerUnitOfOtherOverheads', 30],
    ['InputsAndConversionCostForService', 'CostPerUnitOfTotalInputsAndConversionCostForService', 700], ['CostOfServiceProvided', 'CostPerUnitOfServiceProvided', 700],
    ['CostOfServiceAvailable', 'CostPerUnitOfServiceAvailable', 700], ['CostOfServicesSold', 'PerUnitCostOfServicesSoldOfService', 700],
    ['CostOfAdministrativeOverheads', 'CostPerUnitOfAdministrativeOverheads', 50], ['CostOfSellingAndDistributionOverheads', 'CostPerUnitOfSellingAndDistributionOverheads', 20],
    ['CostOfServiceBeforeInterest', 'PerUnitCostOfServicesSoldBeforeInterest', 770], ['CostOfInterestAndFinancingCharges', 'CostPerUnitOfInterestAndFinancingCharges', 10],
    ['CostOfSalesOfService', 'PerUnitCostOfServicesSold', 780], ['NetSalesRealizationOfService', 'PerUnitNetSalesRealizationOfService', 900],
    ['AmountOfMarginOfServiceAsPerCostAccounts', 'PerUnitMarginAsPerCostAccountsOfService', 120],
  ];
  for (const [amount, perUnit, rate] of cost) { both(amount, rate * 100_000, s1); both(perUnit, rate, s1, true); }

  // [100350] Profitability of the audited service.
  both('Sales', 90_000_000, s1); both('CostOfSales', 78_000_000, s1); both('Margin', 12_000_000, s1);
  cy('NameOfManufacturedProductOrService', 'Software development services', s1);

  // [100360] Profit reconciliation, with the incomes and expenses not in the cost accounts.
  both('ProfitLossForAuditedProductOrServices', 12_000_000);
  both('AmountOfIncomesNotConsideredInCostAccounts', 2_000_000);
  both('AmountOfExpensesnotConsideredInCostAccounts', 500_000);
  both('ProfitLossAsPerFinancialAccounts', 13_500_000);
  const inc = row('DetailsOfIncomesNotConsideredInCostAccountsAxis');
  cy('NameOfIncomesNotConsideredInCostAccounts', 'Interest on fixed deposits', inc); both('AmountOfIncomesNotConsideredInCostAccounts', 2_000_000, inc);
  const exp = row('DetailsOfExpensesNotConsideredInCostAccountsAxis');
  cy('NameOfExpensesNotConsideredInCostAccounts', 'Donations', exp); both('AmountOfExpensesnotConsideredInCostAccounts', 500_000, exp);

  // [100370] Value addition and distribution of earnings.
  both('GrossRevenueFromOperationsOfCompany', 91_000_000); both('NetRevenueFromOperationsOfCompanyForValueAddition', 91_000_000);
  both('CostOfOtherBoughtOutInputsOfCompany', 10_000_000); both('CostOfBoughtOutInputsOfCompany', 10_000_000);
  both('ValueAddedOfCompany', 81_000_000); both('EarningsAvailableForDistribution', 83_000_000);
  both('ToEmployeesAsSalariesWagesRetirementBenefitsAndOthers', 65_000_000); both('ToGovernmentAsTaxes', 4_500_000);
  both('ToShareholdersAsDividend', 1_000_000); both('FundsRetainedByCompany', 12_500_000); both('DistributionOfEarnings', 83_000_000);

  // [100400] Financial position and ratios.
  both('ShareCapital', 5_000_000); both('ReservesAndSurplus', 40_000_000); both('LongTermBorrowings', 3_000_000);
  both('GrossFixedAssets', 20_000_000); both('NetFixedAssets', 12_000_000); both('CurrentAssets', 50_000_000); both('CurrentLiabilities', 14_000_000);
  both('NetCurrentAssets', 36_000_000); both('CapitalEmployed', 48_000_000); both('NetWorth', 45_000_000);
  both('NetRevenueFromOperationsOfCompany', 91_000_000); both('ProfitBeforeTax', 13_500_000);

  // [100420] Reconciliation of indirect taxes (IGST).
  const igst: Dim[] = [{ axis: 'TypesOfIndirectTaxesOfCompanyAxis', member: 'IntegratedGoodsAndServiceTaxMember' }];
  cy('TaxesPayableOnOutwardTaxableSuppliesOtherThanZeroRatedNilRatedAndExempted', 16_380_000, igst);
  cy('GoodsAndServiceTaxesPayable', 16_380_000, igst); cy('DutiesTaxesPayableByCompany', 16_380_000, igst);
  cy('InputTaxCreditUtilisedForIGST', 1_800_000, igst); cy('CreditsUtilisedByCompany', 1_800_000, igst);
  cy('IndirectTaxesPaidThroughPLAOrCash', 14_580_000, igst); cy('DutiesTaxesPaidByCompany', 16_380_000, igst);
  cy('DifferenceBetweenDutiesTaxesPaidAndPayable', 0, igst); cy('InterestPenaltyFinesPaidByCompany', 0, igst);
  return k;
}
