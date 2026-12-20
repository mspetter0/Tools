/* ==========================================================================
   PickTools — 재방문 UX (최근 사용·즐겨찾기·홈 필터·결과 복사/링크 공유 바)
   의존: i18n.js, common.js (window.PT). 각 페이지 맨 끝(도구 스크립트 뒤)에서 불러온다.
   - 도구 페이지: <body data-tool="slug"> → 최근 사용 기록, ⭐ 즐겨찾기 버튼, 공유 바 삽입
   - 홈: .tool-item[data-tool][data-cat] 카드 → 검색·카테고리 필터, 최근/즐겨찾기 섹션
   저장 키: pt.recent.v1 (최근 사용 [{s, t}]), pt.fav.v1 (즐겨찾기 slug 배열)
   ========================================================================== */
(function () {
  'use strict';

  var PT = window.PT;
  if (!PT) return;

  var RKEY = 'pt.recent.v1';
  var FKEY = 'pt.fav.v1';
  var MAX_RECENT = 8;
  var SLUG_RE = /^[a-z]{2,16}$/;

  function t(k, v) { return PT.t(k, v); }

  /* ---------- 최근 사용 · 즐겨찾기 저장소 ---------- */
  function getRecent() {
    var list = PT.load(RKEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (r) { return r && SLUG_RE.test(r.s); });
  }
  function pushRecent(slug) {
    if (!SLUG_RE.test(slug)) return;
    var list = getRecent().filter(function (r) { return r.s !== slug; });
    list.unshift({ s: slug, t: Date.now() });
    PT.save(RKEY, list.slice(0, MAX_RECENT));
  }
  function getFavs() {
    var list = PT.load(FKEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (s) { return SLUG_RE.test(s); });
  }
  function isFav(slug) { return getFavs().indexOf(slug) !== -1; }
  function toggleFav(slug) {
    var list = getFavs();
    var i = list.indexOf(slug);
    if (i === -1) list.unshift(slug); else list.splice(i, 1);
    PT.save(FKEY, list);
    document.dispatchEvent(new CustomEvent('pt:fav', { detail: { slug: slug, on: i === -1 } }));
    return i === -1;
  }
  PT.recent = getRecent;
  PT.favs = getFavs;
  PT.toggleFav = toggleFav;

  var STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2 6.6 20.1l1-6.1-4.4-4.3 6.1-.9z"/></svg>';

  function paintFavBtn(btn, on) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = btn.querySelector('.fav-label');
    if (label) label.textContent = t(on ? 'hub.fav.on' : 'hub.fav.off');
    btn.setAttribute('aria-label', t(on ? 'hub.fav.removeAria' : 'hub.fav.addAria'));
    btn.setAttribute('title', t(on ? 'hub.fav.removeAria' : 'hub.fav.addAria'));
  }

  /* ---------- 공유 상태 (일반 폼) ---------- */
  // 도구 카드 안 input/textarea/select 값을 ?s= 로 담고, 열 때 복원한 뒤 input/change 이벤트를 보낸다.
  function formFields(root) {
    return Array.prototype.slice.call((root || document).querySelectorAll('.app-card input[id], .app-card textarea[id], .app-card select[id]'))
      .filter(function (f) { return f.type !== 'file' && f.type !== 'password' && !f.hasAttribute('data-noshare'); });
  }
  function activeTab() {
    var tab = document.querySelector('.app-card [role="tab"][aria-selected="true"]');
    return tab ? tab.getAttribute('data-tab') : '';
  }
  PT.formShareUrl = function () {
    var data = {};
    formFields().forEach(function (f) {
      data[f.id] = (f.type === 'checkbox' || f.type === 'radio') ? (f.checked ? 1 : 0) : String(f.value).slice(0, 1500);
    });
    return PT.shareUrl({ s: PT.encode(data), tab: activeTab() });
  };
  function restoreFormState() {
    var qs = new URLSearchParams(location.search);
    var tab = qs.get('tab');
    if (tab && /^[a-z]{2,16}$/.test(tab)) {
      var tabBtn = document.querySelector('.app-card [role="tab"][data-tab="' + tab + '"]');
      if (tabBtn) tabBtn.click();
    }
    if (!qs.get('s')) return;
    var data = PT.decode(qs.get('s'));
    if (!data || typeof data !== 'object') return;
    formFields().forEach(function (f) {
      if (!Object.prototype.hasOwnProperty.call(data, f.id)) return;
      var v = data[f.id];
      if (f.type === 'checkbox' || f.type === 'radio') f.checked = !!v;
      else if (f.tagName === 'SELECT') {
        var ok = Array.prototype.some.call(f.options, function (o) { return o.value === String(v); });
        if (ok) f.value = String(v);
      } else f.value = String(v).slice(0, 1500);
      f.dispatchEvent(new Event('input', { bubbles: true }));
      f.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  /* ---------- 도구별 결과 복사 · 공유 동작 ---------- */
  function clickIf(sel) {
    var b = document.querySelector(sel);
    if (b) { b.click(); return true; }
    return false;
  }
  function textsOf(sel) {
    return Array.prototype.map.call(document.querySelectorAll(sel), function (n) {
      return n.textContent.replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
  }
  function withLink(text, url) { return text + '\n' + (url || PT.shareUrl({})); }

  var BUILTIN = {
    ladder: {
      copy: function () {
        var pairs = textsOf('#pairList .pair, .pair-list .pair');
        if (!pairs.length) return null;
        return withLink('[' + t('ladder.h1') + ']\n' + pairs.join('\n'));
      },
      share: function () { return clickIf('#shareBtn'); }
    },
    pinball: {
      copy: function () {
        var chips = textsOf('#pbResult .pb-chip');
        if (!chips.length) return null;
        return withLink('[' + t('pinball.h1') + ']\n' + chips.join('\n'));
      },
      share: function () { return clickIf('#pbShare'); }
    },
    random: {
      copy: function () {
        var tab = activeTab();
        if (tab === 'wheel') return clickIf('#wheelCopyBtn');
        if (tab === 'team') return clickIf('#teamCopyBtn');
        var balls = textsOf('#drawHistory .ball');
        if (!balls.length) return null;
        return withLink('[' + t('random.tab.draw') + '] ' + balls.join(', '), PT.formShareUrl());
      },
      share: function () { return PT.formShareUrl(); }
    },
    timer: {
      copy: function () {
        var d = document.getElementById('timeDisplay');
        return d ? withLink('⏱ ' + t('timer.h1') + ' ' + d.textContent.trim()) : null;
      },
      share: function () { return clickIf('#shareTimer'); }
    },
    calc: {
      copy: function () { return clickIf('#' + (activeTab() || 'salary') + 'Copy'); },
      share: function () { return PT.formShareUrl(); }
    },
    charcount: {
      copy: function () {
        var v = function (id) { var n = document.getElementById(id); return n ? n.textContent.trim() : '0'; };
        if (v('cntAll') === '0') return null;
        return withLink(t('hub.cc.summary', { all: v('cntAll'), ns: v('cntNoSpace'), b: v('bytesUtf8') }));
      },
      share: function () { return PT.shareUrl({}); }
    }
  };

  var provider = null;
  PT.registerTool = function (p) { provider = p; };

  function runCopy(slug) {
    var p = provider || BUILTIN[slug];
    var r = p && p.copy ? p.copy() : null;
    if (r === true) return;               // 도구 자체 버튼이 처리
    if (!r) { PT.toast(t('hub.noResult')); return; }
    PT.copy(r);
  }
  function runShare(slug) {
    var p = provider || BUILTIN[slug];
    var r = p && p.share ? p.share() : PT.shareUrl({});
    if (r === true) return;
    if (!r) r = PT.shareUrl({});
    var done = function () { PT.toast(t('toast.shareCopied')); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(r).then(done, function () { PT.copy(r); });
    } else {
      PT.copy(r);
    }
  }

  /* ---------- 도구 페이지 ---------- */
  function initToolPage(slug) {
    pushRecent(slug);

    // ⭐ 즐겨찾기 버튼 (제목 아래 배지 줄 옆)
    var head = document.querySelector('.tool-head');
    if (head && !head.querySelector('.fav-toggle')) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fav-toggle';
      btn.innerHTML = STAR_SVG + '<span class="fav-label"></span>';
      btn.addEventListener('click', function () {
        var on = toggleFav(slug);
        paintFavBtn(btn, on);
        PT.toast(t(on ? 'hub.fav.added' : 'hub.fav.removed'));
      });
      var badges = head.querySelector('.badges');
      if (badges) badges.appendChild(btn); else head.appendChild(btn);
      paintFavBtn(btn, isFav(slug));
      document.addEventListener('pt:lang', function () { paintFavBtn(btn, isFav(slug)); });
    }

    // 결과 복사 · 링크 공유 바 (마지막 도구 카드 바로 아래)
    var cards = document.querySelectorAll('main .app-card');
    var last = cards[cards.length - 1];
    if (last && !document.getElementById('shareBar')) {
      var bar = document.createElement('div');
      bar.className = 'share-bar';
      bar.id = 'shareBar';
      bar.innerHTML =
        '<p class="share-bar-note"><span class="dot" aria-hidden="true"></span><span data-i18n="hub.autosave"></span></p>' +
        '<div class="share-bar-btns">' +
        '<button type="button" class="btn btn-sm btn-soft" id="hubCopy" data-i18n="hub.copy"></button>' +
        '<button type="button" class="btn btn-sm" id="hubShare" data-i18n="hub.share"></button>' +
        '</div>';
      last.parentNode.insertBefore(bar, last.nextSibling);
      bar.querySelector('#hubCopy').addEventListener('click', function () { runCopy(slug); });
      bar.querySelector('#hubShare').addEventListener('click', function () { runShare(slug); });
      PT.applyI18n();
    }

    if (slug === 'random' || slug === 'calc' || (provider && provider.formShare)) restoreFormState();
  }

  /* ---------- 홈 ---------- */
  function initHome() {
    var input = document.getElementById('toolSearch');
    var items = Array.prototype.slice.call(document.querySelectorAll('#toolGrid .tool-item'));
    var noResults = document.getElementById('noResults');
    var catBtns = Array.prototype.slice.call(document.querySelectorAll('[data-cat-btn]'));
    var cat = 'all';

    function filter() {
      var s = (input && input.value || '').trim().toLowerCase();
      var shown = 0;
      items.forEach(function (it) {
        var card = it.querySelector('.tool-card');
        var hay = (card.getAttribute('data-search') + ' ' + card.textContent).toLowerCase();
        var okQ = !s || hay.indexOf(s) !== -1;
        var okC = cat === 'all' || it.getAttribute('data-cat') === cat;
        var ok = okQ && okC;
        it.hidden = !ok;
        if (ok) shown++;
      });
      if (noResults) noResults.hidden = shown !== 0;
      var cnt = document.getElementById('toolCount');
      if (cnt) cnt.textContent = t('hub.count', { n: shown });
    }
    PT.filterTools = filter;

    catBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        cat = b.getAttribute('data-cat-btn');
        catBtns.forEach(function (x) {
          var on = x === b;
          x.classList.toggle('active', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        filter();
      });
    });
    if (input) {
      input.addEventListener('input', filter);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          var first = items.filter(function (it) { return !it.hidden; })[0];
          if (first) location.href = first.querySelector('.tool-card').getAttribute('href');
        }
      });
    }
    document.querySelectorAll('[data-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = document.querySelector('.tool-card[data-tool="' + btn.getAttribute('data-jump') + '"]');
        if (card) card.click();
      });
    });

    // 카드별 ⭐ 버튼
    items.forEach(function (it) {
      var slug = it.getAttribute('data-tool');
      var b = it.querySelector('.fav-btn');
      if (!b) return;
      b.innerHTML = STAR_SVG;
      b.addEventListener('click', function (e) {
        e.preventDefault();
        var on = toggleFav(slug);
        PT.toast(t(on ? 'hub.fav.added' : 'hub.fav.removed'));
      });
    });

    function cardFor(slug) {
      var it = document.querySelector('#toolGrid .tool-item[data-tool="' + slug + '"]');
      return it ? it.querySelector('.tool-card') : null;
    }
    function miniCard(slug) {
      var src = cardFor(slug);
      if (!src) return null;
      var a = document.createElement('a');
      a.className = 'mini-card';
      a.href = src.getAttribute('href');
      a.setAttribute('data-tool', slug);
      var icon = src.querySelector('.tool-icon');
      var name = src.querySelector('h3');
      a.innerHTML = (icon ? icon.outerHTML : '') + '<span class="mini-name"></span>';
      a.querySelector('.mini-name').textContent = name ? name.textContent : slug;
      return a;
    }
    function renderShelf(wrapId, gridId, slugs) {
      var wrap = document.getElementById(wrapId);
      var grid = document.getElementById(gridId);
      if (!wrap || !grid) return;
      grid.innerHTML = '';
      slugs.forEach(function (s) {
        var c = miniCard(s);
        if (c) grid.appendChild(c);
      });
      wrap.hidden = grid.children.length === 0;
    }
    function renderShelves() {
      renderShelf('favWrap', 'favGrid', getFavs());
      renderShelf('recentWrap', 'recentGrid', getRecent().map(function (r) { return r.s; }).slice(0, 6));
      items.forEach(function (it) {
        var b = it.querySelector('.fav-btn');
        if (!b) return;
        var on = isFav(it.getAttribute('data-tool'));
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('aria-label', t(on ? 'hub.fav.removeAria' : 'hub.fav.addAria'));
        b.setAttribute('title', t(on ? 'hub.fav.removeAria' : 'hub.fav.addAria'));
      });
      var any = document.getElementById('shelves');
      if (any) any.hidden = document.getElementById('favWrap').hidden && document.getElementById('recentWrap').hidden;
    }
    var clearBtn = document.getElementById('recentClear');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      PT.clear(RKEY);
      renderShelves();
      PT.toast(t('hub.recent.cleared'));
    });

    document.addEventListener('pt:fav', renderShelves);
    document.addEventListener('pt:lang', function () { renderShelves(); filter(); });
    renderShelves();
    filter();
  }

  function start() {
    var slug = document.body.getAttribute('data-tool');
    if (slug && SLUG_RE.test(slug)) initToolPage(slug);
    if (document.getElementById('toolGrid')) initHome();
  }
  // common.js와 도구 스크립트의 DOMContentLoaded 처리 뒤에 실행되도록 맨 마지막에 등록된다.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
