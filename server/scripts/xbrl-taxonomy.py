#!/usr/bin/env python3
"""
Builds server/src/xbrl/ci2016.generated.ts from MCA's C&I taxonomy 2016 (the package the MCA XBRL validator uses,
Taxonomy-2016-03-31.zip, unzipped). Dev-time only: the app ships the generated facts, not the taxonomy.

  python3 -I server/scripts/xbrl-taxonomy.py <taxonomy dir containing in-ci-ent-2016-03-31.xsd> server/src/xbrl/ci2016.generated.ts
  python3 -I server/scripts/xbrl-taxonomy.py --pack indas2017 <Ind AS taxonomy dir containing in-ci-ent-2017-03-31.xsd> server/src/xbrl/indas2017.generated.ts

Packs: ci2016 (C&I 2016, Accounting Standards) and indas2017 (Ind AS taxonomy V1.2, 31-03-2017).

What it extracts:
  CONCEPTS  name -> "prefix|type|periodType|balance|flags|typedDomain"  (flags: a = abstract, d = dimension, h = hypercube)
  TYPES     in-ca-types / in-gaap-types restrictions -> { base, enum?, pattern? }
  AXIS_DEFAULTS  axis -> default member (never written in a context)
  NO_DEFAULT_AXES  axes whose default member is marked xbrldt:usable="false": a fact can't be reported for the total, so
                 the axis must carry a member (MCA's tool: "does not have any valid hypercube set in any role")
  CALC      calculation linkbase arcs per role: [parent, child, weight]
"""
import json, os, re, sys
import xml.etree.ElementTree as ET

args = sys.argv[1:]
pack = 'ci2016'
if args[0] == '--pack':
    pack, args = args[1], args[2:]
src, out = args[0], args[1]
PACKS = {
    'ci2016': {'schemas': (('in-gaap', 'IN-GAAP/in-gaap-2016-03-31.xsd'), ('in-ca', 'IN-CA/in-ca-2016-03-31.xsd')),
               'types': (('in-ca-types', 'IN-CA/in-ca-types-2016-03-31.xsd'),),
               'cal': ('IN-GAAP/CAL', 'IN-CA/CAL'), 'def': ('IN-GAAP/DEF', 'IN-CA/DEF'), 'title': "C&I taxonomy 2016 (Taxonomy-2016-03-31)"},
    'indas2017': {'schemas': (('ind-as', 'ind-as/ind-as-2017-03-31.xsd'), ('in-ca', 'in-ca/in-ca-2017-03-31.xsd')),
                  'types': (('in-ca-types', 'in-ca/in-ca-types-2017-03-31.xsd'),),
                  'cal': ('ind-as/Calculation', 'in-ca/Calculation'), 'def': ('ind-as/Definition', 'in-ca/Definition'), 'title': 'Ind AS taxonomy V1.2 (2017-03-31)'},
    # Costing Taxonomy 2019 V1.1 (ICMAI / MCA): one entry point in-cost-aud-2018-04-01.xsd, one file per linkbase.
    'cost2019': {'schemas': (('in-cost', 'elts/in-cost/in-cost-2018-04-01.xsd'), ('in-cost-par', 'elts/in-cost/in-cost-par-2018-04-01.xsd')),
                 'types': (('in-cost-type', 'elts/in-cost/in-cost-type-2018-04-01.xsd'),),
                 'cal': ('reports/in-cost-aud/in-cost-aud-2018-04-01-cal.xml',), 'def': ('reports/in-cost-aud/in-cost-aud-2018-04-01-def.xml',),
                 'title': 'Costing Taxonomy 2019 V1.1 (in-cost-aud 2018-04-01)'},
}


def linkbase_files(entry):
    """A folder of linkbases (C&I, Ind AS: one file per role) or a single linkbase file (Costing Taxonomy)."""
    path = os.path.join(src, entry)
    return [path] if os.path.isfile(path) else [os.path.join(path, fn) for fn in sorted(os.listdir(path))]
P = PACKS[pack]
XS = '{http://www.w3.org/2001/XMLSchema}'
XBRLI = '{http://www.xbrl.org/2003/instance}'
XBRLDT = '{http://xbrl.org/2005/xbrldt}'
XL = '{http://www.w3.org/1999/xlink}'
LB = '{http://www.xbrl.org/2003/linkbase}'

SHORT = {
    'xbrli:monetaryItemType': 'monetary', 'xbrli:stringItemType': 'string', 'nonnum:domainItemType': 'member',
    'nonnum:textBlockItemType': 'text', 'num:percentItemType': 'percent', 'xbrli:sharesItemType': 'shares',
    'xbrli:decimalItemType': 'decimal', 'xbrli:dateItemType': 'date', 'xbrli:booleanItemType': 'boolean',
    'num:perShareItemType': 'perShare', 'xbrli:pureItemType': 'pure', 'xbrli:integerItemType': 'integer',
    'xbrli:nonNegativeIntegerItemType': 'integer',
}

