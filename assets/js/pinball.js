/* ==========================================================================
   핀볼 추첨 (마블 룰렛) — 초대형 세로 롱코스 · 카메라 추적 · 미니맵
   의존: i18n.js, common.js (window.PT)

   구조
     · 월드  : 가로 960 × 세로 약 3,770px, 7개 스테이지가 세로로 이어지는 롱코스
     · 카메라: 선두(또는 꼴찌·N등 후보) 구슬을 줌인 추적, 결승 직전 슬로우 모션
     · 미니맵: 좌측 슬림 세로 지도 + 카메라 뷰박스 + 전체 구슬 점
     · 물리  : 자체 2D 충돌 엔진(세그먼트·페그·범퍼·회전체·가속 존·가속 패드)
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.pinball.v1';

  /* ---------- 월드 상수 ---------- */
  var WW = 960;                 // 월드 폭
  var WL = 40, WR = 920;        // 좌우 벽
  var BR = 11;                  // 구슬 반지름
  var START_Y = 96;             // 출발 높이
  var STAGE_H = 500;            // 스테이지 높이
  var STAGE_TOP = 150;          // 첫 스테이지 시작
  var N_STAGE = 7;
  var STAGE_BOT = STAGE_TOP + STAGE_H * N_STAGE;   // 3650
  var FINISH_Y = STAGE_BOT + 56;                   // 3706 결승선
  var FLOOR = FINISH_Y + 36;                       // 3742 바닥
  var WORLD_H = FLOOR + 24;                        // 3766

  var G = 400;                  // 중력
  var STEP = 1 / 240;
  var MAXV = 1180;
  var MAX_BALLS = 12;
  var MAPS = ['classic', 'wheel', 'zigzag'];
  var RACE_CAP = 56;            // 초 — 넘으면 남은 구슬을 순서대로 골인 처리(안전장치)
  var SLOW_FACTOR = 0.42;       // 결승 직전 슬로우 모션 배율
  var VIEW_W = 520;             // 카메라가 보여주는 월드 가로 폭(작을수록 줌인)
  var MINI_W = 56;              // 미니맵 폭(CSS px)

  var PALETTE = ['#22d3ee', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#60a5fa',
                 '#fb7185', '#c084fc', '#4ade80', '#38bdf8', '#f97316', '#e879f9'];
  var STAGE_ACCENT = ['#22d3ee', '#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#fb7185'];

  var PRESETS = {
    ko: { lunch: '민수, 지은, 도윤, 서연', coffee: '민수, 지은, 도윤', weight: '민수*3, 지은*2, 도윤*1' },
    en: { lunch: 'Alex, Jamie, Robin, Sam', coffee: 'Alex, Jamie, Robin', weight: 'Alex*3, Jamie*2, Robin*1' }
  };

  /* ---------- 상태 ---------- */
  var state = { text: '', mode: 'first', map: 'classic', speed: 1, seed: 1, nth: 2 };
  var players = [];
  var balls = [];
  var board = emptyBoard();
  var race = { running: false, done: false, t: 0, finished: 0, winner: null, mode: 'first',
               nth: 2, slow: 1, lead: null, leadFlash: 0 };
  var cam = { x: 0, y: 0, scale: 0.6, vw: 0, vh: 0, ready: false };
  var el = {};
  var dpr = 1;
  var staticCanvas = null;
  var rnd = mulberry32(1);
  var acc = 0, lastTs = 0, domClock = 0, rafId = null, miniClock = 0;
  var saveTimer = null;
  var simMode = false;
  var simStalls = null;
  var miniOn = true;

  function emptyBoard() {
    return { segs: [], pegs: [], bumpers: [], spinners: [], zones: [], stages: [] };
  }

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
          done: false, order: 0, finishT: 0, trail: [], row: null,
          t: 0, bestY: 0, stallT: 0, rescues: 0, lbl: null, bk: {}
        });
        idx++;
      }
    });
  }

  function placeBalls() {
    var n = balls.length;
    var cols = Math.min(4, Math.max(2, n));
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
      b.x = WW / 2 + (c - (rowN - 1) / 2) * 30 + (rnd() - 0.5) * 6;
      b.y = START_Y + r * 26 + (rnd() - 0.5) * 6;
      b.vx = (rnd() - 0.5) * 40;
      b.vy = 24;
      b.done = false; b.order = 0; b.finishT = 0;
      b.t = 0; b.bestY = b.y; b.stallT = 0; b.rescues = 0; b.bk = {}; b.lbl = null;
      b.trail = [{ x: b.x, y: b.y }];
    }
  }

  /* ---------- 보드 부품 ---------- */
  function S(b, x1, y1, x2, y2, c, w, rest) {
    b.segs.push({ x1: x1, y1: y1, x2: x2, y2: y2, c: c, w: w || 6,
                  rest: rest === undefined ? 0.28 : rest });
  }
  function PEG(b, x, y, r) { b.pegs.push({ x: x, y: y, r: r || 5 }); }
  function BUMP(b, x, y, r, kick, c) {
    b.bumpers.push({ x: x, y: y, r: r || 16, kick: kick === undefined ? 210 : kick,
                     c: c || '#22d3ee', flash: 0 });
  }
  function SPIN(b, cx, cy, len, arms, omega, c, ang, ring) {
    var list = [];
    for (var i = 0; i < arms; i++) list.push({ off: Math.PI * 2 * i / arms, len: len });
    b.spinners.push({ cx: cx, cy: cy, hub: Math.max(8, Math.min(14, len * 0.15)), c: c || '#fbbf24',
                      omega: omega, ang: ang || 0, ring: ring ? len - 4 : 0, arms: list });
  }
  function ZONE(b, x, y, w, h, ay, c) {
    b.zones.push({ x: x, y: y, w: w, h: h, ay: ay || 1400, c: c || '#34d399', flash: 0 });
  }

  /* ---------- 코스 구성 도우미 ---------- */
  function floorV(b, y1, exitX, half, c, rise) {
    rise = rise || 96;
    S(b, WL, y1 - rise, exitX - half, y1, c, 6, 0.2);
    S(b, WR, y1 - rise, exitX + half, y1, c, 6, 0.2);
    S(b, exitX - half, y1, exitX - half, y1 + 34, c, 5, 0.3);
    S(b, exitX + half, y1, exitX + half, y1 + 34, c, 5, 0.3);
  }
  function stagePush(b, y0, exitX) {
    b.stages.push({ y0: y0, y1: y0 + STAGE_H, exitX: exitX });
  }

  /* ---------- 스테이지 1: 파친코 핀 ---------- */
  function stPins(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7], exitX = 480;
    var cols = 8, rows = 5, x0 = WL + 74, x1 = WR - 74;
    for (var r = 0; r < rows; r++) {
      for (var k = 0; k < cols; k++) {
        var sh = (r % 2) ? 0.5 : 0;
        var x = x0 + (x1 - x0) * (k + sh) / (cols - 1 + 0.5);
        PEG(b, clamp(x, WL + 52, WR - 52), y0 + 42 + r * 44 + (rnd() - 0.5) * 6, 5);
      }
    }
    BUMP(b, 246, y0 + 132, 17, 210, '#f472b6');
    BUMP(b, 714, y0 + 240, 17, 210, '#22d3ee');
    SPIN(b, 480, y0 + 306, 40, 3, 2.3, '#fbbf24', rnd() * 6.28, true);
    floorV(b, y1, exitX, 58, c);
    stagePush(b, y0, exitX);
  }

  /* ---------- 스테이지 2: 수레바퀴·프로펠러 ---------- */
  function stWheels(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7], exitX = 480;
    SPIN(b, 292, y0 + 168, 84, 3, 1.55, '#f472b6', rnd() * 6.28, true);
    SPIN(b, 700, y0 + 138, 58, 2, -2.6, '#22d3ee', rnd() * 6.28, false);
    SPIN(b, 648, y0 + 312, 40, 3, 2.8, '#fbbf24', rnd() * 6.28, true);
    PEG(b, 112, y0 + 214, 5); PEG(b, 172, y0 + 268, 5);
    PEG(b, 470, y0 + 246, 5); PEG(b, 862, y0 + 250, 5);
    BUMP(b, 470, y0 + 334, 15, 205, '#a78bfa');
    floorV(b, y1, exitX, 56, c);
    stagePush(b, y0, exitX);
  }

  /* ---------- 스테이지 3: 회전 차단기 + 가속 패드 ---------- */
  function stRotor(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7], exitX = 480;
    SPIN(b, 480, y0 + 168, 258, 2, 0.9, '#38bdf8', rnd() * 6.28, false);
    SPIN(b, 480, y0 + 322, 196, 2, -1.15, '#a78bfa', rnd() * 6.28, false);
    BUMP(b, 480, y0 + 246, 15, 220, '#f472b6');
    ZONE(b, 56, y0 + 318, 156, 62, 1500, '#34d399');
    ZONE(b, 748, y0 + 318, 156, 62, 1500, '#34d399');
    PEG(b, 120, y0 + 96, 5); PEG(b, 840, y0 + 96, 5);
    floorV(b, y1, exitX, 60, c);
    stagePush(b, y0, exitX);
  }

  /* ---------- 스테이지 4: 갈림길 + 재합류 ---------- */
  function stSplit(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7];
    // 중앙 분기 쐐기
    S(b, 480, y0 + 8, 480, y0 + 118, '#f472b6', 6, 0.45);
    S(b, 480, y0 + 118, 372, y0 + 214, '#f472b6', 6, 0.4);
    S(b, 480, y0 + 118, 588, y0 + 214, '#f472b6', 6, 0.4);

    // 왼쪽: 빠르지만 위험한 슈퍼 범퍼 레인
    S(b, WL, y0 + 246, 428, y0 + 418, '#f472b6', 6, 0.2);
    BUMP(b, 166, y0 + 206, 15, 330, '#f472b6');
    BUMP(b, 300, y0 + 302, 15, 330, '#fb7185');

    // 오른쪽: 안전하지만 느린 핀밭 레인 (바닥과 40px 이상 띄운다)
    S(b, WR, y0 + 300, 532, y0 + 430, '#34d399', 6, 0.2);
    for (var r = 0; r < 3; r++) {
      for (var k = 0; k < 4; k++) {
        PEG(b, 610 + k * 82 + (r % 2 ? 22 : 0), y0 + 250 + r * 34, 4.6);
      }
    }

    // 재합류 초크
    S(b, 428, y0 + 418, 428, y1, '#22d3ee', 6, 0.25);
    S(b, 532, y0 + 430, 532, y1, '#22d3ee', 6, 0.25);
    S(b, 428, y1, 428, y1 + 34, c, 5, 0.3);
    S(b, 532, y1, 532, y1 + 34, c, 5, 0.3);
    stagePush(b, y0, 480);
  }

  /* ---------- 스테이지 5: 지그재그 슬라이드 ---------- */
  function stRamp(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7];
    S(b, WL + 12, y0 + 34, 600, y0 + 176, '#22d3ee', 7, 0.24);
    S(b, 700, y0 + 228, WL + 48, y0 + 372, '#38bdf8', 7, 0.24);
    BUMP(b, 470, y0 + 292, 14, 250, '#f472b6');
    SPIN(b, 306, y0 + 300, 26, 2, -2.2, '#fbbf24', rnd() * 6.28, false);
    // 병목 깔때기
    S(b, WL, y0 + 396, 430, y1, '#a78bfa', 6, 0.2);
    S(b, WR, y0 + 396, 530, y1, '#a78bfa', 6, 0.2);
    S(b, 430, y1, 430, y1 + 34, c, 5, 0.3);
    S(b, 530, y1, 530, y1 + 34, c, 5, 0.3);
    stagePush(b, y0, 480);
  }

  /* ---------- 스테이지 6: 물결 바운서 ---------- */
  function stWave(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7], exitX = 480;
    for (var k = 0; k < 3; k++) {
      var yy = y0 + 70 + k * 88;
      // 크레스트(V 꼭대기)와 골(바닥)에 34px 낙하 구멍을 두어 구슬이 갇히지 않게 한다
      var pts = [[WL, yy], [300, yy + 46], [540, yy], [800, yy + 46], [WR, yy + 14]];
      for (var j = 0; j < pts.length - 1; j++) {
        var a = pts[j], d = pts[j + 1];
        var dx = d[0] - a[0], dy = d[1] - a[1];
        var L = Math.sqrt(dx * dx + dy * dy) || 1;
        var g = 17 / L;
        S(b, a[0] + dx * g, a[1] + dy * g, d[0] - dx * g, d[1] - dy * g, '#22d3ee', 6, 0.35);
      }
    }
    BUMP(b, 480, y0 + 330, 15, 215, '#f472b6');
    floorV(b, y1, exitX, 58, c);
    stagePush(b, y0, exitX);
  }

  /* ---------- 스테이지 7: 역전 게이트 ---------- */
  function stGate(b, y0, i) {
    var y1 = y0 + STAGE_H, c = STAGE_ACCENT[i % 7];
    S(b, WL, y0 + 56, 374, y0 + 116, '#f472b6', 6, 0.25);
    S(b, WR, y0 + 56, 586, y0 + 116, '#f472b6', 6, 0.25);
    SPIN(b, 480, y0 + 118, 88, 3, 2.4, '#fbbf24', rnd() * 6.28, true);
    S(b, 374, y0 + 116, 442, y0 + 236, '#f472b6', 6, 0.25);
    S(b, 586, y0 + 116, 518, y0 + 236, '#f472b6', 6, 0.25);
    BUMP(b, 190, y0 + 214, 16, 335, '#a78bfa');
    BUMP(b, 770, y0 + 214, 16, 335, '#a78bfa');
    ZONE(b, 56, y0 + 306, 158, 72, 1550, '#34d399');
    ZONE(b, 746, y0 + 306, 158, 72, 1550, '#34d399');
    S(b, WL, y0 + 388, 430, y1, '#38bdf8', 6, 0.2);
    S(b, WR, y0 + 388, 530, y1, '#38bdf8', 6, 0.2);
    S(b, 430, y1, 430, y1 + 34, c, 5, 0.3);
    S(b, 530, y1, 530, y1 + 34, c, 5, 0.3);
    stagePush(b, y0, 480);
  }

  /* ---------- 스테이지 8: 피니시(슬로우 모션) ---------- */
  function stFinal(b, y0, i) {
    var y1 = y0 + STAGE_H;
    S(b, WL, y0 + 36, 386, y0 + 148, '#22d3ee', 7, 0.25);
    S(b, WR, y0 + 148, 570, y0 + 258, '#38bdf8', 7, 0.25);
    BUMP(b, 470, y0 + 292, 16, 300, '#f472b6');
    ZONE(b, 56, y0 + 296, 190, 64, 1500, '#34d399');
    ZONE(b, 714, y0 + 296, 190, 64, 1500, '#34d399');
    // 마지막 좁은 게이트
    S(b, WL, y0 + 400, 440, y1, '#a78bfa', 7, 0.2);
    S(b, WR, y0 + 400, 520, y1, '#a78bfa', 7, 0.2);
    SPIN(b, 480, y1 - 30, 34, 1, 2.9, '#fbbf24', rnd() * 6.28, false);
    S(b, 440, y1, 440, FINISH_Y, '#a78bfa', 5, 0.3);
    S(b, 520, y1, 520, FINISH_Y, '#a78bfa', 5, 0.3);
    stagePush(b, y0, 480);
  }

  var BUILDERS = {
    pins: stPins, wheels: stWheels, rotor: stRotor, split: stSplit,
    ramp: stRamp, wave: stWave, gate: stGate, final: stFinal
  };

  var STAGE_PLAN = {
    classic: ['pins', 'split', 'wheels', 'ramp', 'gate', 'wave', 'final'],
    wheel: ['wheels', 'rotor', 'split', 'pins', 'ramp', 'gate', 'final'],
    zigzag: ['ramp', 'pins', 'ramp', 'split', 'wave', 'gate', 'final']
  };

  function buildBoard() {
    rnd = mulberry32((state.seed >>> 0) || 1);
    var b = emptyBoard();
    var plan = STAGE_PLAN[state.map] || STAGE_PLAN.classic;

    // 좌우 벽 + 바닥
    S(b, WL, -60, WL, FLOOR, '#a8ecff', 12, 0.34);
    S(b, WR, -60, WR, FLOOR, '#a8ecff', 12, 0.34);
    S(b, WL, FLOOR, WR, FLOOR, '#334155', 7, 0.12);

    // 상단 분산 페그
    PEG(b, 300, 64, 5); PEG(b, 400, 46, 5); PEG(b, 560, 46, 5); PEG(b, 660, 64, 5);

    for (var i = 0; i < plan.length; i++) {
      var fn = BUILDERS[plan[i]] || stPins;
      fn(b, STAGE_TOP + i * STAGE_H, i);
    }
    // 마지막 게이트 → 결승선 → 바닥
    S(b, 440, STAGE_BOT, 440, FINISH_Y, '#a78bfa', 5, 0.3);
    S(b, 520, STAGE_BOT, 520, FINISH_Y, '#a78bfa', 5, 0.3);

    board = b;
    sanitize();
    if (staticCanvas) prerender();
  }

  /* 바닥·벽과 20px 이하 간격을 만드는 페그·범퍼는 구슬이 끼는 원인이므로 제거한다 */
  function segDist(px, py, s) {
    var dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    var l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? ((px - s.x1) * dx + (py - s.y1) * dy) / l2 : 0;
    t = clamp(t, 0, 1);
    var qx = s.x1 + dx * t, qy = s.y1 + dy * t;
    return Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy)) - s.w / 2;
  }

  function sanitize() {
    function tooClose(x, y, r) {
      for (var i = 0; i < board.segs.length; i++) {
        if (segDist(x, y, board.segs[i]) < r + BR * 2 + 10) return true;
      }
      return false;
    }
    board.pegs = board.pegs.filter(function (p) { return !tooClose(p.x, p.y, p.r); });
    board.bumpers = board.bumpers.filter(function (p) { return !tooClose(p.x, p.y, p.r); });
  }

  /* ---------- 물리 ---------- */
  function hitCircle(b, cx, cy, rad, rest) {
    var dx = b.x - cx, dy = b.y - cy;
    var d2 = dx * dx + dy * dy;
    var minD = b.r + rad;
    if (d2 >= minD * minD) return false;
    var d = Math.sqrt(d2);
    var nx, ny;
    if (d < 1e-5) { nx = 0; ny = -1; } else { nx = dx / d; ny = dy / d; }
    b.x = cx + nx * minD;
    b.y = cy + ny * minD;
    var vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      var tx = b.vx - vn * nx, ty = b.vy - vn * ny;
      var f = vn < -90 ? 0.9 : 1;
      b.vx = tx * f - vn * rest * nx;
      b.vy = ty * f - vn * rest * ny;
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
      var f = vn < -90 ? 0.9 : 1;
      b.vx = tx * f - vn * rest * nx + (sv ? sv.x : 0);
      b.vy = ty * f - vn * rest * ny + (sv ? sv.y : 0);
    }
    return true;
  }

  function collideSpinner(b, sp) {
    hitCircle(b, sp.cx, sp.cy, sp.hub, 0.4);
    var omega = sp.omega;
    var surf = function (px, py) {
      return { x: -omega * (py - sp.cy), y: omega * (px - sp.cx) };
    };
    for (var i = 0; i < sp.arms.length; i++) {
      var a = sp.ang + sp.arms[i].off;
      var len = sp.arms[i].len;
      hitSegment(b, sp.cx, sp.cy, sp.cx + Math.cos(a) * len, sp.cy + Math.sin(a) * len,
                 5, 0.45, surf);
    }
  }

  function collideBoard(b) {
    var i, s;
    for (i = 0; i < board.segs.length; i++) {
      s = board.segs[i];
      if (b.y < Math.min(s.y1, s.y2) - 24 || b.y > Math.max(s.y1, s.y2) + 24) continue;
      hitSegment(b, s.x1, s.y1, s.x2, s.y2, s.w / 2, s.rest, null);
    }
    for (i = 0; i < board.pegs.length; i++) {
      var p = board.pegs[i];
      if (Math.abs(p.y - b.y) > 24) continue;
      if (hitCircle(b, p.x, p.y, p.r, 0.34)) b.vx += (rnd() - 0.5) * 14;
    }
    for (i = 0; i < board.bumpers.length; i++) {
      var bp = board.bumpers[i];
      if (Math.abs(bp.y - b.y) > 42) continue;
      if (hitCircle(b, bp.x, bp.y, bp.r, 0.5)) {
        var used = b.bk[i] || 0;
        var spd0 = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (used < 3 && spd0 > 24) {
          b.bk[i] = used + 1;
          var dx = b.x - bp.x, dy = b.y - bp.y;
          var d = Math.sqrt(dx * dx + dy * dy) || 1;
          b.vx += (dx / d) * bp.kick + (rnd() - 0.5) * 40;
          b.vy += (dy / d) * bp.kick;
          bp.flash = 1;
        }
      }
    }
    for (i = 0; i < board.spinners.length; i++) {
      var sp = board.spinners[i];
      if (Math.abs(sp.cy - b.y) > 120) continue;
      collideSpinner(b, sp);
    }
    for (i = 0; i < board.zones.length; i++) {
      var z = board.zones[i];
      if (b.x > z.x && b.x < z.x + z.w && b.y > z.y && b.y < z.y + z.h) {
        b.vy += z.ay * STEP;
        z.flash = 1;
      }
    }
  }

  /* 구슬끼리 부드럽게 밀어내기 (끼임 방지용: 위치 분리 위주, 반발은 약하게) */
  function collideBalls() {
    for (var i = 0; i < balls.length; i++) {
      var a = balls[i];
      for (var j = i + 1; j < balls.length; j++) {
        var c = balls[j];
        var dx = c.x - a.x, dy = c.y - a.y;
        var d2 = dx * dx + dy * dy;
        var md = a.r + c.r;
        if (d2 >= md * md || d2 < 1e-6) continue;
        var d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ov = (md - d) * 0.5;
        a.x -= nx * ov; a.y -= ny * ov;
        c.x += nx * ov; c.y += ny * ov;
        var rvx = c.vx - a.vx, rvy = c.vy - a.vy, vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          // 반발은 거의 없게(0.05) — 구슬끼리 튕겨 위로 튀어오르는 것을 막는다
          var imp = Math.min(170, -vn * 0.525);
          a.vx -= imp * nx; a.vy -= imp * ny;
          c.vx += imp * nx; c.vy += imp * ny;
        }
      }
    }
  }

  function stageAt(y) {
    var lo = 0, hi = board.stages.length - 1;
    if (hi < 0) return null;
    if (y < board.stages[0].y0) return board.stages[0];
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (board.stages[mid].y0 <= y) lo = mid; else hi = mid - 1;
    }
    return board.stages[lo];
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
    for (i = 0; i < board.zones.length; i++) {
      var z = board.zones[i];
      if (z.flash > 0) z.flash = Math.max(0, z.flash - h * 3);
    }

    // 시간이 길어지면 중력을 살짝 더해 30~45초대로 수렴시킨다
    var extraG = race.t > 24 ? Math.min(360, (race.t - 24) * 26) : 0;

    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (!b.done) b.t += h;
      b.vy += (G + extraG) * h;
      b.vx -= b.vx * 0.10 * h;
      b.vy -= b.vy * 0.045 * h;
      var sp2 = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (sp2 > MAXV) { b.vx *= MAXV / sp2; b.vy *= MAXV / sp2; }
      b.x += b.vx * h;
      b.y += b.vy * h;
      collideBoard(b);

      // 천장·측면 안전
      if (b.y < 8) { b.y = 8; if (b.vy < 0) b.vy = -b.vy * 0.3 + 20; }
      if (b.x < WL + b.r) { b.x = WL + b.r; if (b.vx < 0) b.vx = -b.vx * 0.5; }
      if (b.x > WR - b.r) { b.x = WR - b.r; if (b.vx > 0) b.vx = -b.vx * 0.5; }

      if (!b.done) {
        if (b.y > b.bestY + 4) { b.bestY = b.y; b.stallT = 0; }
        else b.stallT += h;
        var spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (spd < 46) b.still = (b.still || 0) + h; else b.still = 0;
        if (b.stallT > 1.7 || b.still > 1.2) {
          escapeNudge(b);
        }
        if (b.y >= FINISH_Y) finishBall(b);
      } else {
        // 골인 후 바닥에서 감쇠
        if (b.y > FLOOR - b.r - 1) { b.vx *= 0.94; b.vy *= 0.94; }
      }
    }
    if (balls.length > 1) collideBalls();
  }

  /* 끼인 구슬 탈출: ① 아래·출구 방향 펄스 → ② 그래도 안 되면 스테이지 출구 구멍 위에 재투입.
     어느 경우에도 모든 구슬이 결승선까지 가도록 보장한다. */
  function escapeNudge(b) {
    var st = stageAt(b.y);
    var exitX = st ? st.exitX : WW / 2;
    b.rescues++;
    if (b.rescues % 2 === 0) {
      // 출구 구멍 바로 위에 내려놓아 확실히 다음 스테이지로 넘긴다
      b.x = clamp(exitX + (rnd() - 0.5) * 36, WL + 30, WR - 30);
      b.y = st ? st.y1 - 42 : b.y + 10;
      b.vx = 0;
      b.vy = 180;
    } else {
      var dir = exitX >= b.x ? 1 : -1;
      b.vx = dir * (200 + rnd() * 90);
      b.vy = 300 + rnd() * 120;
    }
    b.still = 0;
    b.stallT = 0;
    b.bestY = b.y;
    if (simStalls) {
      var s2 = stageAt(b.y);
      simStalls.push([Math.round(b.y), board.stages.indexOf(s2)]);
    }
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
    if (race.mode === 'nth' && race.finished === race.nth && !race.winner) {
      race.winner = b;
      if (!simMode) declareWinner(b);
    }
    if (!simMode) {
      addResultChip(b);
      syncRows(true);
    }
    if (race.finished >= balls.length) endRace();
  }

  function winnerKicker() {
    if (race.mode === 'last') return window.PT.t('pinball.mode.last');
    if (race.mode === 'nth') return window.PT.t('pinball.mode.nth.kicker', { n: race.nth });
    return window.PT.t('pinball.mode.first');
  }

  function declareWinner(b) {
    el.winnerMode.textContent = winnerKicker();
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
    var list = balls.filter(function (b) { return b.done; })
      .sort(function (a, b) { return a.order - b.order; });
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
    return clamp((b.y - START_Y) / (FINISH_Y - START_Y), 0, 1);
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
    buildHud();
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
    syncHud();
  }

  /* ---------- 게임 화면 위 HUD 순위표 ---------- */
  var hud = { rows: [], stamp: '' };

  function buildHud() {
    if (!el.hudList) return;
    el.hudList.innerHTML = '';
    hud.rows = [];
    balls.forEach(function (b) {
      var li = document.createElement('li');
      var no = document.createElement('span'); no.className = 'n';
      var nm = document.createElement('span'); nm.className = 'm';
      nm.textContent = b.name;
      li.appendChild(no); li.appendChild(nm);
      el.hudList.appendChild(li);
      hud.rows.push({ li: li, no: no, nm: nm, ball: b });
    });
    hud.stamp = '';
  }

  function syncHud() {
    if (!el.hudList || !hud.rows.length) return;
    var list = rankList();
    var max = list.length > 6 ? 5 : 6;
    el.hudCount.textContent = race.finished + ' / ' + balls.length;
    for (var i = 0; i < hud.rows.length; i++) {
      var h = hud.rows[i];
      var idx = list.indexOf(h.ball);
      var show = idx >= 0 && idx < max;
      h.li.hidden = !show;
      if (!show) continue;
      h.li.style.order = String(idx);
      h.no.textContent = '#' + (idx + 1);
      h.li.style.color = h.ball.color;
      h.li.classList.toggle('done', h.ball.done);
    }
    if (list.length > max) {
      var rest = list.length - max;
      if (el.hudMore) el.hudMore.textContent = '+' + rest;
    } else if (el.hudMore) {
      el.hudMore.textContent = '';
    }
  }

  /* ---------- 카메라 ---------- */
  function liveList() {
    return rankList().filter(function (b) { return !b.done; });
  }

  function cameraFocus(ts) {
    if ((race.running || race.done) && balls.length) {
      var list = liveList();
      var target = null;
      if (list.length) {
        if (race.mode === 'last') {
          target = list[list.length - 1];
        } else if (race.mode === 'nth') {
          var k = race.nth - race.finished - 1;
          target = list[clamp(k, 0, list.length - 1)];
        } else {
          target = list[0];
        }
      }
      if (!target) target = race.winner || balls[0];
      return target;
    }
    return null;
  }
  function updateCamera(dt) {
    var vw = cam.vw, vh = cam.vh;
    if (!vw || !vh) { cam.ready = false; return; }
    var slowBoost = 1 + (1 - race.slow) * 0.34;       // 슬로우 모션 때 줌인
    var doneZoom = race.done ? 1.16 : 1;             // 결승 후에는 조금 멀리서
    var targetScale = (vw / VIEW_W) * slowBoost / doneZoom;
    if (!cam.ready) { cam.scale = targetScale; cam.ready = true; }
    else cam.scale += (targetScale - cam.scale) * Math.min(1, dt * 5);

    var visW = vw / cam.scale, visH = vh / cam.scale;
    var focus = cameraFocus();
    var tx, ty;
    if (race.done) {
      // 결승 후에는 결승선이 화면 아래쪽에 오도록 고정 프레이밍
      tx = WW / 2;
      ty = FINISH_Y - visH * 0.62;
    } else if (focus) {
      tx = focus.x;
      ty = focus.y - visH * 0.30;   // 구슬을 화면 위쪽 1/3에 두고 앞쪽(아래)을 넓게 본다
    } else {
      tx = WW / 2;
      ty = START_Y + visH * 0.12;
    }
    var cx = (visW >= WW) ? (WW - visW) / 2 : clamp(tx - visW / 2, 0, WW - visW);
    var cy = clamp(ty, 0, Math.max(0, WORLD_H - visH));

    if (!cam.ready) { cam.x = cx; cam.y = cy; }
    var ky = 1 - Math.exp(-dt * 9);
    var kx = 1 - Math.exp(-dt * 5);
    cam.y += (cy - cam.y) * ky;
    cam.x += (cx - cam.x) * kx;
    cam.y = clamp(cam.y, 0, Math.max(0, WORLD_H - visH));
    cam.x = clamp(cam.x, Math.min(0, WW - visW), Math.max(0, WW - visW));
  }

  function snapCamera() {
    cam.ready = false;
    updateCamera(0.016);
  }

  /* ---------- 그리기 ---------- */
  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.round(((n >> 16) & 255) * k);
    var g = Math.round(((n >> 8) & 255) * k);
    var b = Math.round((n & 255) * k);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function hexA(hex, a) {
    if (hex.charAt(0) !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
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
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);

    // 배경
    var bg = g.createLinearGradient(0, 0, 0, WORLD_H);
    bg.addColorStop(0, '#0a1122');
    bg.addColorStop(0.45, '#070c18');
    bg.addColorStop(1, '#04070e');
    g.fillStyle = bg;
    g.fillRect(0, 0, WW, WORLD_H);

    // 스테이지별 색 띠 + 구분선
    for (var i = 0; i < board.stages.length; i++) {
      var st = board.stages[i];
      var acc = STAGE_ACCENT[i % 7];
      var band = g.createLinearGradient(0, st.y0, 0, st.y1);
      band.addColorStop(0, hexA(acc, 0.10));
      band.addColorStop(0.5, hexA(acc, 0.03));
      band.addColorStop(1, hexA(acc, 0.08));
      g.fillStyle = band;
      g.fillRect(0, st.y0, WW, st.y1 - st.y0);

      g.strokeStyle = hexA(acc, 0.28);
      g.lineWidth = 2;
      g.setLineDash([10, 12]);
      g.beginPath(); g.moveTo(WL + 14, st.y0); g.lineTo(WR - 14, st.y0); g.stroke();
      g.setLineDash([]);

      g.save();
      g.fillStyle = hexA(acc, 0.085);
      g.font = '900 132px ui-monospace, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('0' + (i + 1), WW / 2, (st.y0 + st.y1) / 2 + 30);
      g.restore();
    }

    // 도트 그리드
    g.fillStyle = 'rgba(148,163,184,.07)';
    for (var x = 10; x < WW; x += 26) {
      for (var y = 10; y < WORLD_H; y += 26) g.fillRect(x, y, 1.4, 1.4);
    }

    // 스테이지별 잔별(장식)
    for (var d = 0; d < board.stages.length; d++) {
      var sd = board.stages[d];
      var dr = mulberry32(d * 977 + 31);
      g.fillStyle = hexA(STAGE_ACCENT[d % 7], 0.24);
      for (var n2 = 0; n2 < 26; n2++) {
        var dx2 = WL + 20 + dr() * (WR - WL - 40);
        var dy2 = sd.y0 + 20 + dr() * (STAGE_H - 40);
        var rr2 = 0.9 + dr() * 1.6;
        g.beginPath(); g.arc(dx2, dy2, rr2, 0, Math.PI * 2); g.fill();
      }
    }

    // 페그
    for (var p = 0; p < board.pegs.length; p++) {
      var pg = board.pegs[p];
      g.save();
      g.shadowColor = 'rgba(125,211,252,.85)';
      g.shadowBlur = 10;
      var rgr = g.createRadialGradient(pg.x - 1, pg.y - 1, 0.5, pg.x, pg.y, pg.r);
      rgr.addColorStop(0, '#ffffff');
      rgr.addColorStop(1, 'rgba(191,219,254,.85)');
      g.fillStyle = rgr;
      g.beginPath(); g.arc(pg.x, pg.y, pg.r, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // 가속 존
    for (var z = 0; z < board.zones.length; z++) {
      var zn = board.zones[z];
      g.save();
      g.fillStyle = hexA(zn.c, 0.12);
      rr(g, zn.x, zn.y, zn.w, zn.h, 10);
      g.fill();
      g.strokeStyle = hexA(zn.c, 0.55);
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = hexA(zn.c, 0.8);
      for (var a = 0; a < 3; a++) {
        var ay = zn.y + 14 + a * 18;
        g.beginPath();
        g.moveTo(zn.x + 16, ay);
        g.lineTo(zn.x + 26, ay + 8);
        g.lineTo(zn.x + 36, ay);
        g.closePath();
        g.fill();
        g.beginPath();
        g.moveTo(zn.x + zn.w - 36, ay);
        g.lineTo(zn.x + zn.w - 26, ay + 8);
        g.lineTo(zn.x + zn.w - 16, ay);
        g.closePath();
        g.fill();
      }
      g.restore();
    }

    // 벽·슬로프
    g.save();
    g.lineCap = 'round';
    for (var s = 0; s < board.segs.length; s++) {
      var sg = board.segs[s];
      g.beginPath();
      g.moveTo(sg.x1, sg.y1);
      g.lineTo(sg.x2, sg.y2);
      g.shadowColor = sg.c;
      g.shadowBlur = 16;
      g.strokeStyle = sg.c;
      g.lineWidth = sg.w;
      g.stroke();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,.62)';
      g.lineWidth = Math.max(1.2, sg.w * 0.30);
      g.stroke();
    }
    g.restore();

    // 결승선 체커
    g.save();
    var cy0 = FINISH_Y;
    for (var k = 0; k < 32; k++) {
      for (var row2 = 0; row2 < 2; row2++) {
        g.fillStyle = ((k + row2) % 2) ? 'rgba(248,250,252,.92)' : 'rgba(15,23,42,.9)';
        g.fillRect(WL + k * 27.5, cy0 + row2 * 9, 27.5, 9);
      }
    }
    g.restore();
    g.save();
    g.fillStyle = 'rgba(148,163,184,.12)';
    g.fillRect(WL, FLOOR - 4, WR - WL, 10);
    g.restore();
  }

  function drawZones(ctx, ts) {
    for (var i = 0; i < board.zones.length; i++) {
      var z = board.zones[i];
      if (z.flash <= 0) continue;
      ctx.save();
      ctx.globalAlpha = z.flash * 0.5;
      ctx.fillStyle = z.c;
      rr(ctx, z.x, z.y, z.w, z.h, 10);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFinish(ctx, ts) {
    var pulse = 0.5 + Math.sin(ts / 460) * 0.22;
    ctx.save();
    var grad = ctx.createLinearGradient(WL, 0, WR, 0);
    grad.addColorStop(0, 'rgba(244,114,182,0)');
    grad.addColorStop(0.5, 'rgba(244,114,182,' + pulse.toFixed(2) + ')');
    grad.addColorStop(1, 'rgba(244,114,182,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 10]);
    ctx.beginPath(); ctx.moveTo(WL, FINISH_Y - 26); ctx.lineTo(WR, FINISH_Y - 26); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251,113,133,' + (pulse * 0.9).toFixed(2) + ')';
    ctx.font = '800 20px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('F I N I S H', 200, FINISH_Y - 30);
    ctx.fillText('F I N I S H', WW - 200, FINISH_Y - 30);
    ctx.restore();
  }

  function drawSpinners(ctx) {
    for (var i = 0; i < board.spinners.length; i++) {
      var sp = board.spinners[i];
      if (sp.ring) {
        ctx.save();
        ctx.strokeStyle = hexA(sp.c, 0.22);
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 10]);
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
        ctx.shadowBlur = 18;
        ctx.strokeStyle = sp.c;
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,.6)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(sp.cx, sp.cy, sp.hub, 0, Math.PI * 2);
      ctx.fillStyle = '#070c18';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 2.4;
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
      g.addColorStop(0.42, 'rgba(255,255,255,' + (0.24 + f * 0.35).toFixed(2) + ')');
      g.addColorStop(0.44, hexA(col, 0.55 + f * 0.35));
      g.addColorStop(1, hexA(col, 0.95));
      ctx.fillStyle = g;
      ctx.shadowColor = col;
      ctx.shadowBlur = 18 + f * 34;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(240,253,255,' + (0.7 + f * 0.3).toFixed(2) + ')';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawTrails(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (b.trail.length < 2) continue;
      ctx.globalAlpha = b.done ? 0.10 : 0.32;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (var k = 1; k < b.trail.length; k++) ctx.lineTo(b.trail[k].x, b.trail[k].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBalls(ctx, ts) {
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      ctx.save();
      ctx.globalAlpha = b.done ? 0.55 : 1;
      var g = ctx.createRadialGradient(b.x - 3, b.y - 4, 0.8, b.x, b.y, b.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.34, b.color);
      g.addColorStop(1, shade(b.color, 0.55));
      ctx.fillStyle = g;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = b.done ? 8 : 18;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(4,8,18,.9)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 0.2, 0, Math.PI * 2); ctx.stroke();
      // 추적 대상 표시 링
      if (!b.done && race.lead === b && race.running) {
        ctx.strokeStyle = hexA(b.color, 0.55 + Math.sin(ts / 220) * 0.25);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* ---------- 이름 라벨(화면 좌표) ---------- */
  var LB = {
    font: '700 12.5px "Pretendard", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif',
    h: 18, rad: 6, gap: 3, minW: 34
  };

  function labelText(b) {
    if (!b.lbt) b.lbt = b.name.length > 8 ? b.name.slice(0, 8) + '…' : b.name;
    return b.lbt;
  }

  function drawLabels(ctx, ts) {
    if (!balls.length) return;
    var s = cam.scale;
    ctx.save();
    ctx.font = LB.font;
    var items = [];
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (race.done && race.winner && b !== race.winner) continue;
      var x = (b.x - cam.x) * s, y = (b.y - cam.y) * s;
      if (x < -60 || x > cam.vw + 60 || y < -60 || y > cam.vh + 60) continue;
      var txt = labelText(b);
      if (!b.lbw) b.lbw = Math.max(LB.minW, Math.ceil(ctx.measureText(txt).width) + 26);
      items.push({ b: b, sx: x, sy: y, w: b.lbw, box: null });
    }
    items.sort(function (a, c) { return (a.sy - c.sy) || (a.sx - c.sx); });
    // HUD·미니맵이 차지하는 영역에는 라벨을 놓지 않는다
    var placed = [];
    if (el.hud) {
      placed.push({ x: cam.vw - 138, y: 0, w: 138, h: 36 + Math.min(6, balls.length) * 17 });
    }
    if (el.mini && miniOn && el.miniBox) {
      placed.push({ x: 0, y: 0, w: el.miniBox.w + 10, h: cam.vh });
    }
    if (el.miniToggle) {
      placed.push({ x: 0, y: cam.vh - 8 - 30, w: 8 + 30 + 8, h: 38 });
    }
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var cx = clamp(it.sx, it.w / 2 + 3, cam.vw - it.w / 2 - 3);
      if (el.hud && it.sy < 44 + Math.min(6, balls.length) * 17 &&
          cx + it.w / 2 > cam.vw - 140) {
        cx = Math.max(it.w / 2 + 3, cam.vw - 144 - it.w / 2);
      }
      var box = { x: cx - it.w / 2, y: it.sy - BR * s - 7 - LB.h, w: it.w, h: LB.h };
      var n = 0, hit;
      while ((hit = findHit(box, placed)) && n++ < 12) {
        box.y = hit.y - LB.h - LB.gap;
        if (box.y < 2) break;
      }
      if (box.y < 2) {
        box.y = it.sy + BR * s + 7;
        var m = 0;
        while ((hit = findHit(box, placed)) && m++ < 12) {
          box.y = hit.y + hit.h + LB.gap;
          if (box.y > cam.vh - LB.h - 2) { box.y = cam.vh - LB.h - 2; break; }
        }
      }
      box.y = clamp(box.y, 2, cam.vh - LB.h - 2);
      placed.push(box);
      it.box = box;
    }
    for (var j = 0; j < items.length; j++) drawOneLabel(ctx, items[j], ts);
    ctx.restore();
  }

  function findHit(box, list) {
    for (var i = 0; i < list.length; i++) {
      if (box.x < list[i].x + list[i].w + 1 && box.x + box.w + 1 > list[i].x &&
          box.y < list[i].y + list[i].h + LB.gap && box.y + box.h + LB.gap > list[i].y) return list[i];
    }
    return null;
  }

  function drawOneLabel(ctx, it, ts) {
    var b = it.b, box = it.box;
    if (!b.lbl) b.lbl = { x: box.x, y: box.y };
    b.lbl.x += (box.x - b.lbl.x) * 0.45;
    b.lbl.y += (box.y - b.lbl.y) * 0.45;
    var x = b.lbl.x, y = b.lbl.y, w = it.w, h = LB.h;
    var isLead = race.lead === b && !b.done;

    ctx.save();
    ctx.globalAlpha = b.done ? 0.45 : 1;

    var gap = (it.sy - BR * cam.scale - 2) - (y + h);
    if (gap > 4 && !b.done) {
      ctx.strokeStyle = hexA(b.color, 0.5);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(it.sx, it.sy - BR * cam.scale - 1);
      ctx.lineTo(clamp(it.sx, x + 7, x + w - 7), y + h);
      ctx.stroke();
    }

    ctx.shadowColor = 'rgba(0,0,0,.7)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 1;
    rr(ctx, x, y, w, h, LB.rad);
    ctx.fillStyle = 'rgba(4,8,18,.86)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.lineWidth = isLead ? 2 : 1.2;
    ctx.strokeStyle = hexA(b.color, isLead ? 1 : 0.8);
    if (isLead) {
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 9 + Math.sin(ts / 200) * 3;
    }
    rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, LB.rad);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.arc(x + 9, y + h / 2, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.fill();

    ctx.font = LB.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(labelText(b), x + 16, y + h / 2 + 0.5);
    ctx.restore();
  }

  function drawSlowBadge(ctx) {
    if (race.slow > 0.9) return;
    var t = window.PT && window.PT.t ? window.PT.t('pinball.slowmo') : 'SLOW-MO';
    ctx.save();
    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var w = ctx.measureText(t).width + 24;
    var x = cam.vw / 2 - w / 2, y = 12;
    rr(ctx, x, y, w, 22, 11);
    ctx.fillStyle = 'rgba(251,191,36,.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.fillText(t, cam.vw / 2, y + 11.5);
    ctx.restore();
  }

  /* ---------- 미니맵 ---------- */
  function sizeMini() {
    if (!el.mini) return;
    var hostW = el.view ? el.view.clientWidth : 0;
    var w = Math.round((hostW && hostW < 420) ? 48 : MINI_W);
    var h = Math.round((el.view ? el.view.clientHeight : 400) - 46);
    if (h < 120) h = 120;
    el.mini.width = Math.round(w * dpr);
    el.mini.height = Math.round(h * dpr);
    el.mini.style.width = w + 'px';
    el.mini.style.height = h + 'px';
    el.miniBox = { w: w, h: h };
  }

  function drawMini() {
    if (!el.mini || !miniOn || !el.miniBox) return;
    var g = el.mini.getContext('2d');
    var w = el.miniBox.w, h = el.miniBox.h;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    g.fillStyle = 'rgba(6,10,20,.86)';
    rr(g, 0, 0, w, h, 12);
    g.fill();
    g.strokeStyle = 'rgba(125,211,252,.4)';
    g.lineWidth = 1;
    rr(g, 0.5, 0.5, w - 1, h - 1, 12);
    g.stroke();

    var px = 6, py = 10, pw = w - 12, ph = h - 20;
    var kx = pw / WW, ky = ph / WORLD_H;

    // 코스 구조(벽·슬로프)를 실제 좌표로 축약해 그린다
    g.save();
    g.lineWidth = 0.9;
    g.lineCap = 'round';
    for (var s3 = 0; s3 < board.segs.length; s3++) {
      var sg3 = board.segs[s3];
      g.strokeStyle = hexA(sg3.c, 0.75);
      g.beginPath();
      g.moveTo(px + sg3.x1 * kx, py + sg3.y1 * ky);
      g.lineTo(px + sg3.x2 * kx, py + sg3.y2 * ky);
      g.stroke();
    }
    g.restore();

    // 좌우 벽
    g.strokeStyle = 'rgba(206,238,255,.95)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(px + WL * kx, py); g.lineTo(px + WL * kx, py + ph);
    g.moveTo(px + WR * kx, py); g.lineTo(px + WR * kx, py + ph);
    g.stroke();

    // 스테이지 구분선
    g.strokeStyle = 'rgba(148,163,184,.35)';
    g.lineWidth = 1;
    for (var i = 0; i < board.stages.length; i++) {
      var y = py + board.stages[i].y0 * ky;
      g.beginPath(); g.moveTo(px + 1, y); g.lineTo(px + pw - 1, y); g.stroke();
    }
    // 결승선
    var fy = py + FINISH_Y * ky;
    g.strokeStyle = 'rgba(251,113,133,.95)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(px + 1, fy); g.lineTo(px + pw - 1, fy); g.stroke();

    // 카메라 뷰박스
    var visW = cam.vw / cam.scale, visH = cam.vh / cam.scale;
    var bx = px + cam.x * kx, by = py + cam.y * ky;
    var bw = Math.max(8, visW * kx), bh = Math.max(6, visH * ky);
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fillRect(bx, by, bw, bh);
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineWidth = 1.5;
    g.strokeRect(bx, by, bw, bh);

    // 구슬
    for (var k = 0; k < balls.length; k++) {
      var b = balls[k];
      var dx = px + b.x * kx, dy = py + b.y * ky;
      g.beginPath();
      g.arc(dx, dy, b.done ? 2.4 : 3.1, 0, Math.PI * 2);
      g.fillStyle = b.color;
      g.globalAlpha = b.done ? 0.5 : 1;
      g.shadowColor = b.color;
      g.shadowBlur = 5;
      g.fill();
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }
  }

  /* ---------- 프레임 ---------- */
  function draw(ts) {
    var ctx = el.ctx;
    var vwv = cam.vw, vhv = cam.vh;
    if (!vwv || !vhv || !staticCanvas) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vwv, vhv);
    ctx.fillStyle = '#04070e';
    ctx.fillRect(0, 0, vwv, vhv);

    var s = cam.scale;
    var sw = vwv / s, sh = vhv / s;
    var sx = clamp(cam.x, 0, Math.max(0, WW - sw));
    var sy = clamp(cam.y, 0, Math.max(0, WORLD_H - sh));
    ctx.drawImage(staticCanvas, sx, sy, Math.min(sw, WW), Math.min(sh, WORLD_H),
                  (sx - cam.x) * s, (sy - cam.y) * s, Math.min(sw, WW) * s, Math.min(sh, WORLD_H) * s);

    ctx.save();
    ctx.scale(s, s);
    ctx.translate(-cam.x, -cam.y);
    drawZones(ctx, ts);
    drawFinish(ctx, ts);
    drawSpinners(ctx);
    drawBumpers(ctx);
    drawTrails(ctx);
    drawBalls(ctx, ts);
    ctx.restore();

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

  function updateSlow(dt) {
    var target = 1;
    if (race.running && !race.done && state.speed === 1) {
      var live = liveList();
      var p1 = 0, p2 = 0;
      for (var i = 0; i < live.length; i++) {
        var p = progress01(live[i]);
        if (p > p1) { p2 = p1; p1 = p; } else if (p > p2) { p2 = p; }
      }
      if (race.mode === 'last') {
        var pMin = 1;
        for (var j = 0; j < live.length; j++) pMin = Math.min(pMin, progress01(live[j]));
        if (live.length <= 2 && pMin >= 0.86) target = SLOW_FACTOR;
      } else if (race.mode === 'nth') {
        if (race.finished >= race.nth - 1 && live.length && p1 >= 0.9) target = SLOW_FACTOR;
      } else if (live.length >= 2 && p1 >= 0.9 && p2 >= 0.45) {
        target = SLOW_FACTOR;
      }
    }
    race.slow += (target - race.slow) * Math.min(1, dt * 6);
  }

  function loop(ts) {
    rafId = requestAnimationFrame(loop);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;

    if (race.running) {
      updateSlow(dt);
      var scaled = dt * state.speed * race.slow;
      race.t += scaled;
      advance(scaled);
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 12) b.trail.shift();
      }
      var lead = leaderOf(balls);
      if (lead && lead !== race.lead) {
        if (race.lead && !race.done) race.leadFlash = 1;
        race.lead = lead;
      }
      if (race.leadFlash > 0) race.leadFlash = Math.max(0, race.leadFlash - dt * 1.6);

      if (race.t > RACE_CAP && !race.done) {
        var rest = balls.filter(function (x) { return !x.done; })
          .sort(function (a, b2) { return b2.y - a.y; });
        rest.forEach(function (x) { finishBall(x); });
      }
      domClock += dt;
      if (domClock > 0.12) { domClock = 0; if (!race.done) syncRows(false); }
      if (race.done && allSettled()) race.running = false;
    }
    updateCamera(dt);
    draw(ts);
    miniClock += dt;
    if (miniClock > 0.05) { miniClock = 0; drawMini(); }
  }

  function allSettled() {
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (Math.abs(b.vx) > 5 || Math.abs(b.vy) > 5) return false;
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
    var nth = parseInt(s.nth || s.n, 10);
    if (!isFinite(nth)) nth = 2;
    return {
      text: typeof s.text === 'string' ? s.text.slice(0, 400) : (typeof s.t === 'string' ? s.t.slice(0, 400) : ''),
      mode: (s.mode === 'last' || s.m === 'last') ? 'last' : ((s.mode === 'nth' || s.m === 'nth') ? 'nth' : 'first'),
      map: MAPS.indexOf(s.map || s.p) >= 0 ? (s.map || s.p) : 'classic',
      speed: Number(s.speed || s.v) === 2 ? 2 : 1,
      seed: (parseInt(s.seed || s.s, 10) || 1) >>> 0,
      nth: clamp(nth, 2, MAX_BALLS)
    };
  }

  function save() { window.PT.save(KEY, state); }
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
    var nth = state.mode === 'nth';
    el.modeHintFirst.hidden = last || nth;
    el.modeHintLast.hidden = !last;
    if (el.nthWrap) el.nthWrap.hidden = !nth;
    if (el.nthHint) el.nthHint.hidden = !nth;
  }

  function syncNthLimit() {
    if (!el.nthInput) return;
    var max = Math.max(2, balls.length || 2);
    el.nthInput.max = String(max);
    if (state.nth > max) {
      state.nth = max;
      el.nthInput.value = String(max);
    }
    race.nth = state.nth;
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
    race.nth = state.nth;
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
    syncRows(true);
    snapCamera();
  }

  function syncPlayers() {
    players = parsePlayers(state.text);
    buildBalls();
    placeBalls();
    buildRows();
    syncNthLimit();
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
    race.nth = state.nth;
    race.slow = 1;
    race.lead = null;
    race.leadFlash = 0;
    acc = 0;
    lastTs = 0;
    el.start.disabled = true;
    updateStatus();
    syncRows(true);
    snapCamera();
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
      d: window.PT.encode({ t: state.text, m: state.mode, p: state.map, v: state.speed,
                            s: state.seed, nth: state.nth })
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
    if (el.nthInput) el.nthInput.value = String(state.nth);
    syncModeHint();
    buildBoard();
    syncPlayers();
  }

  /* ---------- 캔버스 ---------- */
  function vw() { return cam.vw; }
  function vh() { return cam.vh; }

  function initCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    staticCanvas = document.createElement('canvas');
    staticCanvas.width = WW;
    staticCanvas.height = WORLD_H;
    resize();
  }

  function resize() {
    if (!el.canvas) return;
    var host = el.view || el.canvas.parentNode;
    var w = Math.max(200, Math.round(host.clientWidth));
    var h = Math.max(260, Math.round(host.clientHeight));
    cam.vw = w;
    cam.vh = h;
    el.canvas.width = Math.round(w * dpr);
    el.canvas.height = Math.round(h * dpr);
    el.canvas.style.width = '100%';
    el.canvas.style.height = '100%';
    el.ctx = el.canvas.getContext('2d');
    cam.ready = false;
    sizeMini();
    if (staticCanvas && board.stages.length) prerender();
  }

  /* ---------- 초기화 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      names: document.getElementById('pbNames'),
      presets: document.getElementById('pbPresets'),
      resetNames: document.getElementById('pbResetNames'),
      modeBtns: Array.prototype.slice.call(document.querySelectorAll('#pbMode [data-mode]')),
      modeHintFirst: document.getElementById('pbModeHintFirst'),
      modeHintLast: document.getElementById('pbModeHintLast'),
      nthWrap: document.getElementById('pbNth'),
      nthInput: document.getElementById('pbNthInput'),
      nthHint: document.getElementById('pbNthHint'),
      mapBtns: Array.prototype.slice.call(document.querySelectorAll('#pbMap [data-map]')),
      speedBtns: Array.prototype.slice.call(document.querySelectorAll('#pbSpeed [data-speed]')),
      canvas: document.getElementById('pbCanvas'),
      view: document.getElementById('pbView'),
      board: document.getElementById('pbBoard'),
      mini: document.getElementById('pbMini'),
      miniToggle: document.getElementById('pbMiniToggle'),
      hudCount: document.getElementById('pbHudCount'),
      hudList: document.getElementById('pbHudList'),
      hudMore: document.getElementById('pbHudMore'),
      hud: document.getElementById('pbHud'),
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
      initial = { text: currentPreset(), mode: 'first', map: 'classic', speed: 1,
                  seed: 1 + window.PT.randomInt(999999), nth: 2 };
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
        var m = btn.getAttribute('data-mode');
        state.mode = (m === 'last' || m === 'nth') ? m : 'first';
        race.mode = state.mode;
        setSeg(el.modeBtns, 'data-mode', state.mode);
        syncModeHint();
        updateStatus();
        saveSoon();
      });
    });

    if (el.nthInput) {
      el.nthInput.addEventListener('input', function () {
        var v = parseInt(el.nthInput.value, 10);
        if (!isFinite(v)) return;
        state.nth = clamp(v, 2, Math.max(2, balls.length));
        race.nth = state.nth;
        saveSoon();
      });
      el.nthInput.addEventListener('blur', function () {
        el.nthInput.value = String(state.nth);
      });
    }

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

    if (el.miniToggle) {
      el.miniToggle.addEventListener('click', function () {
        miniOn = !miniOn;
        el.miniToggle.setAttribute('aria-pressed', miniOn ? 'true' : 'false');
        el.mini.hidden = !miniOn;
        el.miniToggle.classList.toggle('off', !miniOn);
        drawMini();
      });
    }

    el.start.addEventListener('click', startRace);
    el.shuffle.addEventListener('click', shuffle);
    el.share.addEventListener('click', share);
    el.reset.addEventListener('click', function () {
      window.PT.clear(KEY);
      el.presets.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      applyState({ text: currentPreset(), mode: 'first', map: 'classic', speed: 1,
                   seed: 1 + window.PT.randomInt(999999), nth: 2 });
    });

    document.addEventListener('pt:lang', function () {
      syncModeHint();
      updateStatus();
      if (race.winner) el.winnerMode.textContent = winnerKicker();
      if (balls.length) el.count.textContent = window.PT.t('pinball.count.balls', { n: balls.length });
      rebuildResult();
      syncRows(true);
    });

    window.addEventListener('resize', function () {
      clearTimeout(window.__pbResize);
      window.__pbResize = setTimeout(resize, 120);
    });
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { resize(); });
      ro.observe(el.view || el.canvas.parentNode);
    }

    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });

  /* ---------- 검증용 훅 ---------- */
  function simulate(opts) {
    opts = opts || {};
    var map = STAGE_PLAN[opts.map] ? opts.map : 'classic';
    var seed = (opts.seed | 0) || 1;
    var n = Math.max(2, Math.min(MAX_BALLS, opts.n || 4));
    var maxT = opts.maxT || 70;
    var oldState = state, oldBoard = board, oldBalls = balls, oldRace = race;
    var oldRnd = rnd, oldAcc = acc;
    simMode = true;
    state = { text: '', mode: 'first', map: map, speed: 1, seed: seed, nth: 2 };
    players = [];
    for (var i = 0; i < n; i++) players.push({ name: 'P' + (i + 1), weight: 1 });
    buildBoard();
    buildBalls();
    placeBalls();
    race = { running: true, done: false, t: 0, finished: 0, winner: null, mode: 'first',
             nth: 2, slow: 1, lead: null, leadFlash: 0 };
    var steps = Math.round(maxT / STEP);
    simStalls = [];
    var trace = opts.trace ? [] : null;
    var every = Math.round(0.5 / STEP);
    for (var s = 0; s < steps && !race.done; s++) {
      substep(STEP);
      race.t += STEP;
      if (trace && s % every === 0) {
        trace.push([+race.t.toFixed(1)].concat(balls.map(function (b) {
          return [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy)];
        })));
      }
    }
    var out = balls.map(function (b) {
      return { name: b.name, done: b.done, t: +b.finishT.toFixed(2), y: Math.round(b.y), rescues: b.rescues };
    });
    var res = { map: map, seed: seed, n: n, t: +race.t.toFixed(2), done: race.done,
                firstT: +Math.min.apply(null, out.map(function (b) { return b.t || 999; })).toFixed(2),
                rescues: out.reduce(function (a, b) { return a + b.rescues; }, 0), balls: out,
                stalls: simStalls.slice(), trace: trace };
    simStalls = null;
    simMode = false;
    state = oldState; board = oldBoard; balls = oldBalls; race = oldRace;
    rnd = oldRnd; acc = oldAcc;
    return res;
  }

  window.__PT_PINBALL__ = {
    world: { w: WW, h: WORLD_H, stageH: STAGE_H, stages: N_STAGE, finish: FINISH_Y },
    getState: function () { return state; },
    getBalls: function () {
      return balls.map(function (b) {
        return { id: b.id, name: b.name, x: +b.x.toFixed(1), y: +b.y.toFixed(1), done: b.done,
                 order: b.order, finishT: +b.finishT.toFixed(2) };
      });
    },
    getRace: function () {
      return {
        running: race.running, done: race.done, finished: race.finished, t: +race.t.toFixed(2),
        mode: race.mode, nth: race.nth, winner: race.winner ? race.winner.name : null,
        slow: +race.slow.toFixed(2)
      };
    },
    getBoard: function () {
      return { segs: board.segs.length, pegs: board.pegs.length, bumpers: board.bumpers.length,
               spinners: board.spinners.length, zones: board.zones.length,
               stages: board.stages.length, worldH: WORLD_H, worldW: WW, finishY: FINISH_Y };
    },
    getCamera: function () {
      return { x: +cam.x.toFixed(1), y: +cam.y.toFixed(1), scale: +cam.scale.toFixed(3),
               vw: cam.vw, vh: cam.vh,
               visW: +(cam.vw / cam.scale).toFixed(1), visH: +(cam.vh / cam.scale).toFixed(1) };
    },
    getMini: function () {
      if (!el.mini) return null;
      return { w: el.miniBox ? el.miniBox.w : 0, h: el.miniBox ? el.miniBox.h : 0,
               visible: !el.mini.hidden, balls: balls.length };
    },
    getHud: function () {
      return {
        count: el.hudCount ? el.hudCount.textContent : '',
        rows: el.hudList ? Array.prototype.map.call(el.hudList.children,
          function (li) { return li.hidden ? null : li.textContent; }).filter(Boolean) : []
      };
    },
    labels: function () {
      return balls.map(function (b) { return { name: b.name, text: b.lbt || null, w: b.lbw || 0 }; });
    },
    dumpBoard: function (name) {
      if (name) {
        var old = state.map;
        state.map = name; buildBoard();
        var out = JSON.parse(JSON.stringify(board));
        state.map = old; buildBoard();
        return out;
      }
      return JSON.parse(JSON.stringify(board));
    },
    start: startRace,
    simulate: simulate
  };
})();
