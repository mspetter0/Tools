/* ==========================================================================
   랜덤 뽑기 — 돌림판 룰렛 / 제비뽑기 / 팀 나누기
   ========================================================================== */
(function () {
  'use strict';

  var WKEY = 'pt.random.wheel.v1';
  var DKEY = 'pt.random.draw.v1';
  var TKEY = 'pt.random.team.v1';
  var MAX_ITEMS = 20;

  var COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6',
                '#14b8a6', '#ef4444', '#3b82f6', '#84cc16', '#f97316', '#06b6d4'];

  var PRESETS = {
    ko: {
      lunch: ['김치찌개', '된장찌개', '짜장면', '짬뽕', '돈까스', '김밥', '샐러드', '떡볶이'],
      penalty: ['노래 한 곡', '설거지', '커피 쏘기', '애교 3종', '물 한 잔 원샷', '다음 발표'],
      speaker: ['민수', '지은', '도윤', '서연', '하늘', '준호']
    },
    en: {
      lunch: ['Kimchi stew', 'Soybean stew', 'Jajangmyeon', 'Jjamppong', 'Pork cutlet', 'Gimbap', 'Salad', 'Tteokbokki'],
      penalty: ['Sing a song', 'Do the dishes', 'Buy coffee', 'Three aegyo', 'Water challenge', 'Next presenter'],
      speaker: ['Alex', 'Jamie', 'Robin', 'Sam', 'Noah', 'Mia']
    }
  };

  var wheel = { items: [], rotation: 0, winner: null };
  var draw = { min: 1, max: 45, count: 6, unique: true, history: [] };
  var team = { names: [], count: 2, last: null };

  var el = {};
  var spinning = false;

  function lang() { return window.PT.getLang(); }
  function presetSet() { return PRESETS[lang()] || PRESETS.ko; }

  /* ====================== 돌림판 ====================== */
  function drawWheel() {
    var canvas = el.canvas;
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var W = canvas.width, ctxH = canvas.height;
    var cx = W / 2, cy = ctxH / 2, R = W / 2 - 10;
    ctx.clearRect(0, 0, W, ctxH);

    var items = wheel.items;
    var n = items.length;

    if (n < 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = '#eef0f7';
      ctx.fill();
      ctx.fillStyle = '#98a1b4';
      ctx.font = '600 24px "Noto Sans KR", "Noto Sans CJK KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(window.PT.getLang() === 'ko' ? '항목을 입력하세요' : 'Add some items', cx, cy);
      return;
    }

    var seg = (Math.PI * 2) / n;
    for (var i = 0; i < n; i++) {
      var a0 = wheel.rotation + i * seg;
      var a1 = a0 + seg;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length];
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,.92)';
      ctx.stroke();

      var mid = a0 + seg / 2;
      var norm = ((mid % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      var flip = norm > Math.PI / 2 && norm < Math.PI * 1.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid + (flip ? Math.PI : 0));
      ctx.textAlign = flip ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      var fs = n > 14 ? 17 : n > 9 ? 20 : n > 6 ? 23 : 26;
      ctx.font = '700 ' + fs + 'px "Noto Sans KR", "Noto Sans CJK KR", sans-serif';
      var label = items[i];
      var maxChars = n > 12 ? 6 : n > 7 ? 8 : 10;
      if (label.length > maxChars) label = label.slice(0, maxChars) + '…';
      ctx.fillText(label, flip ? -(R - 22) : (R - 22), 0);
      ctx.restore();
    }

    // 중심
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#e3e7f0';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#312e81';
    ctx.fill();
  }

  function easeOutQuart(t) { return 1 - Math.pow(1 - t, 4); }

  function spin() {
    if (spinning) return;
    var items = wheel.items;
    if (items.length < 2) { window.PT.toast(window.PT.t('random.wheel.needTwo')); return; }
    if (items.length > MAX_ITEMS) { window.PT.toast(window.PT.t('random.wheel.max')); return; }

    spinning = true;
    el.spinBtn.disabled = true;
    el.spinBtn.textContent = window.PT.t('random.wheel.spinning');
    el.spinResult.classList.remove('win');
    el.spinResult.textContent = window.PT.t('random.wheel.spinning');

    var n = items.length;
    var seg = (Math.PI * 2) / n;
    var winner = window.PT.randomInt(n);
    var offset = (window.PT.randomInt(100) / 100 - 0.5) * seg * 0.7;
    var want = -Math.PI / 2 - (winner * seg + seg / 2) + offset;
    var turns = 5 + window.PT.randomInt(3);
    var start = wheel.rotation;
    var k = Math.ceil((start + turns * Math.PI * 2 - want) / (Math.PI * 2));
    var target = want + k * Math.PI * 2;
    var t0 = null;
    var dur = 4200;

    function frame(ts) {
      if (t0 === null) t0 = ts;
      var t = Math.min(1, (ts - t0) / dur);
      wheel.rotation = start + (target - start) * (t < 1 ? easeOutQuart(t) : 1);
      drawWheel();
      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        spinning = false;
        wheel.winner = winner;
        el.spinBtn.disabled = false;
        el.spinBtn.textContent = window.PT.t('random.wheel.spin');
        el.spinResult.textContent = window.PT.t('random.wheel.winner') + ' ' + items[winner];
        el.spinResult.classList.add('win');
      }
    }
    requestAnimationFrame(frame);
  }

  function renderItemCount() {
    var n = wheel.items.length;
    el.itemCount.textContent = window.PT.t('random.wheel.count', { n: n });
    el.itemCount.style.color = n > MAX_ITEMS ? '#dc2626' : '';
  }

  function syncWheelFromTextarea() {
    wheel.items = el.wheelItems.value.split('\n').map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
    renderItemCount();
    drawWheel();
    window.PT.save(WKEY, { items: wheel.items });
  }

  /* ====================== 제비뽑기 ====================== */
  function numbers(min, max) {
    var a = [];
    for (var i = min; i <= max; i++) a.push(i);
    return a;
  }

  function runDraw() {
    var min = Math.floor(window.PT.num(el.drawMin.value));
    var max = Math.floor(window.PT.num(el.drawMax.value));
    var count = Math.floor(window.PT.num(el.drawCount.value));
    var unique = el.drawUnique.checked;

    if (min > max) { window.PT.toast(window.PT.t('random.draw.rangeError')); return; }
    if (count < 1) { window.PT.toast(window.PT.t('random.draw.countError')); return; }
    if (max - min > 100000) { window.PT.toast(window.PT.t('random.draw.rangeError')); return; }

    var pool = numbers(min, max);
    if (unique) {
      pool = pool.filter(function (v) { return draw.history.indexOf(v) === -1; });
      if (pool.length < count) { window.PT.toast(window.PT.t('random.draw.exhausted')); return; }
    }
    var picked = [];
    for (var i = 0; i < count; i++) {
      if (unique) {
        var idx = window.PT.randomInt(pool.length);
        picked.push(pool[idx]);
        pool.splice(idx, 1);
      } else {
        picked.push(min + window.PT.randomInt(max - min + 1));
      }
    }
    picked.sort(function (a, b) { return a - b; });
    draw.min = min; draw.max = max; draw.count = count; draw.unique = unique;
    draw.history = draw.history.concat(picked);
    renderDraw();
    saveDraw();
  }

  function renderDraw() {
    el.drawHistory.innerHTML = '';
    draw.history.forEach(function (v, i) {
      var b = document.createElement('span');
      b.className = 'ball';
      b.textContent = v;
      b.style.animationDelay = Math.min(i, 12) * 18 + 'ms';
      el.drawHistory.appendChild(b);
    });
    el.drawEmpty.hidden = draw.history.length > 0;
    el.drawHistory.hidden = draw.history.length === 0;
  }

  function saveDraw() {
    window.PT.save(DKEY, { min: draw.min, max: draw.max, count: draw.count, unique: draw.unique, history: draw.history });
  }

  /* ====================== 팀 나누기 ====================== */
  function fillTeamSelect() {
    var sel = el.teamSelect;
    sel.innerHTML = '';
    for (var i = 2; i <= 6; i++) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = window.PT.t('random.team.teamName', { n: i });
      if (i === team.count) o.selected = true;
      sel.appendChild(o);
    }
  }

  function splitTeams() {
    var names = el.teamNames.value.split('\n').map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
    if (names.length < 2) { window.PT.toast(window.PT.t('random.team.needNames')); return; }
    var teamCount = Math.min(parseInt(el.teamSelect.value, 10) || 2, names.length);
    team.count = teamCount;
    team.names = names;
    var shuffled = window.PT.shuffle(names);
    var groups = [];
    for (var i = 0; i < teamCount; i++) groups.push([]);
    shuffled.forEach(function (nm, i) { groups[i % teamCount].push(nm); });
    team.last = groups;
    renderTeams();
    window.PT.save(TKEY, { names: team.names, count: team.count });
  }

  function renderTeams() {
    el.teamGrid.innerHTML = '';
    if (!team.last) {
      el.teamEmpty.hidden = false;
      el.teamGrid.hidden = true;
      return;
    }
    el.teamEmpty.hidden = true;
    el.teamGrid.hidden = false;
    team.last.forEach(function (members, i) {
      var card = document.createElement('div');
      card.className = 'team-card';
      var h = document.createElement('h4');
      var name = document.createElement('span');
      name.textContent = window.PT.t('random.team.teamName', { n: i + 1 });
      var cnt = document.createElement('span');
      cnt.className = 'cnt';
      cnt.textContent = lang() === 'ko' ? members.length + '명' : String(members.length);
      h.appendChild(name); h.appendChild(cnt);
      var ul = document.createElement('ul');
      members.forEach(function (m) {
        var li = document.createElement('li');
        li.textContent = m;
        ul.appendChild(li);
      });
      card.appendChild(h);
      card.appendChild(ul);
      el.teamGrid.appendChild(card);
    });
  }

  function copyTeams() {
    if (!team.last) { window.PT.toast(window.PT.t('random.team.empty')); return; }
    var lines = team.last.map(function (members, i) {
      return window.PT.t('random.team.teamName', { n: i + 1 }) + ': ' + members.join(', ');
    });
    window.PT.copy(lines.join('\n'));
  }

  /* ====================== 초기화 ====================== */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      canvas: document.getElementById('wheelCanvas'),
      spinBtn: document.getElementById('spinBtn'),
      spinResult: document.getElementById('spinResult'),
      wheelCopyBtn: document.getElementById('wheelCopyBtn'),
      wheelItems: document.getElementById('wheelItems'),
      itemCount: document.getElementById('itemCount'),
      wheelPresets: document.getElementById('wheelPresets'),
      drawMin: document.getElementById('drawMin'),
      drawMax: document.getElementById('drawMax'),
      drawCount: document.getElementById('drawCount'),
      drawUnique: document.getElementById('drawUnique'),
      drawBtn: document.getElementById('drawBtn'),
      drawClearBtn: document.getElementById('drawClearBtn'),
      drawHistory: document.getElementById('drawHistory'),
      drawEmpty: document.getElementById('drawEmpty'),
      teamNames: document.getElementById('teamNames'),
      teamSelect: document.getElementById('teamCountSelect'),
      teamSplitBtn: document.getElementById('teamSplitBtn'),
      teamCopyBtn: document.getElementById('teamCopyBtn'),
      teamGrid: document.getElementById('teamGrid'),
      teamEmpty: document.getElementById('teamEmpty')
    };

    // 돌림판
    var savedWheel = window.PT.load(WKEY, null);
    var defaultItems = presetSet().lunch;
    wheel.items = (savedWheel && Array.isArray(savedWheel.items) && savedWheel.items.length) ? savedWheel.items : defaultItems.slice();
    el.wheelItems.value = wheel.items.join('\n');
    renderItemCount();
    drawWheel();

    el.wheelItems.addEventListener('input', syncWheelFromTextarea);
    el.spinBtn.addEventListener('click', spin);
    el.wheelCopyBtn.addEventListener('click', function () {
      if (wheel.winner === null) { window.PT.toast(window.PT.t('random.wheel.resultIdle')); return; }
      window.PT.copy(wheel.items[wheel.winner]);
    });
    el.wheelPresets.querySelectorAll('[data-wpreset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-wpreset');
        var items = (presetSet()[key] || presetSet().lunch).slice();
        el.wheelItems.value = items.join('\n');
        el.wheelPresets.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
        btn.classList.add('active');
        wheel.winner = null;
        el.spinResult.classList.remove('win');
        el.spinResult.textContent = window.PT.t('random.wheel.resultIdle');
        syncWheelFromTextarea();
      });
    });

    // 제비뽑기
    var savedDraw = window.PT.load(DKEY, null);
    if (savedDraw) {
      draw.min = Number(savedDraw.min) || 1;
      draw.max = Number(savedDraw.max) || 45;
      draw.count = Number(savedDraw.count) || 6;
      draw.unique = savedDraw.unique !== false;
      draw.history = Array.isArray(savedDraw.history) ? savedDraw.history.filter(function (v) { return typeof v === 'number'; }) : [];
    }
    el.drawMin.value = String(draw.min);
    el.drawMax.value = String(draw.max);
    el.drawCount.value = String(draw.count);
    el.drawUnique.checked = draw.unique;
    renderDraw();

    el.drawBtn.addEventListener('click', runDraw);
    el.drawClearBtn.addEventListener('click', function () {
      draw.history = [];
      renderDraw();
      saveDraw();
    });
    [el.drawMin, el.drawMax, el.drawCount].forEach(function (inp) {
      inp.addEventListener('change', function () {
        draw.min = Math.floor(window.PT.num(el.drawMin.value));
        draw.max = Math.floor(window.PT.num(el.drawMax.value));
        draw.count = Math.floor(window.PT.num(el.drawCount.value));
        saveDraw();
      });
    });
    el.drawUnique.addEventListener('change', function () { draw.unique = el.drawUnique.checked; saveDraw(); });

    // 팀 나누기
    var savedTeam = window.PT.load(TKEY, null);
    var defaultNames = presetSet().speaker;
    team.names = (savedTeam && Array.isArray(savedTeam.names) && savedTeam.names.length) ? savedTeam.names : defaultNames.slice();
    team.count = (savedTeam && Number(savedTeam.count)) || 2;
    el.teamNames.value = team.names.join('\n');
    fillTeamSelect();
    renderTeams();

    el.teamSplitBtn.addEventListener('click', splitTeams);
    el.teamCopyBtn.addEventListener('click', copyTeams);
    el.teamSelect.addEventListener('change', function () {
      team.count = parseInt(el.teamSelect.value, 10) || 2;
      window.PT.save(TKEY, { names: team.names, count: team.count });
    });
    el.teamNames.addEventListener('input', function () {
      team.names = el.teamNames.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
      window.PT.save(TKEY, { names: team.names, count: team.count });
    });

    // 탭
    window.PT.initTabs(document, function (id) {
      if (id === 'wheel') drawWheel();
      if (id === 'team') fillTeamSelect();
    });

    // 언어 변경
    document.addEventListener('pt:lang', function () {
      drawWheel();
      fillTeamSelect();
      renderTeams();
      renderItemCount();
      if (!spinning) {
        el.spinBtn.textContent = window.PT.t('random.wheel.spin');
        if (wheel.winner !== null && wheel.items[wheel.winner]) {
          el.spinResult.textContent = window.PT.t('random.wheel.winner') + ' ' + wheel.items[wheel.winner];
        } else {
          el.spinResult.textContent = window.PT.t('random.wheel.resultIdle');
        }
      }
    });
  });

  window.__PT_RANDOM__ = { wheel: wheel, draw: draw, team: team, spin: spin, runDraw: runDraw, splitTeams: splitTeams };
})();
