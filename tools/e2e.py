#!/usr/bin/env python3
"""PickTools 로컬 E2E 검증 (모바일 390x844 / 데스크톱 1280x800).

실행:
    LD_LIBRARY_PATH=/workspace/.chromedeps/root/usr/lib/x86_64-linux-gnu \
      python3 tools/e2e.py
"""
import functools
import http.server
import json
import os
import pathlib
import re
import socketserver
import sys
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
PORT = 8127
BASE = f"http://127.0.0.1:{PORT}/"

results = []

# 로컬 Chromium 경로를 지정하려면 PW_CHROMIUM=/path/to/chromium (없으면 Playwright 기본값)
CHROMIUM = os.environ.get("PW_CHROMIUM") or None


def launch(pw):
    return pw.chromium.launch(executable_path=CHROMIUM) if CHROMIUM else pw.chromium.launch()


def stub_ads(ctx):
    """샌드박스에서 애드센스 스크립트가 차단되면 콘솔 오류가 생기므로, 검증 중에만 빈 스크립트로 대체한다.
    (HTML의 애드센스 태그 자체는 그대로 두고 존재 여부를 별도로 검사한다.)"""
    if os.environ.get("E2E_REAL_ADS"):
        return
    ctx.route("**/pagead2.googlesyndication.com/**",
              lambda route: route.fulfill(status=200, content_type="application/javascript", body=""))


def check(name, cond, detail=""):
    results.append({"name": name, "ok": bool(cond), "detail": str(detail)[:400]})
    print(("  PASS  " if cond else "  FAIL  ") + name + (f"   [{detail}]" if detail and not cond else ""))
    return bool(cond)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def start_server():
    handler = functools.partial(Quiet, directory=str(ROOT))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/"


def link_check():
    """모든 내부 링크가 200인지 확인."""
    seen = set()
    for html in ROOT.rglob("*.html"):
        text = html.read_text(encoding="utf-8")
        for href in re.findall(r'href="([^"]+)"', text):
            if href.startswith(("http", "mailto:", "#", "tel:")):
                continue
            target = (html.parent / href).resolve()
            rel = target.relative_to(ROOT)
            url = BASE + (str(rel).replace("\\", "/"))
            if url.endswith("/."):
                url = url[:-1]
            if url in seen:
                continue
            seen.add(url)
            try:
                with urllib.request.urlopen(url, timeout=5) as r:
                    ok = r.status == 200
                check(f"link 200 {url.replace(BASE, '/')}", ok, url)
            except Exception as exc:  # noqa: BLE001
                check(f"link 200 {url.replace(BASE, '/')}", False, exc)


PAGES = [
    ("home", "", "home"),
    ("pinball", "pinball/", "pinball"),
    ("ladder", "ladder/", "ladder"),
    ("random", "random/", "random"),
    ("timer", "timer/", "timer"),
    ("calc", "calc/", "calc"),
    ("charcount", "charcount/", "cc"),
    ("roulette", "roulette/", "rl"),
    ("team", "team/", "team"),
    ("dday", "dday/", "dd"),
    ("qr", "qr/", "qr"),
    ("percent", "percent/", "pc"),
    ("about", "about.html", "about"),
    ("privacy", "privacy.html", "privacy"),
]

VIEWPORTS = [("mobile", 390, 844), ("desktop", 1280, 800)]


