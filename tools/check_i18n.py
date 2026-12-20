"""KO/EN 문구 사전 검사.

- MISSING: HTML·JS에서 쓰는 키가 i18n.js에 없음 (실패)
- ENTRIES WITH <2 LANGS: 한/영 중 하나가 빠진 항목 (실패)
- EN CONTAINS HANGUL: 영어 값에 한글이 남은 항목 (실패 — 번역 누락)
- DYNAMIC PREFIXES: t('dd.dow.' + n)처럼 접두어로 조합하는 키 — 해당 접두어의 키가 사전에 있는지 확인
- UNUSED: 사전에는 있지만 쓰이지 않는 키 (참고용)
실패 항목이 있으면 종료 코드 1.
"""
import re, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
src = (root / "assets/js/i18n.js").read_text(encoding="utf-8")
keys = set(re.findall(r"^\s*'([A-Za-z0-9_.]+)':\s*\[", src, re.M))

STR = r"'(?:[^'\\]|\\.)*'"
bad, hangul_en = [], []
for m in re.finditer(r"^\s*'([A-Za-z0-9_.]+)':\s*\[(.*?)\],?\s*$", src, re.M | re.S):
    k, body = m.group(1), m.group(2)
    parts = re.findall(STR, body)
    if len(parts) < 2:
        bad.append(k)
        continue
    if re.search(r"[가-힣]", parts[1]):
        hangul_en.append(k)

used, prefixes = {}, {}
files = [p for p in list(root.rglob("*.html")) + list(root.rglob("*.js"))
         if "i18n.js" not in p.name and "vendor" not in p.parts and "screenshots" not in p.parts]
for p in files:
    txt = p.read_text(encoding="utf-8")
    for m in re.finditer(r'data-i18n(?:-html|-ph|-aria|-title)?="([^"]+)"', txt):
        used.setdefault(m.group(1), set()).add(p.name)
    for m in re.finditer(r'data-(?:title|desc)-key="([^"]+)"', txt):
        used.setdefault(m.group(1), set()).add(p.name)
    if p.suffix == ".js":
        for m in re.finditer(r"(?:\bPT\.t|\bt)\(\s*'([A-Za-z0-9_.]+)'", txt):
            k = m.group(1)
            if k.endswith("."):
                prefixes.setdefault(k, set()).add(p.name)
            elif "." in k:
                used.setdefault(k, set()).add(p.name)
        # 삼항식 등으로 넘기는 'a.b' 문자열 리터럴도 사전 키라면 사용으로 본다
        for m in re.finditer(r"'([a-z]+\.[A-Za-z0-9_.]+)'", txt):
            if m.group(1) in keys:
                used.setdefault(m.group(1), set()).add(p.name)

missing = sorted(k for k in used if k not in keys)
dyn_bad = sorted(pf for pf in prefixes if not any(k.startswith(pf) for k in keys))
dyn_keys = {k for k in keys for pf in prefixes if k.startswith(pf)}

print("dict keys:", len(keys))
print("used keys:", len(used))
print("MISSING (%d):" % len(missing))
for k in missing: print("  ", k, "->", ",".join(sorted(used[k])))
print("ENTRIES WITH <2 LANGS (%d):" % len(bad))
for b in bad: print("  ", b)
print("EN CONTAINS HANGUL (%d):" % len(hangul_en))
for b in hangul_en: print("  ", b)
print("DYNAMIC PREFIXES (%d, %d keys):" % (len(prefixes), len(dyn_keys)))
for pf in sorted(prefixes):
    n = sum(1 for k in keys if k.startswith(pf))
    print("  ", pf + "*", "->", n, "keys", "" if n else "  <-- NONE")
unused = sorted(k for k in keys if k not in used and k not in dyn_keys)
print("UNUSED (%d, 참고용):" % len(unused))
for k in unused: print("  ", k)

fail = missing or bad or hangul_en or dyn_bad
print("\nRESULT:", "FAIL" if fail else "OK — KO/EN 누락 없음")
sys.exit(1 if fail else 0)
