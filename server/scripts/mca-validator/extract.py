"""Pulls the validation tool's jar out of MCA's XBRL.exe (a JSmooth wrapper: the jar is appended inside the exe) and lays
out the taxonomy files the tool expects (Taxonomies/<folder>/...), checked against the SHA-512 hashes the tool itself
carries in texo.xml. Reads files as data only. Usage: python3 -I extract.py <XBRL.exe or the tool's .zip> <taxonomy package dir> <out dir> <taxonomy code>"""
import hashlib, io, os, re, shutil, struct, sys, zipfile

src, pkg, out, code = sys.argv[1:5]
data = open(src, 'rb').read()
if data[:2] == b'PK' and not src.lower().endswith('.exe'):
    z = zipfile.ZipFile(io.BytesIO(data))
    # The tool's own exe, not the java.exe / javaw.exe of a bundled runtime.
    exes = [i for i in z.infolist() if i.filename.lower().endswith('.exe') and '/jre/' not in '/' + i.filename.lower()]
    data = z.read(max(exes, key=lambda i: i.file_size))
# The last end-of-central-directory record whose directory points back inside the file is the embedded jar.
best = None
for m in re.finditer(b'PK\x05\x06', data):
    e = m.start()
    size, off = struct.unpack('<II', data[e + 12:e + 20])
    start = e - size - off
    if start > 0 and data[start:start + 4] == b'PK\x03\x04':
        clen = struct.unpack('<H', data[e + 20:e + 22])[0]
        cand = data[start:e + 22 + clen]
        try:
            if 'META-INF/MANIFEST.MF' in zipfile.ZipFile(io.BytesIO(cand)).namelist() and (best is None or len(cand) > len(best)):
                best = cand
        except zipfile.BadZipFile:
            pass
if not best:
    sys.exit('No jar found inside the tool')
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'tool.jar'), 'wb').write(best)
texo = zipfile.ZipFile(io.BytesIO(best)).read('in/gov/mca/gui/texo.xml').decode('utf-8', 'replace')
i = texo.find(f'atrribute="{code}"')
if i < 0:
    sys.exit(f'The tool has no taxonomy {code}')
block = texo[i:texo.index('</taxonomy>', i)]
want = dict(re.findall(r'key="([^"]+)">([0-9a-f]+)<', block))
have = {}
for root, _, files in os.walk(pkg):
    for f in files:
        have.setdefault(f, []).append(os.path.join(root, f))
missing = []
for key, h in want.items():
    hit = [p for p in have.get(os.path.basename(key), []) if hashlib.sha512(open(p, 'rb').read()).hexdigest() == h]
    if not hit:
        missing.append(key); continue
    dest = os.path.join(out, key)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    shutil.copy(hit[0], dest)
print(f'jar {len(best)} bytes; taxonomy files {len(want) - len(missing)}/{len(want)}')
if missing:
    sys.exit('Not in the package (or a different version): ' + ', '.join(missing))
