#!/usr/bin/env python3
"""공통 레이아웃 동기화 (빌드 도구 아님 — HTML을 직접 고쳐 저장하는 유지보수 스크립트).

홈(index.html)의 도구 카드(.tool-item)를 기준으로 다음을 모든 페이지에 똑같이 맞춘다.
  1) 푸터 도구 링크 두 열  <!-- footer-tools:start --> … <!-- footer-tools:end -->
  2) 도구 페이지 하단 '함께 쓰면 좋은 도구' 카드  <!-- related:start --> … <!-- related:end -->
  3) <body data-tool="slug"> 와 hub.js 스크립트(최근 사용·즐겨찾기·공유 바)

새 도구를 추가할 때: 홈에 카드를 넣고 RELATED 에 추천 3개를 적은 뒤
    python3 tools/sync_layout.py
를 실행한다. 추천 이유 문구는 i18n.js 의 'rel.<도구>.<추천도구>' 키로 넣는다.
"""
import html
import pathlib
import re
import subprocess
import json
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

# 도구별 추천 (순서대로 3개)
RELATED = {
    "pinball": ["ladder", "roulette", "team"],
    "ladder": ["pinball", "team", "roulette"],
    "random": ["roulette", "team", "ladder"],
    "roulette": ["random", "pinball", "team"],
    "team": ["ladder", "random", "roulette"],
    "timer": ["dday", "charcount", "percent"],
    "dday": ["timer", "calc", "percent"],
    "calc": ["percent", "dday", "charcount"],
    "percent": ["calc", "qr", "dday"],
    "charcount": ["qr", "timer", "calc"],
    "qr": ["charcount", "percent", "team"],
}
# 푸터 두 열 구성 (카테고리 기준)
FOOTER_COLS = [
    ("footer.col.draw", "추첨·모임", ["draw"]),
    ("footer.col.life", "시간·계산·유틸", ["time", "calc", "text", "util"]),
]


def load_dict():
    out = subprocess.check_output(
        ["node", "-e", "global.window={};require(process.argv[1]);console.log(JSON.stringify(window.PT_DICT))",
         str(ROOT / "assets/js/i18n.js")])
    return json.loads(out)


def parse_tools():
    s = (ROOT / "index.html").read_text(encoding="utf-8")
    tools = []
    for m in re.finditer(r'<div class="tool-item" data-tool="([a-z]+)" data-cat="([a-z]+)">(.*?)</div>\n', s, re.S):
        slug, cat, body = m.groups()
        icon = re.search(r'<span class="tool-icon" aria-hidden="true">(<svg.*?</svg>)</span>', body, re.S).group(1)
        name = re.search(r'<h3 data-i18n="([^"]+)"', body).group(1)
        desc = re.search(r'<p data-i18n="([^"]+)"', body).group(1)
        tools.append(dict(slug=slug, cat=cat, icon=icon, name=name, desc=desc))
    return tools


def footer_html(tools, d, pre):
    cols = []
    for key, label, cats in FOOTER_COLS:
        links = "\n".join(
            f'        <a href="{pre}{t["slug"]}/" data-i18n="{t["name"]}">{html.escape(d[t["name"]][0])}</a>'
            for t in tools if t["cat"] in cats)
        cols.append(f'      <div class="footer-col">\n        <h4 data-i18n="{key}">{label}</h4>\n{links}\n      </div>')
    return "<!-- footer-tools:start -->\n" + "\n".join(cols) + "\n<!-- footer-tools:end -->"


def related_html(slug, tools, d):
    by = {t["slug"]: t for t in tools}
    cards = []
    for r in RELATED[slug]:
        t = by[r]
        why = f"rel.{slug}.{r}"
        if why not in d:
            sys.exit(f"missing i18n key {why}")
        cards.append(f'''      <a class="rel-card" href="../{r}/" data-tool="{r}">
        <span class="tool-icon" aria-hidden="true">{t["icon"]}</span>
        <div>
          <h3 data-i18n="{t["name"]}">{html.escape(d[t["name"]][0])}</h3>
          <p data-i18n="{t["desc"]}">{html.escape(d[t["desc"]][0])}</p>
          <span class="rel-why" data-i18n="{why}">{html.escape(d[why][0])}</span>
        </div>
      </a>''')
    return ('<!-- related:start -->\n    <section class="related" aria-labelledby="relTitle">\n'
            '      <h2 id="relTitle" data-i18n="rel.title">함께 쓰면 좋은 도구</h2>\n'
            '      <p data-i18n="rel.sub">이 도구를 쓴 사람들이 함께 많이 여는 도구예요</p>\n'
            '      <div class="rel-grid">\n' + "\n".join(cards) + '\n      </div>\n    </section>\n<!-- related:end -->')


def sync_page(path, tools, d):
    s = path.read_text(encoding="utf-8")
    orig = s
    is_tool = path.name == "index.html" and path.parent != ROOT
    slug = path.parent.name if is_tool else None
    pre = "../" if path.parent != ROOT else "./"

    # 1) 푸터: 옛 '도구' 열을 마커로 바꾼 뒤 내용 채우기
    if "<!-- footer-tools:start -->" not in s:
        s, n = re.subn(r'      <div class="footer-col">\n        <h4 data-i18n="footer.col.tools">.*?</div>\n',
                       "<!-- footer-tools:start -->\n<!-- footer-tools:end -->\n", s, count=1, flags=re.S)
        if not n:
            sys.exit(f"{path}: footer tools column not found")
    s = re.sub(r"<!-- footer-tools:start -->.*?<!-- footer-tools:end -->", lambda m: footer_html(tools, d, pre), s, flags=re.S)

    if is_tool and slug in RELATED:
        # 2) 관련 도구
        if "<!-- related:start -->" not in s:
            s, n = re.subn(r"(\n  </div>\n</main>)", "\n<!-- related:start -->\n<!-- related:end -->\\1", s, count=1)
            if not n:
                sys.exit(f"{path}: </main> anchor not found")
        s = re.sub(r"<!-- related:start -->.*?<!-- related:end -->", lambda m: related_html(slug, tools, d), s, flags=re.S)
        # 3) body data-tool
        if 'data-tool="' not in s.split("<body", 1)[1].split(">", 1)[0]:
            s = s.replace("<body ", f'<body data-tool="{slug}" ', 1)

    # 3) hub.js (마지막 스크립트 뒤)
    if "assets/js/hub.js" not in s:
        s = s.replace("</body>", f'<script src="{pre}assets/js/hub.js"></script>\n</body>', 1)

    if s != orig:
        path.write_text(s, encoding="utf-8")
        return True
    return False


def main():
    d = load_dict()
    tools = parse_tools()
    slugs = [t["slug"] for t in tools]
    missing = [s for s in slugs if s not in RELATED]
    if missing:
        sys.exit(f"RELATED에 추천이 없는 도구: {missing}")
    pages = [ROOT / "index.html", ROOT / "about.html", ROOT / "privacy.html"] + [ROOT / s / "index.html" for s in slugs]
    for p in pages:
        changed = sync_page(p, tools, d)
        print(("updated " if changed else "ok      ") + str(p.relative_to(ROOT)))


if __name__ == "__main__":
    main()
