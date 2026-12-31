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

Ind AS (taxonomy V1.2, 31-03-2017) is the second pack:

  python3 -I server/scripts/xbrl-notes-taxonomy.py --pack indas2017 <unzipped Ind AS taxonomy dir> <Business_Rules_IndAS_Taxonomy_V1.2.xlsx> server/src/xbrl/indas2017.notes.generated.ts

It reads roles, labels and presentation from the workbook inside the package ("IndAS taxonomy As on 31.03.2017.xlsx",
depth = indent) and the tables from the definition linkbase files themselves (arc roles all / notAll /
hypercube-dimension / dimension-domain / domain-member and xbrldt:usable — the workbook doesn't carry them). Both packs
end in the same normalised rows, so everything after reading is shared.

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

argv = sys.argv[1:]
PACK = 'ci2016'
if argv and argv[0] == '--pack':
    PACK, argv = argv[1], argv[2:]
xlsx, xls, out = argv[0], argv[1], argv[2]
update = argv[3] if len(argv) > 3 else None
if PACK == 'ci2016':
    wb = openpyxl.load_workbook(xlsx)


def strip(eid):
    return eid.split('_', 1)[1] if isinstance(eid, str) and '_' in eid else eid


def rows(sheet, first):
    for r in wb[sheet].iter_rows(min_row=first):
        yield r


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
        if not lines:       # standard XDT (Costing Taxonomy): the line items node holds the table and the items itself
            lines = [{**top, 'children': [k for k in kids if k['arc'] != 'all']}]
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




def read_ci():
    global book, roles, labels, pres, cubes, not_all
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



class XlsxBook:
    """The few xlrd calls the rules code makes, over an .xlsx (the Ind AS rules come as .xlsx)."""
    class Sheet:
        def __init__(self, ws):
            self._rows = [[('' if c is None else c) for c in r] for r in ws.iter_rows(values_only=True)]
            self.nrows = len(self._rows)
            self.ncols = max((len(r) for r in self._rows), default=0)

        def row_values(self, i):
            r = self._rows[i]
            return r + [''] * (self.ncols - len(r))

        def cell_value(self, i, j):
            r = self.row_values(i)
            return r[j] if j < len(r) else ''

    def __init__(self, path):
        self._wb = openpyxl.load_workbook(path, read_only=True)

    def sheet_names(self):
        return self._wb.sheetnames

    def sheet_by_name(self, name):
        return XlsxBook.Sheet(self._wb[name])


def read_indas():
    """Ind AS V1.2: roles, labels, presentation from the package's workbook; tables from the definition linkbases."""
    import glob, os
    import xml.etree.ElementTree as ET
    global book, roles, labels, pres, cubes, not_all
    book = XlsxBook(xls)
    elr_of = {}
    s = book.sheet_by_name('Applicable ELR')
    for i in range(s.nrows):
        r = s.row_values(i)
        m = re.match(r'\[(\w+)\]', str(r[2]))
        if m:
            elr_of[m.group(1)] = str(r[1]).strip()
    tw = openpyxl.load_workbook(glob.glob(os.path.join(xlsx, '..', '*.xlsx'))[0] if not glob.glob(os.path.join(xlsx, '*.xlsx')) else glob.glob(os.path.join(xlsx, '*.xlsx'))[0])
    roles = {}
    for r in tw['Roles'].iter_rows(min_row=2, values_only=True):
        m = re.match(r'\[(\w+)\]\s*(.*)', str(r[1] or ''))
        if m and m.group(1) not in roles:
            roles[m.group(1)] = {'title': m.group(2).strip(), 'elr': elr_of.get(m.group(1), '')}
    labels = {}
    for r in tw['Label'].iter_rows(min_row=2, values_only=True):
        if r[2] and r[3]:
            labels[r[2]] = r[3]
    pres = {}
    role = None
    for r in tw['Presentation Link'].iter_rows(min_row=1):
        a, v = r[0].value, r[1].value
        if a == 'Definition':
            m = re.match(r'\[(\d{6})', str(v))
            role = m.group(1) if m else None
            if role:
                pres.setdefault(role, [])
            continue
        if not role or not v or a in ('LinkRole', 'prefix') or a is None:
            continue
        ind = int(r[1].alignment.indent or 0)
        pres[role].append([v, ind, r[2].value or labels.get(v, v)])
    # Definition linkbases: one tree per role (roots = elements no arc points to), children in arc order.
    XL, LB, DT = '{http://www.w3.org/1999/xlink}', '{http://www.xbrl.org/2003/linkbase}', '{http://xbrl.org/2005/xbrldt}'
    cubes, not_all = {}, {}
    for fn in sorted(glob.glob(os.path.join(xlsx, '*', 'Definition', '*.xml'))):
        root = ET.parse(fn).getroot()
        for dl in root.iter(LB + 'definitionLink'):
            m = re.search(r'_(\d{6})', dl.get(XL + 'role'))
            if not m:
                continue
            code = m.group(1)
            loc = {l.get(XL + 'label'): l.get(XL + 'href').split('#')[1].split('_', 1)[1] for l in dl.findall(LB + 'loc')}
            kids, targets, order = {}, set(), []
            arcs = sorted(dl.findall(LB + 'definitionArc'), key=lambda a: float(a.get('order') or 0))
            for a in arcs:
                arc = a.get(XL + 'arcrole').split('/')[-1]
                if arc == 'dimension-default':
                    continue
                f, t = loc[a.get(XL + 'from')], loc[a.get(XL + 'to')]
                kids.setdefault(f, []).append((t, arc, a.get(DT + 'usable')))
                targets.add(t)
                for x in (f, t):
                    if x not in order:
                        order.append(x)

            def build(name, arc, usable, seen=()):
                return {'name': name, 'arc': arc, 'usable': usable,
                        'children': [build(t, ar, u, seen + (name,)) for t, ar, u in kids.get(name, []) if t not in seen]}
            nodes = {k: build(k, None, None) for k in order if k not in targets}
            tops = list(nodes.values())
            cubes.setdefault(code, []).extend(flush_role(code, tops))
            # Hypercubes reached only by notAll arcs (their own role, e.g. 400100b): the excluded members.
            flush_not_all([n for n in tops if any(c['arc'] == 'hypercube-dimension' for c in n['children'])])


def read_cost():
    """Costing Taxonomy 2019: roles, labels, presentation and tables from the package's linkbase files."""
    import os
    import xml.etree.ElementTree as ET
    global book, roles, labels, pres, cubes, not_all
    book = XlsxBook(xls)
    XL, LB, DT = '{http://www.w3.org/1999/xlink}', '{http://www.xbrl.org/2003/linkbase}', '{http://xbrl.org/2005/xbrldt}'
    rep = os.path.join(xlsx, 'reports', 'in-cost-aud')
    code_of = {}
    roles = {}
    for rt in ET.parse(os.path.join(rep, 'in-cost-aud-role-2018-04-01.xsd')).getroot().iter(LB + 'roleType'):
        m = re.match(r'\[(\w+)\]\s*(.*)', (rt.findtext(LB + 'definition') or '').strip())
        if m:
            code_of[rt.get('roleURI')] = m.group(1)
            roles[m.group(1)] = {'title': m.group(2).strip(), 'elr': rt.get('roleURI').split('/')[-1]}
    lab = {}
    for ll in ET.parse(os.path.join(xlsx, 'elts', 'in-cost', 'in-cost-2018-04-01-lab-en.xml')).getroot().iter(LB + 'labelLink'):
        res = {l.get(XL + 'label'): (l.get(XL + 'role').split('/')[-1], (l.text or '').strip()) for l in ll.findall(LB + 'label')}
        loc = {l.get(XL + 'label'): l.get(XL + 'href').split('#')[1].split('_', 1)[1] for l in ll.findall(LB + 'loc')}
        for a in ll.findall(LB + 'labelArc'):
            role, text = res[a.get(XL + 'to')]
            lab.setdefault(loc[a.get(XL + 'from')], {})[role] = text
    labels = {el: v.get('label') for el, v in lab.items() if v.get('label')}

    def trees(link, arc_tag):
        """Per role: roots (elements no arc points to) with children in arc order."""
        out = {}
        root = ET.parse(os.path.join(rep, f'in-cost-aud-2018-04-01-{link}.xml')).getroot()
        for el in root.iter(LB + arc_tag.replace('Arc', 'Link')):
            code = code_of.get(el.get(XL + 'role'))
            if not code:
                continue
            loc = {l.get(XL + 'label'): l.get(XL + 'href').split('#')[1].split('_', 1)[1] for l in el.findall(LB + 'loc')}
            kids, targets, order = {}, set(), []
            for a in sorted(el.findall(LB + arc_tag), key=lambda a: float(a.get('order') or 0)):
                arc = a.get(XL + 'arcrole').split('/')[-1]
                if arc == 'dimension-default':
                    continue
                f, t = loc[a.get(XL + 'from')], loc[a.get(XL + 'to')]
                kids.setdefault(f, []).append((t, arc, a.get(DT + 'usable'), (a.get('preferredLabel') or '').split('/')[-1]))
                targets.add(t)
                for x in (f, t):
                    if x not in order:
                        order.append(x)
            out.setdefault(code, []).append((kids, [k for k in order if k not in targets]))
        return out
    pres = {}
    for code, parts in trees('pre', 'presentationArc').items():
        lst = pres.setdefault(code, [])
        for kids, tops in parts:
            def walk(name, depth, pl, seen=()):
                lst.append([name, depth, lab.get(name, {}).get(pl or 'label') or labels.get(name, name)])
                for t, _, _, p in kids.get(name, []):
                    if t not in seen:
                        walk(t, depth + 1, p, seen + (name,))
            for t in tops:
                walk(t, 1, None)
    cubes, not_all = {}, {}
    for code, parts in trees('def', 'definitionArc').items():
        for kids, tops in parts:
            def build(name, arc, usable, seen=()):
                return {'name': name, 'arc': arc, 'usable': usable,
                        'children': [build(t, ar, u, seen + (name,)) for t, ar, u, _ in kids.get(name, []) if t not in seen]}
            nodes = [build(k, None, None) for k in tops]
            cubes.setdefault(code, []).extend(flush_role(code, nodes))
            flush_not_all([n for n in nodes if any(c['arc'] == 'hypercube-dimension' for c in n['children'])])


if PACK == 'indas2017':
    read_indas()
elif PACK == 'cost2019':
    read_cost()
else:
    read_ci()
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
spec = book.sheet_by_name(next(n for n in book.sheet_names() if n.lower().startswith('specific rules')))
mandatory, nonneg = {}, set()
COND = re.compile(r"""mandatory[^.]*?\bif\s+(?:["“'‘]?yes["”'’]?\s+is\s+selected\s+(?:in\s+)?(?:field\s+|element\s+)?["“'‘]([^"”'’]+)["”'’]|["“'‘]?([A-Z][A-Za-z]+)["”'’]?\s+is\s+(?:selected\s+as\s+)?["“'‘]?yes)""", re.I)
standalone_only, standalone_roles, consolidated_mandatory = [], [], {}
conditional_raw = []          # (role, element, gateway text) for "mandatory if Yes is selected in …"
code = None
MAND = re.compile(r'^(this|it) (is|shall be) (a )?mandatory (field|element|item)|^this (item|field|element) (is|will be) mandatory|^this is a mandatory field|^mandatory line item'
                  r'|^mandatory\.?$|^mandatory\.\s|^this is mandatory field|^mandatory in case of all transactions', re.I)


def spec_rows():
    """(name, rule) per row of "Specific rules for elements"; a role starts with a name like "[100100] Balance sheet"."""
    if PACK == 'cost2019':                  # "ELR | [100100] …" rows, then "prefix | label | element | rule"
        for i in range(spec.nrows):
            r = spec.row_values(i) + ['', '', '', '']
            if str(r[0]).strip() == 'ELR':
                yield str(r[1]), ''
            elif str(r[0]).startswith('in-cost') and r[2]:
                yield r[2], r[3]
        return
    if PACK == 'indas2017':                 # linkbase layout: Definition rows name the role, rule in "Business Rule"
        col = None
        for i in range(spec.nrows):
            r = spec.row_values(i)
            if r[0] == 'Definition':
                yield str(r[1]), next((str(c) for c in r[2:] if str(c).strip()), '')
            elif r[0] == 'prefix':
                col = next((j for j, c in enumerate(r) if 'Business Rule' in str(c)), 5)
            elif r[0] and r[1] and col is not None and r[0] != 'LinkRole':
                yield r[1], r[col] if col < len(r) else ''
        return
    # V1.0 has a serial-number column before the element; V1.3 doesn't — find the columns by the header.
    hdr = next(i for i in range(spec.nrows) if any('Element Name' in str(c) for c in spec.row_values(i)))
    c_name = next(j for j, c in enumerate(spec.row_values(hdr)) if 'Element Name' in str(c))
    for i in range(hdr + 1, spec.nrows):
        row = spec.row_values(i) + ['', '', '', '']
        yield row[c_name], row[c_name + 1]


for name, rule in spec_rows():
    name, rule = str(name).strip(), str(rule).strip().replace('\n', ' ')
    m = re.match(r'\[(\w+)\]', name)
    if m:
        code = m.group(1)
        if re.search(r'mandatory only for stand ?alone', rule, re.I):
            standalone_roles.append(code)
        continue
    if not rule or not code:
        continue
    # V1.3 (Oct 2019): "Mandatory if DateOfStartOfReportingPeriod is more than 01/04/2018" — always true for filings now.
    rule = re.sub(r'^Mandatory if\s*["“]?DateOfStartOfReportingPeriod["”]?\s*is more than \d\d/\d\d/(2014|2018)\.?', 'This is a mandatory field.', rule, flags=re.I)
    first = re.split(r'(?<=[.])\s', rule)[0]
    # Scoped to one kind of instance document: kept apart so each document applies its own.
    if re.search(r'mandatory[^.]*in case of consolidated', first, re.I):
        consolidated_mandatory.setdefault(code, []).append(name)
        continue
    if re.search(r'stand ?alone (instance|intance)', first, re.I):
        standalone_only.append(name)
    # Statutra writes the standalone document for the current year: those conditions always hold.
    first = re.sub(r'\s*(only\s+)?(in case|for)\s+(of\s+)?(the\s+)?(current financial year|stand ?alone (instance document|intance document)?)(\s+only)?(\s+and\s+stand ?alone instance document( only)?)?', '', first, flags=re.I)
    first = re.sub(r'\s*(This is a mandatory field|This item is mandatory)\s+in case of current financial year', r'\1', first, flags=re.I)
    if (MAND.search(first) or re.match(r'^this is mandatory\b', first, re.I)) and (not re.search(r'\b(if|in case|only)\b', first, re.I) or re.match(r'^mandatory in case of all transactions', first, re.I)):
        mandatory.setdefault(code, []).append(name)
    # "Mandatory if "yes" is selected in "Whether …"" / "Mandatory if 'WhetherX' is selected as Yes" / "… table if …"
    g = COND.search(rule)
    if g:
        conditional_raw.append((code, name, (g.group(1) or g.group(2) or '').strip()))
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
if PACK == 'cost2019':
    # "ELR | Table (by its label) | items", items continuing on the rows below; a table can be listed under several ELRs.
    by_label = {re.sub(r'\s+', ' ', v).strip().lower(): k for k, v in labels.items() if k.endswith('Table')}
    s = book.sheet_by_name(next(n for n in book.sheet_names() if n.lower().startswith('mandatory line')))
    tname = None
    for i in range(2, s.nrows):
        _, table, text = (s.row_values(i) + ['', '', ''])[:3]
        if str(table).strip() and str(table).strip() != 'Table name':
            tname = by_label.get(re.sub(r'\s+', ' ', str(table)).strip().lower()) or by_label.get(re.sub(r'\s+', ' ', str(table)).strip().lower() + ' [table]')
            if not tname:   # an [abstract] named in place of its table: the table of that ELR
                elr = re.match(r'\[(\w+)\]', str(_).strip())
                tname = next((c['table'] for c in cubes.get(elr.group(1), []) if c['axes']), None) if elr else None
            if not tname:
                print('mandatory line items: table not found:', table, file=sys.stderr)
        if tname and str(text).strip():
            cur = table_items.setdefault(tname, {'items': []})
            cur['items'] = list(dict.fromkeys(cur['items'] + element_names(str(text))))
s = book.sheet_by_name('Mandatory Line Items' if 'Mandatory Line Items' in book.sheet_names() else 'Mandatory line-items') if PACK != 'cost2019' else None
for i in range(3, s.nrows if s else 0):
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
cash_role = PACK == 'ci2016' and next((c for c, lst in pres.items() if c.startswith('2006') and any(x[0] == 'CashAndCashEquivalents' for x in lst)), None)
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


def sheet(name):
    """A sheet by name, ignoring case, spaces, hyphens and a trailing s (the packs spell them differently)."""
    key = lambda n: re.sub(r'[^a-z]', '', n.lower()).rstrip('s')
    hit = next((n for n in book.sheet_names() if key(n) == key(name)), None)
    return book.sheet_by_name(hit) if hit else None


def table_rows(name):
    """Rows of an exemption sheet from its "Name of Table" column on (Ind AS puts a serial number before it)."""
    sh = sheet(name)
    hdr = next(i for i in range(sh.nrows) if any('Name of Table' in str(c) for c in sh.row_values(i)))
    col = next(j for j, c in enumerate(sh.row_values(hdr)) if 'Name of Table' in str(c))
    return [[str(c).strip() for c in sh.row_values(i)[col:]] for i in range(hdr + 1, sh.nrows)]


cost_generic = {}
if PACK == 'cost2019':
    # "# | table | axis | parent member" (the sheet's own headings are shifted); no child / calculation exemptions,
    # no country list in the Costing Taxonomy's rules.
    _ep = sheet('Exempt parent member Dimension')
    exempt_parent = [[str(c).strip() for c in _ep.row_values(i)[1:4]] for i in range(_ep.nrows) if str(_ep.row_values(i)[0]).strip().isdigit()]
    # Generic rules 12-14: ELRs by sector (manufactured product / service) and ELRs for the current year only.
    _g = book.sheet_by_name(next(n for n in book.sheet_names() if n.lower().startswith('generic')))
    for i in range(_g.nrows):
        no, text = (list(_g.row_values(i)) + ['', ''])[:2]
        text = str(text)
        codes = re.findall(r'\[(\w+)\]', text)
        if re.search(r"value of SelectSectorForClassifyingManufacturedProductOrService is 'Manufactured Product'", text):
            cost_generic['offForManufactured'] = codes
        elif re.search(r"value of SelectSectorForClassifyingManufacturedProductOrService is 'Service'", text):
            cost_generic['offForService'] = codes
        elif re.search(r'mandatory only for current year', text, re.I):
            cost_generic['cyOnlyRoles'] = codes
    exempt_child, calc_exempt, countries = [], [], []
    table_rows = lambda name: []
exempt_parent = exempt_parent if PACK == 'cost2019' else [r[:3] for r in table_rows('Exempt parent member-Dimension') if r[0] and r[1] and r[2]]
exempt_child = []
last = ['', '', '']
for r in table_rows('Exempt Child member-Dimension'):
    t, a, p, c = (r + ['', '', '', ''])[:4]
    t, a, p = t or last[0], a or last[1], p or last[2]
    if c:
        exempt_child.append([t, a, p, c])
    last = [t, a, p]
if PACK != 'cost2019':
    _ce = sheet('Parent child exempt-calculation')
    _ce_rows = [[str(c).strip() for c in _ce.row_values(i)] for i in range(_ce.nrows)]
    _ce_hdr = next(i for i, r in enumerate(_ce_rows) if any("Abstract" in c for c in r))
    _ce_col = next(j for j, c in enumerate(_ce_rows[_ce_hdr]) if 'Abstract' in c)
    calc_exempt = [r[_ce_col] for r in _ce_rows[_ce_hdr + 1:] if len(r) > _ce_col and r[_ce_col]]
    _cc = sheet('Country Code')
    countries = sorted({str(c).strip() for i in range(1, _cc.nrows) for c in (_cc.row_values(i)[0], _cc.row_values(i)[2] if _cc.ncols > 2 else '') if str(c).strip() and str(c).strip() != 'Country Name'})

# The gateway question of each conditional rule: an element name, or a standard label ("Whether there are any …").
_by_label = {re.sub(r'\s*\[.*?\]\s*$', '', v).strip().lower().rstrip('?'): k for k, v in labels.items()}
conditional = {}
for code, el, gw in conditional_raw:
    key = gw.strip().lower().rstrip('?').strip()
    gate = gw if gw in labels else _by_label.get(key) or next((k for lbl, k in _by_label.items() if key and lbl.startswith(key) and k.startswith('Whether')), None)
    if gate and gate != el and el in labels:
        conditional.setdefault(code, []).append([el, gate])
# ---- Generic rules on the two kinds of instance document (standalone / consolidated)
def _norm(t):
    return re.sub(r'[^a-z]', '', re.sub(r'^\s*\[\w+\]\s*', '', str(t)).lower())
_by_title = {}
for _c, _r in roles.items():
    _by_title.setdefault(_norm(_r['title']), _c)
not_in_consolidated, not_in_standalone, consolidated_general = [], [], []
_gen = sheet('Generic rules')
for _i in range(_gen.nrows if _gen else 0):
    _t = ' '.join(str(c) for c in _gen.row_values(_i) if str(c).strip())
    _lines = [l.strip() for l in _t.split('\n') if l.strip()]
    if re.search(r'extended links? shall not be applicable in case of consolidated instance', _t, re.I):
        not_in_consolidated += [c for l in _lines[1:] if (c := _by_title.get(_norm(l)))]
    elif re.search(r'ELR shall not be applicable in case of stand ?alone instance', _t, re.I):
        not_in_standalone += [c for l in _lines[1:] if (c := _by_title.get(_norm(l)))]
    elif re.search(r'DisclosureOfGeneralInformationAboutCompany shall not be applicable in case of consolidated', _t, re.I):
        consolidated_general += [l for l in _lines[1:] if l in labels]
    elif re.search(r'not be applicable in case of (the )?consolidated', _t, re.I):
        print('generic rule on consolidated documents not read:', _t[:120], file=sys.stderr)
scoped = {'standaloneOnly': sorted(set(standalone_only)), 'standaloneRoles': standalone_roles,
          'consolidatedMandatory': consolidated_mandatory, 'notInConsolidated': list(dict.fromkeys(not_in_consolidated)),
          'notInStandalone': list(dict.fromkeys(not_in_standalone)), 'consolidatedGeneral': consolidated_general}
rules = {'mandatory': mandatory, 'nonNegative': sorted(nonneg), 'tableItems': table_items, 'exemptParent': exempt_parent,
         'exemptChild': exempt_child, 'calcExempt': calc_exempt, 'countries': countries, 'conditional': conditional, **scoped, **cost_generic}

with open(out, 'w') as f:
    f.write(('/* Generated by server/scripts/xbrl-notes-taxonomy.py from MCA\'s Costing Taxonomy 2019 V1.1 and business rules V1.1. Do not edit. */\n/* eslint-disable */\n') if PACK == 'cost2019' else ('/* Generated by server/scripts/xbrl-notes-taxonomy.py from MCA\'s Ind AS taxonomy V1.2 (2017-03-31) and business rules V1.2. Do not edit. */\n/* eslint-disable */\n') if PACK == 'indas2017' else '/* Generated by server/scripts/xbrl-notes-taxonomy.py from MCA\'s C&I taxonomy 2016 workbook' + (' with the v1.3 additions' if update else '') + ' and business rules' + (f' {rules_version.group(0)}' if rules_version else '') + (' + published V1.3 rule changes' if update and (not rules_version or float(rules_version.group(1)) < 1.3) else '') + '. Do not edit. */\n/* eslint-disable */\n')
    for name, val, t in (('ROLES', roles, 'Record<string, { title: string; elr: string }>'), ('LABELS', labels, 'Record<string, string>'),
                         ('PRES', pres, 'Record<string, [string, number, string][]>'),
                         ('CUBES', cubes, 'Record<string, { table: string; axes: { axis: string; domain: string | null; parent: Record<string, string | null> }[]; items: string[]; notAll: Record<string, string[]> }[]>'),
                         ('NOT_ALL', not_all, 'Record<string, Record<string, string[]>>'),
                         ('RULES', rules, '{ mandatory: Record<string, string[]>; nonNegative: string[]; tableItems: Record<string, { all?: boolean; except?: string[]; items?: string[] }>; exemptParent: string[][]; exemptChild: string[][]; calcExempt: string[]; countries: string[]; conditional?: Record<string, string[][]>; standaloneOnly?: string[]; standaloneRoles?: string[]; consolidatedMandatory?: Record<string, string[]>; notInConsolidated?: string[]; notInStandalone?: string[]; consolidatedGeneral?: string[]; cyOnlyRoles?: string[]; offForManufactured?: string[]; offForService?: string[] }')):
        f.write(f'export const {name}: {t} = {json.dumps(val, separators=(",", ":"), ensure_ascii=False)};\n')
print(f'{len(roles)} roles, {len(labels)} labels, {sum(len(v) for v in cubes.values())} tables, {len(not_all)} notAll, '
      f'{sum(len(v) for v in mandatory.values())} mandatory, {sum(len(v) for v in conditional.values())} conditional (of {len(conditional_raw)}), {len(nonneg)} non-negative, {len(table_items)} table rules'
      + (f', v1.3 elements added: {added}' if update else ''))
