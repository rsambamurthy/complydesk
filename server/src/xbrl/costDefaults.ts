/**
 * CRA-4 (Costing Taxonomy 2019): note values the records already give — pure. The company and its years
 * ([100200] general information) and the cost auditor ([100300], row 1 = the lead cost auditor, the same row the
 * cost auditor's report in [100100] uses). Keys as xbrl/notes.ts; typed values on the notes win over these.
 * Everything else (products, quantities, abridged cost statements, reconciliations, ratios) is typed or read with AI
 * from the cost audit report.
 */
import { factKey, type P } from './notes.js';
import type { Dim } from './taxonomy.js';

export interface CostDefaultsIn {
  fy: number; firstYear: boolean;
  company: { cin: string; name: string; registeredOffice: string | null; corporateOffice: string | null; email: string | null };
  indAs: boolean;
  /** Filing (CRA-4 form pack): rounding, the board meeting that approved the annexure, whether the report is qualified. */
  filing: { rounding: string | null; boardDate: string | null; qualified: boolean | null; reportDate: string | null; place: string | null; cra2Srn: string | null };
  /** The cost auditor on the client's profile (`cost.*`). */
  auditor: { category: string | null; firmName: string | null; frn: string | null; partner: string | null; membership: string | null; pan: string | null; address: string | null; email: string | null; products: string | null };
}

/** The taxonomy's categories: Firm, LLP, Sole Proprietor. */
export function costAuditorCategory(c: string | null): string | null {
  if (!c) return null;
  if (/llp/i.test(c)) return 'LLP';
  if (/individual|proprietor/i.test(c)) return 'Sole Proprietor';
  return 'Firm';
}
const ROUNDING = ['Actual', 'Thousands', 'Lakhs', 'Millions', 'Crores', 'Billions'];

export function costDefaults(d: CostDefaultsIn): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (el: string, v: string | number | boolean | null | undefined, dims: Dim[] = [], p: P = 'CY') => {
    if (v === null || v === undefined || v === '') return;
    out[factKey(el, p, dims)] = String(v);
  };
  // [100200] General information (current year only — generic rule 14).
  const c = d.company;
  put('CorporateIdentityNumberOrForeignCompanyRegistrationNumber', c.cin);
  put('NameOfCompany', c.name);
  put('AddressOfRegisteredOfficeOrOfPrincipalPlaceOfBusinessInIndiaOfCompany', c.registeredOffice);
  put('AddressOfCorporateOfficeOfCompany', c.corporateOffice || c.registeredOffice);
  put('EmailAddressOfCompany', c.email);
  put('DateOfStartOfReportingPeriod', `${d.fy}-04-01`);
  put('DateOfEndOfReportingPeriod', `${d.fy + 1}-03-31`);
  put('DurationInMonthsOfReportingPeriod', 12);
  if (!d.firstYear) {
    put('DateOfStartOfFirstPreviousFinancialYear', `${d.fy - 1}-04-01`);
    put('DateOfEndOfFirstPreviousFinancialYear', `${d.fy}-03-31`);
    put('DurationInMonthsOfPreviousFinancialYear', 12);
  }
  put('LevelOfRoundingUsedInCostStatements', ROUNDING.includes(d.filing.rounding ?? '') ? d.filing.rounding : 'Actual');
  put('ReportingCurrencyOfEntity', 'INR');
  put('WhetherIndianAccountingStandardsAreApplicableToTheCompany', d.indAs);
  put('NumberOfCostAuditorsForReportingPeriod', 1);
  put('DateOfBoardOfDirectorsMeetingInWhichAnnexureToCostAuditReportWasApproved', d.filing.boardDate);
  if (d.filing.qualified !== null) put('WhetherCostAuditorsReportHasBeenQualifiedOrHasAnyReservationsOrContainsAdverseRemarks', d.filing.qualified);

  // [100300] The cost auditor: row 1, the lead auditor.
  const a = d.auditor; const row: Dim[] = [{ axis: 'GeneralDetailsOfCostAuditorAxis', typed: '1' }];
  if (a.firmName || a.membership) {
    put('WhetherCostAuditorIsLeadAuditor', true, row);
    put('CategoryOfCostAuditor', costAuditorCategory(a.category), row);
    put('FirmsRegistrationNumber', a.frn, row);
    put('NameOfCostAuditorOrCostAuditorsFirm', a.firmName, row);
    put('PermanentAccountNumberOfCostAuditorOrCostAuditorsFirm', a.pan?.toUpperCase(), row);
    put('AddressOfCostAuditorOrCostAuditorsFirm', a.address, row);
    put('EmailIDOfCostAuditorOrCostAuditorsFirm', a.email, row);
    put('MembershipNumberOfMemberSigningReport', a.membership?.replace(/\D/g, '') || null, row);
    put('NameOfMemberSigningReport', a.partner, row);
    put('NameOfProductOrIndustry', a.products, row);
    put('SRNNumberOfFormCRA2', d.filing.cra2Srn?.toUpperCase(), row);
    put('DateOfSigningCostAuditReportAndAnnexureByCostAuditor', d.filing.reportDate, row);
    put('PlaceOfSigningCostAuditReportAndAnnexureByCostAuditor', d.filing.place, row);
  }
  return out;
}
