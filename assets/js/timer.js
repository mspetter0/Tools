/* ==========================================================================
   타이머 · 뽀모도로 · 스톱워치
   ========================================================================== */
(function () {
  'use strict';

  var CIRC = 2 * Math.PI * 96;
  var SKEY = 'pt.timer.sound';
  var LKEY = 'pt.timer.last';   // 마지막으로 고른 타이머 시간(ms) — 새로고침해도 유지

  var T = { total: 600000, remain: 600000, running: false, endAt: 0 };
  var P = { phase: 'focus', total: 1500000, remain: 1500000, running: false, endAt: 0, sessions: 0 };
  var S = { elapsed: 0, running: false, startAt: 0, laps: [] };

  var mode = 'timer';
  var sound = 'bell';
  var ticker = null;
  var actx = null;
  var el = {};

  var PHASE_MIN = { focus: 25, break: 5, longBreak: 15 };

  function now() { return (window.performance && performance.now()) ? performance.now() : Date.now(); }
  function t(k, v) { return window.PT.t(k, v); }
  function ko() { return window.PT.getLang() === 'ko'; }

  /* ---------- 시간 표기 ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function fmtCountdown(ms) {
    var s = Math.ceil(Math.max(0, ms) / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(sec) : pad(m) + ':' + pad(sec);
  }

  function fmtStopwatch(ms) {
    var v = Math.max(0, ms);
    var m = Math.floor(v / 60000);
    var s = Math.floor((v % 60000) / 1000);
    var cs = Math.floor((v % 1000) / 10);
    return pad(m) + ':' + pad(s) + '.' + pad(cs);
  }

  function fmtLap(ms) {
    var v = Math.max(0, ms);
    var m = Math.floor(v / 60000);
    var s = Math.floor((v % 60000) / 1000);
    var cs = Math.floor((v % 1000) / 10);
    return pad(m) + ':' + pad(s) + '.' + pad(cs);
  }

  function durLabel(ms) {
    var s = Math.round(ms / 1000);
    if (s >= 60 && s % 60 === 0) return (s / 60) + (ko() ? '분' : ' min');
    return s + (ko() ? '초' : ' sec');
  }

  /* ---------- 소리 ---------- */
  function ensureAudio() {
    if (!actx) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) actx = new AC();
      } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }
  }

  function tone(freq, delay, dur, type, peak) {
    if (!actx) return;
    var o = actx.createOscillator();
    var g = actx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    o.connect(g);
    g.connect(actx.destination);
    var start = actx.currentTime + delay;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  function chime() {
    if (sound === 'silent') return;
    ensureAudio();
    if (!actx) return;
    if (sound === 'bell') {
      [0, 0.55, 1.1].forEach(function (d) {
        tone(880, d, 0.9, 'sine', 0.5);
        tone(1320, d, 0.6, 'sine', 0.16);
      });
    } else {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, i * 0.17, 0.8, 'sine', 0.26);
      });
    }
  }

  /* ---------- 렌더 ---------- */
  function setRing(fraction) {
    var f = Math.max(0, Math.min(1, fraction));
    el.ring.style.strokeDasharray = CIRC;
    el.ring.style.strokeDashoffset = CIRC * (1 - f);
  }

  function phaseText() {
    if (mode === 'timer') {
      if (T.remain <= 0 && !T.running) return t('timer.phase.done');
      return T.running ? t('timer.phase.timer') : t('timer.phase.ready');
    }
    if (mode === 'pomo') return t('timer.phase.' + P.phase);
    return t('timer.phase.stopwatch');
  }

  function render() {
    var time, sub, dialClass = '';
    if (mode === 'timer') {
      time = fmtCountdown(T.remain);
      setRing(T.total > 0 ? T.remain / T.total : 0);
      if (T.remain <= 0 && !T.running) dialClass = 'done';
    } else if (mode === 'pomo') {
      time = fmtCountdown(P.remain);
      setRing(P.total > 0 ? P.remain / P.total : 0);
      if (P.phase !== 'focus') dialClass = 'break';
      if (P.remain <= 0 && !P.running) dialClass = 'done';
    } else {
      time = fmtStopwatch(S.elapsed);
      setRing((S.elapsed % 60000) / 60000);
    }
    el.time.textContent = time;
    sub = phaseText();
    if (mode === 'pomo') sub += ' · ' + P.sessions;
    el.phase.textContent = sub;
    el.dial.className = 'timer-dial' + (dialClass ? ' ' + dialClass : '');
    if (!el.time.textContent) el.time.textContent = '00:00';
  }

  function updateStartBtn() {
    var running = (mode === 'timer' && T.running) || (mode === 'pomo' && P.running) || (mode === 'stopwatch' && S.running);
    var hasProgress = (mode === 'timer' && T.remain < T.total && T.remain > 0) ||
                      (mode === 'pomo' && P.remain < P.total && P.remain > 0) ||
                      (mode === 'stopwatch' && S.elapsed > 0);
    el.start.textContent = running ? t('timer.pause') : (hasProgress ? t('timer.resume') : t('timer.start'));
    el.start.setAttribute('data-state', running ? 'running' : 'idle');
    el.lap.hidden = mode !== 'stopwatch';
  }

  function updateTitle() {
    if (!window.PT.titleLocked) return;
    var s;
    if (mode === 'timer') s = fmtCountdown(T.remain);
    else if (mode === 'pomo') s = fmtCountdown(P.remain);
    else s = fmtStopwatch(S.elapsed).slice(0, 5);
    document.title = t('timer.title.running', { t: s });
  }

  function lockTitle(on) {
    window.PT.titleLocked = !!on;
    if (!on) {
      var k = document.body.getAttribute('data-title-key');
      if (k) document.title = t(k);
    }
  }

  /* ---------- 진행 ---------- */
  function startTicker() {
    if (ticker) return;
    ticker = setInterval(tick, 200);
    tick();
  }
  function stopTicker() {
    if (ticker) { clearInterval(ticker); ticker = null; }
  }

  function tick() {
    var n = now();
    if (T.running) {
      T.remain = Math.max(0, T.endAt - n);
      if (T.remain <= 0) { finishTimer(); return; }
    }
    if (P.running) {
      P.remain = Math.max(0, P.endAt - n);
      if (P.remain <= 0) { finishPomo(); return; }
    }
    if (S.running) S.elapsed = Math.max(0, n - S.startAt);
    render();
    updateTitle();
    updateStartBtn();
  }

  function finishTimer() {
    T.running = false;
    T.remain = 0;
    stopTicker();
    render();
    updateStartBtn();
    document.title = t('timer.title.done');
    window.PT.titleLocked = true;
    chime();
    window.PT.toast(t('timer.finished'));
  }

  function finishPomo() {
    P.running = false;
    stopTicker();
    chime();
    window.PT.toast(t('timer.finished'));
    if (P.phase === 'focus') {
      P.sessions += 1;
      P.phase = (P.sessions % 4 === 0) ? 'longBreak' : 'break';
    } else {
      P.phase = 'focus';
    }
    P.total = PHASE_MIN[P.phase] * 60000;
    P.remain = P.total;
    window.PT.titleLocked = false;
    lockTitle(false);
    renderPomoMarks();
    render();
    updateStartBtn();
  }

  function start() {
    ensureAudio();
    if (mode === 'timer') {
      if (T.remain <= 0) T.remain = T.total;
      T.endAt = now() + T.remain;
      T.running = true;
    } else if (mode === 'pomo') {
      if (P.remain <= 0) P.remain = P.total;
      P.endAt = now() + P.remain;
      P.running = true;
    } else {
      S.startAt = now() - S.elapsed;
      S.running = true;
    }
    window.PT.titleLocked = true;
    startTicker();
    updateStartBtn();
    render();
  }

  function pause() {
    if (mode === 'timer' && T.running) {
      T.remain = Math.max(0, T.endAt - now());
      T.running = false;
    } else if (mode === 'pomo' && P.running) {
      P.remain = Math.max(0, P.endAt - now());
      P.running = false;
    } else if (mode === 'stopwatch' && S.running) {
      S.elapsed = Math.max(0, now() - S.startAt);
      S.running = false;
    }
    if (!T.running && !P.running && !S.running) stopTicker();
    lockTitle(false);
    render();
    updateStartBtn();
  }

  function pauseAll() {
    if (T.running) { T.remain = Math.max(0, T.endAt - now()); T.running = false; }
    if (P.running) { P.remain = Math.max(0, P.endAt - now()); P.running = false; }
    if (S.running) { S.elapsed = Math.max(0, now() - S.startAt); S.running = false; }
    stopTicker();
    lockTitle(false);
  }

  function reset() {
    if (mode === 'timer') {
      T.running = false; T.remain = T.total;
    } else if (mode === 'pomo') {
      P.running = false; P.remain = P.total;
    } else {
      S.running = false; S.elapsed = 0; S.startAt = 0; S.laps = [];
      renderLaps();
    }
    stopTicker();
    lockTitle(false);
    render();
    updateStartBtn();
  }

  /* ---------- 타이머 설정 ---------- */
  function setDuration(ms, keepPreset) {
    T.running = false;
    T.total = ms;
    T.remain = ms;
    window.PT.save(LKEY, ms);
    stopTicker();
    lockTitle(false);
    if (!keepPreset) {
      el.presetRow.querySelectorAll('.chip').forEach(function (c) {
        c.classList.toggle('active', parseInt(c.getAttribute('data-min'), 10) * 60000 === ms);
      });
    }
    var mins = Math.floor(ms / 60000);
    el.customH.value = String(Math.floor(mins / 60));
    el.customM.value = String(mins % 60);
    el.customS.value = String(Math.floor((ms % 60000) / 1000));
    render();
    updateStartBtn();
  }

  function localizePresets() {
    el.presetRow.querySelectorAll('.chip').forEach(function (c) {
      var m = parseInt(c.getAttribute('data-min'), 10);
      c.textContent = ko() ? m + '분' : m + ' min';
    });
  }

  /* ---------- 뽀모도로 ---------- */
  function renderPomoMarks() {
    el.pomoTrack.innerHTML = '';
    var filled = P.sessions % 4;
    if (filled === 0 && P.sessions > 0) filled = 4;
    for (var i = 0; i < 4; i++) {
      var d = document.createElement('span');
      d.className = 'pomo-dot' + (i < filled ? ' filled' : '');
      el.pomoTrack.appendChild(d);
    }
    el.pomoCount.textContent = t('timer.pomo.sessions', { n: P.sessions });
  }

  function setPhase(phase) {
    P.running = false;
    P.phase = phase;
    P.total = PHASE_MIN[phase] * 60000;
    P.remain = P.total;
    stopTicker();
    lockTitle(false);
    render();
    updateStartBtn();
  }

  /* ---------- 스톱워치 ---------- */
  function addLap() {
    if (!S.running && S.elapsed === 0) return;
    var prev = S.laps.length ? S.laps[0].total : 0;
    S.laps.unshift({ n: S.laps.length + 1, total: S.elapsed, split: S.elapsed - prev });
    renderLaps();
  }

  function renderLaps() {
    el.lapBody.innerHTML = '';
    S.laps.forEach(function (l) {
      var tr = document.createElement('tr');
      var td1 = document.createElement('td'); td1.textContent = String(l.n);
      var td2 = document.createElement('td'); td2.className = 'num'; td2.textContent = fmtLap(l.split);
      var td3 = document.createElement('td'); td3.className = 'num'; td3.textContent = fmtLap(l.total);
      tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3);
      el.lapBody.appendChild(tr);
    });
    var has = S.laps.length > 0;
    el.lapWrap.hidden = !has;
    el.lapEmpty.hidden = has;
  }

  /* ---------- 초기화 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      time: document.getElementById('timeDisplay'),
      phase: document.getElementById('phaseLabel'),
      dial: document.getElementById('dial'),
      ring: document.getElementById('ring'),
      start: document.getElementById('startBtn'),
      reset: document.getElementById('resetBtn'),
      lap: document.getElementById('lapBtn'),
      lapWrap: document.getElementById('lapWrap'),
      lapBody: document.getElementById('lapBody'),
      lapEmpty: document.getElementById('lapEmpty'),
      presetRow: document.getElementById('presetRow'),
      customH: document.getElementById('customH'),
      customM: document.getElementById('customM'),
      customS: document.getElementById('customS'),
      applyCustom: document.getElementById('applyCustom'),
      shareBtn: document.getElementById('shareTimer'),
      sound: document.getElementById('soundSelect'),
      pomoTrack: document.getElementById('pomoTrack'),
      pomoCount: document.getElementById('pomoCount'),
      nextPhase: document.getElementById('nextPhaseBtn')
    };

    // 저장된 알림음
    try {
      var s = localStorage.getItem(SKEY);
      if (s === 'bell' || s === 'chime' || s === 'silent') sound = s;
    } catch (e) {}
    el.sound.value = sound;
    el.sound.addEventListener('change', function () {
      sound = el.sound.value;
      try { localStorage.setItem(SKEY, sound); } catch (e) {}
      ensureAudio();
      if (sound !== 'silent') chime();
    });

    // URL 파라미터
    var q = new URLSearchParams(location.search);
    var qm = parseInt(q.get('m'), 10);
    var qs = parseInt(q.get('s'), 10);
    var qh = parseInt(q.get('h'), 10);
    var initial = null;
    if (!isNaN(qh) && qh > 0) initial = qh * 3600000 + (isNaN(qm) ? 0 : qm * 60000);
    else if (!isNaN(qm) && qm > 0) initial = qm * 60000;
    else if (!isNaN(qs) && qs > 0) initial = qs * 1000;

    localizePresets();
    if (initial) {
      setDuration(initial);
      window.PT.toast(t('timer.shared', { n: durLabel(initial) }));
    } else {
      var last = Number(window.PT.load(LKEY, 600000));
      setDuration(isFinite(last) && last >= 1000 && last <= 24 * 3600000 ? Math.round(last / 1000) * 1000 : 600000);
    }

    el.presetRow.querySelectorAll('.chip').forEach(function (c) {
      c.addEventListener('click', function () {
        setDuration(parseInt(c.getAttribute('data-min'), 10) * 60000);
        el.presetRow.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('active'); });
        c.classList.add('active');
      });
    });

    el.applyCustom.addEventListener('click', function () {
      var h = Math.floor(window.PT.num(el.customH.value));
      var m = Math.floor(window.PT.num(el.customM.value));
      var s = Math.floor(window.PT.num(el.customS.value));
      var ms = ((h * 3600) + (m * 60) + s) * 1000;
      if (ms < 1000) { window.PT.toast(t('timer.custom.zero')); return; }
      setDuration(ms, true);
      el.presetRow.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('active'); });
    });

    el.start.addEventListener('click', function () {
      var running = (mode === 'timer' && T.running) || (mode === 'pomo' && P.running) || (mode === 'stopwatch' && S.running);
      if (running) pause(); else start();
    });
    el.reset.addEventListener('click', reset);
    el.lap.addEventListener('click', addLap);
    el.nextPhase.addEventListener('click', function () {
      if (P.phase === 'focus') setPhase(P.sessions % 4 === 3 ? 'longBreak' : 'break');
      else setPhase('focus');
    });
    el.shareBtn.addEventListener('click', function () {
      var ms = T.total;
      var params = (ms % 60000 === 0) ? { m: ms / 60000 } : { s: Math.round(ms / 1000) };
      var url = window.PT.shareUrl(params);
      window.PT.copy(url);
    });

    // 탭
    window.PT.initTabs(document, function (id) {
      pauseAll();
      mode = id;
      renderPomoMarks();
      render();
      updateStartBtn();
    });

    renderPomoMarks();
    render();
    updateStartBtn();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) tick();
    });

    // 언어 변경
    document.addEventListener('pt:lang', function () {
      localizePresets();
      renderPomoMarks();
      render();
      updateStartBtn();
      if (window.PT.titleLocked) updateTitle();
    });
  });

  window.__PT_TIMER__ = {
    getState: function () { return { mode: mode, T: T, P: P, S: S, sound: sound }; },
    start: start, pause: pause, setDuration: setDuration
  };
})();
