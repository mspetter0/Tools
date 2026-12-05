/* ==========================================================================
   사다리타기 — 시드 기반 사다리 생성 + 경로 애니메이션
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.ladder.v1';
  var H = 560;
  var MIN = 2, MAX = 12;
  var PALETTE = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6',
                 '#14b8a6', '#ef4444', '#6366f1', '#06b6d4', '#84cc16', '#f97316'];

  var PRESETS = {
    ko: {
      lunch:  { count: 4, names: ['민수', '지은', '도윤', '서연'], results: ['한턱 쏘기', '패스', '패스', '패스'] },
      coffee: { count: 4, names: ['민수', '지은', '도윤', '서연'], results: ['커피 쏘기', '패스', '패스', '패스'] },
      chore:  { count: 4, names: ['민수', '지은', '도윤', '서연'], results: ['청소 당번', '화장실 청소', '패스', '패스'] },
      team:   { count: 6, names: ['민수', '지은', '도윤', '서연', '하늘', '준호'], results: ['A팀', 'B팀', 'A팀', 'B팀', 'A팀', 'B팀'] }
    },
    en: {
      lunch:  { count: 4, names: ['Alex', 'Jamie', 'Robin', 'Sam'], results: ['Buys lunch', 'Pass', 'Pass', 'Pass'] },
      coffee: { count: 4, names: ['Alex', 'Jamie', 'Robin', 'Sam'], results: ['Buys coffee', 'Pass', 'Pass', 'Pass'] },
      chore:  { count: 4, names: ['Alex', 'Jamie', 'Robin', 'Sam'], results: ['Chore duty', 'Bathroom', 'Pass', 'Pass'] },
      team:   { count: 6, names: ['Alex', 'Jamie', 'Robin', 'Sam', 'Noah', 'Mia'], results: ['Team A', 'Team B', 'Team A', 'Team B', 'Team A', 'Team B'] }
    }
  };

  var state = { count: 4, names: [], results: [], seed: 1 };
  var rows = [];
  var animating = false;

  var el = {};
  var pairOrder = [];

  function lang() { return window.PT.getLang(); }
  function presetSet() { return PRESETS[lang()] || PRESETS.ko; }

  function clonePreset(key) {
    var p = presetSet()[key] || presetSet().lunch;
    return { count: p.count, names: p.names.slice(), results: p.results.slice(), seed: newSeed() };
  }
  function newSeed() { return 1 + window.PT.randomInt(2147483646); }

  /* ---------- 시드 난수 ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildRungs(seed, n) {
    var rnd = mulberry32(seed >>> 0);
    var count = Math.min(18, Math.max(8, n + 5));
    var out = [];
    for (var r = 0; r < count; r++) {
      var row = [];
      var prev = false;
      for (var g = 0; g < n - 1; g++) {
        var pick = !prev && rnd() < 0.55;
        if (pick) { row.push(g); prev = true; } else { prev = false; }
      }
      if (!row.length && rnd() < 0.8) {
        var only = Math.floor(rnd() * (n - 1));
        row.push(only);
      }
      out.push(row);
    }
    return out;
  }

  function colX(i) { return ((i + 0.5) / state.count) * 1000; }
  function rowY(r) { return ((r + 1) / (rows.length + 1)) * H; }

  function pathPoints(start) {
    var pts = [{ x: colX(start), y: 0 }];
    var c = start;
    for (var r = 0; r < rows.length; r++) {
      var y = rowY(r);
      pts.push({ x: colX(c), y: y });
      if (rows[r].indexOf(c) !== -1) { c = c + 1; pts.push({ x: colX(c), y: y }); }
      else if (rows[r].indexOf(c - 1) !== -1) { c = c - 1; pts.push({ x: colX(c), y: y }); }
    }
    pts.push({ x: colX(c), y: H });
    return { points: pts, end: c };
  }

  /* ---------- 그리기 ---------- */
  function drawLadder() {
    rows = buildRungs(state.seed, state.count);
    var svg = el.svg;
    svg.innerHTML = '';
    var ns = 'http://www.w3.org/2000/svg';

    for (var i = 0; i < state.count; i++) {
      var ln = document.createElementNS(ns, 'line');
      ln.setAttribute('x1', colX(i)); ln.setAttribute('x2', colX(i));
      ln.setAttribute('y1', 0); ln.setAttribute('y2', H);
      ln.setAttribute('class', 'line');
      ln.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.appendChild(ln);
    }
    for (var r = 0; r < rows.length; r++) {
      for (var k = 0; k < rows[r].length; k++) {
        var g = rows[r][k];
        var rung = document.createElementNS(ns, 'line');
        rung.setAttribute('x1', colX(g)); rung.setAttribute('x2', colX(g + 1));
        rung.setAttribute('y1', rowY(r)); rung.setAttribute('y2', rowY(r));
        rung.setAttribute('class', 'rung');
        rung.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(rung);
      }
    }
  }

  function renderLabels() {
    el.labelsTop.innerHTML = '';
    el.labelsBottom.innerHTML = '';
    var narrow = window.innerWidth < 720;
    var useIndex = narrow && state.count > 7;
    for (var i = 0; i < state.count; i++) {
      var t = document.createElement('button');
      t.type = 'button';
      t.className = 'lb';
      t.setAttribute('data-col', i);
      t.title = state.names[i] || ('#' + (i + 1));
      t.textContent = useIndex ? String(i + 1) : (state.names[i] || ('#' + (i + 1)));
      if (useIndex) t.setAttribute('aria-label', state.names[i] || ('#' + (i + 1)));
      t.addEventListener('click', function (e) {
        var idx = parseInt(e.currentTarget.getAttribute('data-col'), 10);
        playOne(idx);
      });
      el.labelsTop.appendChild(t);

      var b = document.createElement('span');
      b.className = 'lb';
      b.setAttribute('data-col', i);
      b.title = state.results[i] || '';
      b.textContent = state.results[i] || '';
      el.labelsBottom.appendChild(b);
    }
    el.labelsBottom.classList.toggle('wrap', useIndex);
    if (el.hint) {
      el.hint.textContent = window.PT.t(useIndex ? 'ladder.hint.tapIndex' : 'ladder.hint.tap');
    }
  }

  function renderEditor() {
    el.editor.innerHTML = '';
    for (var i = 0; i < state.count; i++) {
      var row = document.createElement('div');
      row.className = 'editor-row';

      var idx = document.createElement('span');
      idx.className = 'idx';
      idx.textContent = String(i + 1);

      var name = document.createElement('input');
      name.className = 'input';
      name.type = 'text';
      name.value = state.names[i] || '';
      name.maxLength = 24;
      name.setAttribute('data-col', i);
      name.setAttribute('aria-label', window.PT.t('ladder.editor.name') + ' ' + (i + 1));
      name.addEventListener('input', function (e) {
        var c = parseInt(e.target.getAttribute('data-col'), 10);
        state.names[c] = e.target.value;
        var lbl = el.labelsTop.querySelector('[data-col="' + c + '"]');
        if (lbl) { lbl.textContent = e.target.value || ('#' + (c + 1)); lbl.title = e.target.value; }
        clearResults();
        persist();
      });

      var res = document.createElement('input');
      res.className = 'input';
      res.type = 'text';
      res.value = state.results[i] || '';
      res.maxLength = 24;
      res.setAttribute('data-col', i);
      res.setAttribute('aria-label', window.PT.t('ladder.editor.result') + ' ' + (i + 1));
      res.addEventListener('input', function (e) {
        var c = parseInt(e.target.getAttribute('data-col'), 10);
        state.results[c] = e.target.value;
        var lbl = el.labelsBottom.querySelector('[data-col="' + c + '"]');
        if (lbl) { lbl.textContent = e.target.value; lbl.title = e.target.value; }
        clearResults();
        persist();
      });

      row.appendChild(idx);
      row.appendChild(name);
      row.appendChild(res);
      el.editor.appendChild(row);
    }
  }

  function clearResults() {
    el.pairList.innerHTML = '';
    el.resultNote.hidden = false;
    pairOrder = [];
    el.svg.querySelectorAll('.trail').forEach(function (p) { p.remove(); });
    el.labelsBottom.querySelectorAll('.lb').forEach(function (b) { b.classList.remove('done', 'pulse'); });
  }

  function persist() {
    window.PT.save(KEY, state);
  }

  /* ---------- 애니메이션 ---------- */
  function playPath(start, duration) {
    return new Promise(function (resolve) {
      var info = pathPoints(start);
      var pts = info.points;
      var ns = 'http://www.w3.org/2000/svg';

      var d = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
      var path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'trail show');
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.style.stroke = PALETTE[start % PALETTE.length];
      path.style.opacity = '1';
      el.svg.appendChild(path);

      // SVG viewBox 좌표 기준 누적 길이 (선과 러너 점이 정확히 일치하도록)
      var segs = [];
      var total = 0;
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i];
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var l = Math.sqrt(dx * dx + dy * dy);
        segs.push({ a: a, b: b, idx: i - 1, len: l, start: total });
        total += l;
      }

      var runner = el.runner;
      runner.classList.add('show');
      runner.style.background = PALETTE[start % PALETTE.length];

      var t0 = null;
      var dur = duration || 1350;

      function frame(ts) {
        if (t0 === null) t0 = ts;
        var t = Math.min(1, (ts - t0) / dur);
        var dist = t * total;
        var seg = segs[segs.length - 1];
        for (var s = 0; s < segs.length; s++) {
          if (dist <= segs[s].start + segs[s].len) { seg = segs[s]; break; }
        }
        var local = seg.len === 0 ? 1 : Math.min(1, (dist - seg.start) / seg.len);
        var x = seg.a.x + (seg.b.x - seg.a.x) * local;
        var y = seg.a.y + (seg.b.y - seg.a.y) * local;
        runner.style.left = (x / 1000 * 100) + '%';
        runner.style.top = (y / H * 100) + '%';

        var partial = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
        for (var k = 1; k <= seg.idx; k++) {
          partial += ' L ' + pts[k].x.toFixed(1) + ' ' + pts[k].y.toFixed(1);
        }
        partial += ' L ' + x.toFixed(1) + ' ' + y.toFixed(1);
        path.setAttribute('d', partial);

        if (t < 1) { requestAnimationFrame(frame); }
        else {
          runner.classList.remove('show');
          resolve(info.end);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  function addPair(start, end) {
    if (pairOrder.indexOf(start) !== -1) return;
    pairOrder.push(start);
    var chip = document.createElement('span');
    chip.className = 'pair';

    var from = document.createElement('span');
    from.className = 'from';
    from.textContent = state.names[start] || ('#' + (start + 1));

    var arr = document.createElement('span');
    arr.className = 'arr';
    arr.textContent = '→';

    var to = document.createElement('span');
    to.className = 'to';
    to.textContent = state.results[end] || ('#' + (end + 1));

    chip.appendChild(from); chip.appendChild(arr); chip.appendChild(to);
    el.pairList.appendChild(chip);

    var bottom = el.labelsBottom.querySelector('[data-col="' + end + '"]');
    if (bottom) { bottom.classList.add('done', 'pulse'); }
    el.resultNote.hidden = true;
  }

  function setBusy(on) {
    animating = on;
    [el.playAll, el.shuffle, el.reset, el.share].forEach(function (b) { if (b) b.disabled = on; });
    el.labelsTop.querySelectorAll('.lb').forEach(function (b) { b.disabled = on; });
  }

  function playOne(index) {
    if (animating) return;
    clearResults();
    setBusy(true);
    ensureStageVisible();
    playPath(index, 2800).then(function (end) {
      addPair(index, end);
      setBusy(false);
    });
  }

  function ensureStageVisible() {
    var stage = document.querySelector('.ladder-stage');
    if (!stage) return;
    var r = stage.getBoundingClientRect();
    if (r.top < 74 || r.bottom > window.innerHeight) {
      window.scrollTo({ top: r.top + window.scrollY - 78, behavior: 'smooth' });
    }
  }

  function playAll() {
    if (animating) return;
    clearResults();
    setBusy(true);
    ensureStageVisible();
    var dur = state.count > 6 ? 1200 : 1800;
    var i = 0;
    function next() {
      if (i >= state.count) { setBusy(false); return; }
      var start = i++;
      playPath(start, dur).then(function (end) {
        addPair(start, end);
        if (i >= state.count) setBusy(false);
        else setTimeout(next, 90);
      });
    }
    next();
  }

  /* ---------- 상태 ---------- */
  function normalize(s) {
    if (!s || typeof s !== 'object') return null;
    var n = window.PT.clamp(parseInt(s.count, 10) || 4, MIN, MAX);
    var names = [], results = [];
    for (var i = 0; i < n; i++) {
      names.push(typeof (s.names || [])[i] === 'string' ? s.names[i] : '');
      results.push(typeof (s.results || [])[i] === 'string' ? s.results[i] : '');
    }
    return { count: n, names: names, results: results, seed: (parseInt(s.seed, 10) || newSeed()) >>> 0 };
  }

  function applyState(s) {
    state = s;
    el.countVal.textContent = String(state.count);
    el.minus.disabled = state.count <= MIN;
    el.plus.disabled = state.count >= MAX;
    renderEditor();
    renderLabels();
    clearResults();
    drawLadder();
    persist();
  }

  function setCount(n) {
    n = window.PT.clamp(n, MIN, MAX);
    if (n === state.count) return;
    while (state.names.length < n) {
      state.names.push(lang() === 'ko' ? '참가자 ' + (state.names.length + 1) : 'Player ' + (state.names.length + 1));
      state.results.push(lang() === 'ko' ? '결과 ' + (state.results.length + 1) : 'Option ' + (state.results.length + 1));
    }
    state.count = n;
    state.names = state.names.slice(0, n);
    state.results = state.results.slice(0, n);
    applyState(state);
  }

  function share() {
    var url = window.PT.shareUrl({ d: window.PT.encode({ count: state.count, names: state.names, results: state.results, seed: state.seed }) });
    window.PT.copy(url);
    window.PT.toast(window.PT.t('toast.shareCopied'));
  }

  /* ---------- 초기화 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      svg: document.getElementById('ladderSvg'),
      runner: document.getElementById('runner'),
      labelsTop: document.getElementById('labelsTop'),
      labelsBottom: document.getElementById('labelsBottom'),
      editor: document.getElementById('editor'),
      countVal: document.getElementById('countVal'),
      minus: document.getElementById('minusBtn'),
      plus: document.getElementById('plusBtn'),
      presetRow: document.getElementById('presetRow'),
      playAll: document.getElementById('playAllBtn'),
      shuffle: document.getElementById('shuffleBtn'),
      reset: document.getElementById('resetBtn'),
      share: document.getElementById('shareBtn'),
      pairList: document.getElementById('pairList'),
      resultNote: document.getElementById('resultNote'),
      hint: document.getElementById('ladderHint')
    };
    el.pairList.setAttribute('aria-live', 'polite');

    var fromUrl = null;
    var q = new URLSearchParams(location.search).get('d');
    if (q) fromUrl = normalize(window.PT.decode(q));

    var initial = fromUrl || normalize(window.PT.load(KEY, null)) || clonePreset('lunch');
    applyState(initial);

    el.minus.addEventListener('click', function () { setCount(state.count - 1); });
    el.plus.addEventListener('click', function () { setCount(state.count + 1); });

    el.presetRow.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-preset');
        el.presetRow.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
        btn.classList.add('active');
        applyState(clonePreset(key));
      });
    });

    el.playAll.addEventListener('click', playAll);
    el.shuffle.addEventListener('click', function () {
      if (animating) return;
      state.seed = newSeed();
      clearResults();
      drawLadder();
      persist();
    });
    el.share.addEventListener('click', share);
    el.reset.addEventListener('click', function () {
      if (animating) return;
      window.PT.clear(KEY);
      el.presetRow.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      applyState(clonePreset('lunch'));
    });

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { renderLabels(); }, 250);
    });

    // 언어 변경 시 편집기 라벨/플레이스홀더 갱신
    document.addEventListener('pt:lang', function () {
      var tops = el.labelsTop.querySelectorAll('.lb');
      var bots = el.labelsBottom.querySelectorAll('.lb');
      for (var i = 0; i < state.count; i++) {
        if (tops[i]) { tops[i].setAttribute('aria-label', (state.names[i] || '') + ' ' + i); }
        if (bots[i]) { bots[i].setAttribute('aria-label', (state.results[i] || '')); }
      }
    });
  });

  window.__PT_LADDER__ = {
    getState: function () { return state; },
    getRows: function () { return rows; },
    mapping: function () {
      var m = [];
      for (var i = 0; i < state.count; i++) m.push(pathPoints(i).end);
      return m;
    }
  };
})();
