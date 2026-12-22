/* IP 查询 */
(function () {
  var elAddr = document.getElementById('ipAddr');
  if (!elAddr) return;
  var elMeta = document.getElementById('ipMeta'), elNote = document.getElementById('ipNote');
  var btnCopy = document.getElementById('ipCopy'), btnRefresh = document.getElementById('ipRefresh');
  var btnGeo = document.getElementById('ipGeo');
  var lastIP = '', busy = false, lastCoords = null;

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

  /* 常见中国大陆 ASN：把「街道地址式」的运营商名换成真名 */
  var ASN_NAME = {
    '4134': '中国电信', '4809': '中国电信', '4812': '中国电信', '4816': '中国电信', '63835': '中国电信',
    '4837': '中国联通', '4808': '中国联通', '17621': '中国联通',
    '9808': '中国移动', '56040': '中国移动', '56041': '中国移动', '56042': '中国移动', '56044': '中国移动',
    '4538': '中国教育和科研网', '37963': '阿里云', '45102': '阿里云', '45090': '腾讯云',
    '132203': '腾讯云', '55990': '华为云', '13335': 'Cloudflare'
  };
  function asnName(asn) {
    return ASN_NAME[String(asn || '').replace(/^AS/i, '')] || '';
  }
  function looksLikeAddress(s) {
    return /(^No\.?\s*\d|Street|Road|Avenue|Ave\.|Blvd|Floor|Building)/i.test(s || '');
  }
  /* 运营商名：去掉 "AS4134 " 前缀与街道地址，补上中文运营商名 */
  function operator(isp, org, asn) {
    var a = String(asn || '').replace(/^AS/i, '');
    function clean(x) {
      if (!x) return '';
      var v = String(x).replace(/^AS\d+\s+/i, '').trim();
      return looksLikeAddress(v) ? '' : v;
    }
    var name = clean(org) || clean(isp) || asnName(a);
    var known = asnName(a);
    var out = [];
    if (name && known && name.indexOf(known) < 0) out.push(known);
    if (name) out.push(name);
    if (a) out.push('AS' + a);
    return out.join(' · ');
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
    lastCoords = (o.lat && o.lon) ? [o.lat, o.lon] : null;
    if (btnGeo) {
      btnGeo.hidden = !lastCoords;
      btnGeo.disabled = false;
      btnGeo.textContent = '对比本机定位';
    }
    setMeta([
      ['类型', o.ip && o.ip.indexOf(':') >= 0 ? 'IPv6' : 'IPv4'],
      ['登记归属地', o.geo],
      ['运营商 / ASN', o.operator],
      ['时区', o.tz],
      ['城市级坐标', o.loc],
      ['国家/地区', o.country]
    ]);
    elNote.textContent = '查询于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) +
      ' · 免费 IP 库只到城市级：归属地与坐标来自运营商登记信息，常见偏差几公里到几十公里；连 VPN / 代理时这里显示的是出口 IP。' +
      (lastCoords ? ' 想确认偏了多少，点「对比本机定位」。' : '');
  }

  function appendMeta(label, value) {
    var box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label; dd.textContent = String(value);
    box.appendChild(dt); box.appendChild(dd); elMeta.appendChild(box);
  }

  function distanceKm(a, b, c, d) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (c - a) * rad, dLon = (d - b) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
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
        operator: operator(c.isp, c.org, c.asn),
        tz: tz.id ? tz.id + (tz.utc ? '（' + tz.utc + '）' : '') : '',
        loc: d.latitude && d.longitude ? (+d.latitude).toFixed(3) + ', ' + (+d.longitude).toFixed(3) : '',
        lat: +d.latitude || 0, lon: +d.longitude || 0,
        country: d.country_code ? (d.flag && d.flag.emoji ? d.flag.emoji + ' ' : '') + cname(d.country_code) : ''
      };
    });
  }

  function viaIpinfo() {
    return getJSON('https://ipinfo.io/json', 6000).then(function (d) {
      if (!d || !d.ip) throw new Error('bad');
      var ll = (d.loc || '').split(',');
      var loc = (d.loc || '').replace(',', ', ');
      return {
        ip: d.ip,
        geo: [cname(d.country) || d.country, d.region, d.city].filter(Boolean).join(' · '),
        operator: operator(d.org, d.org, (function (m) { return m ? m[1] : ''; })(/^AS(\d+)/i.exec(d.org || ''))),
        tz: d.timezone || '',
        loc: loc,
        lat: parseFloat(ll[0]) || 0, lon: parseFloat(ll[1]) || 0,
        country: d.country ? cname(d.country) : ''
      };
    });
  }

  function viaIpify() {
    return getJSON('https://api.ipify.org?format=json', 6000).then(function (d) {
      if (!d || !d.ip) throw new Error('bad');
      return { ip: d.ip, geo: '', operator: '', tz: '', loc: '', lat: 0, lon: 0, country: '' };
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

  if (btnGeo) {
    btnGeo.addEventListener('click', function () {
      if (!lastCoords) return;
      if (!navigator.geolocation) {
        elNote.textContent = '这个浏览器不支持定位，没法对比。';
        return;
      }
      btnGeo.disabled = true;
      btnGeo.textContent = '定位中…';
      navigator.geolocation.getCurrentPosition(function (pos) {
        var km = distanceKm(lastCoords[0], lastCoords[1], pos.coords.latitude, pos.coords.longitude);
        var txt = km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km';
        appendMeta('与本机定位偏差', txt);
        elNote.textContent = 'IP 坐标到你本机定位的直线距离约 ' + txt +
          '。免费 IP 库只登记到城市（多数是运营商机房所在城市），所以差几十公里属正常，做不到百米级；' +
          '判断是否代理要看归属地与你实际所在城市是否一致，而不是看这点偏差。定位只在本机计算，没有上传。';
        btnGeo.disabled = false;
        btnGeo.textContent = '重新对比';
      }, function (e) {
        btnGeo.disabled = false;
        btnGeo.textContent = '对比本机定位';
        elNote.textContent = e && e.code === 1
          ? '你拒绝了定位权限，没法对比；允许后可以再点一次。'
          : '定位失败（可能没开 GPS 或超时），稍后再试。';
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    });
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
