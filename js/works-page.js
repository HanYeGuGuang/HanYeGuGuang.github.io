/* 短视频作品页：拉 /works 接口并渲染 */
(function () {
  var API = 'https://api.hanyeguguang.ccwu.cc';
  var PLAT_NAME = { youtube: 'YouTube', bilibili: '哔哩哔哩', douyin: '抖音', kuaishou: '快手' };

  /* 站内镜像：平台作品若在本地留了同一条片子，就用本地视频播放、本地封面，
     并可按需覆盖标题。键取作品 id（YouTube 即视频 ID），拿不到 id 时退化为 URL 匹配。 */
  var LOCAL = {
    'UXADRzwq4-M': {
      file: 'video/2026-11-23.mp4',
      cover: 'video/2026-11-23.jpg',
      title: '足球场上的动漫头'
    },
    'nahidas-eyes': {
      file: 'video/nahidas-eyes.mp4',
      cover: 'video/nahidas-eyes-169.jpg',
      title: "Nahida's Eyes ⭐ #genshinimpact",
      credit: '原作 Berita Teyvat',
      creditUrl: 'https://www.youtube.com/@BeryIceyVat'
    },
    'm17980455308591150': {
      file: 'video/blog-intro.mp4',
      cover: 'video/blog-intro-169.jpg',
      title: '个人博客网站已上线，访问前先看看介绍吧#个人博客 #博客介绍 #寒夜孤光 #カンヤココウ'
    },
    /* 站长把同一支介绍片也发到了 YouTube，这里仍用本站原片播放 */
    'm17980510434782071': {
      file: 'video/blog-intro.mp4',
      cover: 'video/blog-intro-169.jpg',
      title: '个人博客网站已上线，访问前先看看介绍吧#个人博客 #博客介绍 #寒夜孤光 #カンヤココウ'
    },
    'https://youtu.be/HPqv5g-v1PU?si=MlNET-JfiavMBXnQ': {
      file: 'video/blog-intro.mp4',
      cover: 'video/blog-intro-169.jpg',
      title: '个人博客网站已上线，访问前先看看介绍吧#个人博客 #博客介绍 #寒夜孤光 #カンヤココウ'
    },
    'douyin-blog-intro': {
      file: 'video/blog-intro.mp4',
      cover: 'video/blog-intro-169.jpg',
      title: '个人博客网站已上线，访问前先看看介绍吧#个人博客 #博客介绍 #寒夜孤光 #カンヤココウ'
    },
    'bilibili-blog-intro': {
      file: 'video/blog-intro.mp4',
      cover: 'video/blog-intro-169.jpg',
      title: '个人博客网站已上线，访问前先看看介绍吧#个人博客 #博客介绍 #寒夜孤光 #カンヤココウ'
    }
  };

  /* 站内补充条目统一放 js/works-extra.js，角标与作品页共用 */
  var EXTRA = window.HG_WORKS_EXTRA || {};
  function localOf(it) {
    return LOCAL[it.id] || LOCAL[it.url] || null;
  }

  /* ==== 站内播放 ==== */
  function embedSrc(it) {
    var u = it.url || '';
    var m;
    if (it.platform === 'youtube' || /youtu/.test(u)) {
      m = u.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{6,})/);
      if (m) return 'https://www.youtube-nocookie.com/embed/' + m[1] + '?autoplay=1&rel=0&playsinline=1';
    }
    if (it.platform === 'bilibili' || /bilibili\.com/.test(u)) {
      m = u.match(/(BV[0-9A-Za-z]{10})/);
      if (m) return 'https://player.bilibili.com/player.html?bvid=' + m[1] + '&autoplay=1&high_quality=1&danmaku=0';
      m = u.match(/\/video\/av(\d+)/i);
      if (m) return 'https://player.bilibili.com/player.html?aid=' + m[1] + '&autoplay=1&high_quality=1&danmaku=0';
    }
    if (it.platform === 'douyin' || /douyin\.com/.test(u)) {
      m = u.match(/\/video\/(\d{8,})/);
      if (m) return 'https://open.douyin.com/player/video?vid=' + m[1] + '&autoplay=1';
    }
    return null;
  }

  var modal = document.getElementById('wkModal'),
      iframe = document.getElementById('wkIframe'),
      video = document.getElementById('wkVideo'),
      mTitle = document.getElementById('wkTitle'),
      mPlat = document.getElementById('wkPlat'),
      mOut = document.getElementById('wkOut');

  function setPlat(txt) {
    if (!mPlat) return;
    mPlat.textContent = txt || '';
    if (txt) mPlat.removeAttribute('hidden'); else mPlat.setAttribute('hidden', '');
  }

  function stopAll() {
    if (iframe) iframe.removeAttribute('src');
    if (video) { try { video.pause(); } catch (e) {} video.removeAttribute('src'); video.load(); }
    modal.classList.remove('vid');
  }
  function closePlayer() {
    if (!modal) return;
    modal.classList.remove('on');
    modal.setAttribute('aria-hidden', 'true');
    stopAll();
    document.documentElement.style.overflow = '';
  }
  function openPlayer(it, src) {
    mTitle.textContent = it.title || '作品';
    mOut.href = it.url;
    mOut.textContent = '去平台看';
    setPlat('');
    modal.classList.remove('vid');
    iframe.src = src;
    modal.classList.add('on');
    modal.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden';
  }
  /* 站内本地视频：同一弹窗，切到 <video> 竖屏模式 */
  function openClip(file, title, plat) {
    mTitle.textContent = title || '短片';
    setPlat(plat || '');
    mOut.href = file;
    mOut.textContent = '下载原片';
    iframe.removeAttribute('src');
    modal.classList.add('vid', 'on');
    modal.setAttribute('aria-hidden', 'false');
    video.src = file;
    var pr = video.play();
    if (pr && pr.catch) pr.catch(function () {});
    document.documentElement.style.overflow = 'hidden';
  }
  if (modal) {
    document.getElementById('wkClose').addEventListener('click', closePlayer);
    modal.addEventListener('click', function (e) { if (e.target === modal) closePlayer(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePlayer(); });
  }
  window.__openWork = openPlayer;
  window.__openClip = openClip;

  /* 站内短片卡片：点开在站内播放，不跳外部页面 */
  Array.prototype.forEach.call(document.querySelectorAll('[data-clip]'), function (a) {
    a.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a')) return; /* 卡内链（原作频道）优先 */
      e.preventDefault();
      openClip(a.getAttribute('data-clip'), a.getAttribute('data-title'), a.getAttribute('data-plat'));
    });
  });

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  /* 后台手动粘贴的链接常带分享文案，取其中第一个真正的网址 */
  function cleanUrl(u) { var m = String(u || '').match(/https?:\/\/[^\s"'\)）]+/); return m ? m[0] : (u || ''); }
  function fmt(ms) { if (!ms) return ''; var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }

  /* 平台分区展示顺序：快手 → 抖音 → 哔哩哔哩 → YouTube */
  var PLAT_ORDER = ['kuaishou', 'douyin', 'bilibili', 'youtube'];
  function byOrder(a, b) {
    var ia = PLAT_ORDER.indexOf(a.platform), ib = PLAT_ORDER.indexOf(b.platform);
    if (ia < 0) ia = 99; if (ib < 0) ib = 99;
    return ia - ib;
  }

  fetch(API + '/works?t=' + Date.now(), { credentials: 'omit' }).then(function (r) { return r.json(); }).then(function (d) {
    var src = ((d && d.sources) || []).slice().sort(byOrder);
    var plat = document.getElementById('plat'), body = document.getElementById('body');
    plat.innerHTML = ''; body.innerHTML = '';
    if (!src.length) { body.appendChild(el('p', 'wk-note', '暂时拿不到作品列表，请稍后再来。')); return; }
    src.forEach(function (s) {
      var c = el('span', 'chip');
      c.appendChild(el('b', '', PLAT_NAME[s.platform] || s.label));
      var n = (s.items || []).length + ((EXTRA[s.platform] || []).length);
      c.appendChild(el('i', '', n ? (n + ' 条') : '跳转主页'));
      c.addEventListener('click', function () { window.open(cleanUrl(s.url), '_blank', 'noopener'); });
      plat.appendChild(c);
    });

    src.forEach(function (s) {
      if (EXTRA[s.platform] && EXTRA[s.platform].length) {
        s = Object.assign({}, s, { items: (s.items || []).concat(EXTRA[s.platform]) });
      }
      var h = el('h2', 'section');
      h.appendChild(document.createTextNode(PLAT_NAME[s.platform] || s.label));
      var hasItems = !!(s.items && s.items.length) || !!(EXTRA[s.platform] && EXTRA[s.platform].length);
      h.appendChild(el('span', 'tag', s.status === 'ok' ? '站点同步' : (hasItems ? '手动精选' : '主页入口')));
      var go = el('a', 'wk-go', '主页看全部 →');
      go.href = cleanUrl(s.url); go.target = '_blank'; go.rel = 'noopener';
      go.title = '去 ' + (PLAT_NAME[s.platform] || s.label) + ' 主页';
      h.appendChild(go);
      body.appendChild(h);

      if (s.items && s.items.length) {
        var g = el('div', 'wk-grid');
        s.items.forEach(function (it) {
          var mir = localOf(it);
          if (mir && mir.title) it = Object.assign({}, it, { title: mir.title });
          if (mir && mir.cover) it = Object.assign({}, it, { cover: mir.cover });
          var a = el('a', 'card wk-card');
          var esrc = embedSrc(it);
          a.href = cleanUrl(it.url); a.target = '_blank'; a.rel = 'noopener';
          if (mir) {
            a.addEventListener('click', function (e) { e.preventDefault(); openClip(mir.file, it.title, PLAT_NAME[s.platform] || s.label); });
          } else if (esrc) {
            a.addEventListener('click', function (e) { e.preventDefault(); openPlayer(it, esrc); });
          }
          var th = el('div', 'wk-thumb play');
          var platName = PLAT_NAME[s.platform] || s.label || '视频';
          function placeholder() { th.classList.add('noimg'); if (!th.querySelector('.ph')) th.appendChild(el('span', 'ph', platName)); }
          if (it.cover) {
            var img = new Image(); img.loading = 'lazy'; img.src = it.cover; img.alt = '';
            img.onerror = function () { this.remove(); placeholder(); };
            img.onload = function () { th.classList.remove('play'); };
            th.appendChild(img);
          } else {
            placeholder();
          }
          if (it.pin) th.appendChild(el('span', 'pin', '置顶'));
          th.appendChild(el('span', 'pl', PLAT_NAME[s.platform] || s.label));
          if (esrc || mir) th.appendChild(el('span', 'pl wk-inpl', '站内播放'));
          a.appendChild(th);
          var cb = el('div', 'wk-body');
          cb.appendChild(el('p', 'wk-name', it.title || '（无标题）'));
          cb.appendChild(el('div', 'wk-date', fmt(it.at)));
          if (mir && mir.credit) {
            var cd = el('div', 'wk-date wk-credit', '原作 ');
            if (mir.creditUrl) {
              var cl = el('a', 'wk-src-link', mir.credit.replace(/^原作\s*/, ''));
              cl.href = mir.creditUrl; cl.target = '_blank'; cl.rel = 'noopener';
              cd.appendChild(cl);
            } else {
              cd.textContent = mir.credit;
            }
            cb.appendChild(cd);
          }
          a.appendChild(cb);
          g.appendChild(a);
        });
        body.appendChild(g);
        return;
      }
      var gate = el('div', 'card wk-gate');
      var msg = s.status === 'blocked'
        ? ((PLAT_NAME[s.platform] || s.label) + ' 这边没法自动同步（' + (s.message || '平台限制') + '），点下面按钮直接去主页看最新。')
        : ('暂时没同步到 ' + (PLAT_NAME[s.platform] || s.label) + ' 的作品，点下面按钮去主页。');
      gate.appendChild(el('p', '', msg));
      var go = el('a', 'btn', '去 ' + (PLAT_NAME[s.platform] || s.label) + ' 主页 →');
      go.href = s.url; go.target = '_blank'; go.rel = 'noopener'; go.style.alignSelf = 'flex-start';
      gate.appendChild(go);
      body.appendChild(gate);
    });
  }).catch(function () {
    document.getElementById('body').innerHTML = '<p class="wk-note">读取失败，请检查网络后刷新。</p>';
  });
})();
