#!/usr/bin/env python3
"""
Builds server/src/xbrl/ci2016.notes.generated.ts from two files MCA publishes for the C&I taxonomy 2016:

  * the taxonomy workbook  Final_Taxonomy-2016-03-31.xlsx   (schema, labels, presentation, definition linkbases)
  * the business rules     Final_Business_Rule_CI_Taxonomy_2016_V*.xls

  python3 -I server/scripts/xbrl-notes-taxonomy.py <taxonomy.xlsx> <business-rules.xls> server/src/xbrl/ci2016.notes.generated.ts [<taxonomy v1.3 export.xlsx>]

The optional fourth file is the later export of the same taxonomy (sheets ELR / Elements / Presentation Link /
Definition Link / Label Link) that carries the elements MCA added in v1.3 (Oct 2019). Elements it has and the first
workbook lacks are added in place: label, position in the presentation (after the same preceding element), and line
item of the same table. With business rules older than V1.3, the published V1.3 rule changes (V13_RULES) are applied
on top; once the V1.3 business-rules file is used they come from it and V13_RULES is skipped.

Dev-time only (needs openpyxl and xlrd). The app ships the generated data, not MCA's files.

What it extracts:
  ROLES      role code -> { title, elr }                      (elr = extended link id, as CALC in ci2016.generated.ts uses)
  LABELS     element -> English standard label
  PRES       role code -> [[element, depth, label]]           (presentation linkbase, label as the role presents it)
  CUBES      role code -> [{ table, axes: [{ axis, domain, parent: {member: parent} }], items: [element], notAll: {item: [table]} }]
  NOT_ALL    notAll table -> { axis: [excluded member] }
  RULES      { mandatory: {role: [el]}, nonNegative: [el], tableItems: {table: {all?, except?, items?}},
               exemptParent: [[table, axis, member]], exemptChild: [[table, axis, parent, child]], calcExempt: [abstract],
               countries: [name] }
"""
import json, re, sys

import openpyxl
import xlrd

xlsx, xls, out = sys.argv[1], sys.argv[2], sys.argv[3]
update = sys.argv[4] if len(sys.argv) > 4 else None
wb = openpyxl.load_workbook(xlsx)


def strip(eid):
    return eid.split('_', 1)[1] if isinstance(eid, str) and '_' in eid else eid


def rows(sheet, first):
    for r in wb[sheet].iter_rows(min_row=first):
        yield r


# ---- roles (code -> title) and ELR ids from the business rules
book = xlrd.open_workbook(xls)
elr_of = {}
s = book.sheet_by_name('Applicable ELR')
for i in range(1, s.nrows):
    _, eid, name, _ = s.row_values(i)[:4]
    m = re.match(r'\[(\w+)\]', str(name))
    if m:
        elr_of[m.group(1)] = str(eid).strip()
roles = {}
for r in rows('Roles', 4):
    v = r[2].value
    m = re.match(r'\[(\w+)\]\s*(.*)', str(v or ''))
    if m:
        roles[m.group(1)] = {'title': m.group(2), 'elr': elr_of.get(m.group(1), '')}

# ---- labels
labels = {}
for r in rows('Label English', 4):
    name, std = r[3].value, r[4].value
    if name and std:
        labels[name] = std

# ---- presentation
pres = {}
role = None
for r in rows('Presentation', 4):
    v = r[1].value
    if v is None:
        continue
    ind = int(r[1].alignment.indent or 0)
    if ind == 0 and str(v).startswith('['):
        role = re.match(r'\[(\d{6})', v).group(1)
        pres.setdefault(role, [])
        continue
    if role:
        pres[role].append([strip(v), ind, r[2].value or labels.get(strip(v), strip(v))])

# ---- definition linkbase: tables, axes, members, line items, notAll
cubes, not_all = {}, {}
role, stack = None, []


def flush_role(code, nodes):
    """nodes: list of dicts with name, depth, arc, children; returns cubes for the role."""
    res = []
    holders = []

    def find(n):                            # any node holding a table (arc "all") — tables can sit at any depth
        if any(c['arc'] == 'all' for c in n['children']):
            holders.append(n)
        for c in n['children']:
            if c['arc'] != 'all':
                find(c)
    for top in nodes:
        find(top)
    for top in holders:
        kids = top['children']
        tables = [k for k in kids if k['arc'] == 'all']
        lines = [k for k in kids if k['arc'] == 'domain-member' and k['name'].endswith('LineItems')]
        for t in tables:
            axes = []
            for ax in t['children']:
                if ax['arc'] != 'hypercube-dimension':
                    continue
                dom = next((d for d in ax['children'] if d['arc'] == 'dimension-domain'), None)
                parent = {}

                def walk(n, p):
                    for c in n['children']:
                        if c['arc'] == 'domain-member':
                            parent[c['name']] = p
                            walk(c, c['name'])
                if dom:
                    parent[dom['name']] = None
                    walk(dom, dom['name'])
                axes.append({'axis': ax['name'], 'domain': dom['name'] if dom else None, 'parent': parent})
            items, na = [], {}
            for li in lines:
                def collect(n):
                    for c in n['children']:
                        if c['arc'] == 'notAll':
                            continue
                        items.append(c['name'])
                        nas = [g['name'] for g in c['children'] if g['arc'] == 'notAll']
                        if nas:
                            na[c['name']] = nas
                        collect(c)
                collect(li)
            res.append({'table': t['name'], 'axes': axes, 'items': items, 'notAll': na})
    return res


