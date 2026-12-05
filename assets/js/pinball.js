/* ==========================================================================
   핀볼 추첨 (마블 룰렛) — 2D 물리 엔진 + 실시간 순위
   의존: i18n.js, common.js (window.PT)
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.pinball.v1';
  var W = 420, H = 640, BR = 8;
  var FINISH = 606;
  var FLOOR = H - 14;
  var START_Y = 42;
  var G = 170;
  var STEP = 1 / 300;
  var MAXV = 1150;
  var MAX_BALLS = 12;
  var MAPS = ['classic', 'wheel', 'zigzag'];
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
  var race = { running: false, done: false, t: 0, finished: 0, winner: null, mode: 'first' };

  var el = {};
  var dpr = 1;
  var staticCanvas = null;
  var rnd = mulberry32(1);
  var acc = 0, lastTs = 0, domClock = 0, rafId = null;
  var saveTimer = null;

  /* ---------- 난수 ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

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
          done: false, order: 0, finishT: 0, still: 0, trail: [], row: null
        });
        idx++;
      }
    });
  }

  function placeBalls() {
    var n = balls.length;
    var cols = Math.min(4, n);
    for (var i = 0; i < n; i++) {
      var b = balls[i];
      var c = i % cols;
      var r = Math.floor(i / cols);
      var rowN = Math.min(cols, n - r * cols);
      b.x = W / 2 + (c - (rowN - 1) / 2) * 27 + (rnd() - 0.5) * 4;
      b.y = START_Y + r * 25 + (rnd() - 0.5) * 4;
      b.vx = (rnd() - 0.5) * 24;
      b.vy = 18;
      b.done = false; b.order = 0; b.finishT = 0; b.still = 0;
      b.trail = [{ x: b.x, y: b.y }];
    }
  }

  /* ---------- 보드 ---------- */
  function seg(x1, y1, x2, y2, c, w, rest) {
    return { x1: x1, y1: y1, x2: x2, y2: y2, c: c, w: w || 4, rest: rest === undefined ? 0.52 : rest };
  }
  function peg(x, y, r) { return { x: x, y: y, r: r || 4.2 }; }
  function bump(x, y, r, kick) { return { x: x, y: y, r: r || 15, kick: kick || 210, flash: 0 }; }

  function baseBoard() {
    var b = { segs: [], pegs: [], bumpers: [], spinners: [] };
    // 좌우 벽
    b.segs.push(seg(14, -40, 14, FLOOR, '#22d3ee', 6));
    b.segs.push(seg(406, -40, 406, FLOOR, '#22d3ee', 6));
    // 위쪽 깔때기
    b.segs.push(seg(58, -40, 150, 118, '#a78bfa', 5));
    b.segs.push(seg(362, -40, 270, 118, '#a78bfa', 5));
    // 좌우 확장 가이드
    b.segs.push(seg(150, 118, 62, 194, '#38bdf8', 4));
    b.segs.push(seg(270, 118, 358, 194, '#38bdf8', 4));
    // 바닥
    b.segs.push(seg(14, FLOOR, 406, FLOOR, '#334155', 4, 0.18));
    return b;
  }

  function classicMap(r) {
    var b = baseBoard();
    var rows = [188, 228, 268, 308];
    for (var i = 0; i < rows.length; i++) {
      for (var x = 70 + (i % 2 ? 26 : 0); x <= 350; x += 52) {
        b.pegs.push(peg(x + (r() - 0.5) * 2, rows[i] + (r() - 0.5) * 2, 4.2));
      }
    }
    b.spinners.push(cross(210, 372, 42, 1.25, r() * Math.PI));
    b.bumpers.push(bump(102, 452, 15), bump(318, 452, 15), bump(210, 516, 17));
    b.pegs.push(peg(84, 560, 4.2), peg(336, 560, 4.2), peg(210, 580, 4.2));
    return b;
  }

  function wheelMap(r) {
    var b = baseBoard();
    for (var x = 96; x <= 324; x += 57) b.pegs.push(peg(x + (r() - 0.5) * 2, 170, 4.2));
    b.spinners.push({
      cx: 210, cy: 330, hub: 15, c: '#f472b6', omega: 1.55, ang: r() * Math.PI, ring: 106,
      arms: [{ off: 0, len: 96 }, { off: Math.PI * 2 / 3, len: 96 }, { off: Math.PI * 4 / 3, len: 96 }]
    });
    for (var x2 = 96; x2 <= 324; x2 += 76) b.pegs.push(peg(x2, 462, 4.2));
    b.bumpers.push(bump(88, 528, 15), bump(332, 528, 15));
    b.pegs.push(peg(210, 566, 4.2), peg(150, 588, 4.2), peg(270, 588, 4.2));
    return b;
  }

  function zigzagMap(r) {
    var b = baseBoard();
    b.segs.push(seg(14, 190, 320, 268, '#22d3ee', 6));
    b.segs.push(seg(406, 318, 100, 398, '#f472b6', 6));
    b.segs.push(seg(14, 448, 320, 526, '#a78bfa', 6));
    b.pegs.push(peg(120, 146, 4.2), peg(300, 146, 4.2), peg(210, 330, 4.2), peg(60, 560, 4.2));
    b.bumpers.push(bump(360, 372, 15), bump(64, 430, 15), bump(296, 574, 16));
    return b;
  }

  function cross(cx, cy, len, omega, ang) {
    return {
      cx: cx, cy: cy, hub: 9, c: '#fbbf24', omega: omega, ang: ang || 0, ring: 0,
      arms: [{ off: 0, len: len }, { off: Math.PI / 2, len: len }]
    };
  }

  var BUILDERS = { classic: classicMap, wheel: wheelMap, zigzag: zigzagMap };

  function buildBoard() {
    rnd = mulberry32((state.seed >>> 0) || 1);
    board = (BUILDERS[state.map] || classicMap)(rnd);
    board.bumpers.forEach(function (b) { b.flash = 0; });
    prerender();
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
    hitCircle(b, sp.cx, sp.cy, sp.hub, 0.45, null);
    var omega = sp.omega;
    var surf = function (px, py) {
      return { x: -omega * (py - sp.cy), y: omega * (px - sp.cx) };
    };
    for (var i = 0; i < sp.arms.length; i++) {
      var a = sp.ang + sp.arms[i].off;
      var len = sp.arms[i].len;
      hitSegment(b, sp.cx, sp.cy, sp.cx + Math.cos(a) * len, sp.cy + Math.sin(a) * len, 5, 0.62, surf);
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
      if (hitCircle(b, p.x, p.y, p.r, 0.42, null)) {
        b.vx += (rnd() - 0.5) * 26;
      }
    }
    for (i = 0; i < board.bumpers.length; i++) {
      var bp = board.bumpers[i];
      if (hitCircle(b, bp.x, bp.y, bp.r, 0.55, null)) {
        var dx = b.x - bp.x, dy = b.y - bp.y;
        var d = Math.sqrt(dx * dx + dy * dy) || 1;
        b.vx += (dx / d) * bp.kick;
        b.vy += (dy / d) * bp.kick;
        bp.flash = 1;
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
    }
    for (i = 0; i < board.bumpers.length; i++) {
      var bp = board.bumpers[i];
      if (bp.flash > 0) bp.flash = Math.max(0, bp.flash - h * 2.4);
    }
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      b.vy += G * h;
      b.vx -= b.vx * 0.10 * h;
      b.vy -= b.vy * 0.05 * h;
      var sp2 = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (sp2 > MAXV) { b.vx *= MAXV / sp2; b.vy *= MAXV / sp2; }
      b.x += b.vx * h;
      b.y += b.vy * h;
      collideBoard(b);

      if (!b.done) {
        // 멈춤 방지
        var spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (spd < 55) b.still += h; else b.still = 0;
        if (b.still > 1.2) {
          b.vx += (rnd() - 0.5) * 180;
          b.vy += 40;
          b.still = 0.3;
        }
        if (b.y >= FINISH) finishBall(b);
      }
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
    if (race.mode === 'first' && !race.winner) declareWinner(b);
    addResultChip(b);
    if (race.finished >= balls.length) endRace();
    syncRows(true);
  }

  function declareWinner(b) {
    race.winner = b;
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
      if (last) declareWinner(last);
    }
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

  function progressPct(b) {
    var p = (b.y - START_Y) / (FINISH - START_Y);
    p = Math.max(0, Math.min(0.99, p));
    return Math.round(p * 100);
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
    g.beginPath(); g.moveTo(14, FLOOR); g.lineTo(406, FLOOR); g.stroke();
    g.restore();
  }

  function drawFinish(ctx, ts) {
    var pulse = 0.55 + Math.sin(ts / 520) * 0.2;
    var grad = ctx.createLinearGradient(14, 0, 406, 0);
    grad.addColorStop(0, 'rgba(244,114,182,0)');
    grad.addColorStop(0.5, 'rgba(244,114,182,' + pulse.toFixed(2) + ')');
    grad.addColorStop(1, 'rgba(244,114,182,0)');
    ctx.save();
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.beginPath(); ctx.moveTo(18, FINISH); ctx.lineTo(402, FINISH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251,113,133,' + (pulse * 0.85).toFixed(2) + ')';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('F I N I S H', W / 2, FINISH - 7);
    ctx.restore();
  }

  function drawSpinners(ctx, ts) {
    for (var i = 0; i < board.spinners.length; i++) {
      var sp = board.spinners[i];
      if (sp.ring) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244,114,182,.28)';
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
      ctx.save();
      var g = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, b.r);
      g.addColorStop(0, 'rgba(255,255,255,' + (0.9 + f * 0.1).toFixed(2) + ')');
      g.addColorStop(0.42, 'rgba(34,211,238,' + (0.55 + f * 0.4).toFixed(2) + ')');
      g.addColorStop(1, 'rgba(14,116,144,' + (0.75 + f * 0.25).toFixed(2) + ')');
      ctx.fillStyle = g;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 16 + f * 28;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(240,253,255,' + (0.75 + f * 0.25).toFixed(2) + ')';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(165,243,252,' + (0.45 + f * 0.4).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 3.5, 0, Math.PI * 2); ctx.stroke();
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
      ctx.restore();
    }
  }

  function draw(ts) {
    var ctx = el.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(staticCanvas, 0, 0, W, H);
    drawFinish(ctx, ts);
    drawSpinners(ctx, ts);
    drawBumpers(ctx);
    drawTrails(ctx);
    drawBalls(ctx);
  }

  /* ---------- 루프 ---------- */
  function loop(ts) {
    rafId = requestAnimationFrame(loop);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;
    if (race.running) {
      var scaled = dt * state.speed;
      race.t += scaled;
      advance(scaled);
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 11) b.trail.shift();
      }
      if (race.t > 90 && !race.done) {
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
        mode: race.mode, winner: race.winner ? race.winner.name : null
      };
    },
    getBoard: function () {
      return { segs: board.segs.length, pegs: board.pegs.length, bumpers: board.bumpers.length, spinners: board.spinners.length };
    },
    start: startRace
  };
})();