def run_viewport(pw, vp_name, width, height):
    print(f"\n=== {vp_name} {width}x{height} ===")
    browser = launch(pw)
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2,
        permissions=["clipboard-read", "clipboard-write"],
        locale="ko-KR",
        timezone_id="Asia/Seoul",
    )
    stub_ads(ctx)
    page = ctx.new_page()
    console_errors = []
    page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: console_errors.append("pageerror: " + str(e)))

    def errs():
        e = list(console_errors)
        console_errors.clear()
        return e

    def shot(name, selector=None, offset=76):
        if selector:
            page.evaluate(
                "(a) => { const el = document.querySelector(a.s); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - a.o); }",
                {"s": selector, "o": offset},
            )
            page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / name))

    # ---------- 홈 ----------
    page.goto(BASE + "", wait_until="networkidle")
    check(f"[{vp_name}] home title", "픽툴즈" in page.title(), page.title())
    check(f"[{vp_name}] home 11 tool cards", page.locator("#toolGrid .tool-card").count() == 11,
          page.locator("#toolGrid .tool-card").count())
    page.fill("#toolSearch", "타이머")
    page.wait_for_timeout(200)
    visible = page.locator(".tool-card:visible").count()
    check(f"[{vp_name}] home search filter", visible == 1, visible)
    page.fill("#toolSearch", "")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] home search reset", page.locator(".tool-card:visible").count() == 11,
          page.locator(".tool-card:visible").count())
    page.fill("#toolSearch", "핀볼")
    page.wait_for_timeout(200)
    check(f"[{vp_name}] home search finds pinball",
          page.locator(".tool-card:visible").count() == 1 and
          page.locator('.tool-card[data-tool="pinball"]').is_visible())
    page.fill("#toolSearch", "")
    check(f"[{vp_name}] home no overflow",
          page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),
          page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"))
    page.screenshot(path=str(SHOTS / f"home-{vp_name}.png"))
    if vp_name == "mobile":
        page.screenshot(path=str(SHOTS / "home-mobile-full.png"), full_page=True)
    check(f"[{vp_name}] home console", not errs(), "")

    # ---------- 사다리타기 ----------
    page.goto(BASE + "ladder/", wait_until="networkidle")
    check(f"[{vp_name}] ladder title", "사다리" in page.title(), page.title())
    check(f"[{vp_name}] ladder rows=4", page.locator(".editor-row").count() == 4,
          page.locator(".editor-row").count())
    check(f"[{vp_name}] ladder svg lines", page.locator("#ladderSvg .line").count() == 4,
          page.locator("#ladderSvg .line").count())
    page.click("#playAllBtn")
    try:
        page.wait_for_function("document.querySelectorAll('.pair').length === 4", timeout=25000)
        ok = True
    except Exception as exc:  # noqa: BLE001
        ok = False
        check(f"[{vp_name}] ladder play-all timeout", False, exc)
    pairs = page.locator(".pair").all_inner_texts()
    check(f"[{vp_name}] ladder 4 pairs", len(pairs) == 4, pairs)
    ends = [page.locator(".pair .to").nth(i).inner_text() for i in range(page.locator(".pair").count())]
    mapping = page.evaluate("window.__PT_LADDER__.mapping()")
    check(f"[{vp_name}] ladder is a permutation", sorted(mapping) == list(range(len(mapping))), mapping)
    check(f"[{vp_name}] ladder pairs=all players", len(ends) == 4, ends)
    state = page.evaluate("window.__PT_LADDER__.getState()")
    check(f"[{vp_name}] ladder state count", state["count"] == 4, state.get("count"))
    shot(f"ladder-{vp_name}.png", ".ladder-stage", 88)

    # 참가자 추가 + 프리셋
    page.click("#plusBtn")
    check(f"[{vp_name}] ladder plus -> 5 rows", page.locator(".editor-row").count() == 5)
    page.click('[data-preset="team"]')
    check(f"[{vp_name}] ladder team preset 6", page.locator(".editor-row").count() == 6)
    page.fill('.editor-row:nth-child(1) input:nth-of-type(1)', "테스터")
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] ladder localStorage restore",
          page.locator(".editor-row").count() == 6 and
          page.locator(".editor-row").nth(0).locator("input").nth(0).input_value() == "테스터",
          page.locator(".editor-row").nth(0).locator("input").nth(0).input_value())

    # 공유 링크
    page.click("#shareBtn")
    try:
        clip = page.evaluate("navigator.clipboard.readText()")
        check(f"[{vp_name}] ladder share link", "?d=" in clip, clip[:120])
        if "?d=" in clip:
            page.goto(clip, wait_until="networkidle")
            names = page.evaluate("window.__PT_LADDER__.getState().names")
            check(f"[{vp_name}] ladder share restores names", names[0] == "테스터", names)
    except Exception as exc:  # noqa: BLE001
        check(f"[{vp_name}] ladder share link", False, exc)
    check(f"[{vp_name}] ladder console", not errs(), "")


    # ---------- 핀볼 추첨 ----------
    page.goto(BASE + "pinball/", wait_until="networkidle")
    check(f"[{vp_name}] pinball title", "핀볼" in page.title(), page.title())
    check(f"[{vp_name}] pinball 4 rows", page.locator(".pb-row").count() == 4,
          page.locator(".pb-row").count())
    check(f"[{vp_name}] pinball 4 marbles", len(page.evaluate("window.__PT_PINBALL__.getBalls()")) == 4)
    bd = page.evaluate("window.__PT_PINBALL__.getBoard()")
    check(f"[{vp_name}] pinball board built", bd["pegs"] >= 10 and bd["spinners"] >= 1, bd)
    check(f"[{vp_name}] pinball count label", "4" in page.locator("#pbBallCount").inner_text(),
          page.locator("#pbBallCount").inner_text())
    check(f"[{vp_name}] pinball no overflow",
          page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),
          page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"))

    page.click('[data-speed="2"]')
    page.click("#pbStart")
    page.wait_for_timeout(1300)
    moved = page.evaluate("window.__PT_PINBALL__.getBalls().filter(function (b) { return b.y > 130; }).length")
    check(f"[{vp_name}] pinball marbles fall", moved >= 2, moved)
    try:
        page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=60000)
        done = True
    except Exception as exc:  # noqa: BLE001
        done = False
        check(f"[{vp_name}] pinball race timeout", False, exc)
    race = page.evaluate("window.__PT_PINBALL__.getRace()")
    check(f"[{vp_name}] pinball all finished", race["finished"] == 4 and race["done"], race)
    check(f"[{vp_name}] pinball winner known", bool(race["winner"]), race)
    check(f"[{vp_name}] pinball winner banner", page.locator("#pbWinner").is_visible())
    check(f"[{vp_name}] pinball winner name shown",
          race["winner"] and race["winner"] in page.locator("#pbWinner").inner_text(),
          page.locator("#pbWinner").inner_text())
    check(f"[{vp_name}] pinball 4 result chips", page.locator("#pbResult .pb-chip").count() == 4,
          page.locator("#pbResult .pb-chip").count())
    order = page.evaluate(
        "[].slice.call(document.querySelectorAll('.pb-row'))"
        ".sort(function (a, b) { return (+a.style.order) - (+b.style.order); })"
        ".map(function (r) { return r.querySelector('.pb-name').textContent; })")
    check(f"[{vp_name}] pinball rank sorted by finish", order and order[0] == race["winner"], order)
    shot(f"pinball-{vp_name}.png", ".pb-stage", 74)
    page.click('[data-lang-btn="en"]')
    page.wait_for_timeout(250)
    check(f"[{vp_name}] pinball winner stays in status after EN",
          "Winner" in page.locator("#pbStatus").inner_text() and
          race["winner"] in page.locator("#pbStatus").inner_text(),
          page.locator("#pbStatus").inner_text())
    page.click('[data-lang-btn="ko"]')
    page.wait_for_timeout(200)

    # 맵 전환
    page.click('[data-map="wheel"]')
    page.wait_for_timeout(400)
    bd2 = page.evaluate("window.__PT_PINBALL__.getBoard()")
    check(f"[{vp_name}] pinball map switch to wheel",
          page.evaluate("window.__PT_PINBALL__.getState().map") == "wheel" and bd2["spinners"] >= 3, bd2)
    check(f"[{vp_name}] pinball map switch resets",
          page.evaluate("window.__PT_PINBALL__.getBalls().every(function (b) { return !b.done; })"))
    check(f"[{vp_name}] pinball map switch keeps names",
          page.evaluate("window.__PT_PINBALL__.getBalls()[0].name") == "민수")
    check(f"[{vp_name}] pinball map switch clears result",
          page.locator("#pbResult .pb-chip").count() == 0)

    # 꼴등 당첨
    page.click('[data-mode="last"]')
    page.wait_for_timeout(200)
    check(f"[{vp_name}] pinball last mode state",
          page.evaluate("window.__PT_PINBALL__.getState().mode") == "last")
    check(f"[{vp_name}] pinball last mode hint", page.locator("#pbModeHintLast").is_visible())
    page.click("#pbStart")
    page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=60000)
    race2 = page.evaluate("window.__PT_PINBALL__.getRace()")
    balls2 = page.evaluate("window.__PT_PINBALL__.getBalls()")
    last_ball = max(balls2, key=lambda b: b["order"])
    check(f"[{vp_name}] pinball last-place winner", race2["mode"] == "last" and race2["winner"] == last_ball["name"],
          [race2, last_ball["name"]])
    check(f"[{vp_name}] pinball last banner text",
          "꼴등" in page.locator("#pbWinnerMode").inner_text(),
          page.locator("#pbWinnerMode").inner_text())

    # 다시 섞기 = 새 레이스
    page.click("#pbShuffle")
    page.wait_for_timeout(300)
    check(f"[{vp_name}] pinball reshuffle restarts",
          page.evaluate("window.__PT_PINBALL__.getRace().running") and
          page.evaluate("window.__PT_PINBALL__.getRace().finished") < 4)
    page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=60000)
    check(f"[{vp_name}] pinball reshuffle finishes",
          page.evaluate("window.__PT_PINBALL__.getRace().finished") == 4)

    # 공유 링크 + 저장
    page.click("#pbShare")
    try:
        clip = page.evaluate("navigator.clipboard.readText()")
        check(f"[{vp_name}] pinball share link", "?d=" in clip, clip[:120])
        if "?d=" in clip:
            page.goto(clip, wait_until="networkidle")
            st = page.evaluate("window.__PT_PINBALL__.getState()")
            check(f"[{vp_name}] pinball share restores", st["mode"] == "last" and st["map"] == "wheel", st)
            page.goto(BASE + "pinball/", wait_until="networkidle")
            st2 = page.evaluate("window.__PT_PINBALL__.getState()")
            check(f"[{vp_name}] pinball autosave restores", st2["mode"] == "last" and st2["map"] == "wheel", st2)
    except Exception as exc:  # noqa: BLE001
        check(f"[{vp_name}] pinball share link", False, exc)
    check(f"[{vp_name}] pinball console", not errs(), "")

    # ---------- 랜덤 뽑기 ----------
    page.goto(BASE + "random/", wait_until="networkidle")
    check(f"[{vp_name}] random title", "랜덤" in page.title(), page.title())
    page.click("#spinBtn")
    try:
        page.wait_for_selector("#spinResult.win", timeout=12000)
        win = page.locator("#spinResult").inner_text()
        check(f"[{vp_name}] roulette spin winner", len(win) > 3, win)
    except Exception as exc:  # noqa: BLE001
        check(f"[{vp_name}] roulette spin winner", False, exc)
    shot(f"random-{vp_name}.png", ".app-card")

    page.click('[data-tab="draw"]')
    page.click("#drawBtn")
    page.wait_for_timeout(300)
    check(f"[{vp_name}] draw 6 balls", page.locator("#drawHistory .ball").count() == 6,
          page.locator("#drawHistory .ball").count())
    first = page.locator("#drawHistory .ball").all_inner_texts()
    page.click("#drawBtn")
    page.wait_for_timeout(300)
    second = page.locator("#drawHistory .ball").all_inner_texts()[6:]
    check(f"[{vp_name}] draw no duplicates", not (set(first) & set(second)), [first, second])

    page.click('[data-tab="team"]')
    page.fill("#teamNames", "가\n나\n다\n라\n마")
    page.click("#teamSplitBtn")
    check(f"[{vp_name}] team cards", page.locator(".team-card").count() == 2,
          page.locator(".team-card").count())
    check(f"[{vp_name}] team members", page.locator(".team-card li").count() == 5)
    check(f"[{vp_name}] random console", not errs(), "")

    # ---------- 타이머 ----------
    page.goto(BASE + "timer/", wait_until="networkidle")
    check(f"[{vp_name}] timer title", "타이머" in page.title(), page.title())
    page.click('[data-min="1"]')
    page.click("#startBtn")
    page.wait_for_timeout(1700)
    disp = page.locator("#timeDisplay").inner_text()
    check(f"[{vp_name}] timer counts down", disp in ("00:59", "00:58"), disp)
    check(f"[{vp_name}] timer tab title", "·" in page.title() and "00:5" in new_title(page),
          page.title())
    shot(f"timer-{vp_name}.png", ".app-card")
    page.click("#startBtn")  # pause
    page.wait_for_timeout(200)
    check(f"[{vp_name}] timer paused title restored", "타이머" in page.title(), page.title())

    page.click('[data-tab="stopwatch"]')
    page.click("#startBtn")
    page.wait_for_timeout(1000)
    sw = page.locator("#timeDisplay").inner_text()
    check(f"[{vp_name}] stopwatch runs", sw not in ("00:00.00",), sw)
    page.click("#lapBtn")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] stopwatch lap", page.locator("#lapBody tr").count() == 1)
    page.click("#startBtn")

    page.click('[data-tab="pomo"]')
    check(f"[{vp_name}] pomodoro label", "집중" in page.locator("#phaseLabel").inner_text(),
          page.locator("#phaseLabel").inner_text())
    check(f"[{vp_name}] timer console", not errs(), "")

    # ---------- 계산기 ----------
    page.goto(BASE + "calc/", wait_until="networkidle")
    check(f"[{vp_name}] calc title", "계산기" in page.title(), page.title())
    net = page.locator("#salaryNet").inner_text()
    net_val = int(re.sub(r"[^\d]", "", net) or 0)
    check(f"[{vp_name}] salary net computed", 2_700_000 < net_val < 3_100_000, net)
    check(f"[{vp_name}] salary breakdown rows", page.locator("#salaryBreakdown .row").count() >= 8,
          page.locator("#salaryBreakdown .row").count())
    page.fill("#salaryInput", "6000")
    page.wait_for_timeout(200)
    net2 = int(re.sub(r"[^\d]", "", page.locator("#salaryNet").inner_text()) or 0)
    check(f"[{vp_name}] salary updates on input", net2 > net_val, [net_val, net2])
    check(f"[{vp_name}] salary comma format", page.locator("#salaryInput").input_value() == "6,000",
          page.locator("#salaryInput").input_value())
    shot(f"calc-{vp_name}.png", ".app-card")

    page.click('[data-tab="weekly"]')
    page.wait_for_timeout(150)
    weekly = page.locator("#weeklyPay").inner_text()
    check(f"[{vp_name}] weekly allowance computed", "41,280" in weekly, weekly)

    page.click('[data-tab="vat"]')
    page.click('[data-vatmode="total"]')
    page.fill("#vatInput", "1100000")
    page.wait_for_timeout(200)
    check(f"[{vp_name}] vat reverse", "1,000,000" in page.locator("#vatSupply").inner_text(),
          page.locator("#vatSupply").inner_text())

    page.click('[data-tab="pyeong"]')
    page.wait_for_timeout(150)
    check(f"[{vp_name}] pyeong convert", "79.34" in page.locator("#pyM2").inner_text(),
          page.locator("#pyM2").inner_text())
    check(f"[{vp_name}] calc console", not errs(), "")

    # ---------- 글자수 ----------
    page.goto(BASE + "charcount/", wait_until="networkidle")
    sample = "안녕하세요. 픽툴즈 글자수 세기입니다.\n두 번째 줄입니다. Test 123"
    page.fill("#textInput", sample)
    page.wait_for_timeout(250)
    all_cnt = int(re.sub(r"[^\d]", "", page.locator("#cntAll").inner_text()) or 0)
    no_space = int(re.sub(r"[^\d]", "", page.locator("#cntNoSpace").inner_text()) or 0)
    check(f"[{vp_name}] charcount total", all_cnt == len(sample), [all_cnt, len(sample)])
    check(f"[{vp_name}] charcount no-space", no_space == len(re.sub(r"\s", "", sample)),
          [no_space, len(re.sub(r"\s", "", sample))])
    check(f"[{vp_name}] charcount lines=2", page.locator("#cntLines").inner_text().strip() == "2",
          page.locator("#cntLines").inner_text())
    check(f"[{vp_name}] charcount utf8", int(re.sub(r"[^\d]", "", page.locator("#bytesUtf8").inner_text())) > 0)
    check(f"[{vp_name}] charcount goal bar",
          page.evaluate("document.getElementById('progressBar').style.width !== '0%'"))
    shot(f"charcount-{vp_name}.png", ".app-card")
    check(f"[{vp_name}] charcount console", not errs(), "")

    # ---------- 언어 전환 ----------
    page.goto(BASE + "", wait_until="networkidle")
    page.click('[data-lang-btn="en"]')
    page.wait_for_timeout(250)
    h1 = page.locator("h1").inner_text()
    check(f"[{vp_name}] EN hero", "Eleven free tools" in h1, h1[:80])
    check(f"[{vp_name}] EN html lang", page.evaluate("document.documentElement.lang") == "en")
    check(f"[{vp_name}] EN title", "PickTools" in page.title(), page.title())
    check(f"[{vp_name}] EN card label",
          "Ladder game" in page.locator('.tool-card[data-tool="ladder"] h3').inner_text(),
          page.locator('.tool-card[data-tool="ladder"] h3').inner_text())
    page.screenshot(path=str(SHOTS / f"home-{vp_name}-en.png"))

    # EN 상태에서 각 도구 페이지에 남은 키 문자열이 없는지
    for slug, path, _ in PAGES[1:]:
        page.goto(BASE + path, wait_until="networkidle")
        body = page.locator("body").inner_text()
        leftovers = re.findall(r"\b(?:home|pinball|ladder|random|timer|calc|cc|about|privacy|footer|ad|brand|rl|team|dd|qr|pc|hub|rel)\.[a-z0-9.]+\b", body)
        check(f"[{vp_name}] EN no raw keys on {slug}", not leftovers, leftovers[:5])

    page.goto(BASE + "pinball/?lang=en", wait_until="networkidle")
    check(f"[{vp_name}] pinball EN h1", page.locator("h1").inner_text().strip() == "Pinball draw",
          page.locator("h1").inner_text())
    check(f"[{vp_name}] pinball EN rank title",
          "Live ranking" in page.locator("#pbRankTitle").inner_text(),
          page.locator("#pbRankTitle").inner_text())
    check(f"[{vp_name}] pinball EN start button",
          "Start pinball" in page.locator("#pbStart").inner_text(),
          page.locator("#pbStart").inner_text())
    check(f"[{vp_name}] pinball EN mode label",
          "First place" in page.locator('[data-mode="first"]').inner_text(),
          page.locator('[data-mode="first"]').inner_text())
    check(f"[{vp_name}] pinball EN no hangul in status",
          not re.search(r"[가-힣]", page.locator("#pbStatus").inner_text()),
          page.locator("#pbStatus").inner_text())
    check(f"[{vp_name}] pinball EN console", not errs(), "")

    page.click('[data-lang-btn="ko"]') if page.locator('[data-lang-btn="ko"]').count() else None
    page.goto(BASE + "", wait_until="networkidle")

    if vp_name == "mobile":
        # URL 파라미터로 타이머 시간 불러오기 (?m=10)
        page.goto(BASE + "timer/?m=10", wait_until="networkidle")
        page.wait_for_timeout(300)
        check("[mobile] timer ?m=10 loads", page.locator("#timeDisplay").inner_text() == "10:00",
              page.locator("#timeDisplay").inner_text())
        check("[mobile] timer ?m=10 not auto-start",
              page.locator("#startBtn").inner_text().strip() == "시작",
              page.locator("#startBtn").inner_text())

        # 사다리 참가자 경계값 (2~12)
        page.goto(BASE + "ladder/", wait_until="networkidle")
        for _ in range(20):
            if page.locator("#minusBtn").is_disabled():
                break
            page.click("#minusBtn")
        page.wait_for_timeout(150)
        check("[mobile] ladder min 2", page.locator(".editor-row").count() == 2,
              page.locator(".editor-row").count())
        check("[mobile] ladder minus disabled at 2", page.locator("#minusBtn").is_disabled())
        for _ in range(20):
            if page.locator("#plusBtn").is_disabled():
                break
            page.click("#plusBtn")
        page.wait_for_timeout(150)
        check("[mobile] ladder max 12", page.locator(".editor-row").count() == 12,
              page.locator(".editor-row").count())

        # 룰렛 항목이 1개면 안내 후 회전하지 않음
        page.goto(BASE + "random/", wait_until="networkidle")
        page.fill("#wheelItems", "하나")
        page.wait_for_timeout(200)
        page.click("#spinBtn")
        page.wait_for_timeout(300)
        check("[mobile] roulette needs 2 items",
              page.locator(".toast").count() > 0 and "2" in page.locator(".toast").inner_text(),
              page.locator(".toast").inner_text() if page.locator(".toast").count() else "no toast")

    browser.close()


