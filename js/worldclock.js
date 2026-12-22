/* 世界时钟 · 网页版 */
(function () {
  var grid = document.getElementById('wcGrid');
  if (!grid) return;

  var KEY = 'hg.worldclock.zones.v1';
  var DEFAULTS = [
    ['北京', 'Asia/Shanghai'], ['东京', 'Asia/Tokyo'], ['首尔', 'Asia/Seoul'],
    ['新加坡', 'Asia/Singapore'], ['曼谷', 'Asia/Bangkok'], ['加尔各答', 'Asia/Kolkata'],
    ['迪拜', 'Asia/Dubai'], ['莫斯科', 'Europe/Moscow'], ['开罗', 'Africa/Cairo'],
    ['柏林', 'Europe/Berlin'], ['巴黎', 'Europe/Paris'], ['伦敦', 'Europe/London'],
    ['纽约', 'America/New_York'], ['芝加哥', 'America/Chicago'], ['丹佛', 'America/Denver'],
    ['洛杉矶', 'America/Los_Angeles'], ['圣保罗', 'America/Sao_Paulo'],
    ['悉尼', 'Australia/Sydney'], ['奥克兰', 'Pacific/Auckland']
  ];

  var zones = read();
  var h24 = localStorage.getItem('hg.worldclock.h24') !== '0';
  var elLocal = document.getElementById('wcLocal');
  var elLocalMeta = document.getElementById('wcLocalMeta');
  var btnFmt = document.getElementById('wcFmt');
  var input = document.getElementById('wcInput');
  var btnAdd = document.getElementById('wcAdd');
  var btnReset = document.getElementById('wcReset');
  var stat = document.getElementById('wcStat');

  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var a = JSON.parse(raw);
        if (a && a.length) return a.filter(function (z) { return z && z[1]; });
      }
    } catch (e) {}
    return DEFAULTS.slice();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(zones)); } catch (e) {}
  }

  var fmtCache = {};
  function fmt(tz, opts) {
    var k = tz + '|' + JSON.stringify(opts);
    if (!fmtCache[k]) {
      try { fmtCache[k] = new Intl.DateTimeFormat('zh-CN', Object.assign({ timeZone: tz }, opts)); }
      catch (e) { fmtCache[k] = null; }
    }
    return fmtCache[k];
  }

  function offMin(tz, d) {
    var f = fmt(tz, { hour: '2-digit', timeZoneName: 'longOffset' });
    if (!f) return 0;
    var parts = f.formatToParts(d), s = '';
    for (var i = 0; i < parts.length; i++) if (parts[i].type === 'timeZoneName') s = parts[i].value;
    var m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(s);
    if (!m) return 0;
    return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10));
  }

  var localTz = (function () {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  })();

  function hhmm(tz, d) {
    var f = fmt(tz, h24
      ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : { hour: 'numeric', minute: '2-digit', hour12: true });
    if (!f) return '—';
    return f.format(d);
  }
  function dateLine(tz, d) {
    var f = fmt(tz, { month: 'numeric', day: 'numeric', weekday: 'short' });
    return f ? f.format(d) : '';
  }
  function hourAt(tz, d) {
    var f = fmt(tz, { hour: 'numeric', hour12: false });
    if (!f) return 12;
    return parseInt(f.format(d), 10) % 24;
  }
  function dayDiff(tz, d) {
    var a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var b = null;
    try {
      var p = fmt(tz, { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
      var o = {};
      p.forEach(function (x) { o[x.type] = x.value; });
      b = new Date(+o.year, +o.month - 1, +o.day);
    } catch (e) { return 0; }
    return Math.round((b - a) / 86400000);
  }
  function diffText(tz, d) {
    var diff = offMin(tz, d) - offMin(localTz, d);
    if (!diff) return '与本地同时';
    var h = diff / 60, sign = h > 0 ? '+' : '−', abs = Math.abs(h);
    var txt = abs % 1 ? abs.toFixed(1) : String(abs);
    return sign + txt + ' 小时';
  }

  function chip(live) {
    var s = document.createElement('span');
    s.className = 'wc-tag' + (live ? ' on' : '');
    return s;
  }

  function build() {
    grid.textContent = '';
    zones.forEach(function (z, idx) {
      var card = document.createElement('article');
      card.className = 'card wc-card';
      card.setAttribute('data-idx', idx);

      var head = document.createElement('div');
      head.className = 'wc-head';
      var nm = document.createElement('b'); nm.textContent = z[0];
      var tz = document.createElement('i'); tz.textContent = z[1];
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'wc-del'; del.textContent = '×';
      del.title = '移除这个城市';
      del.addEventListener('click', function () {
        zones.splice(idx, 1); save(); build(); tick();
      });
      head.appendChild(nm); head.appendChild(tz); head.appendChild(del);

      var time = document.createElement('div');
      time.className = 'wc-time'; time.setAttribute('data-t', '1');
      var meta = document.createElement('div');
      meta.className = 'wc-meta'; meta.setAttribute('data-m', '1');
      var ml1 = document.createElement('div'); ml1.setAttribute('data-l1', '1');
      var ml2 = document.createElement('div'); ml2.setAttribute('data-l2', '1');
      meta.appendChild(ml1); meta.appendChild(ml2);

      card.appendChild(head); card.appendChild(time); card.appendChild(meta);
      grid.appendChild(card);
    });
  }

  function tick() {
    var d = new Date();
    if (elLocal) elLocal.textContent = hhmm(localTz, d);
    if (elLocalMeta) {
      elLocalMeta.textContent = dateLine(localTz, d) + ' · ' + (localTz || '本地时区') +
        ' · UTC' + (function () {
          var m = -d.getTimezoneOffset(), s = m < 0 ? '−' : '+', a = Math.abs(m);
          return s + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
        })();
    }
    var cards = grid.children;
    for (var i = 0; i < cards.length && i < zones.length; i++) {
      var c = cards[i], tz = zones[i][1];
      var t = c.querySelector('[data-t]');
      var l1 = c.querySelector('[data-l1]'), l2 = c.querySelector('[data-l2]');
      if (!t || !l1 || !l2) continue;
      var hr = hourAt(tz, d), dd = dayDiff(tz, d);
      t.textContent = hhmm(tz, d);
      var day = dd === 1 ? '明天' : dd === -1 ? '昨天' : '';
      l1.textContent = dateLine(tz, d) + (day ? ' · ' + day : '');
      l2.textContent = diffText(tz, d) + ' · ' + (hr >= 6 && hr < 18 ? '☀ 白天' : '🌙 夜里');
      c.classList.toggle('is-night', !(hr >= 6 && hr < 18));
    }
    if (stat) stat.textContent = '共 ' + zones.length + ' 个城市 · 每秒刷新 · 时区数据来自浏览器内置时区库';
  }

  function opts() {
    var list = [];
    try {
      if (Intl.supportedValuesOf) list = Intl.supportedValuesOf('timeZone');
    } catch (e) {}
    if (!list.length) {
      DEFAULTS.forEach(function (z) { list.push(z[1]); });
      list.push('Asia/Hong_Kong', 'Asia/Taipei', 'Europe/Madrid', 'America/Mexico_City', 'Africa/Lagos');
    }
    return list;
  }

  if (input) {
    var dl = document.createElement('datalist');
    dl.id = 'wcZones';
    opts().forEach(function (tz) {
      var o = document.createElement('option'); o.value = tz; dl.appendChild(o);
    });
    input.setAttribute('list', 'wcZones');
    document.body.appendChild(dl);
  }

  function addZone() {
    if (!input) return;
    var v = (input.value || '').trim();
    if (!v) return;
    var tz = v;
    // 允许直接输入城市拼音/中文名：在默认表里找
    var hit = null;
    DEFAULTS.forEach(function (z) { if (z[0] === v || z[1] === v) hit = z; });
    if (hit) tz = hit[1];
    try { new Intl.DateTimeFormat('zh-CN', { timeZone: tz }); }
    catch (e) { if (stat) stat.textContent = '「' + v + '」不是有效的时区，试试 Asia/Shanghai 这样的写法'; return; }
    if (zones.some(function (z) { return z[1] === tz; })) {
      if (stat) stat.textContent = tz + ' 已经在列表里了';
      return;
    }
    var name = (hit && hit[0]) || tz.split('/').pop().replace(/_/g, ' ');
    zones.push([name, tz]); save(); input.value = ''; build(); tick();
  }

  if (btnAdd) btnAdd.addEventListener('click', addZone);
  if (input) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') addZone(); });
  if (btnReset) btnReset.addEventListener('click', function () {
    zones = DEFAULTS.slice(); save(); build(); tick();
  });
  if (btnFmt) {
    btnFmt.textContent = h24 ? '24 小时制' : '12 小时制';
    btnFmt.addEventListener('click', function () {
      h24 = !h24;
      try { localStorage.setItem('hg.worldclock.h24', h24 ? '1' : '0'); } catch (e) {}
      fmtCache = {}; btnFmt.textContent = h24 ? '24 小时制' : '12 小时制'; tick();
    });
  }

  build(); tick();
  setInterval(tick, 1000);
})();
