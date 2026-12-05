/* ==========================================================================
   핀볼 추첨 (마블 룰렛) — 2D 물리 엔진 + 실시간 순위 + 구슬 이름 라벨
   의존: i18n.js, common.js (window.PT)
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.pinball.v1';
  var W = 420, H = 640, BR = 8;
  var FINISH = 606;
  var FLOOR = H - 14;
  var START_Y = 42;
  var G = 188;
  var STEP = 1 / 300;
  var MAXV = 720;
  var MAX_BALLS = 12;
  var MAPS = ['classic', 'wheel', 'zigzag'];
  var RACE_CAP = 62;          // 초 — 넘으면 남은 구슬을 순서대로 골인 처리
  var SLOW_FACTOR = 0.45;     // 피니시 직전 슬로우 모션 배율
  var PALETTE = ['#22d3ee', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#60a5fa',
                 '#fb7185', '#c084fc', '#4ade80', '#38bdf8', '#f97316', '#e879f9'];

  var PRESETS = {
    ko: { lunch: '민수, 지은, 도윤, 서연', coffee: '민수, 지은, 도윤', weight: '민수*3, 지은*2, 도윤*1' },
    en: { lunch: 'Alex, Jamie, Robin, Sam', coffee: 'Alex, Jamie, Robin', weight: 'Alex*3, Jamie*2, Robin*1' }
  };

  var state = { text: '', mode: 'first', map: 'classic', speed: 1, seed: 1 };
  var players = [];
  var balls = [];
  var board = { segs: [], pegs: [], bumpers: [], spinners: [] };
  var race = { running: false, done: false, t: 0, finished: 0, winner: null, mode: 'first',
               slow: 1, lead: null, leadFlash: 0 };

  var el = {};
  var dpr = 1;
  var staticCanvas = null;
  var rnd = mulberry32(1);
  var acc = 0, lastTs = 0, domClock = 0, rafId = null;
  var saveTimer = null;
  var simMode = false;

  /* ---------- 난수 ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ---------- 참가자 ---------- */
  function parsePlayers(text) {
    var out = [];
    String(text || '').split(/[\n,]+/).forEach(function (raw) {
      var s = raw.trim();
      if (!s) return;
      var m = s.match(/^(.*?)\s*(?:\*\s*(\d{1,2}))?$/);
      var name = ((m && m[1]) || '').trim();
      if (!name) return;
      var w = parseInt((m && m[2]) || '1', 10);
      if (!isFinite(w) || w < 1) w = 1;
      if (w > 6) w = 6;
      if (out.length >= MAX_BALLS) return;
      out.push({ name: name.slice(0, 18), weight: w });
    });
    return out;
  }

  function buildBalls() {
    balls = [];
    var idx = 0;
    players.forEach(function (p, pi) {
      p.color = PALETTE[pi % PALETTE.length];
      for (var w = 0; w < p.weight; w++) {
        if (idx >= MAX_BALLS) break;
        balls.push({
          id: idx, pi: pi, name: p.name, color: p.color,
          x: 0, y: 0, vx: 0, vy: 0, r: BR,
          done: false, order: 0, finishT: 0, still: 0, trail: [], row: null,
          t: 0, maxY: 0, stallT: 0, rescues: 0, lbl: null
        });
        idx++;
      }
    });
  }

  function placeBalls() {
    var n = balls.length;
    var cols = Math.min(4, n);
    // 시드마다 구슬별 시작 칸을 섞어 특정 순번이 유리해지지 않게 한다
    var order = [];
    for (var k = 0; k < n; k++) order.push(k);
    for (var i2 = n - 1; i2 > 0; i2--) {
      var j = Math.floor(rnd() * (i2 + 1));
      var tmp = order[i2]; order[i2] = order[j]; order[j] = tmp;
    }
    for (var slot = 0; slot < n; slot++) {
      var b = balls[order[slot]];
      var c = slot % cols;
      var r = Math.floor(slot / cols);
      var rowN = Math.min(cols, n - r * cols);
      b.x = W / 2 + (c - (rowN - 1) / 2) * 27 + (rnd() - 0.5) * 6;
      b.y = START_Y + r * 25 + (rnd() - 0.5) * 6;
      b.vx = (rnd() - 0.5) * 30;
      b.vy = 18;
      b.done = false; b.order = 0; b.finishT = 0; b.still = 0;
      b.t = 0; b.maxY = b.y; b.stallT = 0; b.rescues = 0; b.bk = {};
      b.lbl = null;
      b.trail = [{ x: b.x, y: b.y }];
    }
  }

  /* ---------- 보드 부품 ---------- */
  function seg(x1, y1, x2, y2, c, w, rest) {
    return { x1: x1, y1: y1, x2: x2, y2: y2, c: c, w: w || 4, rest: rest === undefined ? 0.5 : rest };
  }
  function peg(x, y, r) { return { x: x, y: y, r: r || 4 }; }
  function bump(x, y, r, kick, c) {
    return { x: x, y: y, r: r || 15, kick: kick === undefined ? 235 : kick, c: c || '#22d3ee', flash: 0 };
  }
  function cross(cx, cy, len, omega, ang, c) {
    return {
      cx: cx, cy: cy, hub: 9, c: c || '#fbbf24', omega: omega, ang: ang || 0, ring: 0,
      arms: [{ off: 0, len: len }, { off: Math.PI / 2, len: len }]
    };
  }
  function windmill(cx, cy, len, omega, ang, c, n) {
    var arms = [];
    var count = n || 3;
    for (var i = 0; i < count; i++) arms.push({ off: Math.PI * 2 * i / count, len: len });
    return {
      cx: cx, cy: cy, hub: 13, c: c || '#f472b6', omega: omega, ang: ang || 0,
      ring: len - 4, arms: arms
    };
  }

  /* 공통 프레임: 좌우 벽, 바닥, 상단 깔때기 */
  function baseBoard() {
    var b = { segs: [], pegs: [], bumpers: [], spinners: [] };
    b.segs.push(seg(16, -34, 16, FLOOR, '#22d3ee', 6, 0.34));
    b.segs.push(seg(404, -34, 404, FLOOR, '#22d3ee', 6, 0.34));
    b.segs.push(seg(16, FLOOR, 404, FLOOR, '#334155', 4, 0.14));
    // 상단 분산용 페그 (깔때기를 없애 모서리 고착을 원천 차단)
    var top = [[86, 62], [130, 40], [170, 62], [250, 62], [290, 40], [334, 62]];
    for (var t = 0; t < top.length; t++) b.pegs.push(peg(top[t][0], top[t][1], 4.4));
    return b;
  }

  /* 마지막 역전 구간: 좌우 선반 + 좁은 깔때기 통로 + 회전 날개 */
  function finishGate(b, yTop, colorA) {
    var cA = colorA || '#38bdf8';
    b.segs.push(seg(16, yTop, 150, yTop + 34, cA, 6, 0.3));
    b.segs.push(seg(404, yTop, 270, yTop + 34, cA, 6, 0.3));
    // 좁은 통로 (32px) — 구슬이 걸릴 수 없는 경사 벽
    b.segs.push(seg(150, yTop + 34, 194, yTop + 104, '#f472b6', 6, 0.3));
    b.segs.push(seg(270, yTop + 34, 226, yTop + 104, '#f472b6', 6, 0.3));
    // 통로 입구를 좁히는 안내 핀 (걸리지 않는 위치)
    b.pegs.push(peg(168, yTop + 18, 4));
    b.pegs.push(peg(252, yTop + 18, 4));
  }

  /* ---------- 맵 1: 클래식 (배플 + 페그 필드) ---------- */
  function classicMap(r) {
    var b = baseBoard();
    b.spinners.push(cross(210, 104, 42, -2.5, r() * Math.PI, '#fbbf24'));

    // 페그 필드 1
    var x;
    for (x = 56; x <= 372; x += 44) b.pegs.push(peg(x, 152, 4));
    for (x = 78; x <= 350; x += 44) { if (Math.abs(x - 210) > 24) b.pegs.push(peg(x, 198, 4)); }
    b.bumpers.push(bump(210, 214, 14, 205, '#f472b6'));

    // 배플 1 (오른쪽 통로)
    b.segs.push(seg(16, 240, 238, 268, '#22d3ee', 6, 0.3));
    b.segs.push(seg(404, 226, 286, 258, '#22d3ee', 6, 0.3));

    // 페그 필드 2
    for (x = 60; x <= 372; x += 46) b.pegs.push(peg(x, 306, 4));
    for (x = 84; x <= 344; x += 46) { if (Math.abs(x - 300) > 62 && Math.abs(x - 262) > 40) b.pegs.push(peg(x, 348, 4)); }
    b.bumpers.push(bump(300, 352, 14, 190, '#22d3ee'));
    // 다단 회전 바람개비 (엔트리와 반대 방향)
    b.spinners.push(windmill(262, 330, 24, 2.3, r() * Math.PI, '#f472b6', 3));

    // 배플 2 (왼쪽 통로)
    b.segs.push(seg(404, 388, 166, 416, '#38bdf8', 6, 0.3));
    b.segs.push(seg(16, 402, 116, 430, '#38bdf8', 6, 0.3));

    // 페그 필드 3
    for (x = 64; x <= 368; x += 46) { if (Math.abs(x - 210) > 40) b.pegs.push(peg(x, 456, 4)); }
    // 마지막 구간 십자 날개 (반대 방향)
    b.spinners.push(cross(210, 458, 20, 2.4, r() * Math.PI, '#38bdf8'));

    finishGate(b, 486, '#38bdf8');

    return b;
  }

  /* ---------- 맵 2: 수레바퀴 (대형 3날 바람개비) ---------- */
  function wheelMap(r) {
    var b = baseBoard();
    var x;
    b.spinners.push(cross(210, 110, 36, 2.7, r() * Math.PI, '#fbbf24'));

    // 상단 직선 낙하 차단용 페그 (바퀴 반경 밖)
    b.pegs.push(peg(150, 202, 4.2), peg(180, 180, 4.2), peg(240, 180, 4.2), peg(270, 202, 4.2));

    // 대형 수레바퀴 + 좌우 역회전 바람개비
    b.spinners.push(windmill(210, 290, 92, 1.25, r() * Math.PI, '#f472b6', 3));
    b.spinners.push(windmill(80, 172, 40, -2.9, r() * Math.PI, '#22d3ee', 3));
    b.spinners.push(windmill(340, 172, 40, 2.9, r() * Math.PI, '#22d3ee', 3));

    // 바퀴 옆 회수 벽
    b.segs.push(seg(16, 256, 84, 356, '#38bdf8', 5, 0.3));
    b.segs.push(seg(404, 256, 336, 356, '#38bdf8', 5, 0.3));

    // 바퀴 아래 페그 필드
    for (x = 120; x <= 300; x += 46) b.pegs.push(peg(x, 378, 4));

    // 바퀴 아래 좁은 배플 (48px 통로)
    b.segs.push(seg(16, 402, 120, 434, '#a78bfa', 6, 0.3));
    b.segs.push(seg(404, 402, 168, 434, '#a78bfa', 6, 0.3));

    // 통로 아래 페그 + 범퍼
    for (x = 76; x <= 344; x += 46) { if (Math.abs(x - 300) > 40 && Math.abs(x - 196) > 34) b.pegs.push(peg(x, 466, 4)); }
    b.bumpers.push(bump(300, 458, 14, 195, '#f472b6'));
    b.bumpers.push(bump(196, 468, 13, 190, '#22d3ee'));

    finishGate(b, 500, '#38bdf8');
    return b;
  }

  /* ---------- 맵 3: 지그재그 (4단 급경사 슬라이드) ---------- */
  function zigzagMap(r) {
    var b = baseBoard();
    var x;
    b.spinners.push(cross(210, 86, 32, 2.4, r() * Math.PI, '#fbbf24'));

    // 4단 지그재그 (좌우 교대)
    b.segs.push(seg(16, 108, 250, 156, '#22d3ee', 6, 0.3));
    b.segs.push(seg(404, 120, 296, 168, '#22d3ee', 6, 0.3));
    b.segs.push(seg(404, 182, 160, 230, '#38bdf8', 6, 0.3));
    b.segs.push(seg(16, 194, 114, 242, '#38bdf8', 6, 0.3));
    b.segs.push(seg(16, 256, 270, 304, '#a78bfa', 6, 0.3));
    b.segs.push(seg(404, 268, 316, 316, '#a78bfa', 6, 0.3));
    b.segs.push(seg(404, 330, 150, 378, '#f472b6', 6, 0.3));
    b.segs.push(seg(16, 342, 104, 390, '#f472b6', 6, 0.3));

    // 슈퍼 범퍼 2개 (구슬당 두 번만 강하게 튕김)
    b.bumpers.push(bump(210, 408, 14, 200, '#f472b6'));
    b.bumpers.push(bump(130, 176, 13, 195, '#22d3ee'));

    // 단 사이 회전 날개 2개 (서로 반대 방향)
    b.spinners.push(cross(210, 181, 22, 2.4, r() * Math.PI, '#fbbf24'));
    b.spinners.push(cross(210, 320, 22, -2.4, r() * Math.PI, '#fbbf24'));

    // 마지막 낙하 구간 페그
    for (x = 64; x <= 368; x += 46) { if (Math.abs(x - 210) > 40) b.pegs.push(peg(x, 446, 4)); }

    finishGate(b, 486, '#38bdf8');
    return b;
  }

  var BUILDERS = { classic: classicMap, wheel: wheelMap, zigzag: zigzagMap };

  function buildBoard() {
    rnd = mulberry32((state.seed >>> 0) || 1);
    board = (BUILDERS[state.map] || classicMap)(rnd);
    board.bumpers.forEach(function (b) { b.flash = 0; });
    if (staticCanvas) prerender();
  }

  /* ---------- 물리 ---------- */
  function hitCircle(b, cx, cy, rad, rest, surfFn) {
    var dx = b.x - cx, dy = b.y - cy;
    var d2 = dx * dx + dy * dy;
    var minD = b.r + rad;
    if (d2 >= minD * minD) return false;
    var d = Math.sqrt(d2);
    var nx, ny;
    if (d < 1e-5) { nx = 0; ny = -1; } else { nx = dx / d; ny = dy / d; }
    b.x = cx + nx * minD;
    b.y = cy + ny * minD;
    var sv = surfFn ? surfFn(b.x, b.y) : null;
    var rvx = b.vx - (sv ? sv.x : 0);
    var rvy = b.vy - (sv ? sv.y : 0);
    var vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      var tx = rvx - vn * nx, ty = rvy - vn * ny;
      var f = vn < -70 ? 0.9 : 1;
      b.vx = tx * f - vn * rest * nx + (sv ? sv.x : 0);
      b.vy = ty * f - vn * rest * ny + (sv ? sv.y : 0);
    }
    return true;
  }

  function hitSegment(b, x1, y1, x2, y2, rad, rest, surfFn) {
    var dx = x2 - x1, dy = y2 - y1;
    var l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? ((b.x - x1) * dx + (b.y - y1) * dy) / l2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var px = x1 + dx * t, py = y1 + dy * t;
    var nx = b.x - px, ny = b.y - py;
    var d2 = nx * nx + ny * ny;
    var minD = b.r + rad;
    if (d2 >= minD * minD) return false;
    var d = Math.sqrt(d2);
    if (d < 1e-5) { nx = 0; ny = -1; } else { nx /= d; ny /= d; }
    b.x = px + nx * minD;
    b.y = py + ny * minD;
    var sv = surfFn ? surfFn(b.x, b.y) : null;
    var rvx = b.vx - (sv ? sv.x : 0);
    var rvy = b.vy - (sv ? sv.y : 0);
    var vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      var tx = rvx - vn * nx, ty = rvy - vn * ny;
      var f = vn < -70 ? 0.9 : 1;
      b.vx = tx * f - vn * rest * nx + (sv ? sv.x : 0);
      b.vy = ty * f - vn * rest * ny + (sv ? sv.y : 0);
    }
    return true;
  }

  function collideSpinner(b, sp) {
    hitCircle(b, sp.cx, sp.cy, sp.hub, 0.4, null);
    var omega = sp.omega;
    var surf = function (px, py) {
      return { x: -omega * (py - sp.cy), y: omega * (px - sp.cx) };
    };
    for (var i = 0; i < sp.arms.length; i++) {
      var a = sp.ang + sp.arms[i].off;
      var len = sp.arms[i].len;
      hitSegment(b, sp.cx, sp.cy, sp.cx + Math.cos(a) * len, sp.cy + Math.sin(a) * len, 5, 0.45, surf);
    }
  }

  function collideBoard(b) {
    var i;
    for (i = 0; i < board.segs.length; i++) {
      var s = board.segs[i];
      hitSegment(b, s.x1, s.y1, s.x2, s.y2, s.w / 2, s.rest, null);
    }
    for (i = 0; i < board.pegs.length; i++) {
      var p = board.pegs[i];
      if (hitCircle(b, p.x, p.y, p.r, 0.34, null)) {
        b.vx += (rnd() - 0.5) * 12;
      }
    }
    for (i = 0; i < board.bumpers.length; i++) {
      var bp = board.bumpers[i];
      if (hitCircle(b, bp.x, bp.y, bp.r, 0.5, null)) {
        // 같은 범퍼는 구슬당 두 번까지만 강하게 튕긴다 (무한 반동·고착 방지)
        var used = (b.bk && b.bk[i]) || 0;
        var spd0 = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (used < 2 && spd0 > 28) {
          if (!b.bk) b.bk = {};
          b.bk[i] = used + 1;
          var dx = b.x - bp.x, dy = b.y - bp.y;
          var d = Math.sqrt(dx * dx + dy * dy) || 1;
          b.vx += (dx / d) * bp.kick + (rnd() - 0.5) * 36;
          b.vy += (dy / d) * bp.kick;
          bp.flash = 1;
        }
      }
    }
    for (i = 0; i < board.spinners.length; i++) collideSpinner(b, board.spinners[i]);
  }

  function substep(h) {
    var i, b;
    for (i = 0; i < board.spinners.length; i++) {
      var sp = board.spinners[i];
      sp.ang += sp.omega * h;
      if (sp.ang > Math.PI * 2) sp.ang -= Math.PI * 2;
      if (sp.ang < -Math.PI * 2) sp.ang += Math.PI * 2;
    }
    for (i = 0; i < board.bumpers.length; i++) {
      var bp = board.bumpers[i];
      if (bp.flash > 0) bp.flash = Math.max(0, bp.flash - h * 2.4);
    }
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (!b.done) b.t += h;
      // 장시간 미완주 구슬은 살짝 더 무겁게 (안전장치)
      var extraG = b.t > 32 ? 620 : (b.t > 22 ? 260 : 0);
      b.vy += (G + extraG) * h;
      b.vx -= b.vx * 0.10 * h;
      b.vy -= b.vy * 0.05 * h;
      var sp2 = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (sp2 > MAXV) { b.vx *= MAXV / sp2; b.vy *= MAXV / sp2; }
      b.x += b.vx * h;
      b.y += b.vy * h;
      collideBoard(b);

      // 천장 (보드 위로 튀어나가지 않게)
      if (b.y < 9) { b.y = 9; if (b.vy < 0) b.vy = -b.vy * 0.3 + 20; }
      if (b.x < 24) { b.x = 24; if (b.vx < 0) b.vx = -b.vx * 0.5; }
      if (b.x > 396) { b.x = 396; if (b.vx > 0) b.vx = -b.vx * 0.5; }

      if (!b.done) {
        // 진행 정체 → 확실히 탈출시키는 넛지
        if (b.y > b.maxY + 1.5) { b.maxY = b.y; b.stallT = 0; }
        else b.stallT += h;
        var spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (spd < 40) b.still += h; else b.still = 0;
        if (b.stallT > 2.0 || b.still > 0.9) {
          escapeNudge(b);
          b.stallT = 0;
          b.still = 0;
          b.rescues++;
        }
        if (b.y >= FINISH) finishBall(b);
      }
    }
  }

  /* 끼인 구슬을 확실히 빼내는 넛지: 가까운 벽면의 내리막 방향으로 던진다 */
  function escapeNudge(b) {
    var best = null, bestD = 1e9;
    for (var i = 0; i < board.segs.length; i++) {
      var s = board.segs[i];
      var dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      var l2 = dx * dx + dy * dy;
      var t = l2 > 0 ? ((b.x - s.x1) * dx + (b.y - s.y1) * dy) / l2 : 0;
      t = clamp(t, 0, 1);
      var px = s.x1 + dx * t, py = s.y1 + dy * t;
      var d = Math.sqrt((b.x - px) * (b.x - px) + (b.y - py) * (b.y - py));
      if (d < bestD) { bestD = d; best = { dx: dx, dy: dy }; }
    }
    if (best && bestD < 40) {
      var len = Math.sqrt(best.dx * best.dx + best.dy * best.dy) || 1;
      var ux = best.dx / len, uy = best.dy / len;
      if (uy < 0) { ux = -ux; uy = -uy; }
      if (Math.abs(uy) < 0.06) { ux = (b.x < W / 2 ? 1 : -1); uy = 0.3; }
      b.vx = ux * 330;
      b.vy = uy * 330 + 80;
    } else {
      var dir = b.x < W / 2 ? 1 : -1;
      b.vx = dir * (200 + rnd() * 120);
      b.vy = 300;
    }
    b.still = 0;
  }

  function advance(dt) {
    acc += dt;
    if (acc > 0.25) acc = 0.25;
    var guard = 0;
    while (acc >= STEP && guard < 400) {
      substep(STEP);
      acc -= STEP;
      guard++;
    }
  }

  /* ---------- 레이스 ---------- */
  function finishBall(b) {
    if (b.done) return;
    b.done = true;
    b.order = ++race.finished;
    b.finishT = race.t;
    if (race.mode === 'first' && !race.winner) {
      race.winner = b;
      if (!simMode) declareWinner(b);
    }
    if (!simMode) {
      addResultChip(b);
      syncRows(true);
    }
    if (race.finished >= balls.length) endRace();
  }

  function declareWinner(b) {
    el.winnerMode.textContent = window.PT.t(race.mode === 'first' ? 'pinball.mode.first' : 'pinball.mode.last');
    el.winnerName.textContent = b.name;
    el.winnerName.style.color = b.color;
    el.winner.hidden = false;
    el.winner.classList.remove('show');
    void el.winner.offsetWidth;
    el.winner.classList.add('show');
    el.flash.classList.remove('on');
    void el.flash.offsetWidth;
    el.flash.classList.add('on');
    el.status.textContent = window.PT.t('pinball.status.winner', { name: b.name });
  }

  function endRace() {
    race.done = true;
    if (race.mode === 'last' && !race.winner) {
      var last = null;
      balls.forEach(function (b) { if (!last || b.order > last.order) last = b; });
      if (last) { race.winner = last; if (!simMode) declareWinner(last); }
    }
    if (simMode) return;
    el.start.disabled = false;
    if (!race.winner) el.status.textContent = window.PT.t('pinball.status.done');
    syncRows(true);
  }

  function addResultChip(b) {
    var li = document.createElement('span');
    li.className = 'pair pb-chip';
    if (race.winner === b) li.classList.add('win');

    var no = document.createElement('span');
    no.className = 'from';
    no.textContent = b.order + '.';
    var dot = document.createElement('span');
    dot.className = 'pb-dot';
    dot.style.background = b.color;
    var nm = document.createElement('span');
    nm.className = 'to';
    nm.textContent = b.name;
    var tm = document.createElement('span');
    tm.className = 'arr';
    tm.textContent = b.finishT.toFixed(1) + 's';

    li.appendChild(no); li.appendChild(dot); li.appendChild(nm); li.appendChild(tm);
    el.result.appendChild(li);
    el.resultNote.hidden = true;
  }

  function rebuildResult() {
    el.result.innerHTML = '';
    if (!balls.length) return;
    var list = balls.filter(function (b) { return b.done; }).sort(function (a, b) { return a.order - b.order; });
    list.forEach(addResultChip);
    el.resultNote.hidden = list.length > 0;
  }

  /* ---------- 순위 ---------- */
  function rankList() {
    return balls.slice().sort(function (a, b) {
      if (a.done && b.done) return a.order - b.order;
      if (a.done) return -1;
      if (b.done) return 1;
      return b.y - a.y;
    });
  }

  function progress01(b) {
    return clamp((b.y - START_Y) / (FINISH - START_Y), 0, 1);
  }
  function progressPct(b) {
    return Math.round(Math.min(0.99, progress01(b)) * 100);
  }

  function buildRows() {
    el.rank.innerHTML = '';
    balls.forEach(function (b) {
      var li = document.createElement('li');
      li.className = 'pb-row';
      var no = document.createElement('span'); no.className = 'pb-no';
      var dot = document.createElement('span'); dot.className = 'pb-dot';
      dot.style.background = b.color;
      var nm = document.createElement('span'); nm.className = 'pb-name';
      nm.textContent = b.name;
      var st = document.createElement('span'); st.className = 'pb-st';
      li.appendChild(no); li.appendChild(dot); li.appendChild(nm); li.appendChild(st);
      b.row = li;
      el.rank.appendChild(li);
    });
    el.count.textContent = balls.length
      ? window.PT.t('pinball.count.balls', { n: balls.length })
      : '';
  }

  function syncRows(force) {
    if (!balls.length) {
      el.rank.innerHTML = '';
      return;
    }
    if (balls.some(function (b) { return !b.row; })) buildRows();
    var list = rankList();
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b.row) continue;
      b.row.style.order = String(i);
      var no = b.row.firstChild;
      if (no.textContent !== String(i + 1)) no.textContent = String(i + 1);
      var st = b.row.lastChild;
      var txt = b.done ? (b.finishT.toFixed(1) + 's') : (progressPct(b) + '%');
      if (st.textContent !== txt) st.textContent = txt;
      b.row.classList.toggle('done', b.done);
      b.row.classList.toggle('win', race.winner === b);
    }
    if (force) el.rank.setAttribute('data-n', String(list.length));
  }

  /* ---------- 그리기 ---------- */
  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.round(((n >> 16) & 255) * k);
    var g = Math.round(((n >> 8) & 255) * k);
    var b = Math.round((n & 255) * k);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function rr(ctx, x, y, w, h, r) {
    var rad = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function prerender() {
    var c = staticCanvas;
    var g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1428');
    bg.addColorStop(0.5, '#0a0f1e');
    bg.addColorStop(1, '#070a14');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    var rg = g.createRadialGradient(W / 2, 50, 8, W / 2, 50, 430);
    rg.addColorStop(0, 'rgba(56,189,248,.20)');
    rg.addColorStop(0.55, 'rgba(124,58,237,.08)');
    rg.addColorStop(1, 'rgba(56,189,248,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(148,163,184,.08)';
    for (var x = 12; x < W; x += 22) {
      for (var y = 12; y < H; y += 22) g.fillRect(x, y, 1.4, 1.4);
    }

    var vg = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);

    // 못(페그)
    for (var i = 0; i < board.pegs.length; i++) {
      var p = board.pegs[i];
      g.save();
      g.shadowColor = 'rgba(125,211,252,.85)';
      g.shadowBlur = 8;
      g.fillStyle = 'rgba(226,232,240,.92)';
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // 벽
    g.save();
    g.lineCap = 'round';
    for (var s = 0; s < board.segs.length; s++) {
      var sg = board.segs[s];
      g.beginPath();
      g.moveTo(sg.x1, sg.y1);
      g.lineTo(sg.x2, sg.y2);
      g.shadowColor = sg.c;
      g.shadowBlur = 14;
      g.strokeStyle = sg.c;
      g.lineWidth = sg.w;
      g.stroke();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,.5)';
      g.lineWidth = Math.max(1, sg.w * 0.28);
      g.stroke();
    }
    g.restore();

    // 바닥 라인
    g.save();
    g.strokeStyle = 'rgba(51,65,85,.9)';
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(16, FLOOR); g.lineTo(404, FLOOR); g.stroke();
    g.restore();
  }

  function drawFinish(ctx, ts) {
    var pulse = 0.55 + Math.sin(ts / 520) * 0.2;
    var grad = ctx.createLinearGradient(16, 0, 404, 0);
    grad.addColorStop(0, 'rgba(244,114,182,0)');
    grad.addColorStop(0.5, 'rgba(244,114,182,' + pulse.toFixed(2) + ')');
    grad.addColorStop(1, 'rgba(244,114,182,0)');
    ctx.save();
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.beginPath(); ctx.moveTo(20, FINISH); ctx.lineTo(400, FINISH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251,113,133,' + (pulse * 0.85).toFixed(2) + ')';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('F I N I S H', 400, FINISH - 6);
    ctx.restore();
  }

  function drawSpinners(ctx) {
    for (var i = 0; i < board.spinners.length; i++) {
      var sp = board.spinners[i];
      if (sp.ring) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244,114,182,.24)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 9]);
        ctx.beginPath(); ctx.arc(sp.cx, sp.cy, sp.ring, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.lineCap = 'round';
      for (var a = 0; a < sp.arms.length; a++) {
        var ang = sp.ang + sp.arms[a].off;
        var ex = sp.cx + Math.cos(ang) * sp.arms[a].len;
        var ey = sp.cy + Math.sin(ang) * sp.arms[a].len;
        ctx.beginPath();
        ctx.moveTo(sp.cx, sp.cy);
        ctx.lineTo(ex, ey);
        ctx.shadowColor = sp.c;
        ctx.shadowBlur = 16;
        ctx.strokeStyle = sp.c;
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(sp.cx, sp.cy, sp.hub, 0, Math.PI * 2);
      ctx.fillStyle = '#0b1020';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBumpers(ctx) {
    for (var i = 0; i < board.bumpers.length; i++) {
      var b = board.bumpers[i];
      var f = b.flash;
      var col = b.c || '#22d3ee';
      ctx.save();
      var g = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, b.r);
      g.addColorStop(0, 'rgba(255,255,255,' + (0.9 + f * 0.1).toFixed(2) + ')');
      g.addColorStop(0.42, 'rgba(255,255,255,' + (0.25 + f * 0.35).toFixed(2) + ')');
      g.addColorStop(0.44, hexA(col, 0.55 + f * 0.35));
      g.addColorStop(1, hexA(col, 0.95));
      ctx.fillStyle = g;
      ctx.shadowColor = col;
      ctx.shadowBlur = 16 + f * 30;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(240,253,255,' + (0.75 + f * 0.25).toFixed(2) + ')';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = hexA('#ffffff', 0.42 + f * 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 3.5, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function hexA(hex, a) {
    if (hex.charAt(0) !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function drawTrails(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (b.trail.length < 2) continue;
      ctx.globalAlpha = b.done ? 0.12 : 0.3;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (var k = 1; k < b.trail.length; k++) ctx.lineTo(b.trail[k].x, b.trail[k].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBalls(ctx) {
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      ctx.save();
      ctx.globalAlpha = b.done ? 0.82 : 1;
      var g = ctx.createRadialGradient(b.x - 2.6, b.y - 3.2, 0.8, b.x, b.y, b.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, b.color);
      g.addColorStop(1, shade(b.color, 0.55));
      ctx.fillStyle = g;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = b.done ? 6 : 14;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      // 겹친 구슬도 구분되도록 테두리
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(4,8,18,.9)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 0.2, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  /* ---------- 이름 라벨 ---------- */
  var LB = {
    font: '700 12px "Pretendard", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif',
    h: 17, rad: 5, gap: 2, minW: 30
  };

  function labelWidth(ctx, b) {
    if (!b.lbw) {
      ctx.font = LB.font;
      b.lbt = b.name.length > 7 ? b.name.slice(0, 7) + '…' : b.name;
      var tw = ctx.measureText(b.lbt).width;
      b.lbw = Math.max(LB.minW, Math.ceil(tw) + 26);
    }
    return b.lbw;
  }

  function overlapBox(a, b) {
    return a.x < b.x + b.w + 1 && a.x + a.w + 1 > b.x &&
           a.y < b.y + b.h + LB.gap && a.y + a.h + LB.gap > b.y;
  }

  function drawLabels(ctx, ts) {
    if (!balls.length) return;
    ctx.save();
    ctx.font = LB.font;
    var items = [];
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      var w = labelWidth(ctx, b);
      var cx = clamp(b.x, w / 2 + 2, W - w / 2 - 2);
      var top = b.y - b.r - 6 - LB.h;
      items.push({ b: b, w: w, cx: cx, top: top, box: null });
    }
    // 위쪽에 있는 구슬 라벨부터 자리를 잡는다
    items.sort(function (a, c) { return (a.b.y - c.b.y) || (a.b.x - c.b.x); });
    var placed = [];
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var box = { x: it.cx - it.w / 2, y: clamp(it.top, 2, H - LB.h - 2), w: it.w, h: LB.h };
      var hit, n = 0;
      while ((hit = findHit(box, placed)) && n++ < 14) {
        box.y = hit.y - LB.h - LB.gap;
        if (box.y < 2) break;
      }
      if (box.y < 2) {
        box.y = clamp(it.b.y + it.b.r + 6, 2, H - LB.h - 2);
        var m = 0;
        while ((hit = findHit(box, placed)) && m++ < 14) {
          box.y = hit.y + hit.h + LB.gap;
          if (box.y > H - LB.h - 2) { box.y = H - LB.h - 2; break; }
        }
      }
      box.y = clamp(box.y, 2, H - LB.h - 2);
      placed.push(box);
      it.box = box;
    }
    for (var j = 0; j < items.length; j++) drawOneLabel(ctx, items[j], ts);
    ctx.restore();
  }

  function findHit(box, list) {
    for (var i = 0; i < list.length; i++) if (overlapBox(box, list[i])) return list[i];
    return null;
  }

  function drawOneLabel(ctx, it, ts) {
    var b = it.b, box = it.box;
    if (!b.lbl) b.lbl = { x: box.x, y: box.y };
    b.lbl.x += (box.x - b.lbl.x) * 0.5;
    b.lbl.y += (box.y - b.lbl.y) * 0.5;
    var x = b.lbl.x, y = b.lbl.y, w = it.w, h = LB.h;
    var isLead = race.lead === b && !b.done;

    ctx.save();
    ctx.globalAlpha = b.done ? 0.5 : 1;

    // 라벨과 구슬을 잇는 실 (많이 밀렸을 때만)
    var gap = (b.y - b.r - 2) - (y + h);
    if (gap > 4 && !b.done) {
      ctx.strokeStyle = hexA(b.color, 0.55);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - b.r - 1);
      ctx.lineTo(clamp(b.x, x + 6, x + w - 6), y + h);
      ctx.stroke();
    }

    // 필 배경
    ctx.shadowColor = 'rgba(0,0,0,.65)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1;
    rr(ctx, x, y, w, h, LB.rad);
    ctx.fillStyle = 'rgba(6,10,22,.82)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 구슬 색 테두리
    ctx.lineWidth = isLead ? 1.9 : 1.2;
    ctx.strokeStyle = hexA(b.color, isLead ? 1 : 0.8);
    if (isLead) {
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 8 + Math.sin(ts / 180) * 3;
    }
    rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, LB.rad);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 점
    ctx.beginPath();
    ctx.arc(x + 8.5, y + h / 2, 3, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.fill();

    // 이름
    ctx.font = LB.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(b.lbt, x + 15, y + h / 2 + 0.5);

    ctx.restore();
  }

  function drawSlowBadge(ctx) {
    if (race.slow > 0.9) return;
    var t = window.PT && window.PT.t ? window.PT.t('pinball.slowmo') : 'SLOW-MO';
    ctx.save();
    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var w = ctx.measureText(t).width + 22;
    var x = W / 2 - w / 2, y = 10;
    rr(ctx, x, y, w, 20, 10);
    ctx.fillStyle = 'rgba(251,191,36,.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.fillText(t, W / 2, y + 10.5);
    ctx.restore();
  }

  function draw(ts) {
    var ctx = el.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(staticCanvas, 0, 0, W, H);
    drawFinish(ctx, ts);
    drawSpinners(ctx);
    drawBumpers(ctx);
    drawTrails(ctx);
    drawBalls(ctx);
    drawLabels(ctx, ts);
    if (race.running || race.done) drawSlowBadge(ctx);
  }

  /* ---------- 루프 ---------- */
  function leaderOf(list) {
    var lead = null;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (b.done) continue;
      if (!lead || b.y > lead.y) lead = b;
    }
    return lead;
  }

  function loop(ts) {
    rafId = requestAnimationFrame(loop);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;

    if (race.running) {
      // 피니시 직전 슬로우 모션
      var target = 1;
      if (!race.done && state.speed === 1) {
        var p1 = 0, p2 = 0;
        for (var q = 0; q < balls.length; q++) {
          var bb = balls[q];
          if (bb.done) continue;
          var p = progress01(bb);
          if (p > p1) { p2 = p1; p1 = p; } else if (p > p2) { p2 = p; }
        }
        var left = balls.length - race.finished;
        if (p1 >= 0.9 && p2 >= 0.45 && left > 1) target = SLOW_FACTOR;
      }
      race.slow += (target - race.slow) * Math.min(1, dt * 7);

      var scaled = dt * state.speed * race.slow;
      race.t += scaled;
      advance(scaled);
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 11) b.trail.shift();
      }
      // 중간 리더 교체 감지
      var lead = leaderOf(balls);
      if (lead && lead !== race.lead) {
        if (race.lead && !race.done) race.leadFlash = 1;
        race.lead = lead;
      }
      if (race.leadFlash > 0) race.leadFlash = Math.max(0, race.leadFlash - dt * 1.6);

      if (race.t > RACE_CAP && !race.done) {
        // 안전장치: 남은 구슬을 진행 순서대로 골인 처리
        var rest = balls.filter(function (x) { return !x.done; }).sort(function (a, b2) { return b2.y - a.y; });
        rest.forEach(function (x) { finishBall(x); });
      }
      domClock += dt;
      if (domClock > 0.12) { domClock = 0; if (!race.done) syncRows(false); }
      if (race.done && allSettled()) race.running = false;
    }
    draw(ts);
  }

  function allSettled() {
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (Math.abs(b.vx) > 4 || Math.abs(b.vy) > 4) return false;
    }
    return true;
  }

  /* ---------- 상태 ---------- */
  function currentPreset() {
    var p = PRESETS[window.PT.getLang()] || PRESETS.ko;
    return p.lunch;
  }

  function normalize(s) {
    if (!s || typeof s !== 'object') return null;
    return {
      text: typeof s.text === 'string' ? s.text.slice(0, 400) : (typeof s.t === 'string' ? s.t.slice(0, 400) : ''),
      mode: (s.mode === 'last' || s.m === 'last') ? 'last' : 'first',
      map: MAPS.indexOf(s.map || s.p) >= 0 ? (s.map || s.p) : 'classic',
      speed: Number(s.speed || s.v) === 2 ? 2 : 1,
      seed: (parseInt(s.seed || s.s, 10) || 1) >>> 0
    };
  }

  function save() {
    window.PT.save(KEY, state);
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
  }

  function setSeg(buttons, attr, value) {
    buttons.forEach(function (btn) {
      var on = btn.getAttribute(attr) === String(value);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncModeHint() {
    var last = state.mode === 'last';
    el.modeHintFirst.hidden = last;
    el.modeHintLast.hidden = !last;
  }

  function updateStatus() {
    if (race.winner) el.status.textContent = window.PT.t('pinball.status.winner', { name: race.winner.name });
    else if (race.done) el.status.textContent = window.PT.t('pinball.status.done');
    else if (race.running) el.status.textContent = window.PT.t('pinball.status.running');
    else el.status.textContent = window.PT.t('pinball.status.ready');
  }

  function resetRaceUi() {
    race.running = false;
    race.done = false;
    race.t = 0;
    race.finished = 0;
    race.winner = null;
    race.mode = state.mode;
    race.slow = 1;
    race.lead = null;
    race.leadFlash = 0;
    acc = 0;
    el.winner.hidden = true;
    el.winner.classList.remove('show');
    el.start.disabled = false;
    el.result.innerHTML = '';
    el.resultNote.hidden = false;
    updateStatus();
  }

  function syncPlayers() {
    players = parsePlayers(state.text);
    buildBalls();
    placeBalls();
    buildRows();
    resetRaceUi();
    saveSoon();
  }

  function startRace() {
    if (balls.length < 2) {
      window.PT.toast(window.PT.t('pinball.err.few'));
      return;
    }
    if (players.reduce(function (a, p) { return a + p.weight; }, 0) > MAX_BALLS) {
      window.PT.toast(window.PT.t('pinball.err.many', { n: MAX_BALLS }));
    }
    buildBoard();
    placeBalls();
    buildRows();
    el.result.innerHTML = '';
    el.resultNote.hidden = false;
    el.winner.hidden = true;
    el.winner.classList.remove('show');
    race.running = true;
    race.done = false;
    race.t = 0;
    race.finished = 0;
    race.winner = null;
    race.mode = state.mode;
    race.slow = 1;
    race.lead = null;
    race.leadFlash = 0;
    acc = 0;
    lastTs = 0;
    el.start.disabled = true;
    updateStatus();
    syncRows(true);
    ensureStageVisible();
  }

  function ensureStageVisible() {
    var stage = document.querySelector('.pb-stage');
    if (!stage) return;
    var r = stage.getBoundingClientRect();
    if (r.top < 70 || r.top > window.innerHeight - 160) {
      var y = r.top + window.scrollY - 72;
      window.scrollTo({ top: y < 0 ? 0 : y, behavior: 'smooth' });
    }
  }

  function shuffle() {
    state.seed = 1 + window.PT.randomInt(2147483646);
    buildBoard();
    save();
    if (balls.length >= 2) startRace();
    else {
      resetRaceUi();
      placeBalls();
      buildRows();
    }
  }

  function share() {
    var url = window.PT.shareUrl({
      d: window.PT.encode({ t: state.text, m: state.mode, p: state.map, v: state.speed, s: state.seed })
    });
    window.PT.copy(url);
    window.PT.toast(window.PT.t('toast.shareCopied'));
  }

  function applyState(s) {
    state = s;
    el.names.value = state.text;
    setSeg(el.modeBtns, 'data-mode', state.mode);
    setSeg(el.mapBtns, 'data-map', state.map);
    setSeg(el.speedBtns, 'data-speed', state.speed);
    syncModeHint();
    buildBoard();
    syncPlayers();
  }

  /* ---------- 초기화 ---------- */
  function initCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.canvas.width = Math.round(W * dpr);
    el.canvas.height = Math.round(H * dpr);
    el.ctx = el.canvas.getContext('2d');
    staticCanvas = document.createElement('canvas');
    staticCanvas.width = Math.round(W * dpr);
    staticCanvas.height = Math.round(H * dpr);
  }

  document.addEventListener('DOMContentLoaded', function () {
    el = {
      names: document.getElementById('pbNames'),
      presets: document.getElementById('pbPresets'),
      resetNames: document.getElementById('pbResetNames'),
      modeBtns: Array.prototype.slice.call(document.querySelectorAll('#pbMode [data-mode]')),
      modeHintFirst: document.getElementById('pbModeHintFirst'),
      modeHintLast: document.getElementById('pbModeHintLast'),
      mapBtns: Array.prototype.slice.call(document.querySelectorAll('#pbMap [data-map]')),
      speedBtns: Array.prototype.slice.call(document.querySelectorAll('#pbSpeed [data-speed]')),
      canvas: document.getElementById('pbCanvas'),
      board: document.getElementById('pbBoard'),
      winner: document.getElementById('pbWinner'),
      winnerMode: document.getElementById('pbWinnerMode'),
      winnerName: document.getElementById('pbWinnerName'),
      flash: document.getElementById('pbFlash'),
      rank: document.getElementById('pbRank'),
      count: document.getElementById('pbBallCount'),
      status: document.getElementById('pbStatus'),
      start: document.getElementById('pbStart'),
      shuffle: document.getElementById('pbShuffle'),
      share: document.getElementById('pbShare'),
      reset: document.getElementById('pbReset'),
      result: document.getElementById('pbResult'),
      resultNote: document.getElementById('pbResultNote')
    };
    el.result.setAttribute('aria-live', 'polite');
    el.status.setAttribute('role', 'status');

    initCanvas();

    var fromUrl = null;
    var q = new URLSearchParams(location.search).get('d');
    if (q) fromUrl = normalize(window.PT.decode(q));
    var initial = fromUrl || normalize(window.PT.load(KEY, null));
    if (!initial) {
      initial = { text: currentPreset(), mode: 'first', map: 'classic', speed: 1, seed: 1 + window.PT.randomInt(999999) };
    }
    applyState(initial);

    el.names.addEventListener('input', function () {
      state.text = el.names.value;
      syncPlayers();
    });

    el.presets.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var set = PRESETS[window.PT.getLang()] || PRESETS.ko;
        var val = set[btn.getAttribute('data-preset')] || set.lunch;
        el.names.value = val;
        state.text = val;
        el.presets.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
        btn.classList.add('active');
        syncPlayers();
      });
    });

    el.resetNames.addEventListener('click', function () {
      el.names.value = '';
      state.text = '';
      el.presets.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      syncPlayers();
      el.names.focus();
    });

    el.modeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.mode = btn.getAttribute('data-mode') === 'last' ? 'last' : 'first';
        race.mode = state.mode;
        setSeg(el.modeBtns, 'data-mode', state.mode);
        syncModeHint();
        saveSoon();
      });
    });

    el.mapBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.getAttribute('data-map');
        if (MAPS.indexOf(m) < 0) return;
        state.map = m;
        setSeg(el.mapBtns, 'data-map', m);
        buildBoard();
        placeBalls();
        buildRows();
        resetRaceUi();
        save();
      });
    });

    el.speedBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.speed = Number(btn.getAttribute('data-speed')) === 2 ? 2 : 1;
        setSeg(el.speedBtns, 'data-speed', state.speed);
        saveSoon();
      });
    });

    el.start.addEventListener('click', startRace);
    el.shuffle.addEventListener('click', shuffle);
    el.share.addEventListener('click', share);
    el.reset.addEventListener('click', function () {
      window.PT.clear(KEY);
      el.presets.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      applyState({ text: currentPreset(), mode: 'first', map: 'classic', speed: 1, seed: 1 + window.PT.randomInt(999999) });
    });

    document.addEventListener('pt:lang', function () {
      syncModeHint();
      updateStatus();
      if (race.winner) {
        el.winnerMode.textContent = window.PT.t(race.mode === 'first' ? 'pinball.mode.first' : 'pinball.mode.last');
      }
      if (balls.length) el.count.textContent = window.PT.t('pinball.count.balls', { n: balls.length });
      rebuildResult();
      syncRows(true);
    });

    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });

  /* ---------- 검증용 훅 ---------- */
  function simulate(opts) {
    opts = opts || {};
    var map = BUILDERS[opts.map] ? opts.map : 'classic';
    var seed = (opts.seed | 0) || 1;
    var n = Math.max(2, Math.min(MAX_BALLS, opts.n || 4));
    var maxT = opts.maxT || 60;
    var oldState = state, oldBoard = board, oldBalls = balls, oldRace = race;
    var oldRnd = rnd, oldAcc = acc;
    simMode = true;
    state = { text: '', mode: 'first', map: map, speed: 1, seed: seed };
    players = [];
    for (var i = 0; i < n; i++) players.push({ name: 'P' + (i + 1), weight: 1 });
    buildBoard();
    buildBalls();
    placeBalls();
    race = { running: true, done: false, t: 0, finished: 0, winner: null, mode: 'first',
             slow: 1, lead: null, leadFlash: 0 };
    var steps = Math.round(maxT / STEP);
    var trace = opts.trace ? [] : null;
    var every = Math.round((opts.traceStep || 0.5) / STEP);
    for (var s = 0; s < steps && !race.done; s++) {
      substep(STEP);
      race.t += STEP;
      if (trace && s % every === 0) {
        trace.push({ t: +race.t.toFixed(2), b: balls.map(function (b) { return [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.rescues]; }) });
      }
    }
    var out = balls.map(function (b) {
      return { name: b.name, done: b.done, t: +b.finishT.toFixed(2), y: Math.round(b.y), rescues: b.rescues };
    });
    var res = { map: map, seed: seed, n: n, t: +race.t.toFixed(2), done: race.done, balls: out };
    if (trace) res.trace = trace;
    simMode = false;
    state = oldState; board = oldBoard; balls = oldBalls; race = oldRace;
    rnd = oldRnd; acc = oldAcc;
    return res;
  }

  window.__PT_PINBALL__ = {
    getState: function () { return state; },
    getBalls: function () {
      return balls.map(function (b) {
        return { id: b.id, name: b.name, x: +b.x.toFixed(1), y: +b.y.toFixed(1), done: b.done, order: b.order, finishT: +b.finishT.toFixed(2) };
      });
    },
    getRace: function () {
      return {
        running: race.running, done: race.done, finished: race.finished, t: +race.t.toFixed(2),
        mode: race.mode, winner: race.winner ? race.winner.name : null, slow: +race.slow.toFixed(2)
      };
    },
    getBoard: function () {
      return { segs: board.segs.length, pegs: board.pegs.length, bumpers: board.bumpers.length, spinners: board.spinners.length };
    },
    dumpBoard: function (name) {
      if (name) { var old = state.map; state.map = name; buildBoard(); var out = JSON.parse(JSON.stringify(board)); state.map = old; buildBoard(); return out; }
      return JSON.parse(JSON.stringify(board));
    },
    labels: function () {
      return balls.map(function (b) { return { name: b.name, text: b.lbt || null, w: b.lbw || 0 }; });
    },
    start: startRace,
    simulate: simulate
  };
})();
