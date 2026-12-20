/* 顶栏：左侧汉堡菜单 + 居中 logo + 右侧站内搜索（布局参考 xcnahida.cn） */
(function () {
  'use strict';

  var menuBtn = document.getElementById('menuBtn');
  var menuPanel = document.getElementById('siteMenu');
  var menuMask = document.getElementById('menuMask');
  var menuClose = document.getElementById('menuClose');
  var searchBtn = document.getElementById('searchBtn');
  var searchLayer = document.getElementById('searchLayer');
  var searchClose = document.getElementById('searchClose');
  var searchInput = document.getElementById('searchInput');
  var searchList = document.getElementById('searchList');

  var index = [];
  var items = [];
  var active = -1;

  function lock(on) {
    document.body.classList.toggle('nav-lock', !!on);
  }

  /* ---------- 菜单 ---------- */
  function openMenu() {
    if (!menuPanel) return;
    menuPanel.classList.add('open');
    menuMask.classList.add('show');
    menuPanel.setAttribute('aria-hidden', 'false');
    menuBtn.setAttribute('aria-expanded', 'true');
    lock(true);
  }

  function closeMenu() {
    if (!menuPanel) return;
    menuPanel.classList.remove('open');
    menuMask.classList.remove('show');
    menuPanel.setAttribute('aria-hidden', 'true');
    menuBtn.setAttribute('aria-expanded', 'false');
    lock(false);
  }

  if (menuBtn) {
    menuBtn.addEventListener('click', function () {
      if (menuPanel.classList.contains('open')) closeMenu();
      else openMenu();
    });
  }
  if (menuClose) menuClose.addEventListener('click', closeMenu);
  if (menuMask) menuMask.addEventListener('click', closeMenu);

  /* 分组折叠 */
  if (menuPanel) {
    menuPanel.addEventListener('click', function (e) {
      var head = e.target.closest ? e.target.closest('.mg-head') : null;
      if (head) {
        var group = head.closest('.menu-group');
        if (group) group.classList.toggle('open');
        return;
      }
      var a = e.target.closest ? e.target.closest('a[data-spy]') : null;
      if (a) closeMenu();
    });
  }

  /* 初始把抽屉与搜索层对辅助技术隐藏（样式上已 visibility:hidden） */
  if (menuPanel) menuPanel.setAttribute('aria-hidden', 'true');
  if (searchLayer) searchLayer.setAttribute('aria-hidden', 'true');

  /* ---------- 搜索索引 ---------- */
  function textOf(el) {
    var c = el.cloneNode(true);
    [].slice.call(c.querySelectorAll('.tag')).forEach(function (t) { t.remove(); });
    return (c.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function targetOf(el) {
    return el.closest('.card') || el.closest('section') || el;
  }

  function buildIndex() {
    index = [];
    var seen = [];

    function push(label, el, kind) {
      if (!label || !el) return;
      if (seen.indexOf(el) >= 0) return;
      seen.push(el);
      index.push({ label: label, el: el, kind: kind || '' });
    }

    push('关于我 · 个人简介', document.querySelector('.hero'), '主页');

    [].slice.call(document.querySelectorAll('h2.section[id]')).forEach(function (h) {
      push(textOf(h), h, '板块');
    });

    [].slice.call(document.querySelectorAll('.card')).forEach(function (card) {
      var h = card.querySelector('.card-head h2, h2, h3');
      if (!h) return;
      var sec = card.closest('section');
      var secTitle = sec && sec.querySelector('h2.section') ? textOf(sec.querySelector('h2.section')) : '';
      push(textOf(h), card, secTitle || '卡片');
    });

    push('联系作者 · 邮箱与社交账号', document.getElementById('contact'), '板块');
    push('世界时钟 · 下载', document.getElementById('worldclock'), '板块');
    push('VPN 检测', document.getElementById('vpn'), '板块');
    push('IP 查询', document.getElementById('ip'), '板块');
    push('小游戏 · IP, PLEASE', document.getElementById('game'), '板块');
  }

  function render(q) {
    if (!searchList) return;
    var query = (q || '').trim().toLowerCase();
    items = [];
    active = -1;
    searchList.innerHTML = '';

    var pool = index.filter(function (it) {
      if (!query) return true;
      return it.label.toLowerCase().indexOf(query) >= 0;
    }).slice(0, 12);

    if (!pool.length) {
      var empty = document.createElement('li');
      empty.className = 'search-empty';
      empty.textContent = '没有找到相关内容';
      searchList.appendChild(empty);
      return;
    }

    pool.forEach(function (it, i) {
      var li = document.createElement('li');
      li.className = 'search-item';
      li.setAttribute('role', 'option');
      li.setAttribute('data-i', String(i));

      var t = document.createElement('span');
      t.className = 'si-title';
      t.textContent = it.label;

      var k = document.createElement('span');
      k.className = 'si-kind';
      k.textContent = it.kind;

      li.appendChild(t);
      li.appendChild(k);
      li.addEventListener('click', function () {
        go(it.el);
      });
      searchList.appendChild(li);
      items.push({ li: li, el: it.el, label: it.label });
    });

    highlight(0);
  }

  function highlight(i) {
    if (!items.length) return;
    active = (i + items.length) % items.length;
    items.forEach(function (o, n) {
      o.li.classList.toggle('on', n === active);
    });
    var cur = items[active].li;
    if (cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  function go(el) {
    closeSearch();
    if (!el) return;
    var y = el.getBoundingClientRect().top + window.pageYOffset - 70;
    try {
      window.scrollTo({ top: y, behavior: 'smooth' });
    } catch (e) {
      window.scrollTo(0, y);
    }
    el.classList.add('flash');
    window.setTimeout(function () { el.classList.remove('flash'); }, 1200);
  }

  /* ---------- 搜索层 ---------- */
  function openSearch() {
    if (!searchLayer) return;
    if (!index.length) buildIndex();
    searchLayer.classList.add('show');
    searchLayer.setAttribute('aria-hidden', 'false');
    searchBtn.setAttribute('aria-expanded', 'true');
    lock(true);
    render('');
    if (searchInput) {
      searchInput.value = '';
      window.setTimeout(function () { searchInput.focus(); }, 60);
    }
  }

  function closeSearch() {
    if (!searchLayer) return;
    searchLayer.classList.remove('show');
    searchLayer.setAttribute('aria-hidden', 'true');
    searchBtn.setAttribute('aria-expanded', 'false');
    lock(false);
  }

  if (searchBtn) {
    searchBtn.addEventListener('click', function () {
      if (searchLayer.classList.contains('show')) closeSearch();
      else openSearch();
    });
  }
  if (searchClose) searchClose.addEventListener('click', closeSearch);
  if (searchLayer) {
    searchLayer.addEventListener('click', function (e) {
      if (e.target === searchLayer) closeSearch();
    });
  }
  if (searchInput) {
    searchInput.addEventListener('input', function () { render(searchInput.value); });
    searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (items.length) go(items[active < 0 ? 0 : active].el);
      }
    });
  }

  /* ---------- 快捷键与统一关闭 ---------- */
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable);

    if (e.key === 'Escape') {
      closeMenu();
      closeSearch();
      return;
    }
    if (typing) return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      openSearch();
    }
  });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 1180) closeMenu();
  }, { passive: true });
})();