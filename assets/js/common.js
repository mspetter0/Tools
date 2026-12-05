/* ==========================================================================
   PickTools — 공통 스크립트 (언어 전환, 저장, 복사, 토스트, 탭)
   의존: i18n.js (window.PT_DICT)
   ========================================================================== */
(function () {
  'use strict';

  var DICT = window.PT_DICT || {};
  var PT = (window.PT = window.PT || {});
  var STORE_LANG = 'pt.lang';
  var lang = 'ko';

  /* ---------- 언어 ---------- */
  function detectLang() {
    var qs = new URLSearchParams(location.search);
    var q = qs.get('lang');
    if (q === 'en' || q === 'ko') return q;
    try {
      var s = localStorage.getItem(STORE_LANG);
      if (s === 'en' || s === 'ko') return s;
    } catch (e) {}
    var nav = (navigator.language || 'ko').toLowerCase();
    return nav.indexOf('ko') === 0 ? 'ko' : 'en';
  }

  PT.t = function (key, vars) {
    var entry = DICT[key];
    var text = entry ? (entry[lang === 'en' ? 1 : 0] !== undefined ? entry[lang === 'en' ? 1 : 0] : entry[0]) : key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        text = text.replace(new RegExp('\\{\\{' + k + '\\}\\}', 'g'), String(vars[k]));
      });
    }
    return text;
  };
  PT.getLang = function () { return lang; };
  PT.dict = DICT;

  function applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = PT.t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      el.innerHTML = PT.t(el.getAttribute('data-i18n-html'));
    });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
      el.setAttribute('placeholder', PT.t(el.getAttribute('data-i18n-ph')));
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      el.setAttribute('aria-label', PT.t(el.getAttribute('data-i18n-aria')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', PT.t(el.getAttribute('data-i18n-title')));
    });

    document.documentElement.lang = lang;

    document.querySelectorAll('[data-lang-btn]').forEach(function (btn) {
      var on = btn.getAttribute('data-lang-btn') === lang;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    if (!PT.titleLocked) {
      var tk = document.body.getAttribute('data-title-key');
      if (tk && DICT[tk]) document.title = PT.t(tk);
      var dk = document.body.getAttribute('data-desc-key');
      if (dk && DICT[dk]) {
        var m = document.querySelector('meta[name="description"]');
        if (m) m.setAttribute('content', PT.t(dk));
      }
    }
  }

  function setLang(next, persist) {
    if (next !== 'ko' && next !== 'en') return;
    lang = next;
    if (persist) {
      try { localStorage.setItem(STORE_LANG, lang); } catch (e) {}
    }
    applyI18n();
    document.dispatchEvent(new CustomEvent('pt:lang', { detail: { lang: lang } }));
  }
  PT.setLang = setLang;
  PT.applyI18n = applyI18n;

  /* ---------- 저장 ---------- */
  PT.load = function (key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return (v === null || v === undefined) ? fallback : v;
    } catch (e) { return fallback; }
  };
  PT.save = function (key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  };
  PT.clear = function (key) {
    try { localStorage.removeItem(key); } catch (e) {}
  };

  /* ---------- 공유 상태 인코딩 ---------- */
  PT.encode = function (obj) {
    try {
      var bytes = new TextEncoder().encode(JSON.stringify(obj));
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch (e) { return ''; }
  };
  PT.decode = function (str) {
    try {
      var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      var bin = atob(s);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) { return null; }
  };
  PT.shareUrl = function (params) {
    var u = new URL(location.href);
    u.search = '';
    u.hash = '';
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
    });
    if (lang === 'en') u.searchParams.set('lang', 'en');
    return u.href;
  };

  /* ---------- 숫자 ---------- */
  PT.fmt = function (n) {
    var num = Number(n);
    if (!isFinite(num)) num = 0;
    var rounded = Math.round(num * 100) / 100;
    var parts = String(rounded).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  };
  PT.fmtInt = function (n) { return PT.fmt(Math.round(Number(n) || 0)); };
  PT.cur = function (n) {
    return lang === 'ko' ? PT.fmtInt(n) + '원' : '₩' + PT.fmtInt(n);
  };
  PT.num = function (str) {
    if (typeof str === 'number') return str;
    var v = String(str == null ? '' : str).replace(/[^\d.-]/g, '');
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  };
  PT.clamp = function (n, lo, hi) { return Math.min(hi, Math.max(lo, n)); };

  PT.attachComma = function (input) {
    if (!input) return;
    var format = function () {
      var caretEnd = input.selectionStart === input.value.length;
      var n = input.value.replace(/[^\d]/g, '');
      if (n === '') { input.value = ''; return; }
      n = n.replace(/^0+(?=\d)/, '');
      input.value = PT.fmtInt(n);
      if (caretEnd) {
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
      }
    };
    input.addEventListener('input', format);
    if (input.value) format();
  };

  /* ---------- 난수 (crypto) ---------- */
  PT.randomInt = function (maxExclusive) {
    if (maxExclusive <= 0) return 0;
    if (window.crypto && window.crypto.getRandomValues) {
      var limit = Math.floor(0xFFFFFFFF / maxExclusive) * maxExclusive;
      var arr = new Uint32Array(1);
      do { window.crypto.getRandomValues(arr); } while (arr[0] >= limit);
      return arr[0] % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  };
  PT.shuffle = function (arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = PT.randomInt(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };

  /* ---------- 토스트 ---------- */
  var toastTimer = null;
  PT.toast = function (msg) {
    var el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  };

  /* ---------- 복사 ---------- */
  PT.copy = function (text) {
    var done = function () { PT.toast(PT.t('toast.copied')); };
    var fail = function () { PT.toast(PT.t('toast.copyFail')); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text) ? done() : fail(); });
    } else {
      legacyCopy(text) ? done() : fail();
    }
  };
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* ---------- 탭 ---------- */
  PT.initTabs = function (root, onChange) {
    var scope = root || document;
    var tabs = Array.prototype.slice.call(scope.querySelectorAll('[role="tab"]'));
    var panels = Array.prototype.slice.call(scope.querySelectorAll('[role="tabpanel"]'));
    if (!tabs.length) return;
    function select(id, focus) {
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-tab') === id;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        t.classList.toggle('active', on);
        if (on && focus) t.focus();
      });
      panels.forEach(function (p) {
        var on = p.id === 'panel-' + id;
        p.hidden = !on;
        p.classList.toggle('active', on);
      });
      if (onChange) onChange(id);
    }
    tabs.forEach(function (t) {
      t.addEventListener('click', function () { select(t.getAttribute('data-tab')); });
      t.addEventListener('keydown', function (e) {
        var i = tabs.indexOf(t);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          var n = tabs[(i + 1) % tabs.length];
          select(n.getAttribute('data-tab'), true);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          var p = tabs[(i - 1 + tabs.length) % tabs.length];
          select(p.getAttribute('data-tab'), true);
        }
      });
    });
    var initial = (tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0]);
    select(initial.getAttribute('data-tab'));
    return select;
  };

  /* ---------- 시작 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    lang = detectLang();
    document.querySelectorAll('[data-lang-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setLang(btn.getAttribute('data-lang-btn'), true);
      });
    });
    applyI18n();
    document.dispatchEvent(new CustomEvent('pt:lang', { detail: { lang: lang } }));
  });

  // 스크립트가 </body> 끝에서 실행되므로 DOMContentLoaded 이전에 lang을 확정해 둔다.
  lang = detectLang();
  document.documentElement.lang = lang;
})();
