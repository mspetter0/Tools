/* ==========================================================================
   팀 나누기 / 조 짜기 — 팀 수·팀당 인원, 실력 점수 밸런스, 리더 분산, 카톡 복사
   입력 형식: 한 줄에 한 명. "이름 7"(점수), "*이름"(리더/조장) 지원
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.team.v1';
  var MAX_PEOPLE = 200;
  var TEAM_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
  var COLOR_EMOJI = ['🔴', '🔵', '🟢', '🟡', '🟣', '🩷', '🩵', '🟠', '🔷', '🟩'];

  var state = { text: '', mode: 'count', n: 2, balance: true, leaders: true, naming: 'num', result: null };
  var el = {};

  function t(k, v) { return window.PT.t(k, v); }

  /* ---------- 입력 해석 ---------- */
  function parse(text) {
    var out = [];
    String(text || '').split(/\r?\n|,/).forEach(function (line) {
      var s = line.replace(/\s+/g, ' ').trim();
      if (!s) return;
      var leader = false;
      if (s.charAt(0) === '*') { leader = true; s = s.slice(1).trim(); }
      var score = null;
      var m = s.match(/^(.*?)[\s:\/]+(-?\d+(?:\.\d+)?)$/);
      if (m && m[1].trim()) { s = m[1].trim(); score = Number(m[2]); }
      if (!s) return;
      out.push({ name: s.slice(0, 30), score: score, leader: leader });
    });
    return out.slice(0, MAX_PEOPLE);
  }

  function teamCount(people) {
    var n = Math.max(1, Math.floor(Number(state.n) || 1));
    var k = state.mode === 'size' ? Math.ceil(people.length / n) : n;
    return Math.max(1, Math.min(k, people.length));
  }

  /* ---------- 나누기 ---------- */
  function split(people, k) {
    var teams = [];
    for (var i = 0; i < k; i++) teams.push({ members: [], total: 0 });
    var hasScore = people.some(function (p) { return p.score !== null; });
    var useBalance = state.balance && hasScore;
    var avg = 0;
    if (hasScore) {
      var scored = people.filter(function (p) { return p.score !== null; });
      avg = scored.reduce(function (s, p) { return s + p.score; }, 0) / scored.length;
    }
    function sc(p) { return p.score !== null ? p.score : avg; }
    function add(ti, p) { teams[ti].members.push(p); teams[ti].total += sc(p); }

    var pool = window.PT.shuffle(people);
    var leaders = state.leaders ? pool.filter(function (p) { return p.leader; }) : [];
    var rest = pool.filter(function (p) { return leaders.indexOf(p) === -1; });

    // 1) 리더를 팀마다 한 명씩 먼저 배치
    var order = window.PT.shuffle(teams.map(function (_, i) { return i; }));
    leaders.forEach(function (p, i) {
      if (i < k) add(order[i], p); else rest.push(p);
    });

    // 2) 나머지: 밸런스면 점수 높은 순으로, 인원이 가장 적은 팀 중 합계가 가장 낮은 팀에 배치
    if (useBalance) rest.sort(function (a, b) { return sc(b) - sc(a); });   // shuffle 뒤 정렬 → 동점은 무작위
    rest.forEach(function (p) {
      var minCount = Math.min.apply(null, teams.map(function (tm) { return tm.members.length; }));
      var cands = [];
      teams.forEach(function (tm, i) { if (tm.members.length === minCount) cands.push(i); });
      var pick;
      if (useBalance) {
        pick = cands.reduce(function (best, i) { return teams[i].total < teams[best].total ? i : best; }, cands[0]);
      } else {
        pick = cands[window.PT.randomInt(cands.length)];
      }
      add(pick, p);
    });
    return teams.map(function (tm) {
      return { m: tm.members.map(function (p) { return [p.name, p.score, p.leader ? 1 : 0]; }) };
    });
  }

  function teamName(i) {
    if (state.naming === 'alpha') return t('team.name.alpha', { x: String.fromCharCode(65 + (i % 26)) });
    if (state.naming === 'color') return COLOR_EMOJI[i % COLOR_EMOJI.length] + ' ' + t('team.color.' + (i % 10));
    return t('team.name.num', { n: i + 1 });
  }

  /* ---------- 표시 ---------- */
  function renderCount() {
    var people = parse(el.names.value);
    var k = people.length ? teamCount(people) : 0;
    el.count.textContent = t('team.count', { n: people.length, k: k });
  }

  function render() {
    var r = state.result;
    el.out.innerHTML = '';
    el.empty.hidden = !!(r && r.length);
    el.summary.textContent = '';
    if (!r || !r.length) return;
    var total = 0;
    var anyScore = false;
    r.forEach(function (tm, i) {
      var card = document.createElement('div');
      card.className = 'tm-card';
      card.style.setProperty('--tc', TEAM_COLORS[i % TEAM_COLORS.length]);
      var h = document.createElement('h3');
      var nm = document.createElement('span');
      nm.textContent = teamName(i);
      var sm = document.createElement('small');
      var sum = 0, has = false;
      tm.m.forEach(function (p) { if (p[1] !== null && p[1] !== undefined) { sum += p[1]; has = true; } });
      if (has) anyScore = true;
      sm.textContent = t('team.members', { n: tm.m.length }) + (has ? ' · ' + t('team.sum', { s: window.PT.fmt(sum) }) : '');
      h.appendChild(nm); h.appendChild(sm);
      var ol = document.createElement('ol');
      tm.m.forEach(function (p) {
        var li = document.createElement('li');
        if (p[2]) li.className = 'leader';
        li.textContent = (p[2] ? '👑 ' : '') + p[0];
        if (p[1] !== null && p[1] !== undefined) {
          var lv = document.createElement('span');
          lv.className = 'lv';
          lv.textContent = '(' + window.PT.fmt(p[1]) + ')';
          li.appendChild(lv);
        }
        ol.appendChild(li);
      });
      total += tm.m.length;
      card.appendChild(h); card.appendChild(ol);
      el.out.appendChild(card);
    });
    el.summary.textContent = t('team.summary', { n: total, k: r.length }) + (anyScore && state.balance ? ' · ' + t('team.balanced') : '');
  }

  function run() {
    var people = parse(el.names.value);
    if (people.length < 2) { window.PT.toast(t('team.needTwo')); return; }
    var k = teamCount(people);
    if (k < 2) { window.PT.toast(t('team.needTeams')); return; }
    state.result = split(people, k);
    save();
    render();
    el.out.scrollIntoView && el.out.getBoundingClientRect().top > window.innerHeight && el.out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function save() {
    state.text = el.names.value.slice(0, 6000);
    window.PT.save(KEY, state);
  }

  /* ---------- 공유 · 복사 ---------- */
  function shareUrl() {
    return window.PT.shareUrl({ d: window.PT.encode({
      x: el.names.value.slice(0, 1500), mo: state.mode, n: state.n, b: state.balance ? 1 : 0,
      l: state.leaders ? 1 : 0, nm: state.naming, r: state.result
    }) });
  }
  function copyText() {
    var r = state.result;
    if (!r || !r.length) return null;
    var total = r.reduce(function (s, tm) { return s + tm.m.length; }, 0);
    var lines = ['[' + t('team.copy.title') + '] ' + t('team.summary', { n: total, k: r.length })];
    r.forEach(function (tm, i) {
      lines.push(teamName(i) + ' (' + t('team.members', { n: tm.m.length }) + '): ' +
        tm.m.map(function (p) { return (p[2] ? '👑' : '') + p[0]; }).join(', '));
    });
    lines.push('');
    lines.push(shareUrl());
    return lines.join('\n');
  }

  function syncControls() {
    el.n.value = String(state.n);
    el.balance.checked = state.balance;
    el.leaders.checked = state.leaders;
    el.naming.value = state.naming;
    document.querySelectorAll('[data-tmode]').forEach(function (b) {
      var on = b.getAttribute('data-tmode') === state.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.nLabel.textContent = t(state.mode === 'size' ? 'team.n.size' : 'team.n.count');
  }

  function cleanResult(r) {
    if (!Array.isArray(r)) return null;
    var ok = r.every(function (tm) { return tm && Array.isArray(tm.m); });
    if (!ok) return null;
    return r.slice(0, 50).map(function (tm) {
      return { m: tm.m.slice(0, MAX_PEOPLE).map(function (p) {
        return [String(p[0] || '').slice(0, 30), (typeof p[1] === 'number' && isFinite(p[1])) ? p[1] : null, p[2] ? 1 : 0];
      }) };
    });
  }

  /* ---------- 시작 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      names: document.getElementById('tmNames'),
      count: document.getElementById('tmCount'),
      n: document.getElementById('tmN'),
      nLabel: document.getElementById('tmNLabel'),
      balance: document.getElementById('tmBalance'),
      leaders: document.getElementById('tmLeaders'),
      naming: document.getElementById('tmNaming'),
      run: document.getElementById('tmRun'),
      again: document.getElementById('tmAgain'),
      copy: document.getElementById('tmCopy'),
      sample: document.getElementById('tmSample'),
      clear: document.getElementById('tmClear'),
      out: document.getElementById('tmResult'),
      empty: document.getElementById('tmEmpty'),
      summary: document.getElementById('tmSummary')
    };
    if (!el.names) return;

    var saved = window.PT.load(KEY, null);
    if (saved && typeof saved === 'object') {
      state.text = typeof saved.text === 'string' ? saved.text : '';
      state.mode = saved.mode === 'size' ? 'size' : 'count';
      state.n = Math.max(1, Math.min(50, Math.floor(Number(saved.n) || 2)));
      state.balance = saved.balance !== false;
      state.leaders = saved.leaders !== false;
      state.naming = ['num', 'alpha', 'color'].indexOf(saved.naming) !== -1 ? saved.naming : 'num';
      state.result = cleanResult(saved.result);
    }
    var qs = new URLSearchParams(location.search);
    if (qs.get('d')) {
      var d = window.PT.decode(qs.get('d'));
      if (d && typeof d === 'object') {
        state.text = typeof d.x === 'string' ? d.x : state.text;
        state.mode = d.mo === 'size' ? 'size' : 'count';
        state.n = Math.max(1, Math.min(50, Math.floor(Number(d.n) || 2)));
        state.balance = !!d.b;
        state.leaders = !!d.l;
        state.naming = ['num', 'alpha', 'color'].indexOf(d.nm) !== -1 ? d.nm : 'num';
        state.result = cleanResult(d.r);
      }
    }
    if (!state.text) state.text = t('team.sample');
    el.names.value = state.text;
    syncControls();

    el.names.addEventListener('input', function () { renderCount(); save(); });
    el.n.addEventListener('input', function () {
      var v = Math.floor(Number(el.n.value));
      if (isFinite(v) && v >= 1) state.n = Math.min(50, v);
      renderCount(); save();
    });
    el.balance.addEventListener('change', function () { state.balance = el.balance.checked; save(); render(); });
    el.leaders.addEventListener('change', function () { state.leaders = el.leaders.checked; save(); });
    el.naming.addEventListener('change', function () { state.naming = el.naming.value; save(); render(); });
    document.querySelectorAll('[data-tmode]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.mode = b.getAttribute('data-tmode');
        if (state.mode === 'size' && state.n < 2) state.n = 2;
        syncControls(); renderCount(); save();
      });
    });
    el.run.addEventListener('click', run);
    el.again.addEventListener('click', run);
    el.copy.addEventListener('click', function () {
      var txt = copyText();
      if (!txt) { window.PT.toast(t('hub.noResult')); return; }
      window.PT.copy(txt);
    });
    el.sample.addEventListener('click', function () { el.names.value = t('team.sample'); renderCount(); save(); });
    el.clear.addEventListener('click', function () {
      el.names.value = ''; state.result = null; renderCount(); render(); save(); el.names.focus();
    });
    document.addEventListener('pt:lang', function () { syncControls(); renderCount(); render(); });

    renderCount();
    render();
    window.PT.registerTool && window.PT.registerTool({ copy: copyText, share: shareUrl });
  });

  window.__PT_TEAM__ = {
    parse: parse,
    getState: function () { return JSON.parse(JSON.stringify(state)); },
    run: function () { run(); return JSON.parse(JSON.stringify(state.result)); },
    copyText: function () { return copyText(); }
  };
})();