def flush_not_all(nodes):
    for top in nodes:
        axes = {}
        for ax in top['children']:
            if ax['arc'] != 'hypercube-dimension':
                continue
            excluded = []

            def walk(n):
                for c in n['children']:
                    if c['arc'] in ('domain-member', 'dimension-domain'):
                        if c['arc'] == 'domain-member' or (c.get('usable') not in (False, 'false', 'False')):
                            excluded.append(c['name'])
                        walk(c)
            walk(ax)
            axes[ax['name']] = excluded
        not_all[top['name']] = axes


tops = []
for r in rows('Definition', 4):
    v = r[1].value
    if v is None:
        continue
    ind = int(r[1].alignment.indent or 0)
    if ind == 0 and str(v).startswith('['):
        if role:
            (flush_not_all if 'not-all' in role_title.lower() else lambda n: cubes.setdefault(role, []).extend(flush_role(role, n)))(tops)
        role = re.match(r'\[(\d{6})', v).group(1)           # [200100a], [200401] /total … belong to role 200100 / 200400
        role_title = v
        tops, stack = [], []
        continue
    node = {'name': strip(v), 'depth': ind, 'arc': r[5].value, 'usable': r[7].value, 'children': []}
    while stack and stack[-1]['depth'] >= ind:
        stack.pop()
    (stack[-1]['children'] if stack else tops).append(node)
    stack.append(node)
if role:
    (flush_not_all if 'not-all' in role_title.lower() else lambda n: cubes.setdefault(role, []).extend(flush_role(role, n)))(tops)
cubes = {k: v for k, v in cubes.items() if v}

# ---- v1.3 elements from the later export
added = []
if update:
    up = openpyxl.load_workbook(update, read_only=True)
    known = set(labels)
    for r in up['Elements'].iter_rows(min_row=2, values_only=True):
        if r[2] and r[2] not in known and not str(r[2]).endswith('Domain'):
            added.append(r[2])
    for r in up['Label Link'].iter_rows(min_row=3, values_only=True):
        if len(r) > 3 and r[2] in added and r[3]:
            labels[r[2]] = r[3]

    def placements(sheet):
        """[(role code, element, preceding element)] for the added elements in the export's linkbase."""
        res, role, prev = [], None, []
        for r in up[sheet].iter_rows(values_only=True):
            if r[0] == 'LinkRole':
                role, prev = re.match(r'\[(\d{6})', str(r[1])).group(1), []
                continue
            if not r[1] or r[0] in (None, 'prefix'):
                continue
            if r[1] in added:
                res.append((role, r[1], prev[-1] if prev else None, r[2]))
            prev.append(r[1])
        return res
    for code, el, before, label in placements('Presentation Link'):
        lst = pres.setdefault(code, [])
        i = next((k for k, x in enumerate(lst) if x[0] == before), None)
        if i is None:
            lst.append([el, 1, label or labels.get(el, el)])
        else:
            lst.insert(i + 1, [el, lst[i][1], label or labels.get(el, el)])
    for code, el, before, _ in placements('Definition Link'):
        for cube in cubes.get(code, []):
            if before in cube['items'] and el not in cube['items']:
                cube['items'].insert(cube['items'].index(before) + 1, el)

