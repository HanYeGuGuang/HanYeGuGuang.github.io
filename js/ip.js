/* IP 查询 */
(function () {
  var elAddr = document.getElementById('ipAddr');
  if (!elAddr) return;
  var elMeta = document.getElementById('ipMeta'), elNote = document.getElementById('ipNote');
  var btnCopy = document.getElementById('ipCopy'), btnRefresh = document.getElementById('ipRefresh');
  var lastIP = '', busy = false;

  function cname(code) {
    if (!code) return '';
    try {
      if (window.Intl && Intl.DisplayNames) {
        var n = new Intl.DisplayNames(['zh-CN'], { type: 'region' }).of(code);
        if (n) return n;
      }
    } catch (e) {}
    return code;
  }

  function setMeta(pairs) {
    elMeta.textContent = '';
    for (var i = 0; i < pairs.length; i++) {
      if (!pairs[i][1]) continue;
      var box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = pairs[i][0]; dd.textContent = String(pairs[i][1]);   // 第三方数据一律按纯文本写入
      box.appendChild(dt); box.appendChild(dd); elMeta.appendChild(box);
    }
  }

  function render(o) {
    lastIP = o.ip || '';
    elAddr.textContent = lastIP || '未知';
    setMeta([
      ['类型', o.ip && o.ip.indexOf(':') >= 0 ? 'IPv6' : 'IPv4'],
      ['归属地', o.geo],
      ['运营商 / ASN', o.isp],
      ['时区', o.tz],
      ['经纬度', o.loc],
      ['国家/地区', o.country]
    ]);
    elNote.textContent = '查询于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) +
      ' · 数据来自公开 IP 接口（免费额度，仅供参考）；连 VPN / 代理时这里显示的是出口 IP。';
  }

  /* 多接口依次尝试：ipwho.is -> ipinfo.io -> 仅取 IP */
  function getJSON(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || 6000) : null;
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (timer) clearTimeout(timer); if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }

  function viaIpwho() {
    return getJSON('https://ipwho.is/', 6000).then(function (d) {
      if (!d || d.success === false || !d.ip) throw new Error('bad');
      var c = d.connection || {}, tz = d.timezone || {};
      return {
        ip: d.ip,
        geo: [cname(d.country_code) || d.country, d.region, d.city].filter(Boolean).join(' · '),
        isp: [c.isp || c.org, c.asn ? 'AS' + c.asn : ''].filter(Boolean).join(' · '),
        tz: tz.id ? tz.id + (tz.utc ? '（' + tz.utc + '）' : '') : '',
        loc: d.latitude && d.longitude ? (+d.latitude).toFixed(3) + ', ' + (+d.longitude).toFixed(3) : '',
        country: d.country_code ? (d.flag && d.flag.emoji ? d.flag.emoji + ' ' : '') + cname(d.country_code) : ''
      };
    });
  }

  function viaIpinfo() {
    return getJSON('https://ipinfo.io/json', 6000).then(function (d) {
      if (!d || !d.ip) throw new Error('bad');
      var loc = (d.loc || '').replace(',', ', ');
      return {
        ip: d.ip,
        geo: [cname(d.country) || d.country, d.region, d.city].filter(Boolean).join(' · '),
        isp: d.org || '',
        tz: d.timezone || '',
        loc: loc,
        country: d.country ? cname(d.country) : ''
      };
    });
  }

  function viaIpify() {
    return getJSON('https://api.ipify.org?format=json', 6000).then(function (d) {
      if (!d || !d.ip) throw new Error('bad');
      return { ip: d.ip, geo: '', isp: '', tz: '', loc: '', country: '' };
    });
  }

  function load() {
    if (busy) return;
    busy = true; btnRefresh.disabled = true;
    elAddr.textContent = '查询中…';
    elNote.textContent = '正在向接口查询…';
    var chain = [viaIpwho, viaIpinfo, viaIpify], i = 0;
    function next() {
      if (i >= chain.length) {
        elAddr.textContent = '查询失败';
        elNote.textContent = '接口暂时不可用（可能被网络或浏览器拦截），点「重新查询」重试。';
        busy = false; btnRefresh.disabled = false; btnRefresh.textContent = '重新查询';
        return;
      }
      chain[i++]().then(function (o) {
        render(o); busy = false; btnRefresh.disabled = false; btnRefresh.textContent = '刷新';
      }).catch(function () { next(); });
    }
    next();
  }

  btnRefresh.addEventListener('click', load);   // 不再自动查询：只有访客点击后才会请求第三方接口
  btnCopy.addEventListener('click', function () {
    if (!lastIP || !window.HG) return;
    HG.copy(lastIP).then(function (ok) {
      var old = btnCopy.textContent;
      btnCopy.textContent = ok ? '已复制' : '复制失败';
      setTimeout(function () { btnCopy.textContent = old; }, 1400);
    });
  });
})();
