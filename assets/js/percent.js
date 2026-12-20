/* ==========================================================================
   퍼센트 · 할인율 · 가성비 · 부가세 단가 계산기
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.percent.v1';
  var tab = 'basic';
  var copyLines = {};
  var el = {};

  function t(k, v) { return window.PT.t(k, v); }
  function $(id) { return document.getElementById(id); }
  function n(id) { var f = $(id); return f ? window.PT.num(f.value) : 0; }
  function has(id) { var f = $(id); return f && String(f.value).replace(/[^\d.-]/g, '') !== ''; }
  function fmt(x, digits) {
    if (!isFinite(x)) return '—';
    var d = digits === undefined ? 2 : digits;
    var p = Math.pow(10, d);
    var r = Math.round(x * p) / p;
    var neg = r < 0;
    var parts = String(Math.abs(r)).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }
  function won(x) { return window.PT.cur(Math.round(x)); }
  function out(id, main, sub) {
    var o = $(id);
    if (!o) return;
    o.innerHTML = '';
    o.appendChild(document.createTextNode(main));
    if (sub) {
      var s = document.createElement('small');
      s.textContent = sub;
      o.appendChild(s);
    }
  }
  function rows(id, list) {
    var box = $(id);
    box.innerHTML = '';
    list.forEach(function (r) {
      var d = document.createElement('div');
      d.className = 'row' + (r[2] ? ' hl' : '');
      var a = document.createElement('span'); a.textContent = r[0];
      var b = document.createElement('span'); b.textContent = r[1];
      d.appendChild(a); d.appendChild(b);
      box.appendChild(d);
    });
  }

  /* ---------- 1) 기본 퍼센트 ---------- */
  function calcBasic() {
    var lines = [];
    if (has('pcA1') && has('pcB1')) {
      var v1 = n('pcA1') * n('pcB1') / 100;
      out('pcOut1', '= ' + fmt(v1, 4), t('pc.basic1.sub', { a: fmt(n('pcA1'), 4), b: fmt(n('pcB1'), 4) }));
      lines.push(t('pc.basic1.copy', { a: fmt(n('pcA1'), 4), b: fmt(n('pcB1'), 4), r: fmt(v1, 4) }));
    } else out('pcOut1', '—');

    if (has('pcA2') && has('pcB2') && n('pcB2') !== 0) {
      var v2 = n('pcA2') / n('pcB2') * 100;
      out('pcOut2', '= ' + fmt(v2, 4) + '%', t('pc.basic2.sub', { a: fmt(n('pcA2'), 4), b: fmt(n('pcB2'), 4) }));
      lines.push(t('pc.basic2.copy', { a: fmt(n('pcA2'), 4), b: fmt(n('pcB2'), 4), r: fmt(v2, 4) }));
    } else out('pcOut2', '—');

    if (has('pcA3') && has('pcB3') && n('pcA3') !== 0) {
      var a3 = n('pcA3'), b3 = n('pcB3');
      var rate = (b3 - a3) / Math.abs(a3) * 100;
      var key = rate > 0 ? 'pc.up' : rate < 0 ? 'pc.down' : 'pc.same';
      out('pcOut3', (rate > 0 ? '+' : '') + fmt(rate, 2) + '% ' + t(key),
        t('pc.basic3.sub', { d: (b3 - a3 > 0 ? '+' : '') + fmt(b3 - a3, 4), x: fmt(b3 / a3, 4) }));
      lines.push(t('pc.basic3.copy', { a: fmt(a3, 4), b: fmt(b3, 4), r: (rate > 0 ? '+' : '') + fmt(rate, 2) }));
    } else out('pcOut3', '—');

    if (has('pcA4') && has('pcB4')) {
      var a4 = n('pcA4'), b4 = n('pcB4');
      out('pcOut4', t('pc.basic4.out', { up: fmt(a4 * (1 + b4 / 100), 4), down: fmt(a4 * (1 - b4 / 100), 4) }),
        t('pc.basic4.sub', { d: fmt(a4 * b4 / 100, 4) }));
      lines.push(t('pc.basic4.copy', { a: fmt(a4, 4), b: fmt(b4, 4), up: fmt(a4 * (1 + b4 / 100), 4), down: fmt(a4 * (1 - b4 / 100), 4) }));
    } else out('pcOut4', '—');
    copyLines.basic = lines;
  }

  /* ---------- 2) 할인 ---------- */
  function calcDiscount() {
    var price = n('dcPrice');
    var r1 = Math.min(100, Math.max(0, n('dcRate')));
    var r2 = Math.min(100, Math.max(0, n('dcRate2')));
    var after1 = price * (1 - r1 / 100);
    var final = after1 * (1 - r2 / 100);
    var totalRate = price > 0 ? (1 - final / price) * 100 : 0;
    $('dcBigV').textContent = won(final);
    $('dcBigS').textContent = t('pc.dc.save', { s: won(price - final), r: fmt(totalRate, 2) });
    var list = [
      [t('pc.dc.row.price'), won(price)],
      [t('pc.dc.row.first', { r: fmt(r1, 2) }), '-' + won(price - after1)]
    ];
    if (r2 > 0) list.push([t('pc.dc.row.second', { r: fmt(r2, 2) }), '-' + won(after1 - final)]);
    list.push([t('pc.dc.row.total'), fmt(totalRate, 2) + '%', true]);
    if (r2 > 0) list.push([t('pc.dc.row.notsum'), t('pc.dc.notsum', { s: fmt(r1 + r2, 2), r: fmt(totalRate, 2) })]);
    rows('dcList', list);

    var orig = n('dcOrig'), sale = n('dcSale');
    if (orig > 0 && has('dcSale')) {
      var rr = (1 - sale / orig) * 100;
      out('dcOutRev', (rr >= 0 ? t('pc.dc.rev.off', { r: fmt(rr, 2) }) : t('pc.dc.rev.up', { r: fmt(-rr, 2) })),
        t('pc.dc.rev.sub', { d: won(Math.abs(orig - sale)) }));
    } else out('dcOutRev', '—');
    copyLines.discount = [t('pc.dc.copy', { p: won(price), r: fmt(totalRate, 2), f: won(final) })];
  }

  /* ---------- 3) 가성비(단가 비교) ---------- */
  var UNIT = { g: ['w', 1], kg: ['w', 1000], ml: ['v', 1], l: ['v', 1000], ea: ['c', 1] };
  function calcUnit() {
    var items = [];
    for (var i = 1; i <= 4; i++) {
      var price = n('upP' + i), qty = n('upQ' + i), u = $('upU' + i).value;
      var name = $('upN' + i).value.trim() || t('pc.up.item', { n: i });
      var cell = $('upR' + i);
      $('upRow' + i).firstElementChild.textContent = name;
      if (!(price > 0 && qty > 0) || !UNIT[u]) { cell.textContent = '—'; continue; }
      var base = qty * UNIT[u][1];                       // g, ml, 개
      var per = UNIT[u][0] === 'c' ? price / base : price / base * 100;
      items.push({ i: i, name: name, dim: UNIT[u][0], per: per });
      cell.textContent = won(per);
    }
    for (var k = 1; k <= 4; k++) $('upRow' + k).classList.remove('best');
    var dims = {};
    items.forEach(function (it) { dims[it.dim] = true; });
    var mixed = Object.keys(dims).length > 1;
    $('upMixed').hidden = !mixed;
    if (items.length < 2 || mixed) {
      out('upOut', items.length < 2 ? t('pc.up.need') : t('pc.up.mixed'));
      copyLines.unit = [];
      return;
    }
    items.sort(function (a, b) { return a.per - b.per; });
    var best = items[0], worst = items[items.length - 1];
    $('upRow' + best.i).classList.add('best');
    var unitLabel = t('pc.up.per.' + best.dim);
    var cheaper = worst.per > 0 ? (1 - best.per / worst.per) * 100 : 0;
    out('upOut', t('pc.up.best', { name: best.name, p: won(best.per), u: unitLabel }),
      t('pc.up.diff', { name: worst.name, r: fmt(cheaper, 1) }));
    copyLines.unit = [t('pc.up.copy', { name: best.name, p: won(best.per), u: unitLabel }) + ' · ' +
      items.map(function (it) { return it.name + ' ' + won(it.per); }).join(' / ')];
  }

  /* ---------- 4) 부가세 · 단가 ---------- */
  function calcVat() {
    var price = n('vtPrice'), qty = Math.max(0, n('vtQty')) || 1;
    var rate = (has('vtRate') ? n('vtRate') : 10) / 100;
    var mode = $('vtMode').value;
    var supply, vat, total;
    if (mode === 'incl') {
      total = Math.round(price * qty);
      supply = Math.round(total / (1 + rate));
      vat = total - supply;
    } else {
      supply = Math.round(price * qty);
      vat = Math.round(supply * rate);
      total = supply + vat;
    }
    $('vtBigV').textContent = won(total);
    $('vtBigS').textContent = t('pc.vt.big', { s: won(supply), v: won(vat) });
    rows('vtList', [
      [t('pc.vt.row.supply'), won(supply)],
      [t('pc.vt.row.vat', { r: fmt(rate * 100, 2) }), won(vat)],
      [t('pc.vt.row.total'), won(total), true],
      [t('pc.vt.row.unitEx'), won(supply / qty)],
      [t('pc.vt.row.unitIn'), won(total / qty)]
    ]);
    copyLines.vat = [t('pc.vt.copy', { s: won(supply), v: won(vat), tt: won(total) })];
  }

  /* ---------- 공통 ---------- */
  function recalc() {
    calcBasic(); calcDiscount(); calcUnit(); calcVat();
    save();
  }
  function fields() {
    return Array.prototype.slice.call(document.querySelectorAll('.app-card input[id], .app-card select[id]'));
  }
  function save() {
    var d = { tab: tab };
    fields().forEach(function (f) { d[f.id] = f.value; });
    window.PT.save(KEY, d);
  }
  function load() {
    var d = window.PT.load(KEY, null);
    if (!d || typeof d !== 'object') return null;
    fields().forEach(function (f) {
      if (typeof d[f.id] !== 'string') return;
      if (f.tagName === 'SELECT') {
        if (Array.prototype.some.call(f.options, function (o) { return o.value === d[f.id]; })) f.value = d[f.id];
      } else f.value = d[f.id].slice(0, 40);
    });
    return d.tab;
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!$('pcA1')) return;
    var savedTab = load();
    ['dcPrice', 'dcOrig', 'dcSale', 'upP1', 'upP2', 'upP3', 'upP4', 'vtPrice'].forEach(function (id) { window.PT.attachComma($(id)); });
    var select = window.PT.initTabs(document.querySelector('.app-card'), function (id) { tab = id; save(); });
    if (savedTab && select && document.querySelector('[data-tab="' + savedTab + '"]')) select(savedTab);
    fields().forEach(function (f) {
      f.addEventListener('input', recalc);
      f.addEventListener('change', recalc);
    });
    document.querySelectorAll('[data-dcrate]').forEach(function (b) {
      b.addEventListener('click', function () { $('dcRate').value = b.getAttribute('data-dcrate'); recalc(); });
    });
    document.addEventListener('pt:lang', recalc);
    recalc();

    window.PT.registerTool && window.PT.registerTool({
      formShare: true,
      copy: function () {
        var l = copyLines[tab] || [];
        return l.length ? l.join('\n') + '\n' + window.PT.formShareUrl() : null;
      },
      share: function () { return window.PT.formShareUrl(); }
    });
  });

  window.__PT_PERCENT__ = {
    copyLines: function () { return JSON.parse(JSON.stringify(copyLines)); },
    recalc: recalc
  };
})();
