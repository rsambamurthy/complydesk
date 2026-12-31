#!/usr/bin/env bash
# MCA XBRL validation tool, headless. Dev / QA only — the tool is MCA's; keep it outside the repo.
#   server/scripts/mca-validator/run.sh <XBRL.exe or tool .zip> <taxonomy package dir> <taxonomy code> <instance.xml>...
# Taxonomy codes: CAR2019 (costing tool, CRA-4); CNI2016, INDAS2017 (main XBRL tool v5.1, AOC-4). Needs Java 11+, javac and xvfb-run (the tool builds its
# window even when nothing is shown). The standard XBRL schemas (xbrl-instance, xbrldt …) must be in the package dir
# or one next to it (pass a parent folder holding both).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tool="$1"; pkg="$2"; code="$3"; shift 3
work="${MCA_VALIDATOR_DIR:-/tmp/mca-validator-$code}"
python3 -I "$here/extract.py" "$tool" "$pkg" "$work" "$code"
mkdir -p "$work/classes"
javac -nowarn -d "$work/classes" -cp "$work/tool.jar" $(find "$here/stubs" -name '*.java') "$here/RunValidator.java" 2>&1 | grep -v '^Picked up\|^Note:' || true
files=(); for f in "$@"; do files+=("$(cd "$(dirname "$f")" && pwd)/$(basename "$f")"); done
cd "$work"
# The tool's progress dots go to stdout; drop them.
# Each tool carries its own copy of xerces; use it (the main tool's is under com.mca, the costing tool's under com.tcs).
factory=$(unzip -l "$work/tool.jar" 2>/dev/null | grep -o 'com/[a-z]*/xbrl/org/apache/xerces/jaxp/DocumentBuilderFactoryImpl.class' | head -1 | sed 's/\.class$//; s#/#.#g')
xvfb-run -a java -Xmx3g -Djavax.xml.parsers.DocumentBuilderFactory=$factory \
  -cp "$work/tool.jar:$work/classes" RunValidator "$code" "${files[@]}" 2>/dev/null | sed 's/\.\{20,\}//g' | grep -v 'XMLEntityManager@\|^Picked up\|^\s*$\|Base object created' 
