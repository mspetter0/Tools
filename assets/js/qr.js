/* ==========================================================================
   QR 코드 생성기 — URL·텍스트·와이파이, PNG/SVG 다운로드 (외부 API 없이 브라우저에서 생성)
   의존: vendor/qrcode.js (Kazuhiko Arase, MIT)
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.qr.v1';
  var state = { mode: 'url', url: 'https://onepicktools.com/', text: '', ssid: '', sec: 'WPA', hidden: false,
                ec: 'M', size: 512, margin: 4, fg: '#111827', bg: '#ffffff' };
  var el = {};
  var current = null;    // { qr, count, data }

  function t(k, v) { return window.PT.t(k, v); }
  function $(id) { return document.getElementById(id); }

  /* ---------- 내용 만들기 ---------- */
  function wifiEsc(s) { return String(s).replace(/([\\;,:"])/g, '\\$1'); }
  function payload() {
    if (state.mode === 'url') {
      var u = el.url.value.trim();
      if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
      return u;
    }
    if (state.mode === 'text') return el.text.value;
    var ssid = el.ssid.value;
    if (!ssid) return '';
    var pw = el.pw.value;
    var sec = el.sec.value;
    return 'WIFI:T:' + (sec === 'nopass' ? 'nopass' : sec) + ';S:' + wifiEsc(ssid) + ';' +
      (sec !== 'nopass' ? 'P:' + wifiEsc(pw) + ';' : '') + (el.hidden.checked ? 'H:true;' : '') + ';';
  }

  function build(data) {
    if (!window.qrcode) return null;
    window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
    var qr = window.qrcode(0, state.ec);
    qr.addData(data, 'Byte');
    qr.make();
    return { qr: qr, count: qr.getModuleCount(), data: data };
  }

  /* ---------- 그리기 ---------- */
  function paint(canvas, px) {
    var ctx = canvas.getContext('2d');
    var n = current.count, m = state.margin;
    var cells = n + m * 2;
    var scale = Math.max(1, Math.floor(px / cells));
    var size = scale * cells;
    canvas.width = size; canvas.height = size;
    ctx.fillStyle = state.bg;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = state.fg;
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (current.qr.isDark(r, c)) ctx.fillRect((c + m) * scale, (r + m) * scale, scale, scale);
      }
    }
    return size;
  }

  function svgString() {
    var n = current.count, m = state.margin, cells = n + m * 2;
    var d = '';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (current.qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
      }
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + cells + ' ' + cells + '" width="' + state.size + '" height="' + state.size + '" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="' + state.bg + '"/>' +
      '<path fill="' + state.fg + '" d="' + d + '"/></svg>';
  }

  function lum(hex) {
    var v = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!v) return 1;
    var n = parseInt(v[1], 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (x) {
      x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    }).reduce(function (s, x, i) { return s + x * [0.2126, 0.7152, 0.0722][i]; }, 0);
  }

  function update() {
    state.ec = el.ec.value;
    state.size = Number(el.size.value) || 512;
    state.margin = Math.max(0, Math.min(10, Math.round(Number(el.margin.value)) || 0));
    state.fg = el.fg.value; state.bg = el.bg.value;
    state.url = el.url.value.slice(0, 1200);
    state.text = el.text.value.slice(0, 1200);
    state.ssid = el.ssid.value.slice(0, 64);
    state.sec = el.sec.value;
    state.hidden = el.hidden.checked;
    save();

    var data = payload();
    el.err.hidden = true;
    var lf = lum(state.fg), lb = lum(state.bg);
    var ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
    el.contrast.hidden = !(ratio < 3 || lf > lb);
    el.contrast.textContent = lf > lb ? t('qr.warn.invert') : t('qr.warn.contrast');
    el.marginWarn.hidden = state.margin >= 2;

    if (!data) {
      current = null;
      el.canvas.width = el.canvas.height = 0;
      el.meta.textContent = t('qr.empty');
      setDisabled(true);
      return;
    }
    try {
      current = build(data);
    } catch (e) {
      current = null;
      el.err.hidden = false;
      el.err.textContent = t('qr.tooLong');
      el.meta.textContent = '';
      setDisabled(true);
      return;
    }
    if (!current) return;
    paint(el.canvas, 560);
    var bytes = new TextEncoder().encode(data).length;
    el.meta.textContent = t('qr.meta', { v: (current.count - 17) / 4, n: current.count, b: bytes, ec: state.ec });
    setDisabled(false);
  }

  function setDisabled(on) {
    [el.png, el.svg, el.copy].forEach(function (b) { b.disabled = on; });
  }

  function filename(ext) {
    var d = new Date();
    var stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    return 'qr-' + state.mode + '-' + stamp + '.' + ext;
  }
  function download(blob, name) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
    window.PT.toast(t('qr.downloaded', { f: name }));
  }

  function save() {
    // 와이파이 비밀번호는 저장하지 않는다
    window.PT.save(KEY, state);
  }

  function setMode(m) {
    state.mode = ['url', 'text', 'wifi'].indexOf(m) !== -1 ? m : 'url';
    document.querySelectorAll('[data-qmode]').forEach(function (b) {
      var on = b.getAttribute('data-qmode') === state.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ['url', 'text', 'wifi'].forEach(function (k) { $('qrPane-' + k).hidden = k !== state.mode; });
    update();
  }

  function shareUrl() {
    var d = { m: state.mode, ec: state.ec, fg: state.fg, bg: state.bg, mg: state.margin };
    if (state.mode === 'url') d.u = state.url;
    else if (state.mode === 'text') d.x = state.text;
    else { d.s = state.ssid; d.sc = state.sec; d.h = state.hidden ? 1 : 0; }   // 비밀번호는 링크에 넣지 않음
    return window.PT.shareUrl({ d: window.PT.encode(d) });
  }

  document.addEventListener('DOMContentLoaded', function () {
    ['qrUrl', 'qrText', 'qrSsid', 'qrPw', 'qrSec', 'qrHidden', 'qrEc', 'qrSize', 'qrMargin', 'qrFg', 'qrBg',
     'qrCanvas', 'qrMeta', 'qrErr', 'qrContrast', 'qrMarginWarn', 'qrPng', 'qrSvg', 'qrCopy', 'qrPwToggle'].forEach(function (id) {
      el[id.replace(/^qr/, '').replace(/^./, function (c) { return c.toLowerCase(); })] = $(id);
    });
    if (!el.canvas) return;

    var saved = window.PT.load(KEY, null);
    if (saved && typeof saved === 'object') {
      Object.keys(state).forEach(function (k) { if (saved[k] !== undefined && typeof saved[k] === typeof state[k]) state[k] = saved[k]; });
    }
    var qs = new URLSearchParams(location.search);
    if (qs.get('d')) {
      var d = window.PT.decode(qs.get('d'));
      if (d && typeof d === 'object') {
        if (d.m) state.mode = d.m;
        if (typeof d.u === 'string') state.url = d.u.slice(0, 1200);
        if (typeof d.x === 'string') state.text = d.x.slice(0, 1200);
        if (typeof d.s === 'string') state.ssid = d.s.slice(0, 64);
        if (['WPA', 'WEP', 'nopass'].indexOf(d.sc) !== -1) state.sec = d.sc;
        state.hidden = !!d.h;
        if (['L', 'M', 'Q', 'H'].indexOf(d.ec) !== -1) state.ec = d.ec;
        if (/^#[0-9a-f]{6}$/i.test(d.fg)) state.fg = d.fg;
        if (/^#[0-9a-f]{6}$/i.test(d.bg)) state.bg = d.bg;
        if (typeof d.mg === 'number') state.margin = d.mg;
      }
    }
    el.url.value = state.url; el.text.value = state.text; el.ssid.value = state.ssid;
    el.sec.value = state.sec; el.hidden.checked = state.hidden; el.ec.value = state.ec;
    el.size.value = String(state.size); el.margin.value = String(state.margin);
    el.fg.value = state.fg; el.bg.value = state.bg;

    [el.url, el.text, el.ssid, el.pw, el.margin, el.fg, el.bg].forEach(function (f) { f.addEventListener('input', update); });
    [el.sec, el.hidden, el.ec, el.size].forEach(function (f) { f.addEventListener('change', update); });
    document.querySelectorAll('[data-qmode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-qmode')); });
    });
    el.pwToggle.addEventListener('click', function () {
      var show = el.pw.type === 'password';
      el.pw.type = show ? 'text' : 'password';
      el.pwToggle.textContent = t(show ? 'qr.pw.hide' : 'qr.pw.show');
    });
    document.querySelectorAll('[data-qcolor]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-qcolor').split(',');
        el.fg.value = p[0]; el.bg.value = p[1];
        update();
      });
    });
    el.png.addEventListener('click', function () {
      if (!current) return;
      var c = document.createElement('canvas');
      paint(c, state.size);
      c.toBlob(function (blob) { if (blob) download(blob, filename('png')); }, 'image/png');
    });
    el.svg.addEventListener('click', function () {
      if (!current) return;
      download(new Blob([svgString()], { type: 'image/svg+xml' }), filename('svg'));
    });
    el.copy.addEventListener('click', function () { if (current) window.PT.copy(current.data); });
    document.addEventListener('pt:lang', function () {
      el.pwToggle.textContent = t(el.pw.type === 'password' ? 'qr.pw.show' : 'qr.pw.hide');
      update();
    });

    setMode(state.mode);
    window.PT.registerTool && window.PT.registerTool({
      copy: function () { return current ? current.data : null; },
      share: shareUrl
    });
  });

  window.__PT_QR__ = {
    payload: function () { return payload(); },
    current: function () { return current ? { count: current.count, data: current.data } : null; },
    svg: function () { return current ? svgString() : ''; },
    getState: function () { return JSON.parse(JSON.stringify(state)); }
  };
})();
