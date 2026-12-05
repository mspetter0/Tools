/* ==========================================================================
   글자수 세기
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.cc.v1';
  var goal = 500;
  var saveTimer = null;
  var el = {};

  function t(k, v) { return window.PT.t(k, v); }

  function chars(s) {
    return Array.from ? Array.from(s).length : s.length;
  }

  function utf8Bytes(s) {
    try { return new TextEncoder().encode(s).length; }
    catch (e) {
      var n = 0;
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else n += 3;
      }
      return n;
    }
  }

  function eucBytes(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c >= 0xD800 && c <= 0xDBFF) { n += 3; i++; }
      else n += 2;
    }
    return n;
  }

  function timeText(sec) {
    if (!isFinite(sec) || sec <= 0) return '-';
    if (sec < 60) return t('cc.readTime.sec', { s: Math.max(1, Math.round(sec)) });
    var m = Math.floor(sec / 60);
    var s = Math.round(sec % 60);
    if (s >= 60) { m += 1; s = 0; }
    if (s === 0) return t('cc.readTime.min', { m: m });
    return t('cc.readTime.long', { m: m, s: s });
  }

  function update() {
    var s = el.input.value;
    var all = chars(s);
    var noSpace = chars(s.replace(/\s/g, ''));
    var words = s.trim() ? s.trim().split(/\s+/).length : 0;
    var lines = s.length ? s.split('\n').length : 0;

    el.cntAll.textContent = window.PT.fmtInt(all);
    el.cntNoSpace.textContent = window.PT.fmtInt(noSpace);
    el.cntWords.textContent = window.PT.fmtInt(words);
    el.cntLines.textContent = window.PT.fmtInt(lines);
    el.bytesUtf8.textContent = window.PT.fmtInt(utf8Bytes(s));
    el.bytesEuc.textContent = window.PT.fmtInt(eucBytes(s));
    el.readTime.textContent = timeText(noSpace / 500 * 60);
    el.speakTime.textContent = timeText(noSpace / 300 * 60);

    var pct = goal > 0 ? Math.min(100, all / goal * 100) : 0;
    el.bar.style.width = pct.toFixed(1) + '%';
    el.progressWrap.classList.toggle('over', all > goal);
    var status = all > goal ? t('cc.goal.over', { n: window.PT.fmtInt(all - goal) })
                            : t('cc.goal.remain', { n: window.PT.fmtInt(goal - all) });
    el.goalText.textContent = t('cc.goal.progress', { n: window.PT.fmtInt(all), goal: window.PT.fmtInt(goal) }) + ' · ' + status;

    scheduleSave(s);
  }

  function scheduleSave(s) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      window.PT.save(KEY, { text: s, goal: goal });
    }, 400);
  }

  function setGoal(g) {
    goal = g;
    el.goalPresets.querySelectorAll('[data-goal]').forEach(function (b) {
      var on = parseInt(b.getAttribute('data-goal'), 10) === g;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    update();
  }

  function cleanSpace() {
    var v = el.input.value
      .replace(/[ \t]+/g, ' ')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\s+|\s+$/g, '');
    el.input.value = v;
    update();
    window.PT.toast(t('cc.clean.space') + ' ✓');
  }

  function cleanLines() {
    var v = el.input.value.split('\n')
      .map(function (l) { return l.replace(/\s+$/, ''); })
      .filter(function (l) { return l.trim() !== ''; })
      .join('\n');
    el.input.value = v;
    update();
    window.PT.toast(t('cc.clean.lines') + ' ✓');
  }

  document.addEventListener('DOMContentLoaded', function () {
    el = {
      input: document.getElementById('textInput'),
      cntAll: document.getElementById('cntAll'),
      cntNoSpace: document.getElementById('cntNoSpace'),
      cntWords: document.getElementById('cntWords'),
      cntLines: document.getElementById('cntLines'),
      bytesUtf8: document.getElementById('bytesUtf8'),
      bytesEuc: document.getElementById('bytesEuc'),
      readTime: document.getElementById('readTime'),
      speakTime: document.getElementById('speakTime'),
      goalText: document.getElementById('goalText'),
      goalPresets: document.getElementById('goalPresets'),
      progressWrap: document.getElementById('progressWrap'),
      bar: document.getElementById('progressBar'),
      cleanSpace: document.getElementById('cleanSpace'),
      cleanLines: document.getElementById('cleanLines'),
      copyBtn: document.getElementById('copyBtn'),
      clearBtn: document.getElementById('clearBtn')
    };

    var saved = window.PT.load(KEY, null);
    if (saved && typeof saved.text === 'string') el.input.value = saved.text;
    if (saved && [500, 1000, 1500].indexOf(Number(saved.goal)) !== -1) goal = Number(saved.goal);

    el.goalPresets.querySelectorAll('[data-goal]').forEach(function (b) {
      b.addEventListener('click', function () { setGoal(parseInt(b.getAttribute('data-goal'), 10)); });
    });
    el.input.addEventListener('input', update);
    el.cleanSpace.addEventListener('click', cleanSpace);
    el.cleanLines.addEventListener('click', cleanLines);
    el.copyBtn.addEventListener('click', function () {
      if (!el.input.value) { window.PT.toast(t('toast.copyFail')); return; }
      window.PT.copy(el.input.value);
    });
    el.clearBtn.addEventListener('click', function () {
      el.input.value = '';
      update();
      el.input.focus();
    });

    setGoal(goal);

    document.addEventListener('pt:lang', function () { update(); });
  });

  window.__PT_CC__ = {
    update: update,
    getGoal: function () { return goal; }
  };
})();