def new_title(page):
    return page.title()


def run_pinball_long(pw):
    """초대형 롱코스 검증: 30초+ 완주·카메라 추적·미니맵·HUD·1등/꼴찌/N등 모드."""
    for vp_name, width, height in (("mobile", 390, 844), ("desktop", 1440, 900)):
        print(f"\n=== pinball long-course {vp_name} {width}x{height} ===")
        browser = launch(pw)
        ctx = browser.new_context(
            viewport={"width": width, "height": height},
            device_scale_factor=2,
            permissions=["clipboard-read", "clipboard-write"],
            locale="ko-KR",
            timezone_id="Asia/Seoul",
        )
        stub_ads(ctx)
        page = ctx.new_page()
        errs = []
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        page.goto(BASE + "pinball/", wait_until="networkidle")
        page.wait_for_timeout(500)
        page.evaluate(
            "() => { const el = document.querySelector('.pb-stage'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70); }"
        )
        page.wait_for_timeout(300)

        world = page.evaluate("window.__PT_PINBALL__.world")
        check(f"[{vp_name}] long world height {world['h']}>=3200", world["h"] >= 3200, world)
        check(f"[{vp_name}] long world width ~900+", world["w"] >= 900, world)
        board = page.evaluate("window.__PT_PINBALL__.getBoard()")
        check(f"[{vp_name}] long stages {board['stages']} in 6..8", 6 <= board["stages"] <= 8, board)
        check(f"[{vp_name}] long obstacle mix",
              board["pegs"] >= 30 and board["spinners"] >= 4 and board["bumpers"] >= 4
              and board["zones"] >= 2, board)

        mini = page.evaluate("window.__PT_PINBALL__.getMini()")
        check(f"[{vp_name}] minimap present", mini and mini["visible"] and mini["w"] >= 40 and mini["h"] >= 200, mini)
        check(f"[{vp_name}] minimap slim (<=64px)", mini["w"] <= 64, mini)
        cam0 = page.evaluate("window.__PT_PINBALL__.getCamera()")
        check(f"[{vp_name}] camera zoomed (visW<world)", cam0["visW"] < world["w"], cam0)

        # ---- 1등 모드: 카메라 추적 + 30초+ 완주 ----
        page.click('[data-speed="2"]')
        page.click("#pbStart")
        page.wait_for_timeout(4000)
        trace_ok = True
        detail = []
        shot_done = False
        for _ in range(40):
            st = page.evaluate(
                "() => { const P = window.__PT_PINBALL__; return {cam: P.getCamera(), balls: P.getBalls(), race: P.getRace()}; }"
            )
            live = [b for b in st["balls"] if not b["done"]]
            if live:
                lead = max(live, key=lambda b: b["y"])
                cam = st["cam"]
                inside = (cam["y"] - 30) <= lead["y"] <= (cam["y"] + cam["visH"] + 30)
                if not inside:
                    trace_ok = False
                    detail.append([lead["y"], cam["y"], cam["visH"]])
            if not shot_done and st["race"]["t"] >= 11:
                page.screenshot(path=str(SHOTS / f"pinball-long-{vp_name}.png"))
                shot_done = True
            if st["race"]["done"]:
                break
            page.wait_for_timeout(700)
        check(f"[{vp_name}] camera follows leading marble", trace_ok, detail[:3])
        check(f"[{vp_name}] mid-race screenshot taken", shot_done)

        page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=90000)
        race = page.evaluate("window.__PT_PINBALL__.getRace()")
        balls = page.evaluate("window.__PT_PINBALL__.getBalls()")
        check(f"[{vp_name}] long race all finished", race["finished"] == len(balls) and race["done"], race)
        check(f"[{vp_name}] long race {race['t']}s in 25..55", 25 <= race["t"] <= 55, race["t"])
        first = min(balls, key=lambda b: b["order"])
        check(f"[{vp_name}] first-place winner is fastest", race["winner"] == first["name"], first)
        hud = page.evaluate("window.__PT_PINBALL__.getHud()")
        check(f"[{vp_name}] HUD counts finished/total",
              hud["count"].replace(" ", "") == f"{len(balls)}/{len(balls)}", hud)
        check(f"[{vp_name}] HUD lists ranks", len(hud["rows"]) >= min(4, len(balls)), hud)
        check(f"[{vp_name}] winner banner", page.locator("#pbWinner").is_visible())
        check(f"[{vp_name}] results chips", page.locator("#pbResult .pb-chip").count() == len(balls),
              page.locator("#pbResult .pb-chip").count())

        # ---- 꼴찌 모드 ----
        page.click('[data-mode="last"]')
        page.wait_for_timeout(200)
        check(f"[{vp_name}] nth input hidden in last mode", not page.locator("#pbNth").is_visible())
        page.click("#pbStart")
        page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=90000)
        race2 = page.evaluate("window.__PT_PINBALL__.getRace()")
        balls2 = page.evaluate("window.__PT_PINBALL__.getBalls()")
        slowest = max(balls2, key=lambda b: b["order"])
        check(f"[{vp_name}] last-place winner is slowest",
              race2["mode"] == "last" and race2["winner"] == slowest["name"], [race2, slowest])
        check(f"[{vp_name}] last-place race {race2['t']}s in 25..55", 25 <= race2["t"] <= 55, race2["t"])

        # ---- N등 모드 ----
        page.click('[data-mode="nth"]')
        page.wait_for_timeout(200)
        check(f"[{vp_name}] nth input shown", page.locator("#pbNth").is_visible())
        page.fill("#pbNthInput", "3")
        page.wait_for_timeout(200)
        check(f"[{vp_name}] nth state = 3", page.evaluate("window.__PT_PINBALL__.getState().nth") == 3)
        page.click("#pbStart")
        page.wait_for_function("window.__PT_PINBALL__.getRace().done", timeout=90000)
        race3 = page.evaluate("window.__PT_PINBALL__.getRace()")
        balls3 = page.evaluate("window.__PT_PINBALL__.getBalls()")
        third = [b for b in balls3 if b["order"] == 3]
        check(f"[{vp_name}] nth winner is 3rd finisher",
              race3["mode"] == "nth" and third and race3["winner"] == third[0]["name"],
              [race3, third])
        check(f"[{vp_name}] nth banner text", "3" in page.locator("#pbWinnerMode").inner_text(),
              page.locator("#pbWinnerMode").inner_text())
        check(f"[{vp_name}] long console clean", not errs, errs[:3])
        browser.close()

    # ---- 맵 3종 시뮬레이션 완주 확인 ----
    browser = launch(pw)
    ctx = browser.new_context()
    stub_ads(ctx)
    page = ctx.new_page()
    page.goto(BASE + "pinball/", wait_until="networkidle")
    page.wait_for_timeout(400)
    for mp in ("classic", "wheel", "zigzag"):
        r = page.evaluate(
            "m => window.__PT_PINBALL__.simulate({map: m, seed: 7, n: 8, maxT: 80})", mp)
        check(f"sim {mp}: all marbles finish ({r['t']}s)", r["done"] and r["t"] <= 55, r["t"])
        check(f"sim {mp}: 30s+ long course", r["t"] >= 25, r["t"])
    browser.close()