# ---- business rules
spec = book.sheet_by_name('Specific rules for elements')
mandatory, nonneg = {}, set()
code = None
MAND = re.compile(r'^(this|it) (is|shall be) (a )?mandatory (field|element|item)|^this (item|field|element) (is|will be) mandatory|^this is a mandatory field|^mandatory line item', re.I)
# V1.0 has a serial-number column before the element; V1.3 doesn't — find the columns by the header.
hdr = next(i for i in range(spec.nrows) if any('Element Name' in str(c) for c in spec.row_values(i)))
c_name = next(j for j, c in enumerate(spec.row_values(hdr)) if 'Element Name' in str(c))
for i in range(hdr + 1, spec.nrows):
    row = spec.row_values(i) + ['', '', '', '']
    name, rule = row[c_name], row[c_name + 1]
    name, rule = str(name).strip(), str(rule).strip().replace('\n', ' ')
    m = re.match(r'\[(\w+)\]', name)
    if m:
        code = m.group(1)
        continue
    if not rule or not code:
        continue
    # V1.3 (Oct 2019): "Mandatory if DateOfStartOfReportingPeriod is more than 01/04/2018" — always true for filings now.
    rule = re.sub(r'^Mandatory if\s*["“]?DateOfStartOfReportingPeriod["”]?\s*is more than 01/04/2018\.?', 'This is a mandatory field.', rule, flags=re.I)
    first = re.split(r'(?<=[.])\s', rule)[0]
    # Statutra writes the standalone document for the current year: those conditions always hold.
    first = re.sub(r'\s*(only\s+)?(in case|for)\s+(of\s+)?(the\s+)?(current financial year|stand ?alone (instance document|intance document)?)(\s+only)?(\s+and\s+stand ?alone instance document( only)?)?', '', first, flags=re.I)
    first = re.sub(r'\s*(This is a mandatory field|This item is mandatory)\s+in case of current financial year', r'\1', first, flags=re.I)
    if (MAND.search(first) or re.match(r'^this is mandatory\b', first, re.I)) and not re.search(r'\b(if|in case|only)\b', first, re.I):
        mandatory.setdefault(code, []).append(name)
    if re.search(r'greater than (or )?equal to zero|equal to or greater than zero|greater than or eqaul to zero', rule, re.I):
        nonneg.add(name)

table_items = {}


def element_names(text):
    """Element names written in a rule's text: exact names, or a unique element starting with a shortened one."""
    found = []
    for tok in re.findall(r'\b([A-Z][A-Za-z0-9]+)\b', text):
        if tok in labels:
            found.append(tok)
        else:
            cands = [n for n in labels if n.startswith(tok) and len(tok) >= 12]
            if len(cands) == 1:
                found.append(cands[0])
    return list(dict.fromkeys(found))


# Two copies of this sheet exist; 'Mandatory Line Items' has the tables' exact names (and V1.3's change), 'Mandatory line-items' doesn't.
s = book.sheet_by_name('Mandatory Line Items' if 'Mandatory Line Items' in book.sheet_names() else 'Mandatory line-items')
for i in range(3, s.nrows):
    _, table, text = (s.row_values(i) + ['', '', ''])[:3]
    table, text = str(table), str(text)
    t = re.search(r'([A-Z][A-Za-z0-9]+?)(Table)?\b', table.replace("'", ' '))
    if not t:
        continue
    tname = t.group(1)
    if not tname.endswith('Table'):
        tname += 'Table'
    if re.search(r'all elements (are )?mandatory', text, re.I):
        exc = re.split(r'except', text, maxsplit=1, flags=re.I)[1] if re.search(r'except', text, re.I) else ''
        table_items[tname] = {'all': True, 'except': element_names(exc)}
    else:
        table_items[tname] = {'items': element_names(text)}


# A mandatory element that is a line item of a table is required on each row of that table (e.g. V1.3: main product,
# its description and NIC code on every principal business activity).
for code, els in mandatory.items():
    for cube in cubes.get(code, []):
        for el in els:
            if el in cube['items']:
                cur = table_items.setdefault(cube['table'], {'items': []})
                if 'items' in cur and el not in cur['items']:
                    cur['items'].append(el)

# Business-rule changes MCA published with v1.3 (Oct 2019), applied while the rules file is older than V1.3. The
# conditions "for reporting periods starting on or after 1 April 2018" always hold for filings Statutra makes now.
V13_RULES = {
    'mandatory': {'400100': ['NumberOfEmployeesInTheCompanyAtTheEndOfTheFinancialYear', 'WhetherCompanyHasPublishedSustainabilityReportForTheFinancialYear'],
                  'CASH': ['CashAndCashEquivalents']},
    # Main product / service with its NIC code: every row of the directors' report's principal business activities.
    'rowItems': {'DetailsOfPrincipalBusinessActivitiesContributing10PercentOrMoreOfTotalTurnoverOfCompanyTable': ['NameOfMainProductOrService', 'DescriptionOfMainProductOrService', 'NICCodeOfProductOrService']},
    'tableItems': {'DetailsOfMaterialContractsArrangementsTransactionsAtArmsLengthBasisTable': [
        'NameOfRelatedParty', 'NatureOfRelatedPartyRelationship', 'DescriptionOfNatureOfMaterialContractsArrangementsTransactionsWithRelatedParty',
        'DurationOfMaterialContractsArrangementsTransactionsWithRelatedParty', 'WhetherApprovalTakenFromBoardForMaterialContractsorArrangementsorTransactionsWithRelatedParty']},
}
rules_version = re.search(r'V(\d+(?:\.\d+)?)', xls.split('/')[-1], re.I)
# MCA's V1.3 change log makes cash and cash equivalents mandatory, but its sheet row for the element was left blank:
# applied from the change log, in the cash and bank balances note (always present).
cash_role = next((c for c, lst in pres.items() if c.startswith('2006') and any(x[0] == 'CashAndCashEquivalents' for x in lst)), None)
if cash_role and 'CashAndCashEquivalents' not in mandatory.get(cash_role, []):
    mandatory.setdefault(cash_role, []).append('CashAndCashEquivalents')
