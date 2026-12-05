/* ==========================================================================
   생활 계산기 — 연봉 실수령액 / 주휴수당 / 부가세 / 평수
   기준: 2026년 근로자 부담 요율
     국민연금 4.75% (기준소득월액 상한 6,590,000원)
     건강보험 3.595%, 장기요양 = 건강보험료의 13.14%, 고용보험 0.9%
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'pt.calc.v1';
  var PYEONG = 3.305785;
  var MIN_WAGE_2026 = 10320;
  var MEAL_LIMIT = 200000;
  var PENSION_CAP = 6590000;

  var vatMode = 'supply';
  var pyeongMode = 'pyeong';
  var last = {};
  var el = {};

  function t(k, v) { return window.PT.t(k, v); }
  function ko() { return window.PT.getLang() === 'ko'; }
  function cur(n) { return window.PT.cur(n); }
  function num(v) { return window.PT.num(v); }

  /* ---------- 소득세 ---------- */
  function laborDeduction(gross) {
    var d;
    if (gross <= 5000000) d = gross * 0.7;
    else if (gross <= 15000000) d = 3500000 + (gross - 5000000) * 0.4;
    else if (gross <= 45000000) d = 7500000 + (gross - 15000000) * 0.15;
    else if (gross <= 100000000) d = 12000000 + (gross - 45000000) * 0.05;
    else d = 14750000 + (gross - 100000000) * 0.02;
    return Math.min(d, 20000000);
  }

  var BRACKETS = [
    [14000000, 0.06, 0],
    [50000000, 0.15, 1260000],
    [88000000, 0.24, 5760000],
    [150000000, 0.35, 15440000],
    [300000000, 0.38, 19940000],
    [500000000, 0.40, 25940000],
    [1000000000, 0.42, 35940000],
    [Infinity, 0.45, 65940000]
  ];

  function progressiveTax(base) {
    if (base <= 0) return 0;
    for (var i = 0; i < BRACKETS.length; i++) {
      if (base <= BRACKETS[i][0]) return base * BRACKETS[i][1] - BRACKETS[i][2];
    }
    return 0;
  }

  function laborTaxCredit(tax, gross) {
    var credit;
    if (tax <= 1300000) credit = tax * 0.55;
    else credit = 1300000 * 0.55 + (tax - 1300000) * 0.30;
    var limit = gross <= 33000000 ? 740000 : (gross <= 70000000 ? 660000 : 500000);
    return Math.min(credit, limit);
  }

  function annualIncomeTax(gross, pensionAnnual, family) {
    var income = gross - laborDeduction(gross);
    var personal = family * 1500000;
    var base = Math.max(0, income - personal - pensionAnnual);
    var tax = progressiveTax(base);
    var credit = laborTaxCredit(tax, gross);
    return Math.max(0, tax - credit - 130000);
  }

  /* ---------- 유틸 ---------- */
  function row(parent, label, value, isTotal) {
    var d = document.createElement('div');
    d.className = 'row' + (isTotal ? ' total' : '');
    var a = document.createElement('span');
    a.textContent = label;
    var b = document.createElement('span');
    b.textContent = value;
    d.appendChild(a);
    d.appendChild(b);
    parent.appendChild(d);
    return d;
  }

  /* ---------- 연봉 실수령액 ---------- */
  function computeSalary() {
    var annual = num(el.salary.value) * 10000;
    var meal = Math.min(num(el.meal.value) * 10000, MEAL_LIMIT);
    var family = Math.max(1, Math.floor(num(el.family.value)) || 1);

    if (annual <= 0) {
      el.net.textContent = '-';
      el.netYear.textContent = '';
      el.salaryBreakdown.innerHTML = '';
      last.salary = null;
      return;
    }

    var monthly = annual / 12;
    var taxable = Math.max(0, monthly - meal);
    var pension = Math.floor(Math.min(taxable, PENSION_CAP) * 0.0475 / 10) * 10;
    var health = Math.floor(taxable * 0.03595);
    var ltc = Math.floor(health * 0.1314);
    var employ = Math.floor(taxable * 0.009);

    var annualTax = annualIncomeTax(annual, pension * 12, family);
    var tax = Math.floor((annualTax / 12) / 10) * 10;
    var local = Math.floor((tax * 0.1) / 10) * 10;

    var deduct = pension + health + ltc + employ + tax + local;
    var net = Math.round(monthly - deduct);
    var grossRounded = Math.round(monthly);

    el.net.textContent = cur(net);
    el.netYear.textContent = t('calc.salary.netYear', { v: cur(net * 12) });

    el.salaryBreakdown.innerHTML = '';
    row(el.salaryBreakdown, t('calc.salary.gross'), cur(grossRounded));
    row(el.salaryBreakdown, t('calc.salary.pension'), '-' + cur(pension));
    row(el.salaryBreakdown, t('calc.salary.health'), '-' + cur(health));
    row(el.salaryBreakdown, t('calc.salary.ltc'), '-' + cur(ltc));
    row(el.salaryBreakdown, t('calc.salary.employ'), '-' + cur(employ));
    row(el.salaryBreakdown, t('calc.salary.tax'), '-' + cur(tax));
    row(el.salaryBreakdown, t('calc.salary.local'), '-' + cur(local));
    row(el.salaryBreakdown, t('calc.salary.totalDeduct'), '-' + cur(deduct), true);
    row(el.salaryBreakdown, t('calc.salary.rate', { v: (net / grossRounded * 100).toFixed(1) + '%' }), '');

    last.salary = { net: net, gross: grossRounded, pension: pension, health: health, ltc: ltc, employ: employ, tax: tax, local: local, deduct: deduct };
  }

  /* ---------- 주휴수당 ---------- */
  function computeWeekly() {
    var wage = num(el.wage.value);
    var hours = num(el.hours.value);
    var days = num(el.days.value);

    if (wage <= 0 || hours <= 0) {
      el.weekPay.textContent = '-';
      el.weekSub.textContent = '';
      el.weekBreakdown.innerHTML = '';
      el.warn.hidden = true;
      last.weekly = null;
      return;
    }

    var eligible = hours >= 15;
    var holidayHours = eligible ? Math.min(8, hours / 40 * 8) : 0;
    var holidayPay = Math.round(holidayHours * wage);
    var weekPay = Math.round(hours * wage) + holidayPay;
    var monthPay = Math.round(weekPay * 4.345);

    el.weekPay.textContent = cur(holidayPay);
    el.weekSub.textContent = t('calc.weekly.weekPay', { v: cur(weekPay) }) + ' · ' + t('calc.weekly.monthPay', { v: cur(monthPay) });

    el.weekBreakdown.innerHTML = '';
    row(el.weekBreakdown, t('calc.weekly.wage'), cur(wage));
    row(el.weekBreakdown, t('calc.weekly.hoursCalc', { v: (Math.round(holidayHours * 100) / 100) }), cur(holidayPay));
    row(el.weekBreakdown, t('calc.weekly.weekPayLabel'), cur(weekPay));
    row(el.weekBreakdown, t('calc.weekly.monthPayLabel'), cur(monthPay), true);

    var warnings = [];
    if (wage < MIN_WAGE_2026) warnings.push(t('calc.weekly.belowMin'));
    if (!eligible) warnings.push(t('calc.weekly.under15'));
    el.warn.hidden = warnings.length === 0;
    el.warn.textContent = warnings.join(' ');

    last.weekly = { wage: wage, holidayHours: holidayHours, holidayPay: holidayPay, weekPay: weekPay, monthPay: monthPay, days: days };
  }

  /* ---------- 부가세 ---------- */
  function computeVat() {
    var amount = num(el.vat.value);
    var supply, tax, total;
    if (vatMode === 'total') {
      total = amount;
      supply = Math.round(total / 1.1);
      tax = total - supply;
    } else {
      supply = amount;
      tax = Math.round(supply * 0.1);
      total = supply + tax;
    }
    el.vatSupply.textContent = cur(supply);
    el.vatTax.textContent = cur(tax);
    el.vatTotal.textContent = cur(total);
    last.vat = { supply: supply, tax: tax, total: total, mode: vatMode };
  }

  /* ---------- 평수 ---------- */
  function computePyeong() {
    var v = num(el.pyeong.value);
    var p, m2;
    if (pyeongMode === 'm2') {
      m2 = v;
      p = v / PYEONG;
    } else {
      p = v;
      m2 = v * PYEONG;
    }
    var f = function (n) {
      var r = Math.round(n * 100) / 100;
      return window.PT.fmt(r);
    };
    el.pyPyeong.textContent = f(p) + '평';
    el.pyM2.textContent = f(m2) + '㎡';
    last.pyeong = { pyeong: f(p), m2: f(m2) };
  }

  /* ---------- 저장/복원 ---------- */
  function save() {
    window.PT.save(KEY, {
      salary: { annual: el.salary.value, meal: el.meal.value, family: el.family.value },
      weekly: { wage: el.wage.value, hours: el.hours.value, days: el.days.value },
      vat: { mode: vatMode, amount: el.vat.value },
      pyeong: { mode: pyeongMode, value: el.pyeong.value }
    });
  }

  function computeAll() {
    computeSalary();
    computeWeekly();
    computeVat();
    computePyeong();
  }

  function setVatMode(mode) {
    vatMode = mode;
    el.vatMode.querySelectorAll('[data-vatmode]').forEach(function (b) {
      var on = b.getAttribute('data-vatmode') === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    computeVat();
    save();
  }

  function setPyeongMode(mode) {
    pyeongMode = mode;
    el.pyeongMode.querySelectorAll('[data-pmode]').forEach(function (b) {
      var on = b.getAttribute('data-pmode') === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.pyeongUnit.textContent = mode === 'm2' ? '㎡' : t('calc.pyeong.pyeong');
    computePyeong();
    save();
  }

  /* ---------- 복사 ---------- */
  function copySalary() {
    if (!last.salary) { window.PT.toast(t('toast.copyFail')); return; }
    var s = last.salary;
    var lines = [
      t('calc.salary.net') + ': ' + cur(s.net),
      t('calc.salary.gross') + ': ' + cur(s.gross),
      t('calc.salary.pension') + ': -' + cur(s.pension),
      t('calc.salary.health') + ': -' + cur(s.health),
      t('calc.salary.ltc') + ': -' + cur(s.ltc),
      t('calc.salary.employ') + ': -' + cur(s.employ),
      t('calc.salary.tax') + ': -' + cur(s.tax),
      t('calc.salary.local') + ': -' + cur(s.local),
      t('calc.salary.totalDeduct') + ': -' + cur(s.deduct)
    ];
    window.PT.copy(lines.join('\n'));
  }

  function copyWeekly() {
    if (!last.weekly) { window.PT.toast(t('toast.copyFail')); return; }
    var w = last.weekly;
    var lines = [
      t('calc.weekly.wage') + ': ' + cur(w.wage),
      t('calc.weekly.hoursCalc', { v: (Math.round(w.holidayHours * 100) / 100) }) + ' → ' + cur(w.holidayPay),
      t('calc.weekly.net') + ': ' + cur(w.holidayPay),
      t('calc.weekly.weekPay', { v: cur(w.weekPay) }),
      t('calc.weekly.monthPay', { v: cur(w.monthPay) })
    ];
    window.PT.copy(lines.join('\n'));
  }

  function copyVat() {
    if (!last.vat) return;
    var v = last.vat;
    window.PT.copy([
      t('calc.vat.supply') + ': ' + cur(v.supply),
      t('calc.vat.tax') + ': ' + cur(v.tax),
      t('calc.vat.total') + ': ' + cur(v.total)
    ].join('\n'));
  }

  function copyPyeong() {
    if (!last.pyeong) return;
    window.PT.copy(last.pyeong.pyeong + '평 = ' + last.pyeong.m2 + '㎡');
  }

  /* ---------- 초기화 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    el = {
      salary: document.getElementById('salaryInput'),
      meal: document.getElementById('mealInput'),
      family: document.getElementById('familyInput'),
      net: document.getElementById('salaryNet'),
      netYear: document.getElementById('salaryNetYear'),
      salaryBreakdown: document.getElementById('salaryBreakdown'),
      salaryCopy: document.getElementById('salaryCopy'),
      wage: document.getElementById('wageInput'),
      hours: document.getElementById('weekHours'),
      days: document.getElementById('weekDays'),
      weekPay: document.getElementById('weeklyPay'),
      weekSub: document.getElementById('weeklySub'),
      weekBreakdown: document.getElementById('weeklyBreakdown'),
      warn: document.getElementById('weeklyWarn'),
      weeklyCopy: document.getElementById('weeklyCopy'),
      vatMode: document.getElementById('vatMode'),
      vat: document.getElementById('vatInput'),
      vatSupply: document.getElementById('vatSupply'),
      vatTax: document.getElementById('vatTax'),
      vatTotal: document.getElementById('vatTotal'),
      vatCopy: document.getElementById('vatCopy'),
      pyeongMode: document.getElementById('pyeongMode'),
      pyeong: document.getElementById('pyeongInput'),
      pyeongUnit: document.getElementById('pyeongUnit'),
      pyPyeong: document.getElementById('pyPyeong'),
      pyM2: document.getElementById('pyM2'),
      pyeongCopy: document.getElementById('pyeongCopy')
    };

    var saved = window.PT.load(KEY, null);
    if (saved) {
      if (saved.salary) {
        if (saved.salary.annual) el.salary.value = saved.salary.annual;
        if (saved.salary.meal) el.meal.value = saved.salary.meal;
        if (saved.salary.family) el.family.value = saved.salary.family;
      }
      if (saved.weekly) {
        if (saved.weekly.wage) el.wage.value = saved.weekly.wage;
        if (saved.weekly.hours) el.hours.value = saved.weekly.hours;
        if (saved.weekly.days) el.days.value = saved.weekly.days;
      }
      if (saved.vat) {
        if (saved.vat.amount) el.vat.value = saved.vat.amount;
        vatMode = saved.vat.mode === 'total' ? 'total' : 'supply';
      }
      if (saved.pyeong) {
        if (saved.pyeong.value) el.pyeong.value = saved.pyeong.value;
        pyeongMode = saved.pyeong.mode === 'm2' ? 'm2' : 'pyeong';
      }
    }

    [el.salary, el.meal, el.family, el.wage, el.hours, el.days, el.vat].forEach(function (inp) {
      window.PT.attachComma(inp);
    });

    [el.salary, el.meal, el.family].forEach(function (inp) {
      inp.addEventListener('input', function () { computeSalary(); save(); });
    });
    [el.wage, el.hours, el.days].forEach(function (inp) {
      inp.addEventListener('input', function () { computeWeekly(); save(); });
    });
    el.vat.addEventListener('input', function () { computeVat(); save(); });
    el.pyeong.addEventListener('input', function () { computePyeong(); save(); });

    el.vatMode.querySelectorAll('[data-vatmode]').forEach(function (b) {
      b.addEventListener('click', function () { setVatMode(b.getAttribute('data-vatmode')); });
    });
    el.pyeongMode.querySelectorAll('[data-pmode]').forEach(function (b) {
      b.addEventListener('click', function () { setPyeongMode(b.getAttribute('data-pmode')); });
    });

    el.salaryCopy.addEventListener('click', copySalary);
    el.weeklyCopy.addEventListener('click', copyWeekly);
    el.vatCopy.addEventListener('click', copyVat);
    el.pyeongCopy.addEventListener('click', copyPyeong);

    setVatMode(vatMode);
    setPyeongMode(pyeongMode);
    computeAll();

    window.PT.initTabs(document, function (id) {
      if (id === 'salary') computeSalary();
      if (id === 'weekly') computeWeekly();
      if (id === 'vat') computeVat();
      if (id === 'pyeong') computePyeong();
    });

    document.addEventListener('pt:lang', function () {
      setPyeongMode(pyeongMode);
      computeAll();
    });
  });

  window.__PT_CALC__ = {
    salary: computeSalary,
    weekly: computeWeekly,
    vat: computeVat,
    pyeong: computePyeong,
    getLast: function () { return last; }
  };
})();