# ==========================================================================
#  신규 도구 5종 + 재방문 UX (홈 필터·즐겨찾기·최근·공유 바·관련 도구)
# ==========================================================================
NEW_TOOLS = ["roulette", "team", "dday", "qr", "percent"]
ALL_TOOLS = ["pinball", "ladder", "roulette", "team", "random", "timer", "dday", "calc", "percent", "charcount", "qr"]


def static_checks():
    """HTML·SEO·애드센스 정적 검사 (브라우저 없이)."""
    print("\n=== static checks ===")
    ads = 'src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8776075848913276"'
    for html in sorted(ROOT.glob("*.html")) + sorted(ROOT.glob("*/index.html")):
        rel = str(html.relative_to(ROOT))
        if rel.startswith(("tools/", "screenshots/")):
            continue
        text = html.read_text(encoding="utf-8")
        head = text.split("</head>", 1)[0]
        check(f"static adsense script in <head> {rel}", ads in head)
        check(f"static canonical {rel}", '<link rel="canonical" href="https://onepicktools.com/' in head)
        check(f"static hub.js {rel}", "assets/js/hub.js" in text)
        check(f"static footer has all 11 tools {rel}",
              all(f'{t}/"' in text.split("<footer", 1)[1] for t in ALL_TOOLS))
        for block in re.findall(r'<script type="application/ld\+json">\n(.*?)\n</script>', text, re.S):
            try:
                data = json.loads(block)
                ok = True
            except Exception as exc:  # noqa: BLE001
                data, ok = None, False
                check(f"static JSON-LD parses {rel}", False, exc)
            if ok and data.get("@type") == "FAQPage":
                n = len(data["mainEntity"])
                check(f"static FAQ JSON-LD {rel} has {n} Qs (6~8)", 6 <= n <= 8, n)
                summaries = re.findall(r"<summary[^>]*>([^<]*)</summary>", text)
                if summaries and all(summaries):
                    check(f"static FAQ JSON-LD matches visible FAQ {rel}",
                          [q["name"] for q in data["mainEntity"]] == summaries[:n],
                          [q["name"] for q in data["mainEntity"]][:2])
    for slug in NEW_TOOLS:
        text = (ROOT / slug / "index.html").read_text(encoding="utf-8")
        check(f"static {slug} has guide/tips/FAQ sections",
              text.count("<h3 data-i18n=") >= 4 and text.count("<details>") >= 6 and "how.li4" in text)
        check(f"static {slug} related cards 3", text.count('class="rel-card"') == 3)
    check("static ads.txt intact",
          (ROOT / "ads.txt").read_text().strip().endswith("google.com, pub-8776075848913276, DIRECT, f08c47fec0942fa0"))
    robots = (ROOT / "robots.txt").read_text()
    check("static robots.txt sitemap + allow", "Sitemap: https://onepicktools.com/sitemap.xml" in robots and "Allow: /" in robots)
    sm = (ROOT / "sitemap.xml").read_text()
    for slug in ALL_TOOLS:
        check(f"static sitemap has /{slug}/", f"https://onepicktools.com/{slug}/" in sm)


