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
    ("about", "about.html", "about"),
    ("privacy", "privacy.html", "privacy"),
]

VIEWPORTS = [("mobile", 390, 844), ("desktop", 1280, 800)]


def run_viewport(pw, vp_name, width, height):
    print(f"\n=== {vp_name} {width}x{height} ===")
    browser = pw.chromium.launch()
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2,
        permissions=["clipboard-read", "clipboard-write"],
        locale="ko-KR",
        timezone_id="Asia/Seoul",
    )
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
    check(f"[{vp_name}] home 6 tool cards", page.locator(".tool-card").count() == 6,
          page.locator(".tool-card").count())
    page.fill("#toolSearch", "타이머")
    page.wait_for_timeout(200)
    visible = page.locator(".tool-card:visible").count()
    check(f"[{vp_name}] home search filter", visible == 1, visible)
    page.fill("#toolSearch", "")
    page.wait_for_timeout(150)
    check(f"[{vp_name}] home search reset", page.locator(".tool-card:visible").count() == 6)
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
    check(f"[{vp_name}] EN hero", "Six free tools" in h1, h1[:80])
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
        leftovers = re.findall(r"\b(?:home|pinball|ladder|random|timer|calc|cc|about|privacy|footer|ad|brand)\.[a-z0-9.]+\b", body)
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
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": width, "height": height},
            device_scale_factor=2,
            permissions=["clipboard-read", "clipboard-write"],
            locale="ko-KR",
            timezone_id="Asia/Seoul",
        )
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
    browser = pw.chromium.launch()
    page = browser.new_page()
    page.goto(BASE + "pinball/", wait_until="networkidle")
    page.wait_for_timeout(400)
    for mp in ("classic", "wheel", "zigzag"):
        r = page.evaluate(
            "m => window.__PT_PINBALL__.simulate({map: m, seed: 7, n: 8, maxT: 80})", mp)
        check(f"sim {mp}: all marbles finish ({r['t']}s)", r["done"] and r["t"] <= 55, r["t"])
        check(f"sim {mp}: 30s+ long course", r["t"] >= 25, r["t"])
    browser.close()


def main():
    global BASE
    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd, BASE = start_server()
    print(f"serving {ROOT} at {BASE}")
    link_check()
    phase = os.environ.get("E2E_PHASE", "all")
    try:
        with sync_playwright() as pw:
            if phase in ("all", "base"):
                for name, w, h in VIEWPORTS:
                    run_viewport(pw, name, w, h)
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
