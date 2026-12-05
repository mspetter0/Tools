import re, pathlib, sys, json

root = pathlib.Path(__file__).resolve().parent.parent
src = (root / "assets/js/i18n.js").read_text(encoding="utf-8")
keys = set(re.findall(r"^\s*'([A-Za-z0-9_.]+)':\s*\[", src, re.M))
# detect entries missing EN
bad = []
for m in re.finditer(r"^\s*'([A-Za-z0-9_.]+)':\s*\[(.*?)\],?\s*$", src, re.M):
    k, body = m.group(1), m.group(2)
    # crude split on "', '" at top level is unreliable; check for two quoted parts
    parts = re.findall(r"'(?:[^'\\]|\\.)*'", body)
    if len(parts) < 2:
        bad.append(k)

used = {}
for p in list(root.rglob("*.html")) + list(root.rglob("*.js")):
    if "i18n.js" in p.name: continue
    txt = p.read_text(encoding="utf-8")
    for m in re.finditer(r'data-i18n(?:-html|-ph|-aria|-title)?="([^"]+)"', txt):
        used.setdefault(m.group(1), set()).add(p.name)
    for m in re.finditer(r'data-(?:title|desc)-key="([^"]+)"', txt):
        used.setdefault(m.group(1), set()).add(p.name)
    for m in re.finditer(r"(?:\bPT\.t|\bt)\(\s*'([A-Za-z0-9_.]+)'", txt):
        k = m.group(1)
        if "." in k: used.setdefault(k, set()).add(p.name)

missing = sorted(k for k in used if k not in keys)
print("dict keys:", len(keys))
print("used keys:", len(used))
print("MISSING (%d):" % len(missing))
for k in missing: print("  ", k, "->", ",".join(sorted(used[k])))
if bad:
    print("ENTRIES WITH <2 LANGS (%d):" % len(bad))
    for b in bad: print("  ", b)
unused = sorted(k for k in keys if k not in used)
print("UNUSED (%d):" % len(unused))
for k in unused: print("  ", k)