concepts = {}
for prefix, path in P['schemas']:
    root = ET.parse(os.path.join(src, path)).getroot()
    for el in root.findall(XS + 'element'):
        name = el.get('name')
        t = el.get('type', '')
        t = SHORT.get(t, t)
        sg = el.get('substitutionGroup', '')
        flags = ('a' if el.get('abstract') == 'true' else '') + ('d' if sg == 'xbrldt:dimensionItem' else '') + ('h' if sg == 'xbrldt:hypercubeItem' else '')
        # Typed domain: its name, or "prefix:name" when it sits in another schema (Costing: in-cost-par).
        ref = (el.get(XBRLDT + 'typedDomainRef') or '').split('#')[-1]
        dp, _, dn = ref.partition('_')
        td = '' if not ref else (dn if dp == prefix else f'{dp}:{dn}')
        concepts[name] = '|'.join([prefix, t, (el.get(XBRLI + 'periodType') or '')[:1], (el.get(XBRLI + 'balance') or '')[:1], flags, td])

types = {}
for prefix, path in P['types']:
    root = ET.parse(os.path.join(src, path)).getroot()
    for ct in root.iter(XS + 'complexType'):
        r = ct.find('.//' + XS + 'restriction')
        if r is None:
            continue
        d = {'base': r.get('base')}
        en = [e.get('value') for e in r.findall(XS + 'enumeration')]
        pa = [p.get('value') for p in r.findall(XS + 'pattern')]
        if en: d['enum'] = en
        if pa: d['pattern'] = pa
        types[prefix + ':' + ct.get('name')] = d

calc = {}
for folder in P['cal']:
    for fp in linkbase_files(folder):
        root = ET.parse(fp).getroot()
        for cl in root.iter(LB + 'calculationLink'):
            role = cl.get(XL + 'role').split('/')[-1]
            loc = {l.get(XL + 'label'): l.get(XL + 'href').split('#')[1].split('_', 1)[1] for l in cl.findall(LB + 'loc')}
            arcs = [[loc[a.get(XL + 'from')], loc[a.get(XL + 'to')], float(a.get('weight'))] for a in cl.findall(LB + 'calculationArc')]
            if arcs:
                calc.setdefault(role, []).extend(arcs)

# Axis defaults (dimension-default arcs): a fact for the default member carries no dimension in its context.
defaults = {}
unusable = set()
for folder in P['def']:
    for fp in linkbase_files(folder):
        root = ET.parse(fp).getroot()
        for dl in root.iter(LB + 'definitionLink'):
            loc = {l.get(XL + 'label'): l.get(XL + 'href').split('#')[1].split('_', 1)[1] for l in dl.findall(LB + 'loc')}
            for a in dl.findall(LB + 'definitionArc'):
                if a.get(XL + 'arcrole', '').endswith('/dimension-default'):
                    defaults[loc[a.get(XL + 'from')]] = loc[a.get(XL + 'to')]
                if a.get(XL + 'arcrole', '').endswith('/dimension-domain') and a.get(XBRLDT + 'usable') == 'false':
                    unusable.add((loc[a.get(XL + 'from')], loc[a.get(XL + 'to')]))
no_default = sorted({axis for axis, dom in unusable if defaults.get(axis) == dom})

with open(out, 'w') as f:
    f.write(f"/* Generated by server/scripts/xbrl-taxonomy.py from MCA's {P['title']}. Do not edit. */\n")
    f.write('/* eslint-disable */\n')
    f.write('export const CONCEPTS: Record<string, string> = ' + json.dumps(concepts, separators=(',', ':')) + ';\n')
    f.write('export const TYPES: Record<string, { base: string; enum?: string[]; pattern?: string[] }> = ' + json.dumps(types, separators=(',', ':')) + ';\n')
    f.write('export const AXIS_DEFAULTS: Record<string, string> = ' + json.dumps(defaults, separators=(',', ':')) + ';\n')
    f.write('export const NO_DEFAULT_AXES: string[] = ' + json.dumps(no_default, separators=(',', ':')) + ';\n')
    f.write('export const CALC: Record<string, [string, string, number][]> = ' + json.dumps(calc, separators=(',', ':')) + ';\n')
print(len(no_default), 'axes without a usable default,', len(concepts), 'concepts,', len(types), 'types,', sum(len(v) for v in calc.values()), 'calc arcs in', len(calc), 'roles')
