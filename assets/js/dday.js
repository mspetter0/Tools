/* ==========================================================================
   D-Day · 날짜 계산기 — 디데이, 기념일(100일·주년), 전역일, 만 나이, 날짜 사이 일수·영업일
   날짜는 모두 "달력 날짜"로 다룬다(UTC 자정 기준 일 번호) → 서머타임·시간대 오차 없음
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.dday.v1';
  var DAY = 86400000;

  // 대한민국 관공서 공휴일·대체공휴일·선거일 (2026~2029, 정부 발표·천문연 음력 기준. 2030년 이후는 선거일 확정 뒤 갱신)
  var HOLIDAYS = {
    '2026-01-01': 'h.newyear', '2026-02-16': 'h.seollal', '2026-02-17': 'h.seollal', '2026-02-18': 'h.seollal',
    '2026-03-01': 'h.march1', '2026-03-02': 'h.sub', '2026-05-01': 'h.labor', '2026-05-05': 'h.children',
    '2026-05-24': 'h.buddha', '2026-05-25': 'h.sub', '2026-06-03': 'h.election', '2026-06-06': 'h.memorial',
    '2026-07-17': 'h.constitution', '2026-08-15': 'h.liberation', '2026-08-17': 'h.sub',
    '2026-09-24': 'h.chuseok', '2026-09-25': 'h.chuseok', '2026-09-26': 'h.chuseok',
    '2026-10-03': 'h.foundation', '2026-10-05': 'h.sub', '2026-10-09': 'h.hangul', '2026-12-25': 'h.christmas',
    '2027-01-01': 'h.newyear', '2027-02-06': 'h.seollal', '2027-02-07': 'h.seollal', '2027-02-08': 'h.seollal',
    '2027-02-09': 'h.sub', '2027-03-01': 'h.march1', '2027-05-01': 'h.labor', '2027-05-03': 'h.sub',
    '2027-05-05': 'h.children', '2027-05-13': 'h.buddha', '2027-06-06': 'h.memorial',
    '2027-07-17': 'h.constitution', '2027-07-19': 'h.sub', '2027-08-15': 'h.liberation', '2027-08-16': 'h.sub',
    '2027-09-14': 'h.chuseok', '2027-09-15': 'h.chuseok', '2027-09-16': 'h.chuseok',
    '2027-10-03': 'h.foundation', '2027-10-04': 'h.sub', '2027-10-09': 'h.hangul', '2027-10-11': 'h.sub',
    '2027-12-25': 'h.christmas', '2027-12-27': 'h.sub',
    '2028-01-01': 'h.newyear', '2028-01-26': 'h.seollal', '2028-01-27': 'h.seollal', '2028-01-28': 'h.seollal',
    '2028-03-01': 'h.march1', '2028-04-12': 'h.election', '2028-05-01': 'h.labor', '2028-05-02': 'h.buddha',
    '2028-05-05': 'h.children', '2028-06-06': 'h.memorial', '2028-07-17': 'h.constitution', '2028-08-15': 'h.liberation',
    '2028-10-02': 'h.chuseok', '2028-10-03': 'h.chuseok', '2028-10-04': 'h.chuseok', '2028-10-05': 'h.sub',
    '2028-10-09': 'h.hangul', '2028-12-25': 'h.christmas',
    '2029-01-01': 'h.newyear', '2029-02-12': 'h.seollal', '2029-02-13': 'h.seollal', '2029-02-14': 'h.seollal',
    '2029-03-01': 'h.march1', '2029-05-01': 'h.labor', '2029-05-05': 'h.children', '2029-05-07': 'h.sub',
    '2029-05-20': 'h.buddha', '2029-05-21': 'h.sub', '2029-06-06': 'h.memorial', '2029-07-17': 'h.constitution',
    '2029-08-15': 'h.liberation', '2029-09-21': 'h.chuseok', '2029-09-22': 'h.chuseok', '2029-09-23': 'h.chuseok',
    '2029-09-24': 'h.sub', '2029-10-03': 'h.foundation', '2029-10-09': 'h.hangul', '2029-12-25': 'h.christmas'
  };
  var HOL_FROM = 2026, HOL_TO = 2029;
  var BRANCH_MONTHS = { army: 18, marine: 18, navy: 20, air: 21, social: 21 };

  var el = {};
  function t(k, v) { return window.PT.t(k, v); }
  function $(id) { return document.getElementById(id); }

  /* ---------- 날짜 도우미 ---------- */
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function parse(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var ms = Date.UTC(y, mo - 1, d);
    var chk = new Date(ms);
    if (chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return null;
    return ms / DAY;
  }
  function str(n) {
    var d = new Date(n * DAY);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function ymd(n) { var d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; }
  function dow(n) { return new Date(n * DAY).getUTCDay(); }
  function nice(n) {
    var p = ymd(n);
    return t('dd.fmt.date', { y: p.y, m: p.m, d: p.d, w: t('dd.dow.' + dow(n)) });
  }
  function addMonths(n, months) {
    var p = ymd(n);
    var total = p.m - 1 + months;
    var y = p.y + Math.floor(total / 12);
    var m = ((total % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(p.d, last)) / DAY;
  }
  function diffYMD(a, b) {               // a <= b
    var pa = ymd(a), pb = ymd(b);
    var y = pb.y - pa.y, m = pb.m - pa.m, d = pb.d - pa.d;
    if (d < 0) { m -= 1; d += new Date(Date.UTC(pb.y, pb.m - 1, 0)).getUTCDate(); }
    if (m < 0) { y -= 1; m += 12; }
    return { y: y, m: m, d: d };
  }
  function weeksDays(n) { return t('dd.weeksDays', { w: Math.floor(n / 7), d: n % 7 }); }
  function ddLabel(diff) {               // diff = target - base
    if (diff === 0) return 'D-Day';
    return diff > 0 ? 'D-' + window.PT.fmtInt(diff) : 'D+' + window.PT.fmtInt(-diff);
  }
  function row(k, v, hl) {
    return '<div class="row' + (hl ? ' hl' : '') + '"><span>' + esc(k) + '</span><span>' + esc(v) + '</span></div>';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function setBig(prefix, k, v, s) {
    $(prefix + 'K').textContent = k;
    $(prefix + 'V').textContent = v;
    $(prefix + 'S').textContent = s || '';
  }

  /* ---------- 1) 디데이 ---------- */
  function calcDday() {
    var base = parse(el.ddBase.value) || parse(todayStr());
    var target = parse(el.ddTarget.value);
    var title = el.ddTitle.value.trim();
    if (target === null) { setBig('ddBig', t('dd.dday.k'), '—', t('dd.pickDate')); el.ddList.innerHTML = ''; return; }
    var diff = target - base;
    var label = ddLabel(diff);
    setBig('ddBig', title || t('dd.dday.k'), label, nice(target));
    var abs = Math.abs(diff);
    var span = diff >= 0 ? diffYMD(base, target) : diffYMD(target, base);
    var html = row(t('dd.row.days'), t(diff >= 0 ? 'dd.left' : 'dd.passed', { n: window.PT.fmtInt(abs) }), true) +
      row(t('dd.row.weeks'), weeksDays(abs)) +
      row(t('dd.row.ymd'), t('dd.ymd', span)) +
      row(t('dd.row.hours'), window.PT.fmtInt(abs * 24) + t('dd.unit.h'));
    if (diff > 0) {
      var hol = countRange(base + 1, target, true);
      html += row(t('dd.row.workLeft'), t('dd.workdays', { n: window.PT.fmtInt(hol.work) }) + (hol.partial ? ' *' : ''));
    }
    el.ddList.innerHTML = html;
    lastCopy = (title ? title + ' ' : '') + label + ' (' + nice(target) + ')';
  }
  function calcAdd() {
    var base = parse(el.ddBase.value) || parse(todayStr());
    var n = Math.round(window.PT.num(el.addN.value));
    var r = base + n;
    el.addOut.textContent = t('dd.add.out', { n: window.PT.fmtInt(n), date: nice(r) });
  }

  /* ---------- 2) 기념일 ---------- */
  var ANNIV_DAYS = [50, 100, 200, 300, 365, 400, 500, 600, 700, 730, 800, 900, 1000, 1500, 2000, 3000];
  function calcAnniv() {
    var start = parse(el.anStart.value);
    var today = parse(todayStr());
    if (start === null) { setBig('anBig', t('dd.anniv.k'), '—', t('dd.pickDate')); el.anTable.innerHTML = ''; return; }
    var incl = el.anIncl.checked;      // 시작일 = 1일
    var nth = today - start + (incl ? 1 : 0);
    setBig('anBig', t('dd.anniv.k'), nth >= (incl ? 1 : 0) ? t('dd.anniv.nth', { n: window.PT.fmtInt(nth) }) : ddLabel(start - today), nice(start));
    var rows = [];
    ANNIV_DAYS.forEach(function (n) {
      rows.push({ label: t('dd.anniv.day', { n: window.PT.fmtInt(n) }), day: start + n - (incl ? 1 : 0) });
    });
    for (var y = 1; y <= 10; y++) rows.push({ label: t('dd.anniv.year', { n: y }), day: addMonths(start, 12 * y) });
    rows.sort(function (a, b) { return a.day - b.day; });
    var nextShown = false;
    el.anTable.innerHTML = '<thead><tr><th>' + esc(t('dd.th.anniv')) + '</th><th>' + esc(t('dd.th.date')) + '</th><th class="num">D-day</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var d = r.day - today;
        var cls = d < 0 ? 'past' : (!nextShown ? (nextShown = true, 'best') : '');
        return '<tr class="' + cls + '"><td>' + esc(r.label) + '</td><td>' + esc(nice(r.day)) + '</td><td class="num">' + esc(ddLabel(d)) + '</td></tr>';
      }).join('') + '</tbody>';
    var next = rows.filter(function (r) { return r.day >= today; })[0];
    lastCopy = t('dd.anniv.copy', { n: window.PT.fmtInt(nth) }) + (next ? ' · ' + next.label + ' ' + nice(next.day) + ' (' + ddLabel(next.day - today) + ')' : '');
  }

  /* ---------- 3) 전역일 ---------- */
  function calcArmy() {
    var start = parse(el.arStart.value);
    var today = parse(todayStr());
    var months = BRANCH_MONTHS[el.arBranch.value] || 18;
    if (start === null) { setBig('arBig', t('dd.army.k'), '—', t('dd.pickDate')); el.arList.innerHTML = ''; el.arBar.style.width = '0%'; return; }
    var end = addMonths(start, months) - 1;
    var total = end - start + 1;
    var served = Math.min(total, Math.max(0, today - start + 1));
    var pct = Math.max(0, Math.min(100, served / total * 100));
    var left = end - today;
    setBig('arBig', t('dd.army.k'), nice(end), left > 0 ? ddLabel(left) + ' · ' + t('dd.left', { n: window.PT.fmtInt(left) }) : (left === 0 ? t('dd.army.today') : t('dd.army.done')));
    el.arBar.style.width = pct.toFixed(1) + '%';
    el.arList.innerHTML =
      row(t('dd.row.pct'), (Math.floor(pct * 10) / 10).toFixed(1) + '%', true) +
      row(t('dd.row.served'), t('dd.days', { n: window.PT.fmtInt(served) }) + ' / ' + t('dd.days', { n: window.PT.fmtInt(total) })) +
      row(t('dd.row.period'), t('dd.months', { n: months })) +
      row(t('dd.row.half'), nice(start + Math.floor(total / 2))) +
      row(t('dd.row.d100'), nice(end - 99));
    lastCopy = t('dd.army.copy', { date: nice(end), dd: ddLabel(left), pct: pct.toFixed(1) });
  }

  /* ---------- 4) 만 나이 ---------- */
  function calcAge() {
    var birth = parse(el.agBirth.value);
    var base = parse(el.agBase.value) || parse(todayStr());
    if (birth === null || birth > base) { setBig('agBig', t('dd.age.k'), '—', t('dd.pickBirth')); el.agList.innerHTML = ''; return; }
    var b = ymd(birth), c = ymd(base);
    // 2월 29일생은 평년에는 3월 1일에 나이가 오른다(민법 기준)
    function bdayIn(y) {
      var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      if (b.m === 2 && b.d === 29 && !leap) return Date.UTC(y, 2, 1) / DAY;
      return Date.UTC(y, b.m - 1, b.d) / DAY;
    }
    var age = c.y - b.y - (base < bdayIn(c.y) ? 1 : 0);
    var next = bdayIn(c.y) > base ? bdayIn(c.y) : bdayIn(c.y + 1);
    if (bdayIn(c.y) === base) next = base;
    setBig('agBig', t('dd.age.k'), t('dd.age.v', { n: age }), t('dd.age.s', { y: c.y - b.y, k: c.y - b.y + 1 }));
    el.agList.innerHTML =
      row(t('dd.row.intl'), t('dd.age.v', { n: age }), true) +
      row(t('dd.row.yearAge'), t('dd.age.v', { n: c.y - b.y })) +
      row(t('dd.row.korAge'), t('dd.age.v', { n: c.y - b.y + 1 })) +
      row(t('dd.row.nextBday'), next === base ? t('dd.age.today') : nice(next) + ' (' + ddLabel(next - base) + ')') +
      row(t('dd.row.lived'), t('dd.days', { n: window.PT.fmtInt(base - birth + 1) })) +
      row(t('dd.row.zodiac'), t('dd.zodiac.' + (((b.y - 4) % 12) + 12) % 12));
    lastCopy = t('dd.age.copy', { n: age, y: c.y - b.y });
  }

  /* ---------- 5) 날짜 사이 ---------- */
  function countRange(a, b, holidays) {   // a..b 포함
    var work = 0, wk = 0, hol = 0, partial = false;
    var list = [];
    for (var n = a; n <= b; n++) {
      var w = dow(n);
      var y = ymd(n).y;
      if (y < HOL_FROM || y > HOL_TO) partial = true;
      if (w === 0 || w === 6) { wk++; continue; }
      var h = holidays && HOLIDAYS[str(n)];
      if (h) { hol++; list.push(n); continue; }
      work++;
    }
    return { work: work, weekend: wk, hol: hol, list: list, partial: partial };
  }
  function calcBetween() {
    var a = parse(el.btA.value), b = parse(el.btB.value);
    if (a === null || b === null) { setBig('btBig', t('dd.between.k'), '—', t('dd.pickDate')); el.btList.innerHTML = ''; return; }
    var swap = a > b;
    if (swap) { var tmp = a; a = b; b = tmp; }
    var incl = el.btIncl.checked;
    var days = b - a + (incl ? 1 : 0);
    var span = diffYMD(a, b);
    var cr = countRange(incl ? a : a + 1, b, el.btHol.checked);
    setBig('btBig', t('dd.between.k'), t('dd.days', { n: window.PT.fmtInt(days) }), nice(a) + ' → ' + nice(b));
    var html = row(t('dd.row.weeks'), weeksDays(days)) +
      row(t('dd.row.ymd'), t('dd.ymd', span)) +
      row(t('dd.row.work'), t('dd.workdays', { n: window.PT.fmtInt(cr.work) }), true) +
      row(t('dd.row.weekend'), t('dd.days', { n: window.PT.fmtInt(cr.weekend) }));
    if (el.btHol.checked) {
      html += row(t('dd.row.hol'), t('dd.days', { n: window.PT.fmtInt(cr.hol) }));
    }
    el.btList.innerHTML = html;
    el.btHolList.textContent = el.btHol.checked && cr.list.length
      ? t('dd.hol.list') + ' ' + cr.list.slice(0, 30).map(function (n) { var p = ymd(n); return p.m + '/' + p.d + ' ' + t('dd.' + HOLIDAYS[str(n)]); }).join(', ')
      : '';
    el.btPartial.hidden = !(el.btHol.checked && cr.partial);
    lastCopy = t('dd.between.copy', { a: str(a), b: str(b), n: window.PT.fmtInt(days), w: window.PT.fmtInt(cr.work) });
  }

  /* ---------- 공통 ---------- */
  var lastCopy = '';
  var tab = 'dday';
  function recalc() {
    calcDday(); calcAdd(); calcAnniv(); calcArmy(); calcAge(); calcBetween();
    // 현재 탭의 결과가 복사 대상
    ({ dday: calcDday, anniv: calcAnniv, army: calcArmy, age: calcAge, between: calcBetween })[tab]();
    save();
  }
  function fields() {
    return Array.prototype.slice.call(document.querySelectorAll('.app-card input[id], .app-card select[id]'));
  }
  function save() {
    var data = { tab: tab };
    fields().forEach(function (f) { data[f.id] = f.type === 'checkbox' ? f.checked : f.value; });
    window.PT.save(KEY, data);
  }
  function load() {
    var d = window.PT.load(KEY, null);
    if (!d || typeof d !== 'object') return null;
    fields().forEach(function (f) {
      if (!Object.prototype.hasOwnProperty.call(d, f.id)) return;
      if (f.type === 'checkbox') f.checked = !!d[f.id];
      else f.value = String(d[f.id]).slice(0, 60);
    });
    return d.tab;
  }
  function nextDate(md) {               // 'MM-DD' → 오늘 이후 가장 가까운 날
    var today = parse(todayStr());
    var y = ymd(today).y;
    var n = parse(y + '-' + md);
    if (n < today) n = parse((y + 1) + '-' + md);
    return str(n);
  }
  function nextHoliday(key) {
    var today = todayStr();
    var ks = Object.keys(HOLIDAYS).filter(function (k) { return HOLIDAYS[k] === key && k >= today; }).sort();
    // 연휴의 가운데 날(당일)을 고른다
    if (!ks.length) return null;
    var y = ks[0].slice(0, 4);
    var same = ks.filter(function (k) { return k.slice(0, 4) === y; });
    return same[Math.floor(same.length / 2)] || ks[0];
  }

  document.addEventListener('DOMContentLoaded', function () {
    ['ddTarget', 'ddTitle', 'ddBase', 'ddList', 'addN', 'addOut', 'anStart', 'anIncl', 'anTable',
     'arStart', 'arBranch', 'arList', 'arBar', 'agBirth', 'agBase', 'agList',
     'btA', 'btB', 'btIncl', 'btHol', 'btList', 'btHolList', 'btPartial'].forEach(function (id) { el[id] = $(id); });
    if (!el.ddTarget) return;

    var today = todayStr();
    var savedTab = load();
    if (!el.ddBase.value) el.ddBase.value = today;
    if (!el.ddTarget.value) el.ddTarget.value = nextDate('12-25');
    if (!el.anStart.value) el.anStart.value = str(parse(today) - 99);
    if (!el.arStart.value) el.arStart.value = str(addMonths(parse(today), -6));
    if (!el.agBirth.value) el.agBirth.value = '2000-01-01';
    if (!el.agBase.value) el.agBase.value = today;
    if (!el.btA.value) el.btA.value = today;
    if (!el.btB.value) el.btB.value = str(addMonths(parse(today), 1));

    var selectTab = window.PT.initTabs(document.querySelector('.app-card'), function (id) { tab = id; recalc(); });
    if (savedTab && selectTab && document.querySelector('[data-tab="' + savedTab + '"]')) selectTab(savedTab);

    fields().forEach(function (f) {
      f.addEventListener('input', recalc);
      f.addEventListener('change', recalc);
    });
    document.querySelectorAll('[data-ddpreset]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-ddpreset');
        var d = null;
        if (p === 'xmas') d = nextDate('12-25');
        else if (p === 'newyear') d = nextDate('01-01');
        else if (p === 'seollal') d = nextHoliday('h.seollal');
        else if (p === 'chuseok') d = nextHoliday('h.chuseok');
        else if (p === 'd100') d = str(parse(todayStr()) + 100);
        if (!d) { window.PT.toast(t('dd.preset.none')); return; }
        el.ddTarget.value = d;
        el.ddTitle.value = b.textContent.trim();
        el.ddBase.value = todayStr();
        recalc();
      });
    });
    document.querySelectorAll('[data-today]').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = $(b.getAttribute('data-today'));
        if (f) { f.value = todayStr(); recalc(); }
      });
    });
    document.addEventListener('pt:lang', recalc);
    recalc();

    window.PT.registerTool && window.PT.registerTool({
      formShare: true,
      copy: function () { return lastCopy ? lastCopy + '\n' + window.PT.formShareUrl() : null; },
      share: function () { return window.PT.formShareUrl(); }
    });
  });

  window.__PT_DDAY__ = {
    parse: parse, str: str, addMonths: addMonths, countRange: countRange, holidays: HOLIDAYS,
    lastCopy: function () { return lastCopy; }
  };
})();
