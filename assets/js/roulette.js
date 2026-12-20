/* ==========================================================================
   원판 룰렛 돌리기 — 가중치(비율)·결과 히스토리·효과음·당첨 제외
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.roulette.v1';
  var MAX_ITEMS = 30;
  var MAX_HISTORY = 30;
  var TAU = Math.PI * 2;
  var COLORS = ['#4f46e5', '#ec4899', '#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6',
                '#ef4444', '#14b8a6', '#f97316', '#3b82f6', '#84cc16', '#d946ef'];

  var state = { items: [], sound: true, remove: false, history: [] };
  var rotation = 0;          // 라디안, 원판 회전량
  var spinning = false;
  var duration = 4800;
  var lastWinner = null;
  var el = {};
  var audio = null;

  function PT() { return window.PT; }
  function t(k, v) { return window.PT.t(k, v); }

  /* ---------- 상태 ---------- */
  function cleanItems(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (it) {
      if (!it) return;
      var n = String(it.n != null ? it.n : it[0] || '').replace(/\s+/g, ' ').trim().slice(0, 24);
      var w = Math.round(Number(it.w != null ? it.w : it[1]));
      if (!isFinite(w) || w < 1) w = 1;
      if (w > 100) w = 100;
      out.push({ n: n, w: w });
    });
    return out.slice(0, MAX_ITEMS);
  }
  function validItems() { return state.items.filter(function (it) { return it.n; }); }
  function presetItems(name) {
    return t('rl.preset.' + name + '.items').split('|').map(function (s) { return { n: s, w: 1 }; });
  }
  function save() { window.PT.save(KEY, state); }

  /* ---------- 그리기 ---------- */
  function slices() {
    var items = validItems();
    var total = items.reduce(function (s, it) { return s + it.w; }, 0);
    var acc = 0;
    return items.map(function (it, i) {
      var a0 = acc / total * TAU;
      acc += it.w;
      return { n: it.n, w: it.w, a0: a0, a1: acc / total * TAU, p: it.w / total, color: COLORS[i % COLORS.length] };
    });
  }

  function draw() {
    var c = el.canvas;
    var ctx = c.getContext('2d');
    var W = c.width, cx = W / 2, cy = W / 2, R = W / 2 - 14;
    ctx.clearRect(0, 0, W, W);
    var sl = slices();

    // 바깥 테
    ctx.beginPath();
    ctx.arc(cx, cy, R + 8, 0, TAU);
    ctx.fillStyle = '#1e1b4b';
    ctx.fill();

    if (sl.length < 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.fillStyle = '#eef0f7';
      ctx.fill();
      ctx.fillStyle = '#98a1b4';
      ctx.font = '600 26px "Pretendard Variable", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('rl.canvas.empty'), cx, cy);
      return;
    }

    // 원판은 12시 방향(-90°)에서 시작해 시계 방향으로 그린다.
    var base = rotation - Math.PI / 2;
    sl.forEach(function (s) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, base + s.a0, base + s.a1);
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.fill();
      if (sl.length > 1) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.stroke();
      }
      var span = s.a1 - s.a0;
      if (span < 0.09) return;               // 너무 좁은 칸은 글자 생략
      var mid = base + (s.a0 + s.a1) / 2;
      var norm = ((mid % TAU) + TAU) % TAU;
      var flip = norm > Math.PI / 2 && norm < Math.PI * 1.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid + (flip ? Math.PI : 0));
      ctx.textAlign = flip ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      var fs = Math.max(15, Math.min(28, Math.round(span * 60)));
      if (sl.length > 16) fs = Math.min(fs, 18);
      ctx.font = '800 ' + fs + 'px "Pretendard Variable", "Noto Sans KR", sans-serif';
      var label = s.n;
      var maxC = span > 1 ? 11 : span > 0.5 ? 9 : 6;
      if (label.length > maxC) label = label.slice(0, maxC) + '…';
      ctx.fillText(label, flip ? -(R - 24) : (R - 24), 0);
      ctx.restore();
    });

    // 바깥 점(전구)
    for (var i = 0; i < 24; i++) {
      var a = i / 24 * TAU;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4), 3.2, 0, TAU);
      ctx.fillStyle = i % 2 ? '#fde68a' : '#fff';
      ctx.fill();
    }
    // 중심
    ctx.beginPath();
    ctx.arc(cx, cy, 40, 0, TAU);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#e3e7f0';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, TAU);
    ctx.fillStyle = '#312e81';
    ctx.fill();
  }

  /* ---------- 소리 ---------- */
  function ac() {
    if (!audio) {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return null;
      try { audio = new A(); } catch (e) { return null; }
    }
    if (audio.state === 'suspended') { try { audio.resume(); } catch (e) {} }
    return audio;
  }
  function beep(freq, len, vol, type) {
    if (!state.sound) return;
    var a = ac();
    if (!a) return;
    try {
      var o = a.createOscillator();
      var g = a.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, a.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + len);
      o.connect(g); g.connect(a.destination);
      o.start();
      o.stop(a.currentTime + len + 0.02);
    } catch (e) {}
  }
  function fanfare() {
    [523, 659, 784, 1047].forEach(function (f, i) {
      setTimeout(function () { beep(f, 0.18, 0.07, 'triangle'); }, i * 110);
    });
  }

  /* ---------- 회전 ---------- */
  // 포인터(12시)가 가리키는 칸: 원판 기준 각도 = (-rotation) mod 2π
  function sliceAtPointer(sl) {
    var a = (((-rotation) % TAU) + TAU) % TAU;
    for (var i = 0; i < sl.length; i++) if (a >= sl[i].a0 && a < sl[i].a1) return i;
    return sl.length - 1;
  }

  function pickWeighted(sl) {
    var total = sl.reduce(function (s, x) { return s + x.w; }, 0);
    var r = window.PT.randomInt(total * 1000) / 1000;
    for (var i = 0; i < sl.length; i++) {
      r -= sl[i].w;
      if (r < 0) return i;
    }
    return sl.length - 1;
  }

  function ease(x) { return 1 - Math.pow(1 - x, 3.2); }

  function spin() {
    if (spinning) return;
    var sl = slices();
    if (sl.length < 2) { window.PT.toast(t('rl.needTwo')); return; }
    ac();
    var win = pickWeighted(sl);
    var s = sl[win];
    // 칸 안 15~85% 지점에 멈추도록 목표 각도 계산
    var inside = s.a0 + (s.a1 - s.a0) * (0.15 + window.PT.randomInt(700) / 1000);
    var cur = ((rotation % TAU) + TAU) % TAU;
    var target = (TAU - inside) % TAU;                 // rotation ≡ -inside
    var delta = ((target - cur) % TAU + TAU) % TAU;
    var turns = 6 + window.PT.randomInt(3);
    var start = rotation;
    var end = rotation + delta + turns * TAU;
    var t0 = performance.now();
    var lastIdx = sliceAtPointer(sl);
    spinning = true;
    el.spin.disabled = true;
    el.spin.textContent = t('rl.spinning');
    el.result.classList.remove('win');
    el.result.textContent = t('rl.spinningMsg');

    function frame(now) {
      var p = Math.min(1, (now - t0) / duration);
      rotation = start + (end - start) * ease(p);
      draw();
      var idx = sliceAtPointer(sl);
      if (idx !== lastIdx) { lastIdx = idx; beep(880, 0.03, 0.03); }
      if (p < 1) { requestAnimationFrame(frame); return; }
      finish(sl[win].n, sl);
    }
    requestAnimationFrame(frame);
  }

  function finish(name, sl) {
    spinning = false;
    lastWinner = name;
    el.spin.disabled = false;
    el.spin.textContent = t('rl.spin');
    el.result.textContent = t('rl.result', { name: name });
    el.result.classList.add('win');
    state.history.unshift({ n: name, t: Date.now() });
    state.history = state.history.slice(0, MAX_HISTORY);
    fanfare();
    if (state.remove && validItems().length > 2) {
      var i = -1;
      state.items.forEach(function (it, k) { if (i === -1 && it.n === name) i = k; });
      if (i !== -1) {
        state.items.splice(i, 1);
        renderRows();
        window.PT.toast(t('rl.removed', { name: name }));
      }
    }
    save();
    renderHistory();
    draw();
  }

  /* ---------- 편집기 ---------- */
  function renderRows() {
    el.rows.innerHTML = '';
    state.items.forEach(function (it, i) {
      var row = document.createElement('div');
      row.className = 'rl-row';
      var sw = document.createElement('span');
      sw.className = 'sw';
      sw.style.background = COLORS[i % COLORS.length];
      var name = document.createElement('input');
      name.className = 'input rl-n';
      name.type = 'text';
      name.maxLength = 24;
      name.value = it.n;
      name.setAttribute('aria-label', t('rl.col.item') + ' ' + (i + 1));
      name.placeholder = t('rl.item.ph', { n: i + 1 });
      name.addEventListener('input', function () { it.n = name.value.trim().slice(0, 24); changed(); });
      var w = document.createElement('input');
      w.className = 'input num rl-w';
      w.type = 'number';
      w.min = '1'; w.max = '100'; w.step = '1';
      w.inputMode = 'numeric';
      w.value = String(it.w);
      w.setAttribute('aria-label', t('rl.col.weight') + ' ' + (i + 1));
      w.addEventListener('input', function () {
        var v = Math.round(Number(w.value));
        it.w = isFinite(v) && v >= 1 ? Math.min(100, v) : 1;
        changed();
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn';
      del.setAttribute('aria-label', t('common.remove'));
      del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      del.addEventListener('click', function () {
        if (spinning) return;
        state.items.splice(i, 1);
        renderRows();
        changed();
      });
      row.appendChild(sw); row.appendChild(name); row.appendChild(w); row.appendChild(del);
      el.rows.appendChild(row);
    });
    el.add.disabled = state.items.length >= MAX_ITEMS;
    renderStats();
  }

  function renderStats() {
    var sl = slices();
    el.count.textContent = t('rl.count', { n: sl.length, max: MAX_ITEMS });
    if (!sl.length) { el.stats.textContent = ''; return; }
    el.stats.textContent = t('rl.prob') + ' ' + sl.map(function (s) {
      return s.n + ' ' + (Math.round(s.p * 1000) / 10) + '%';
    }).join(' · ');
  }

  function renderHistory() {
    el.history.innerHTML = '';
    var counts = {};
    state.history.forEach(function (h) { counts[h.n] = (counts[h.n] || 0) + 1; });
    state.history.slice(0, 12).forEach(function (h, i) {
      var s = document.createElement('span');
      s.className = 'h';
      var b = document.createElement('b');
      b.textContent = h.n;
      var sm = document.createElement('small');
      sm.textContent = '#' + (state.history.length - i);
      s.appendChild(sm); s.appendChild(b);
      el.history.appendChild(s);
    });
    el.histEmpty.hidden = state.history.length > 0;
    var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    el.histStats.textContent = state.history.length
      ? t('rl.hist.stats', { n: state.history.length, top: keys.slice(0, 3).map(function (k) { return k + ' ' + counts[k]; }).join(', ') })
      : '';
  }

  var drawTimer = null;
  function changed() {
    renderStats();
    clearTimeout(drawTimer);
    drawTimer = setTimeout(draw, 30);
    save();
  }

  function applyItems(items) {
    state.items = cleanItems(items);
    renderRows();
    draw();
    save();
  }

  /* ---------- 공유 · 복사 ---------- */
  function shareUrl() {
    return window.PT.shareUrl({ d: window.PT.encode({ i: validItems().map(function (it) { return [it.n, it.w]; }) }) });
  }
  function copyText() {
    if (!lastWinner && !state.history.length) return null;
    var last = lastWinner || state.history[0].n;
    var lines = ['🎯 ' + t('rl.h1') + ' — ' + t('rl.result', { name: last })];
    if (state.history.length > 1) {
      lines.push(t('rl.hist.title') + ': ' + state.history.slice(0, 10).map(function (h) { return h.n; }).join(' → '));
    }
    lines.push(shareUrl());
    return lines.join('\n');
  }

  /* ---------- 시작 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      canvas: document.getElementById('rlCanvas'),
      spin: document.getElementById('rlSpin'),
      result: document.getElementById('rlResult'),
      rows: document.getElementById('rlRows'),
      add: document.getElementById('rlAdd'),
      count: document.getElementById('rlCount'),
      stats: document.getElementById('rlStats'),
      sound: document.getElementById('rlSound'),
      remove: document.getElementById('rlRemove'),
      history: document.getElementById('rlHistory'),
      histEmpty: document.getElementById('rlHistEmpty'),
      histStats: document.getElementById('rlHistStats'),
      histClear: document.getElementById('rlHistClear'),
      reset: document.getElementById('rlReset')
    };
    if (!el.canvas) return;

    var saved = window.PT.load(KEY, null);
    if (saved && typeof saved === 'object') {
      state.items = cleanItems(saved.items);
      state.sound = saved.sound !== false;
      state.remove = !!saved.remove;
      state.history = Array.isArray(saved.history) ? saved.history.filter(function (h) { return h && typeof h.n === 'string'; }).slice(0, MAX_HISTORY) : [];
    }
    var qs = new URLSearchParams(location.search);
    if (qs.get('d')) {
      var d = window.PT.decode(qs.get('d'));
      if (d && Array.isArray(d.i) && d.i.length) state.items = cleanItems(d.i);
    }
    if (!state.items.length) state.items = presetItems('lunch');

    el.sound.checked = state.sound;
    el.remove.checked = state.remove;
    el.sound.addEventListener('change', function () { state.sound = el.sound.checked; save(); });
    el.remove.addEventListener('change', function () { state.remove = el.remove.checked; save(); });
    el.spin.addEventListener('click', spin);
    el.canvas.addEventListener('click', spin);
    el.canvas.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); spin(); }
    });
    el.add.addEventListener('click', function () {
      if (state.items.length >= MAX_ITEMS) return;
      state.items.push({ n: '', w: 1 });
      renderRows();
      var inputs = el.rows.querySelectorAll('.rl-n');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    el.reset.addEventListener('click', function () {
      state.items.forEach(function (it) { it.w = 1; });
      renderRows();
      changed();
    });
    el.histClear.addEventListener('click', function () {
      state.history = [];
      lastWinner = null;
      save();
      renderHistory();
    });
    document.querySelectorAll('[data-rpreset]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (spinning) return;
        applyItems(presetItems(b.getAttribute('data-rpreset')));
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === ' ' && e.target === document.body) { e.preventDefault(); spin(); }
    });
    document.addEventListener('pt:lang', function () {
      renderRows();
      renderHistory();
      if (!spinning) {
        el.spin.textContent = t('rl.spin');
        el.result.textContent = lastWinner ? t('rl.result', { name: lastWinner }) : t('rl.idle');
      }
      draw();
    });

    renderRows();
    renderHistory();
    draw();
    save();

    window.PT.registerTool && window.PT.registerTool({ copy: copyText, share: shareUrl });
  });

  window.__PT_ROULETTE__ = {
    getState: function () { return JSON.parse(JSON.stringify(state)); },
    slices: slices,
    isSpinning: function () { return spinning; },
    lastWinner: function () { return lastWinner; },
    setDuration: function (ms) { duration = Math.max(50, Number(ms) || 4800); },
    pointerItem: function () { var sl = slices(); return sl.length ? sl[sliceAtPointer(sl)].n : null; }
  };
})();
