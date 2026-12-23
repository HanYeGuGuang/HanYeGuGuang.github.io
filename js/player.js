(function () {
  var mp = document.getElementById('mp');
  if (!mp) return;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* 加歌只用写一行：file 音频路径 + name 歌名 + artist 歌手
     url / urlAlt / cover / lrc 全部按同名自动推导：
       music/abc.ogg  ->  music/abc.m4a  music/abc.jpg  music/abc.lrc
     想手动指定就额外写 url / urlAlt / cover / lrc 任一字段覆盖 */
  var LIST = [
    { file: 'music/pingfan-zhilu.mp3', name: '平凡之路', artist: '朴树' },
    { file: 'music/huiyipinhaogeini.mp3', name: '把回忆拼好给你', artist: 'cici_', cover: 'music/huiyipinhaogeini.jpg' },
    { file: 'music/huiyipinhaogeini-wangerlang.mp3', name: '把回忆拼好给你', artist: '王贰浪', cover: 'music/huiyipinhaogeini-wangerlang.jpg' },
    { file: 'music/muxuhuixiang.mp3', name: '暮色回响', artist: '吉星出租', cover: 'music/muxuhuixiang.jpg' },
    { file: 'music/xingzhuizhuimeng.mp3', name: '星河追梦 (Beyond the Stars)', artist: '三角洲行动', cover: 'music/xingzhuizhuimeng.jpg' },
    { file: 'music/nahidas-eyes.mp3', name: "Nahida's Eyes ⭐ #genshinimpact", artist: 'Berita Teyvat', cover: 'music/nahidas-eyes.jpg' }
  ];

  /* 歌单来源：MetingJS 兼容接口（custom-meting-api 的 /api/playlist 就是这种格式，
     返回 { success, period, data:[{ name, artist, url, pic, lrc }] }）。
     默认读同站的 playlist.json，想接自己的服务就改成 https://<域名>/api/playlist，
     同时在 index.html 的 CSP connect-src 里加上这个域名，否则会被拦。
     接口不可用时自动退回上面这份本地歌单。 */
  var PLAYLIST_API = 'playlist.json';
  /* 后台在 KV 维护的歌单优先；KV 为空或接口不可用时回退上面的本地 playlist.json */
  var REMOTE_PLAYLIST = 'https://api.hanyeguguang.ccwu.cc/playlist';
  var DEFAULT_COVER = 'music/pingfan-zhilu.jpg';

  function norm(o) {
    if (!o || !o.file) return o;
    var base = String(o.file).replace(/\.[a-z0-9]+(\?.*)?$/i, '');
    o.url = o.url || o.file;
    o.urlAlt = o.urlAlt || (/m4a$/i.test(o.url) ? '' : base + '.m4a');
    o.cover = o.cover || base + '.jpg';
    o.lrc = o.lrc || base + '.lrc';
    return o;
  }
  LIST = LIST.map(norm);

  /* 多格式兜底：Safari/iOS 不支持 Ogg，自动换 m4a；都不支持时标灰不可点 */
  var MIME = {
    ogg: 'audio/ogg; codecs="vorbis"', oga: 'audio/ogg; codecs="vorbis"',
    m4a: 'audio/mp4; codecs="mp4a.40.2"', mp4: 'audio/mp4; codecs="mp4a.40.2"',
    mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', webm: 'audio/webm'
  };
  var probe = document.createElement('audio');
  function canPlayUrl(u) {
    if (!u) return false;
    var e = (u.split('?')[0].split('.').pop() || '').toLowerCase();
    return !!probe.canPlayType(MIME[e] || ('audio/' + e));
  }
  function srcOf(o) {
    if (canPlayUrl(o.url)) return o.url;
    if (o.urlAlt && canPlayUrl(o.urlAlt)) return o.urlAlt;
    if (o.trusted && o.url) return o.url;
    return o.url || o.urlAlt || '';
  }
  function playable(o) {
    if (o.trusted && o.url) return true;
    return canPlayUrl(o.url) || (o.urlAlt && canPlayUrl(o.urlAlt));
  }

  /* ---------- 歌词 ---------- */
  var elLyr = $('mpLyric');
  var lyr = [], lyrAt = -1, lyrFor = -1, lyrSeq = 0;
  var LYR_TIP = '暂无歌词<br><span style="opacity:.75">把同名 .lrc 放进 music 文件夹即可自动加载（如 music/pingfan-zhilu.lrc）</span>';

  function lrcUrlOf(s) {
    if (s.lrc) return s.lrc;
    var u = s.url || s.urlAlt || '';
    return u.replace(/\.[a-z0-9]+(\?.*)?$/i, '') + '.lrc';
  }

  /* 解析 LRC：[mm:ss.xx]文本，一行可带多个时间标签 */
  function parseLRC(text) {
    var out = [], rows = String(text || '').split(/\r?\n/), re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    for (var r = 0; r < rows.length; r++) {
      var line = rows[r], m, times = [], last = re.lastIndex = 0;
      while ((m = re.exec(line))) {
        times.push(+m[1] * 60 + +m[2] + (m[3] ? +('0.' + m[3]) : 0));
        last = re.lastIndex;
      }
      if (!times.length) continue;
      var txt = line.slice(last).replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      for (var k = 0; k < times.length; k++) out.push({ t: times[k], s: txt });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function paintLyric() {
    if (!lyr.length) { elLyr.innerHTML = '<div class="none">' + LYR_TIP + '</div>'; return; }
    var html = '';
    for (var i = 0; i < lyr.length; i++) html += '<p data-t="' + lyr[i].t + '">' + esc(lyr[i].s) + '</p>';
    elLyr.innerHTML = html;
  }

  function syncLyric(toEnd) {
    if (!lyr.length) return;
    var t = audio.currentTime + 0.25, cur = -1;
    for (var i = 0; i < lyr.length; i++) { if (lyr[i].t <= t) cur = i; else break; }
    if (cur === lyrAt) return;
    lyrAt = cur;
    var ps = elLyr.querySelectorAll('p');
    for (var j = 0; j < ps.length; j++) ps[j].classList.toggle('on', j === cur);
    if (cur >= 0 && (mp.classList.contains('open') || toEnd)) {
      var node = ps[cur], box = elLyr;
      if (node && box.clientHeight) {
        box.scrollTop = node.offsetTop - box.clientHeight / 2 + node.offsetHeight / 2;
      }
    }
  }

  function loadLyric(i) {
    lyrFor = i; lyr = []; lyrAt = -1;
    elLyr.innerHTML = '<div class="none">歌词加载中…</div>';
    var my = ++lyrSeq, url = lrcUrlOf(LIST[i]);
    /* 接口把歌词正文直接塞进 lrc 字段时，不用再发一次请求 */
    if (LIST[i].lrcText) {
      lyr = parseLRC(LIST[i].lrcText);
      paintLyric(); lyrAt = -1; syncLyric(true);
      return;
    }
    var done = function (txt) {
      if (my !== lyrSeq) return;
      lyr = parseLRC(txt);
      paintLyric(); lyrAt = -1; syncLyric(true);
    };
    if (!window.fetch) { paintLyric(); return; }
    fetch(url, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(done)
      .catch(function () { if (my === lyrSeq) paintLyric(); });
  }

  /* 歌词 / 歌单 切换 */
  function setTab(name) {
    mp.classList.toggle('tab-lyr', name === 'lyr');
    var bs = $('mpTabs').querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].dataset.tab === name);
    if (name === 'lyr') { lyrAt = -1; syncLyric(true); }
  }
  $('mpTabs').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (b && b.dataset.tab) setTab(b.dataset.tab);
  });
  $('mpLyrBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var wantLyr = !(mp.classList.contains('open') && mp.classList.contains('tab-lyr'));
    mp.classList.toggle('open', wantLyr);
    elListBtn.classList.toggle('on', wantLyr);
    $('mpLyrBtn').classList.toggle('on', wantLyr);
    setTab(wantLyr ? 'lyr' : 'list');
  });
  elLyr.addEventListener('click', function (e) {
    var p = e.target.closest ? e.target.closest('p[data-t]') : null;
    if (!p) return;
    audio.currentTime = +p.dataset.t;
    lyrAt = -1; syncLyric(true);
    if (audio.paused) play();
  });

  var KEY = 'hg_music_1';
  var audio = new Audio();
  audio.preload = 'metadata';
  audio.volume = 0.7;

  var idx = 0, mode = 0; // 0 顺序播放 1 单曲循环
  var started = false;   // 用户是否已经主动播放过（决定接口歌单要不要覆盖当前队列）
  var elCover = $('mpCover'), elName = $('mpName'), elArtist = $('mpArtist');
  var elPlay = $('mpPlay'), elPlayIco = $('mpPlayIco');
  var elCur = $('mpCur'), elDur = $('mpDur'), elSeek = $('mpSeek'), elVol = $('mpVol');
  var elListBox = $('mpItems'), elPanel = $('mpPanel'), elListBtn = $('mpListBtn'), elMode = $('mpMode');
  var ICON_PLAY = 'M7 4l14 8-14 8z', ICON_PAUSE = 'M6 4h4v16H6zm8 0h4v16h-4z';

  function fmt(s) {
    if (!isFinite(s) || s < 0) s = 0;
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function fill(el, pct) { el.style.setProperty('--p', pct + '%'); }

  function renderList() {
    var html = '';
    for (var i = 0; i < LIST.length; i++) {
      var s = LIST[i];
      var ok = playable(s);
      html += '<button class="mp-item' + (i === idx ? ' on' : '') + (ok ? '' : ' bad') + '" data-i="' + i + '">' +
        '<i>' + (i + 1) + '</i>' +
        '<span class="t"><b>' + esc(s.name) + '</b><span>' + esc(ok ? s.artist : '当前浏览器不支持该格式') + '</span></span>' +
        '<span class="eq"><s></s><s></s><s></s></span></button>';
    }
    elListBox.innerHTML = html;
  }

  /* 曲名太长时在播放条内来回滚动，避免只剩「…」 */
  function fitName(text) {
    elName.classList.remove('mq');
    elName.textContent = text;
    elName.title = text;
    var room = elName.clientWidth;
    if (!room || elName.scrollWidth <= room + 2) return;
    var sp = document.createElement('i');
    sp.textContent = text;
    elName.textContent = '';
    elName.appendChild(sp);
    elName.classList.add('mq');
    var shift = sp.scrollWidth - elName.clientWidth;
    elName.style.setProperty('--mpx', -shift + 'px');
    elName.style.setProperty('--mpdur', Math.max(7, Math.round(shift / 18)) + 's');
  }

  function paint() {
    var s = LIST[idx];
    elCover.src = s.cover; elCover.alt = s.name;
    fitName(s.name); elArtist.textContent = s.artist;
    elPlayIco.setAttribute('d', audio.paused ? ICON_PLAY : ICON_PAUSE);
    elPlay.setAttribute('aria-label', audio.paused ? '播放' : '暂停');
    mp.classList.toggle('playing', !audio.paused);
    var items = elListBox.querySelectorAll('.mp-item');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('on', +items[i].dataset.i === idx);
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: s.name, artist: s.artist, album: '寒夜孤光的歌单',
          artwork: [{ src: new URL(s.cover, location.href).href, sizes: '200x200', type: 'image/jpeg' }]
        });
      } catch (e) {}
    }
  }

  function load(i, autoplay) {
    idx = (i + LIST.length) % LIST.length;
    audio.src = srcOf(LIST[idx]);
    loadLyric(idx);
    elCur.textContent = '0:00'; elDur.textContent = '0:00';
    elSeek.value = 0; fill(elSeek, 0);
    paint();
    save();
    if (autoplay) play();
  }

  function play() {
    started = true;
    var p = audio.play();
    if (p && p.catch) p.catch(function () { paint(); });
  }
  function toggle() { if (audio.paused) play(); else audio.pause(); }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ i: idx, t: audio.currentTime || (typeof restore !== 'undefined' && restore.t) || 0, v: audio.volume, m: mode }));
    } catch (e) {}
  }

  /* 事件 */
  elPlay.addEventListener('click', toggle);
  $('mpPrev').addEventListener('click', function () { load(idx - 1, true); });
  $('mpNext').addEventListener('click', function () { load(idx + 1, true); });

  audio.addEventListener('play', paint);
  audio.addEventListener('pause', function () { paint(); save(); });
  audio.addEventListener('loadedmetadata', function () {
    elDur.textContent = fmt(audio.duration);
    try { if (restore.t > 1) { audio.currentTime = restore.t; restore.t = 0; } } catch (e) {}
  });
  var lastSave = 0;
  audio.addEventListener('timeupdate', function () {
    if (!audio.duration) return;
    if (Date.now() - lastSave > 5000) { lastSave = Date.now(); save(); }
    var pct = audio.currentTime / audio.duration * 100;
    fill(elSeek, pct);
    elSeek.value = Math.round(pct * 10);
    elCur.textContent = fmt(audio.currentTime);
    syncLyric(false);
  });
  audio.addEventListener('ended', function () {
    if (mode === 1) { audio.currentTime = 0; play(); }
    else load(idx + 1, true);
  });
  audio.addEventListener('error', function () {
    elArtist.textContent = '加载失败，点下一首试试';
    paint2err();
  });
  function paint2err() { elPlayIco.setAttribute('d', ICON_PLAY); }

  elSeek.addEventListener('input', function () {
    if (!audio.duration) return;
    var pct = elSeek.value / 10;
    fill(elSeek, pct);
    elCur.textContent = fmt(audio.duration * pct / 100);
  });
  elSeek.addEventListener('change', function () {
    if (audio.duration) audio.currentTime = audio.duration * (elSeek.value / 1000);
  });

  /* 播放列表 */
  elListBtn.addEventListener('click', function () {
    var open = !(mp.classList.contains('open') && !mp.classList.contains('tab-lyr'));
    mp.classList.toggle('open', open);
    elListBtn.classList.toggle('on', open);
    $('mpLyrBtn').classList.toggle('on', false);
    setTab('list');
  });
  elListBox.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.mp-item') : null;
    if (!b) return;
    var i = +b.dataset.i;
    if (i === idx) toggle(); else load(i, true);
  });

  /* 音量 */
  elVol.addEventListener('input', function () {
    audio.volume = elVol.value / 100;
    fill(elVol, elVol.value);
    save();
  });

  /* 循环模式 */
  elMode.addEventListener('click', function () {
    mode = mode ? 0 : 1;
    elMode.classList.toggle('on', mode === 1);
    elMode.setAttribute('aria-label', mode ? '单曲循环' : '顺序播放');
    elMode.title = mode ? '单曲循环' : '顺序播放';
    save();
  });

  /* 收起/展开 */
  $('mpMin').addEventListener('click', function (e) { e.stopPropagation(); mp.classList.add('min'); });
  $('mpDisc').addEventListener('click', function () {
    if (mp.classList.contains('min')) { mp.classList.remove('min'); return; }
    toggle();
  });

  /* 键盘 */
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    var el = e.target, t = el && el.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || t === 'BUTTON' || (el && el.isContentEditable)) return;
    // 空格保留给页面滚动和按钮；全局播放/暂停快捷键改为 K
    if (e.key && e.key.toLowerCase() === 'k' && !mp.classList.contains('min')) { e.preventDefault(); toggle(); }
  });

  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });

  /* 恢复上次进度 */
  var restore = { i: 0, t: 0, v: 0.7, m: 0 };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) { var o = JSON.parse(raw); if (o && typeof o.i === 'number') restore = { i: o.i % LIST.length, t: o.t || 0, v: typeof o.v === 'number' ? o.v : 0.7, m: o.m ? 1 : 0 }; }
  } catch (e) {}

  audio.volume = restore.v; elVol.value = Math.round(restore.v * 100); fill(elVol, restore.v * 100);
  mode = restore.m; elMode.classList.toggle('on', mode === 1);
  elMode.title = mode ? '单曲循环' : '顺序播放';

  renderList();
  load(restore.i, false);

  /* ---------- 拉取 Meting 兼容歌单（custom-meting-api 格式） ---------- */
  function mapApiItem(o) {
    var lrc = String(o.lrc == null ? '' : o.lrc).trim();
    var lrcIsUrl = /^(https?:)?\/\//i.test(lrc) || /^[^\s\[\]]+\.lrc(\?.*)?$/i.test(lrc);
    var base = String(o.url || '').replace(/\.[a-z0-9]+(\?.*)?$/i, '');
    var urlAlt = o.urlAlt || (/m4a$/i.test(o.url || '') ? '' : base + '.m4a');
    return {
      name: o.name || '未知曲目',
      artist: o.artist || '',
      url: o.url || '',
      urlAlt: urlAlt,
      cover: o.pic || DEFAULT_COVER,
      lrc: lrcIsUrl ? lrc : '',
      lrcText: lrcIsUrl ? '' : lrc,
      trusted: true
    };
  }

  function applyRows(rows) {
    var items = [], i, it;
    for (i = 0; i < rows.length; i++) {
      if (!rows[i]) continue;
      it = mapApiItem(rows[i]);
      if (it.url) items.push(it);
    }
    if (!items.length) return;
    if (started) return;            // 已经在放本地曲目，就不中途换队列
    LIST.length = 0;
    Array.prototype.push.apply(LIST, items);
    idx = 0;
    renderList();
    load(idx, false);
  }

  function fetchLocal() {
    if (!PLAYLIST_API) return;
    fetch(PLAYLIST_API, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (d) {
        var rows = (d && (d.data || d.songs || d.list)) || (Array.isArray(d) ? d : []);
        applyRows(rows);
      })
      .catch(function () { /* 本地歌单也不可用：保留内置 LIST */ });
  }

  function boot() {
    if (!window.fetch) return;
    /* 先取后台 KV 歌单；为空 / 失败则回退本地 playlist.json */
    fetch(REMOTE_PLAYLIST, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (d) {
        var rows = d && (d.data || d.songs || d.list);
        if (rows && rows.length) applyRows(rows); else fetchLocal();
      })
      .catch(fetchLocal);
  }
  boot();

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', play);
    navigator.mediaSession.setActionHandler('pause', function () { audio.pause(); });
    navigator.mediaSession.setActionHandler('previoustrack', function () { load(idx - 1, true); });
    navigator.mediaSession.setActionHandler('nexttrack', function () { load(idx + 1, true); });
  }
})();