def run_new_tools(pw, vp_name, width, height):
    print(f"\n=== new tools {vp_name} {width}x{height} ===")
    browser = launch(pw)
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2,
        permissions=["clipboard-read", "clipboard-write"],
        locale="ko-KR",
        timezone_id="Asia/Seoul",
        accept_downloads=True,
    )
    stub_ads(ctx)
    page = ctx.new_page()
    console_errors = []
    page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: console_errors.append("pageerror: " + str(e)))

    def errs():
        e = list(console_errors)
        console_errors.clear()
        return e

    def clip():
        return page.evaluate("navigator.clipboard.readText()")

    def shot(name, selector=None, offset=76):
        if selector:
            page.evaluate(
                "(a) => { const el = document.querySelector(a.s); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - a.o); }",
                {"s": selector, "o": offset})
            page.wait_for_timeout(500)
        page.screenshot(path=str(SHOTS / name))

    def no_overflow(tag):
        check(f"[{vp_name}] {tag} no horizontal overflow",
              page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),
              page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"))

    # ---------- 공통: 모든 도구 페이지에 ⭐·공유 바·관련 도구 ----------
    for slug in ALL_TOOLS:
        page.goto(BASE + slug + "/", wait_until="networkidle")
        check(f"[{vp_name}] {slug} share bar", page.locator("#shareBar #hubCopy").count() == 1
              and page.locator("#shareBar #hubShare").count() == 1)
        check(f"[{vp_name}] {slug} fav toggle", page.locator(".tool-head .fav-toggle").count() == 1)
        check(f"[{vp_name}] {slug} related 3 cards", page.locator(".related .rel-card").count() == 3)
        check(f"[{vp_name}] {slug} related links valid",
              all(h.startswith("../") for h in page.eval_on_selector_all(".rel-card", "els => els.map(e => e.getAttribute('href'))")))
        no_overflow(slug)
        check(f"[{vp_name}] {slug} console clean", not errs(), "")

    # ---------- 홈: 카테고리·검색·즐겨찾기·최근 ----------
    page.goto(BASE, wait_until="networkidle")
    check(f"[{vp_name}] home recent shows visited tools",
          page.locator("#recentWrap").is_visible() and page.locator("#recentGrid .mini-card").count() == 6,
          page.locator("#recentGrid .mini-card").count())
    check(f"[{vp_name}] home recent newest first (qr)",
          page.locator("#recentGrid .mini-card").first.get_attribute("data-tool") == "qr",
          page.locator("#recentGrid .mini-card").first.get_attribute("data-tool"))
    page.click('[data-cat-btn="time"]')
    page.wait_for_timeout(150)
    vis = sorted(page.eval_on_selector_all("#toolGrid .tool-item:not([hidden])", "els => els.map(e => e.dataset.tool)"))
    check(f"[{vp_name}] home category time -> timer, dday", vis == ["dday", "timer"], vis)
    check(f"[{vp_name}] home tool count label", "2" in page.locator("#toolCount").inner_text(), page.locator("#toolCount").inner_text())
    page.click('[data-cat-btn="draw"]')
    page.wait_for_timeout(150)
    check(f"[{vp_name}] home category draw -> 5",
          page.locator("#toolGrid .tool-item:not([hidden])").count() == 5)
    page.fill("#toolSearch", "팀")
    page.wait_for_timeout(150)
    vis = page.eval_on_selector_all("#toolGrid .tool-item:not([hidden])", "els => els.map(e => e.dataset.tool)")
    check(f"[{vp_name}] home search+category combine", "team" in vis and all(v in ("team", "random", "ladder", "pinball", "roulette") for v in vis), vis)
    page.click('[data-cat-btn="all"]')
    page.fill("#toolSearch", "QR")
    page.wait_for_timeout(150)
    vis = page.eval_on_selector_all("#toolGrid .tool-item:not([hidden])", "els => els.map(e => e.dataset.tool)")
    check(f"[{vp_name}] home search QR", vis == ["qr"], vis)
    page.fill("#toolSearch", "디데이")
    page.wait_for_timeout(150)
    vis = page.eval_on_selector_all("#toolGrid .tool-item:not([hidden])", "els => els.map(e => e.dataset.tool)")
    check(f"[{vp_name}] home search 디데이", vis == ["dday"], vis)
    page.fill("#toolSearch", "")
    page.click('.tool-item[data-tool="percent"] .fav-btn')
    page.wait_for_timeout(150)
    check(f"[{vp_name}] home fav shelf after star",
          page.locator("#favWrap").is_visible() and page.locator("#favGrid .mini-card").count() == 1)
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] home fav persists after reload",
          page.locator("#favGrid .mini-card").count() == 1
          and page.locator('.tool-item[data-tool="percent"] .fav-btn').get_attribute("aria-pressed") == "true")
    page.click('[data-lang-btn="en"]')
    page.wait_for_timeout(200)
    check(f"[{vp_name}] home shelves EN", "Favourites" in page.locator("#favWrap h2").inner_text())
    page.click('[data-lang-btn="ko"]')
    page.wait_for_timeout(150)
    shot(f"home-shelves-{vp_name}.png", "#shelves", 70)
    # 도구 페이지의 ⭐ 버튼으로 해제 → 홈에서 사라짐
    page.goto(BASE + "percent/", wait_until="networkidle")
    check(f"[{vp_name}] tool page shows favourited", page.locator(".fav-toggle").get_attribute("aria-pressed") == "true")
    page.click(".fav-toggle")
    page.goto(BASE, wait_until="networkidle")
    check(f"[{vp_name}] fav removed from tool page", page.locator("#favWrap").is_hidden())
    page.click("#recentClear")
    page.wait_for_timeout(100)
    check(f"[{vp_name}] recent clear", page.locator("#shelves").is_hidden())
    check(f"[{vp_name}] home console", not errs(), "")

    # ---------- 원판 룰렛 ----------
    page.goto(BASE + "roulette/", wait_until="networkidle")
    check(f"[{vp_name}] roulette title", "룰렛" in page.title(), page.title())
    check(f"[{vp_name}] roulette default 8 items", page.locator("#rlRows .rl-row").count() == 8)
    page.evaluate("window.__PT_ROULETTE__.setDuration(250)")
    page.click('[data-rpreset="yesno"]')
    check(f"[{vp_name}] roulette preset yes/no", page.locator("#rlRows .rl-row").count() == 2)
    page.fill("#rlRows .rl-row:nth-child(1) .rl-w", "3")
    page.wait_for_timeout(100)
    p0 = page.evaluate("window.__PT_ROULETTE__.slices()[0].p")
    check(f"[{vp_name}] roulette weight 3:1 -> 75%", abs(p0 - 0.75) < 1e-9, p0)
    check(f"[{vp_name}] roulette odds text", "75%" in page.locator("#rlStats").inner_text(), page.locator("#rlStats").inner_text())
    wins = {}
    consistent = True
    for _ in range(12):
        page.click("#rlSpin")
        page.wait_for_function("!window.__PT_ROULETTE__.isSpinning()", timeout=5000)
        w = page.evaluate("window.__PT_ROULETTE__.lastWinner()")
        if page.evaluate("window.__PT_ROULETTE__.pointerItem()") != w:
            consistent = False
        wins[w] = wins.get(w, 0) + 1
    check(f"[{vp_name}] roulette pointer matches winner (12 spins)", consistent, wins)
    check(f"[{vp_name}] roulette result banner", "당첨" in page.locator("#rlResult").inner_text(), page.locator("#rlResult").inner_text())
    check(f"[{vp_name}] roulette history 12", len(page.evaluate("window.__PT_ROULETTE__.getState().history")) == 12)
    check(f"[{vp_name}] roulette history chips", page.locator("#rlHistory .h").count() == 12)
    # 가중치 분포 시뮬레이션: 확률 75% 항목이 2,000회 중 70~80%
    dist = page.evaluate("""() => { const sl = window.__PT_ROULETTE__.slices(); let a = 0;
        for (let i = 0; i < 2000; i++) { const r = window.PT.randomInt(4000) / 1000; if (r < sl[0].w) a++; } return a / 2000; }""")
    check(f"[{vp_name}] roulette weighted sampling ~75%", 0.70 <= dist <= 0.80, dist)
    page.click('[data-rpreset="penalty"]')
    page.check("#rlRemove")
    n0 = page.locator("#rlRows .rl-row").count()
    page.click("#rlSpin")
    page.wait_for_function("!window.__PT_ROULETTE__.isSpinning()", timeout=5000)
    page.wait_for_timeout(100)
    check(f"[{vp_name}] roulette remove-winner shrinks list", page.locator("#rlRows .rl-row").count() == n0 - 1,
          [n0, page.locator("#rlRows .rl-row").count()])
    page.uncheck("#rlSound")
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] roulette autosave (items, sound off, remove on)",
          page.locator("#rlRows .rl-row").count() == n0 - 1 and not page.is_checked("#rlSound") and page.is_checked("#rlRemove"))
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    check(f"[{vp_name}] roulette share link", "roulette/?d=" in link, link[:100])
    items = page.evaluate("window.__PT_ROULETTE__.getState().items.map(i => i.n)")
    page.evaluate("localStorage.removeItem('pt.roulette.v1')")
    page.goto(link, wait_until="networkidle")
    check(f"[{vp_name}] roulette share restores items",
          page.evaluate("window.__PT_ROULETTE__.getState().items.map(i => i.n)") == items)
    page.evaluate("window.__PT_ROULETTE__.setDuration(250)")
    page.click("#rlSpin")
    page.wait_for_function("!window.__PT_ROULETTE__.isSpinning()", timeout=5000)
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] roulette copy result", "당첨" in clip() and "?d=" in clip(), clip()[:120])
    shot(f"roulette-{vp_name}.png", ".app-card")
    check(f"[{vp_name}] roulette console", not errs(), "")

    # ---------- 팀 나누기 ----------
    page.goto(BASE + "team/", wait_until="networkidle")
    check(f"[{vp_name}] team title", "팀 나누기" in page.title(), page.title())
    page.click("#tmSample")
    page.fill("#tmN", "3")
    check(f"[{vp_name}] team count label", "10명 → 3팀" in page.locator("#tmCount").inner_text(), page.locator("#tmCount").inner_text())
    page.click("#tmRun")
    page.wait_for_timeout(150)
    r = page.evaluate("window.__PT_TEAM__.getState().result")
    sizes = [len(t["m"]) for t in r]
    check(f"[{vp_name}] team 3 teams, 10 people", len(r) == 3 and sum(sizes) == 10, sizes)
    check(f"[{vp_name}] team sizes differ <=1", max(sizes) - min(sizes) <= 1, sizes)
    leaders = [sum(p[2] for p in t["m"]) for t in r]
    check(f"[{vp_name}] team captains spread (<=1 per team)", max(leaders) <= 1 and sum(leaders) == 2, leaders)
    worst = 0
    for _ in range(30):
        rr = page.evaluate("window.__PT_TEAM__.run()")
        tot = [sum(p[1] for p in t["m"]) for t in rr]
        worst = max(worst, max(tot) - min(tot))
    check(f"[{vp_name}] team skill balance (max total gap over 30 runs <= 4)", worst <= 4, worst)
    check(f"[{vp_name}] team cards rendered", page.locator("#tmResult .tm-card").count() == 3)
    page.click("#tmCopy")
    page.wait_for_timeout(150)
    c = clip()
    check(f"[{vp_name}] team chat copy format", c.startswith("[팀 나누기 결과]") and "1팀 (" in c and "team/?d=" in c, c[:120])
    page.click('[data-tmode="size"]')
    page.fill("#tmN", "4")
    check(f"[{vp_name}] team size mode label", "10명 → 3팀" in page.locator("#tmCount").inner_text(), page.locator("#tmCount").inner_text())
    page.select_option("#tmNaming", "color")
    check(f"[{vp_name}] team colour names", "레드팀" in page.locator("#tmResult").inner_text())
    before = page.evaluate("window.__PT_TEAM__.getState().result")
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] team autosave restores result + mode",
          page.evaluate("window.__PT_TEAM__.getState().result") == before
          and page.locator('[data-tmode="size"]').get_attribute("aria-pressed") == "true")
    page.evaluate("localStorage.removeItem('pt.team.v1')")
    page.goto(c.strip().split("\n")[-1], wait_until="networkidle")
    check(f"[{vp_name}] team share link restores teams", page.locator("#tmResult .tm-card").count() == 3)
    page.click("#tmRun")
    shot(f"team-{vp_name}.png", "#tmSummary", 260)
    check(f"[{vp_name}] team console", not errs(), "")

    # ---------- D-Day ----------
    page.goto(BASE + "dday/", wait_until="networkidle")
    check(f"[{vp_name}] dday title", "D-Day" in page.title(), page.title())
    page.fill("#ddBase", "2026-12-15")
    page.fill("#ddTarget", "2026-12-25")
    check(f"[{vp_name}] dday D-10", page.locator("#ddBigV").inner_text().strip() == "D-10", page.locator("#ddBigV").inner_text())
    page.fill("#ddTarget", "2026-12-15")
    check(f"[{vp_name}] dday D-Day", page.locator("#ddBigV").inner_text().strip() == "D-Day")
    page.fill("#ddTarget", "2026-12-10")
    check(f"[{vp_name}] dday D+5", page.locator("#ddBigV").inner_text().strip() == "D+5")
    page.fill("#addN", "100")
    check(f"[{vp_name}] dday add 100 days", "2027년 3월 25일" in page.locator("#addOut").inner_text(), page.locator("#addOut").inner_text())
    page.click('[data-tab="anniv"]')
    page.fill("#anStart", "2026-01-01")
    check(f"[{vp_name}] anniv 100th day = 2026-04-10", "2026년 4월 10일" in page.locator("#anTable").inner_text())
    check(f"[{vp_name}] anniv 1st year = 2027-01-01", "2027년 1월 1일" in page.locator("#anTable").inner_text())
    page.click('[data-tab="army"]')
    page.fill("#arStart", "2026-01-05")
    page.select_option("#arBranch", "army")
    check(f"[{vp_name}] army discharge 2027-07-04", "2027년 7월 4일" in page.locator("#arBigV").inner_text(), page.locator("#arBigV").inner_text())
    page.select_option("#arBranch", "air")
    check(f"[{vp_name}] air force discharge 2027-10-04", "2027년 10월 4일" in page.locator("#arBigV").inner_text(), page.locator("#arBigV").inner_text())
    page.click('[data-tab="age"]')
    page.fill("#agBirth", "2000-02-29")
    page.fill("#agBase", "2026-02-28")
    check(f"[{vp_name}] age leapling before Mar 1 = 25", page.locator("#agBigV").inner_text().strip() == "25세", page.locator("#agBigV").inner_text())
    page.fill("#agBase", "2026-03-01")
    check(f"[{vp_name}] age leapling on Mar 1 = 26", page.locator("#agBigV").inner_text().strip() == "26세", page.locator("#agBigV").inner_text())
    page.click('[data-tab="between"]')
    page.fill("#btA", "2026-09-21")
    page.fill("#btB", "2026-10-09")
    if not page.is_checked("#btHol"):
        page.check("#btHol")
    cr = page.evaluate("(() => { const D = window.__PT_DDAY__; return D.countRange(D.parse('2026-09-22'), D.parse('2026-10-09'), true); })()")
    check(f"[{vp_name}] business days Sep22~Oct9 2026 = 10 (Chuseok, sub, Hangul)", cr["work"] == 10 and cr["hol"] == 4, cr)
    cr28 = page.evaluate("(() => { const D = window.__PT_DDAY__; return D.countRange(D.parse('2028-10-02'), D.parse('2028-10-09'), true); })()")
    check(f"[{vp_name}] 2028 Chuseok+Foundation sub: Oct2~9 = 1 business day", cr28["work"] == 1 and cr28["hol"] == 5 and not cr28["partial"], cr28)
    cr29 = page.evaluate("(() => { const D = window.__PT_DDAY__; return [D.countRange(D.parse('2029-05-01'), D.parse('2029-05-25'), true), D.countRange(D.parse('2028-04-10'), D.parse('2028-04-14'), true), D.countRange(D.parse('2029-12-24'), D.parse('2030-01-04'), true)]; })()")
    check(f"[{vp_name}] 2029 May subs (Children's Day, Buddha) excluded", cr29[0]["work"] == 16 and cr29[0]["hol"] == 3, cr29[0])
    check(f"[{vp_name}] 2028-04-12 general election excluded", cr29[1]["work"] == 4 and cr29[1]["hol"] == 1, cr29[1])
    check(f"[{vp_name}] range into 2030 flagged partial", cr29[2]["partial"] is True, cr29[2])
    check(f"[{vp_name}] between total 18 days", page.locator("#btBigV").inner_text().strip() == "18일", page.locator("#btBigV").inner_text())
    check(f"[{vp_name}] between shows holidays", "추석" in page.locator("#btHolList").inner_text() and "한글날" in page.locator("#btHolList").inner_text())
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    check(f"[{vp_name}] dday share link", "dday/?s=" in link and "tab=between" in link, link[:120])
    page.evaluate("localStorage.removeItem('pt.dday.v1')")
    page.goto(link, wait_until="networkidle")
    check(f"[{vp_name}] dday share restores tab + dates",
          page.locator('[data-tab="between"]').get_attribute("aria-selected") == "true"
          and page.input_value("#btA") == "2026-09-21" and page.locator("#btBigV").inner_text().strip() == "18일")
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] dday autosave", page.input_value("#btB") == "2026-10-09")
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] dday copy result", "영업일 10일" in clip(), clip()[:100])
    shot(f"dday-{vp_name}.png", ".app-card")
    check(f"[{vp_name}] dday console", not errs(), "")

    # ---------- QR ----------
    page.goto(BASE + "qr/", wait_until="networkidle")
    check(f"[{vp_name}] qr title", "QR" in page.title(), page.title())
    page.add_script_tag(path=str(ROOT / "tools" / "vendor" / "jsQR.js"))
    decode = """() => { const c = document.getElementById('qrCanvas'); const ctx = c.getContext('2d');
        const d = ctx.getImageData(0, 0, c.width, c.height); const r = jsQR(d.data, c.width, c.height); return r ? r.data : null; }"""
    page.fill("#qrUrl", "onepicktools.com/dday/")
    page.wait_for_timeout(100)
    check(f"[{vp_name}] qr url gets https://", page.evaluate("window.__PT_QR__.payload()") == "https://onepicktools.com/dday/")
    check(f"[{vp_name}] qr url decodes (jsQR)", page.evaluate(decode) == "https://onepicktools.com/dday/", page.evaluate(decode))
    page.click('[data-qmode="text"]')
    page.fill("#qrText", "픽툴즈 QR 테스트 ✅ 123")
    page.wait_for_timeout(100)
    check(f"[{vp_name}] qr korean text decodes", page.evaluate(decode) == "픽툴즈 QR 테스트 ✅ 123", page.evaluate(decode))
    page.click('[data-qmode="wifi"]')
    page.fill("#qrSsid", "Cafe;5G")
    page.fill("#qrPw", "pa:ss\\word")
    page.wait_for_timeout(100)
    expect_wifi = "WIFI:T:WPA;S:Cafe\\;5G;P:pa\\:ss\\\\word;;"
    check(f"[{vp_name}] qr wifi payload escaped", page.evaluate("window.__PT_QR__.payload()") == expect_wifi,
          page.evaluate("window.__PT_QR__.payload()"))
    check(f"[{vp_name}] qr wifi decodes", page.evaluate(decode) == expect_wifi, page.evaluate(decode))
    stored = page.evaluate("localStorage.getItem('pt.qr.v1') || ''")
    check(f"[{vp_name}] qr wifi password NOT stored", "pa:ss" not in stored and "Cafe;5G" in stored)
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    check(f"[{vp_name}] qr share link excludes password", "qr/?d=" in link and "pa:ss" not in (page.evaluate("(u) => { const d = new URL(u).searchParams.get('d'); return window.PT.decode(d) ? JSON.stringify(window.PT.decode(d)) : ''; }", link)))
    page.select_option("#qrEc", "H")
    page.wait_for_timeout(100)
    check(f"[{vp_name}] qr EC H meta", "오류 복원 H" in page.locator("#qrMeta").inner_text(), page.locator("#qrMeta").inner_text())
    page.fill("#qrFg", "#eeeeee")
    page.wait_for_timeout(100)
    check(f"[{vp_name}] qr low-contrast warning", page.locator("#qrContrast").is_visible())
    page.click('[data-qcolor="#1e3a8a,#ffffff"]')
    page.wait_for_timeout(100)
    check(f"[{vp_name}] qr contrast warning clears", page.locator("#qrContrast").is_hidden())
    with page.expect_download() as dl:
        page.click("#qrPng")
    d = dl.value
    check(f"[{vp_name}] qr PNG download", d.suggested_filename.endswith(".png"), d.suggested_filename)
    pth = d.path()
    check(f"[{vp_name}] qr PNG is a PNG", pth and open(pth, "rb").read(8) == b"\x89PNG\r\n\x1a\n")
    with page.expect_download() as dl:
        page.click("#qrSvg")
    d = dl.value
    body = open(d.path(), encoding="utf-8").read()
    check(f"[{vp_name}] qr SVG download", d.suggested_filename.endswith(".svg") and "<svg" in body and 'fill="#1e3a8a"' in body,
          d.suggested_filename)
    page.click('[data-qmode="text"]')
    page.fill("#qrText", "가" * 1200)
    page.wait_for_timeout(150)
    check(f"[{vp_name}] qr too-long message", page.locator("#qrErr").is_visible(), page.locator("#qrErr").inner_text())
    page.click('[data-qmode="url"]')
    shot(f"qr-{vp_name}.png", ".app-card")
    check(f"[{vp_name}] qr console", not errs(), "")

    # ---------- 퍼센트 ----------
    page.goto(BASE + "percent/", wait_until="networkidle")
    check(f"[{vp_name}] percent title", "퍼센트" in page.title(), page.title())
    page.fill("#pcA1", "200")
    page.fill("#pcB1", "15")
    check(f"[{vp_name}] 15% of 200 = 30", page.locator("#pcOut1").inner_text().startswith("= 30"), page.locator("#pcOut1").inner_text())
    page.fill("#pcA2", "30")
    page.fill("#pcB2", "120")
    check(f"[{vp_name}] 30 is 25% of 120", "= 25%" in page.locator("#pcOut2").inner_text(), page.locator("#pcOut2").inner_text())
    page.fill("#pcA3", "150")
    page.fill("#pcB3", "100")
    check(f"[{vp_name}] 150 -> 100 = -33.33%", "-33.33%" in page.locator("#pcOut3").inner_text(), page.locator("#pcOut3").inner_text())
    page.click('[data-tab="discount"]')
    page.fill("#dcPrice", "100000")
    page.fill("#dcRate", "20")
    page.fill("#dcRate2", "10")
    check(f"[{vp_name}] stacked discount 72,000원", page.locator("#dcBigV").inner_text().strip() == "72,000원", page.locator("#dcBigV").inner_text())
    check(f"[{vp_name}] stacked discount 28%", "28%" in page.locator("#dcBigS").inner_text(), page.locator("#dcBigS").inner_text())
    page.fill("#dcOrig", "50000")
    page.fill("#dcSale", "35000")
    check(f"[{vp_name}] reverse discount 30%", "30% 할인" in page.locator("#dcOutRev").inner_text(), page.locator("#dcOutRev").inner_text())
    page.click('[data-tab="unit"]')
    page.fill("#upP1", "9900")
    page.fill("#upQ1", "1.8")
    page.select_option("#upU1", "l")
    page.fill("#upP2", "5200")
    page.fill("#upQ2", "900")
    page.select_option("#upU2", "ml")
    check(f"[{vp_name}] unit price per 100ml (550원)", page.locator("#upR1").inner_text().strip() == "550원", page.locator("#upR1").inner_text())
    check(f"[{vp_name}] unit best highlighted", "best" in (page.get_attribute("#upRow1", "class") or ""))
    page.select_option("#upU2", "g")
    check(f"[{vp_name}] unit mixed units warning", page.locator("#upMixed").is_visible())
    page.select_option("#upU2", "ml")
    page.click('[data-tab="vat"]')
    page.fill("#vtPrice", "33000")
    page.fill("#vtQty", "3")
    page.select_option("#vtMode", "incl")
    check(f"[{vp_name}] vat incl total 99,000원", page.locator("#vtBigV").inner_text().strip() == "99,000원", page.locator("#vtBigV").inner_text())
    check(f"[{vp_name}] vat incl split 90,000 + 9,000", "90,000원" in page.locator("#vtBigS").inner_text() and "9,000원" in page.locator("#vtBigS").inner_text())
    page.select_option("#vtMode", "excl")
    check(f"[{vp_name}] vat excl total 108,900원", page.locator("#vtBigV").inner_text().strip() == "108,900원", page.locator("#vtBigV").inner_text())
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] percent copy result", "108,900원" in clip(), clip()[:100])
    page.click('[data-tab="discount"]')
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    page.evaluate("localStorage.removeItem('pt.percent.v1')")
    page.goto(link, wait_until="networkidle")
    check(f"[{vp_name}] percent share restores discount",
          page.locator('[data-tab="discount"]').get_attribute("aria-selected") == "true"
          and page.locator("#dcBigV").inner_text().strip() == "72,000원", page.locator("#dcBigV").inner_text())
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] percent autosave", page.input_value("#dcRate2") == "10")
    shot(f"percent-{vp_name}.png", ".app-card")
    check(f"[{vp_name}] percent console", not errs(), "")

    # ---------- 기존 도구 + 공유 바 ----------
    page.goto(BASE + "random/", wait_until="networkidle")
    page.fill("#wheelItems", "사과\n바나나\n체리")
    page.wait_for_timeout(150)
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    check(f"[{vp_name}] random hub share ?s=", "random/?s=" in link, link[:100])
    page.evaluate("localStorage.removeItem('pt.random.wheel.v1')")
    page.goto(link, wait_until="networkidle")
    check(f"[{vp_name}] random share restores wheel", page.input_value("#wheelItems") == "사과\n바나나\n체리", page.input_value("#wheelItems"))
    page.goto(BASE + "calc/", wait_until="networkidle")
    page.fill("#salaryInput", "5,500")
    page.wait_for_timeout(150)
    page.click("#hubShare")
    page.wait_for_timeout(150)
    link = clip()
    page.evaluate("localStorage.removeItem('pt.calc.v1')")
    page.goto(link, wait_until="networkidle")
    check(f"[{vp_name}] calc share restores salary", page.input_value("#salaryInput") == "5,500", page.input_value("#salaryInput"))
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] calc hub copy", len(clip()) > 10, clip()[:80])
    page.goto(BASE + "charcount/", wait_until="networkidle")
    page.fill("#textInput", "안녕하세요 픽툴즈")
    page.wait_for_timeout(150)
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] charcount hub copy summary", "글자수 9자" in clip(), clip()[:80])
    page.goto(BASE + "timer/", wait_until="networkidle")
    page.click('[data-min="5"]')
    page.reload(wait_until="networkidle")
    check(f"[{vp_name}] timer remembers last duration", page.locator("#timeDisplay").inner_text() == "05:00",
          page.locator("#timeDisplay").inner_text())
    page.click("#hubCopy")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] timer hub copy", "05:00" in clip(), clip()[:80])
    check(f"[{vp_name}] existing tools console", not errs(), "")

    # ---------- 영어 화면 (저장된 사용자 입력이 섞이지 않도록 저장소를 비우고 확인) ----------
    page.evaluate("localStorage.clear()")
    for slug, h1 in (("roulette", "Spin the wheel"), ("team", "Team generator"), ("dday", "D-Day & date calculator"),
                     ("qr", "QR code generator"), ("percent", "Percentage & discount calculator")):
        page.goto(BASE + slug + "/?lang=en", wait_until="networkidle")
        check(f"[{vp_name}] {slug} EN h1", page.locator("h1").inner_text().strip() == h1, page.locator("h1").inner_text())
        app_txt = page.locator(".app-card").inner_text() + page.locator(".prose").inner_text() + page.locator(".related").inner_text()
        han = re.findall(r"[가-힣]+", app_txt)
        allowed = {"사과", "바나나", "체리"}
        han = [h for h in han if h not in allowed]
        check(f"[{vp_name}] {slug} EN no Korean left", not han, han[:6])
        check(f"[{vp_name}] {slug} EN share bar", page.locator("#hubShare").inner_text().strip() == "Share link")
    shot(f"dday-{vp_name}-en.png", ".app-card")
    check(f"[{vp_name}] EN new tools console", not errs(), "")
    browser.close()


def main():
    global BASE
    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd, BASE = start_server()
    print(f"serving {ROOT} at {BASE}")
    link_check()
    static_checks()
    phase = os.environ.get("E2E_PHASE", "all")
    try:
        with sync_playwright() as pw:
            if phase in ("all", "base"):
                for name, w, h in VIEWPORTS:
                    run_viewport(pw, name, w, h)
            if phase in ("all", "base", "new"):
                for name, w, h in VIEWPORTS:
                    run_new_tools(pw, name, w, h)
            if phase in ("all", "long"):
                run_pinball_long(pw)
    finally:
        httpd.shutdown()

    passed = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    report = {"total": len(results), "passed": passed, "failed": len(failed), "results": results}
    out = ROOT / "tools" / ("e2e-report.json" if phase == "all" else f"e2e-report-{phase}.json")
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n==== [{phase}] {passed}/{len(results)} passed, {len(failed)} failed ====")
    for f in failed:
        print("  FAILED:", f["name"], "|", f["detail"])
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
