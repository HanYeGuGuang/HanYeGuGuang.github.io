/* VPN 泄露检测 · 网页版：全部请求只在点「开始检测」后发出 */
(function () {
  var btn = document.getElementById('vlRun');
  if (!btn) return;
  var list = document.getElementById('vlRows');
  var verdict = document.getElementById('vlVerdict');
  var note = document.getElementById('vlNote');
  var total = document.getElementById('vlTotal');
  var busy = false;

  var rows = {};
  function row(id, label, hint) {
    var li = document.createElement('div');
    li.className = 'vl-row';
    var l = document.createElement('div');
    l.className = 'vl-k';
    var b = document.createElement('b'); b.textContent = label;
    var s = document.createElement('small'); s.textContent = hint || '';
    l.appendChild(b); if (hint) l.appendChild(s);
    var v = document.createElement('div');
    v.className = 'vl-v'; v.textContent = '待检测';
    var st = document.createElement('span');
    st.className = 'vl-st'; st.textContent = '—';
    var wrapV = document.createElement('div');
    wrapV.className = 'vl-vbox';
    wrapV.appendChild(v); wrapV.appendChild(st);
    li.appendChild(l); li.appendChild(wrapV);
    list.appendChild(li);
    rows[id] = { el: v, st: st };
    return rows[id];
  }
  function set(id, text, level, stText) {
    var r = rows[id];
    if (!r) return;
    r.el.textContent = text || '—';
    r.st.className = 'vl-st ' + (level || '');
    r.st.textContent = stText || (level === 'ok' ? '正常' : level === 'warn' ? '注意' : level === 'bad' ? '风险' : '—');
  }

  row('ip', '出口 IP', '你现在让外界看到的地址');
  row('geo', '归属地与运营商', '该 IP 登记的物理位置与网络');
  row('multi', '多源一致性', '三家接口看到的 IP 是否相同');
  row('ipv6', 'IPv6 出口', '是否走了 IPv6');
  row('webrtc', 'WebRTC 地址', '浏览器可能绕过代理直接暴露地址');
  row('dns', 'DNS 出口', '域名解析实际从哪里出去');
  row('tz', '时区一致性', '浏览器时区与 IP 登记时区');
  row('lang', '语言与地区', '浏览器语言是否与 IP 所属国家/地区吻合');

  function timeout(ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return { signal: ctl ? ctl.signal : undefined, done: function () { clearTimeout(timer); } };
  }
  function json(url, ms) {
    var t = timeout(ms || 7000);
    return fetch(url, { cache: 'no-store', signal: t.signal, referrerPolicy: 'no-referrer' })
      .then(function (r) { t.done(); if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }
  function text(url, ms) {
    var t = timeout(ms || 6000);
    return fetch(url, { cache: 'no-store', signal: t.signal, referrerPolicy: 'no-referrer' })
      .then(function (r) { t.done(); if (!r.ok) throw new Error('http ' + r.status); return r.text(); });
  }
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
  function isPrivate(ip) {
    if (!ip) return false;
    if (ip.indexOf(':') >= 0) return /^(fe80|fc|fd)/i.test(ip) || ip === '::1';
    return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^169\.254\./.test(ip) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip === '127.0.0.1';
  }

  var browserTz = (function () {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  })();

  function lookup() {
    return json('https://ipwho.is/', 7000).then(function (d) {
      if (!d || d.success === false || !d.ip) throw new Error('bad');
      var c = d.connection || {}, tz = d.timezone || {};
      return {
        ip: d.ip,
        country: d.country_code || '',
        geo: [cname(d.country_code) || d.country, d.region, d.city].filter(Boolean).join(' · '),
        isp: [d.isp || c.org, c.asn ? 'AS' + c.asn : ''].filter(Boolean).join(' · '),
        tz: tz.id || ''
      };
    }).catch(function () {
      return json('https://ipinfo.io/json', 7000).then(function (d) {
        if (!d || !d.ip) throw new Error('bad');
        return {
          ip: d.ip,
          country: d.country || '',
          geo: [cname(d.country) || d.country, d.region, d.city].filter(Boolean).join(' · '),
          isp: d.org || '',
          tz: d.timezone || ''
        };
      });
    });
  }

  function webrtc() {
    return new Promise(function (resolve) {
      var PC = window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection;
      if (!PC) return resolve({ ok: false, reason: '浏览器不支持 WebRTC' });
      var found = {};
      var pc;
      try {
        pc = new PC({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }] });
      } catch (e) { return resolve({ ok: false, reason: 'WebRTC 被禁用' }); }
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        try { pc.close(); } catch (e) {}
        resolve({ ok: true, ips: Object.keys(found) });
      }
      pc.onicecandidate = function (e) {
        if (!e || !e.candidate) { finish(); return; }
        var m = /([0-9]{1,3}(\.[0-9]{1,3}){3}|[a-f0-9]{1,4}(:[a-f0-9]{1,4}){2,7})/i.exec(e.candidate.candidate || '');
        if (m) found[m[1]] = 1;
      };
      try {
        pc.createDataChannel('t');
        pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).catch(finish);
      } catch (e) { finish(); }
      setTimeout(finish, 6000);
    });
  }

  function build(rowsData) {
    var info = rowsData.info || {};
    var multi = rowsData.multi || [];
    var rtc = rowsData.rtc || {};
    var dns = rowsData.dns || null;
    var v6 = rowsData.v6 || '';
    var score = [];

    if (info.ip) {
      set('ip', info.ip + (info.ip.indexOf(':') >= 0 ? '（IPv6）' : '（IPv4）'), 'ok', '已获取');
      set('geo', (info.geo || '未知') + (info.isp ? ' · ' + info.isp : ''), info.geo ? 'ok' : 'warn');
    } else {
      set('ip', '查询失败：接口不可达', 'bad', '失败');
    }

    if (info.ip && multi.indexOf(info.ip) < 0) multi.unshift(info.ip);
    if (multi.length >= 2) {
      var uniq = multi.filter(function (v, i) { return multi.indexOf(v) === i; });
      if (uniq.length === 1) {
        set('multi', uniq.join(' / ') + '（' + multi.length + ' 家一致）', 'ok', '一致');
      } else {
        set('multi', '不同接口看到不同 IP：' + uniq.join(' / '), 'warn', '分裂');
        score.push('多家接口返回的出口 IP 不一致，说明存在分流、负载均衡或多出口代理');
      }
    } else {
      set('multi', '只有一家接口返回结果，无法交叉验证', 'warn', '样本不足');
    }

    set('ipv6', v6 ? '有 IPv6 出口：' + v6 : '没有检测到 IPv6 出口（或网络未启用）', v6 ? 'warn' : 'ok', v6 ? '已启用' : '未启用');
    if (v6 && info.ip && info.ip.indexOf(':') < 0) {
      score.push('同时存在 IPv4 与 IPv6 出口，VPN 若只接管 IPv4，IPv6 可能直连真实网络');
    }

    if (!rtc.ok) {
      set('webrtc', rtc.reason || '不可用', 'warn', '未测');
    } else {
      var pub = [], priv = [];
      rtc.ips.forEach(function (ip) { (isPrivate(ip) ? priv : pub).push(ip); });
      var detail = [];
      if (pub.length) detail.push('公网：' + pub.join(', '));
      if (priv.length) detail.push('内网：' + priv.join(', '));
      if (!rtc.ips.length) {
        set('webrtc', '没有拿到任何候选地址（可能是隐私模式或浏览器屏蔽）', 'ok', '未泄露');
      } else if (pub.length && info.ip && pub.some(function (ip) { return ip !== info.ip; })) {
        set('webrtc', detail.join(' · '), 'bad', '可能泄露');
        score.push('WebRTC 拿到的公网地址和出口 IP 不同，真实地址可能被网页直接读到');
      } else {
        set('webrtc', detail.join(' · '), priv.length ? 'warn' : 'ok', priv.length ? '暴露内网' : '未泄露');
      }
    }

    if (dns) {
      var dnsTxt = (dns.geo || '未知位置') + ' · ' + (dns.ip || '');
      var sameCountry = info.country && dns.geo && info.geo && dns.geo.indexOf(info.geo.split(' · ')[0]) >= 0;
      if (sameCountry) set('dns', dnsTxt, 'ok', '与出口同区');
      else {
        set('dns', dnsTxt, 'warn', '跨区解析');
        score.push('DNS 解析出口和 IP 归属地不在同一地区，部分网站会因此弹出额外验证');
      }
    } else {
      set('dns', '这次没拿到 DNS 出口数据（接口不可用）；浏览器本身也无法可靠读出解析服务器', 'warn', '未测');
    }

    if (info.tz && browserTz) {
      if (info.tz === browserTz) {
        set('tz', browserTz + '（与 IP 登记时区一致）', 'ok', '一致');
      } else {
        set('tz', '浏览器 ' + browserTz + ' · IP 登记 ' + info.tz, 'warn', '错位');
        score.push('浏览器时区与 IP 登记时区不一致，是最常见的「地区被识别错」的原因');
      }
    } else {
      set('tz', browserTz || '未知', 'warn', '未知');
    }

    var lang = navigator.language || '';
    if (info.country && lang) {
      var map = { CN: 'zh', TW: 'zh', HK: 'zh', JP: 'ja', KR: 'ko', US: 'en', GB: 'en',
        DE: 'de', FR: 'fr', RU: 'ru', BR: 'pt', ES: 'es', IT: 'it', NL: 'nl', SE: 'sv', AU: 'en', CA: 'en' };
      var want = map[info.country];
      if (!want) set('lang', lang + '（IP 国家 ' + cname(info.country) + '）', 'ok', '无法比对');
      else if (lang.toLowerCase().indexOf(want) === 0) set('lang', lang + '（IP 国家 ' + cname(info.country) + '）', 'ok', '吻合');
      else {
        set('lang', lang + '（IP 国家 ' + cname(info.country) + '）', 'warn', '不吻合');
        score.push('浏览器语言和 IP 所属国家/地区不匹配，个别站点会据此判定「地区异常」');
      }
    }

    var bad = score.length >= 2;
    var one = score.length === 1;
    verdict.className = 'vl-verdict ' + (bad ? 'bad' : one ? 'warn' : 'ok');
    verdict.textContent = bad
      ? '存在 ' + score.length + ' 处可疑点，建议按下面的说明逐项处理'
      : one
        ? '基本正常，有 1 处值得留意'
        : '各项一致，没有发现明显的地址或地区泄露';
    if (score.length) {
      var ul = document.createElement('ul');
      score.forEach(function (s) {
        var li = document.createElement('li'); li.textContent = s; ul.appendChild(li);
      });
      var old = verdict.querySelector('ul');
      if (old) old.remove();
      verdict.appendChild(ul);
    }
    note.textContent = '检测于 ' + new Date().toLocaleString('zh-CN', { hour12: false }) +
      '。结果只代表本次浏览器的表现，换网络、换浏览器或换 VPN 节点都需要重测。';
  }

  function run() {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    btn.textContent = '检测中…';
    verdict.className = 'vl-verdict';
    verdict.textContent = '正在查询出口 IP、WebRTC、DNS 与 IPv6…';
    Object.keys(rows).forEach(function (k) {
      rows[k].el.textContent = '检测中…';
      rows[k].st.className = 'vl-st';
      rows[k].st.textContent = '…';
    });

    var data = {};
    var jobs = [];

    jobs.push(lookup().then(function (o) { data.info = o; }).catch(function () {}));
    jobs.push(json('https://api.ipify.org?format=json', 6000).then(function (d) {
      data.multi = (data.multi || []).concat(d && d.ip ? [d.ip] : []);
    }).catch(function () {}));
    jobs.push(json('https://ipinfo.io/json', 6000).then(function (d) {
      data.multi = (data.multi || []).concat(d && d.ip ? [d.ip] : []);
    }).catch(function () {}));
    jobs.push(json('https://api.myip.com', 6000).then(function (d) {
      data.multi = (data.multi || []).concat(d && d.ip ? [d.ip] : []);
    }).catch(function () {}));
    jobs.push(text('https://api6.ipify.org', 5000).then(function (t) {
      if (/^[0-9a-f:]+$/i.test((t || '').trim())) data.v6 = t.trim();
    }).catch(function () {}));
    jobs.push(json('https://edns.ip-api.com/json', 6000).then(function (d) {
      if (d && d.dns && d.dns.ip) data.dns = d.dns;
    }).catch(function () {}));
    jobs.push(webrtc().then(function (r) { data.rtc = r; }).catch(function () { data.rtc = { ok: false, reason: '不可用' }; }));

    var t0 = Date.now();
    Promise.all(jobs).then(function () {
      build(data);
      total.textContent = '用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒';
      busy = false;
      btn.disabled = false;
      btn.textContent = '重新检测';
    });
  }

  btn.addEventListener('click', run);
})();