if update and (not rules_version or float(rules_version.group(1)) < 1.3):
    for code, els in V13_RULES['mandatory'].items():
        if code == 'CASH':                       # the role whose presentation holds it
            code = next((c for c, lst in pres.items() if any(x[0] == els[0] for x in lst) and c.startswith('2')), None)
            if not code:
                continue
        have = mandatory.setdefault(code, [])
        have.extend(e for e in els if e not in have and e in labels)
    for table, els in V13_RULES['tableItems'].items():
        table_items[table] = {'items': [e for e in els if e in labels]}
    for table, els in V13_RULES['rowItems'].items():
        cur = table_items.setdefault(table, {'items': []})
        if 'items' in cur:
            cur['items'] = list(dict.fromkeys(cur['items'] + [e for e in els if e in labels]))
        else:
            cur['except'] = [e for e in cur.get('except', []) if e not in els]


def sheet_rows(name, first):
    sh = book.sheet_by_name(name)
    return [[str(c).strip() for c in sh.row_values(i)] for i in range(first, sh.nrows)]


exempt_parent = [r[:3] for r in sheet_rows('Exempt parent member-Dimension', 4) if r[0] and r[1] and r[2]]
exempt_child = []
last = ['', '', '']
for r in sheet_rows('Exempt Child member-Dimension', 4):
    t, a, p, c = (r + ['', '', '', ''])[:4]
    t, a, p = t or last[0], a or last[1], p or last[2]
    if c:
        exempt_child.append([t, a, p, c])
    last = [t, a, p]
calc_exempt = [r[1] for r in sheet_rows('Parent child exempt-calculation', 2) if len(r) > 1 and r[1]]
countries = sorted({c for r in sheet_rows('Country Code', 1) for c in (r[0], r[2] if len(r) > 2 else '') if c and c != 'Country Name'})

rules = {'mandatory': mandatory, 'nonNegative': sorted(nonneg), 'tableItems': table_items, 'exemptParent': exempt_parent,
         'exemptChild': exempt_child, 'calcExempt': calc_exempt, 'countries': countries}

with open(out, 'w') as f:
    f.write('/* Generated by server/scripts/xbrl-notes-taxonomy.py from MCA\'s C&I taxonomy 2016 workbook' + (' with the v1.3 additions' if update else '') + ' and business rules' + (f' {rules_version.group(0)}' if rules_version else '') + (' + published V1.3 rule changes' if update and (not rules_version or float(rules_version.group(1)) < 1.3) else '') + '. Do not edit. */\n/* eslint-disable */\n')
    for name, val, t in (('ROLES', roles, 'Record<string, { title: string; elr: string }>'), ('LABELS', labels, 'Record<string, string>'),
                         ('PRES', pres, 'Record<string, [string, number, string][]>'),
                         ('CUBES', cubes, 'Record<string, { table: string; axes: { axis: string; domain: string | null; parent: Record<string, string | null> }[]; items: string[]; notAll: Record<string, string[]> }[]>'),
                         ('NOT_ALL', not_all, 'Record<string, Record<string, string[]>>'),
                         ('RULES', rules, '{ mandatory: Record<string, string[]>; nonNegative: string[]; tableItems: Record<string, { all?: boolean; except?: string[]; items?: string[] }>; exemptParent: string[][]; exemptChild: string[][]; calcExempt: string[]; countries: string[] }')):
        f.write(f'export const {name}: {t} = {json.dumps(val, separators=(",", ":"), ensure_ascii=False)};\n')
print(f'{len(roles)} roles, {len(labels)} labels, {sum(len(v) for v in cubes.values())} tables, {len(not_all)} notAll, '
      f'{sum(len(v) for v in mandatory.values())} mandatory, {len(nonneg)} non-negative, {len(table_items)} table rules'
      + (f', v1.3 elements added: {added}' if update else ''))
