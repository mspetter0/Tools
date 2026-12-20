#!/usr/bin/env python3
"""한국어 문구를 HTML에 미리 채워 넣는다 (정적 프리렌더).

왜: 기존 9개 페이지(홈·소개·개인정보처리방침·초기 도구 6종)는 가이드·원리·FAQ·방침 본문이
`<p data-i18n="..."></p>`처럼 비어 있고, assets/js/common.js가 실행돼야 채워졌다.
자바스크립트를 실행하지 않는 크롤러·검토 도구에는 제목만 있는 빈 페이지로 보인다.

무엇: assets/js/i18n.js 의 PT_DICT 에서 한국어 값을 읽어
  - data-i18n="key"      → 요소 안 텍스트(HTML 이스케이프)
  - data-i18n-html="key" → 요소 안 HTML(사전 값 그대로, common.js와 동일)
  - data-i18n-ph / -aria / -title → placeholder / aria-label / title 속성
을 HTML 파일에 써 넣는다. common.js가 한국어로 다시 적용해도 결과가 같고,
EN 전환도 그대로 동작한다. `{{...}}` 자리표시가 있는 동적 문구는 건드리지 않는다.

사용: python3 tools/prerender_ko.py          # 파일 갱신
      python3 tools/prerender_ko.py --check  # 갱신이 필요한 파일이 있으면 종료 코드 1
i18n.js 문구를 고친 뒤에는 이 스크립트를 다시 실행한다.
"""
import html
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = ["index.html", "about.html", "privacy.html"] + sorted(
    str(p.relative_to(ROOT)) for p in ROOT.glob("*/index.html")
    if p.parent.name not in ("tools", "screenshots", "assets")
)

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
        "meta", "source", "track", "wbr"}


def load_dict():
    js = (ROOT / "assets/js/i18n.js").read_text(encoding="utf-8")
    code = "var window={};" + js + ";process.stdout.write(JSON.stringify(window.PT_DICT));"
    out = subprocess.run(["node", "-"], input=code, capture_output=True, text=True, check=True)
    return {k: v[0] for k, v in json.loads(out.stdout).items()}


OPEN_RE = re.compile(r"<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>", re.S)


def find_close(src, tag, start):
    """start(여는 태그 바로 뒤)부터 같은 태그의 짝이 되는 닫는 태그 위치를 찾는다."""
    pat = re.compile(r"<(/?)%s\b[^>]*>" % re.escape(tag), re.I | re.S)
    depth = 1
    for m in pat.finditer(src, start):
        if m.group(0).endswith("/>"):
            continue
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return m.start(), m.end()
    return None


def set_attr(attrs, name, value):
    esc = html.escape(value, quote=True)
    if re.search(r'\s%s="[^"]*"' % re.escape(name), attrs):
        return re.sub(r'(\s%s=")[^"]*(")' % re.escape(name),
                      lambda m: m.group(1) + esc + m.group(2), attrs, count=1)
    return attrs + ' %s="%s"' % (name, esc)


def render(src, d):
    out, pos, changed = [], 0, 0
    for m in OPEN_RE.finditer(src):
        if m.start() < pos:
            continue  # 이미 교체한 요소 안쪽
        tag, attrs = m.group(1), m.group(2)
        if "data-i18n" not in attrs:
            continue
        new_attrs = attrs
        for a, target in (("data-i18n-ph", "placeholder"), ("data-i18n-aria", "aria-label"),
                          ("data-i18n-title", "title")):
            km = re.search(r'\s%s="([^"]+)"' % a, attrs)
            if km and km.group(1) in d and "{{" not in d[km.group(1)]:
                new_attrs = set_attr(new_attrs, target, d[km.group(1)])
        inner = None
        km = re.search(r'\sdata-i18n="([^"]+)"', attrs)
        kh = re.search(r'\sdata-i18n-html="([^"]+)"', attrs)
        if km and km.group(1) in d and "{{" not in d[km.group(1)]:
            inner = html.escape(d[km.group(1)], quote=False)
        elif kh and kh.group(1) in d and "{{" not in d[kh.group(1)]:
            inner = d[kh.group(1)]
        if inner is not None and tag.lower() not in VOID and not attrs.rstrip().endswith("/"):
            close = find_close(src, tag, m.end())
            if close is None:
                continue
            if src[m.end():close[0]] != inner or new_attrs != attrs:
                changed += 1
            out.append(src[pos:m.start()])
            out.append("<%s%s>%s" % (tag, new_attrs, inner))
            pos = close[0]
        elif new_attrs != attrs:
            changed += 1
            out.append(src[pos:m.start()])
            out.append("<%s%s>" % (tag, new_attrs))
            pos = m.end()
    out.append(src[pos:])
    return "".join(out), changed


def main():
    check = "--check" in sys.argv
    d = load_dict()
    stale = []
    for rel in PAGES:
        p = ROOT / rel
        src = p.read_text(encoding="utf-8")
        new, n = render(src, d)
        if new != src:
            stale.append((rel, n))
            if not check:
                p.write_text(new, encoding="utf-8")
    for rel, n in stale:
        print(("갱신 필요" if check else "갱신") + f": {rel} ({n}곳)")
    if not stale:
        print("모든 페이지가 최신입니다.")
    if check and stale:
        sys.exit(1)


if __name__ == "__main__":
    main()
