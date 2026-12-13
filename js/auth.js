/* GitHub 登录（设备码 / 令牌）+ 仓库 Star 数与加星 */
(function () {
  var HG = window.HG || {};
  var KEY = 'hg_token', CACHE_KEY = 'hg_stars_v1', CACHE_TTL = 60 * 60 * 1000, STATIC_MAX = 8 * 24 * 60 * 60 * 1000, USER = null;
  var API = 'https://api.github.com';
  // Cloudflare Worker 代理地址（结尾不要斜杠）。留空则只用令牌登录。
  var CFG = { proxy: 'https://gh-login.hanyeguguang.workers.dev' };

  var chips = [].slice.call(document.querySelectorAll('.stars[data-repo]'));
  var $ = function (id) { return document.getElementById(id); };
  var btn = $('loginBtn'), ava = $('lgAva'), txt = $('lgTxt'), modal = $('loginModal'),
      inp = $('tkInput'), err = $('tkErr'), sheet = modal.querySelector('.sheet'), lastFocus = null;
  var AVA_PH = ava.getAttribute('src');   // HTML 里的透明占位图，退出登录时还原
  var pollId = 0;                       // 轮询令牌：每次开始/取消都会自增，旧轮询自动失效

  function toast(m) { if (HG.toast) HG.toast(m); }
  function tok() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function hdr() {
    var h = { Accept: 'application/vnd.github+json' };
    if (tok()) h.Authorization = 'Bearer ' + tok();
    return h;
  }

  /* ---------- Star 数：本地缓存 + 一次请求取全部 ---------- */
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; } }
  function writeCache(c) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) {} }
  function paint(el, n, pop) {
    el.querySelector('b').textContent = (typeof n === 'number') ? n : '–';
    if (pop) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }
  function setCount(repo, n) { var c = readCache(); c[repo] = { n: n, t: Date.now() }; writeCache(c); }

  function baseTitle() { return 'GitHub Star 数 · ' + (tok() ? '点击加星 / 取消加星' : '登录后可直接加星'); }
  function note(el, extra) { el._x = extra || ''; el.title = baseTitle() + (extra ? '（' + extra + '）' : ''); }
  function fmtDate(ts) { if (isNaN(ts)) return '未知时间'; var d = new Date(ts); return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hhmm(ts); }
  function hhmm(ts) { var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

  function loadOne(el, pop) {
    return fetch(API + '/repos/' + el.dataset.repo, { headers: hdr() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || typeof d.stargazers_count !== 'number') return;
        paint(el, d.stargazers_count, pop); setCount(el.dataset.repo, d.stargazers_count); note(el, '');
        el.removeAttribute('data-state');
      }).catch(function () {});
  }
  /* 失败态：把 “–” 与真实 0 星区分开，并说明原因 */
  function markFail(els, why, fb, upd) {
    els.forEach(function (el) {
      var c = readCache()[el.dataset.repo], n = fb && fb[el.dataset.repo.toLowerCase()];
      if (typeof n === 'number') {                       // stars.json 过期，但 API 也不可用：仍用它，并标成陈旧
        paint(el, n, false); el.dataset.state = 'stale';
        note(el, '静态数据更新于 ' + fmtDate(upd) + '，已超过 8 天；' + why);
      } else if (c && typeof c.n === 'number') { el.dataset.state = 'stale'; note(el, '显示的是缓存值（' + hhmm(c.t) + '），' + why); }
      else { el.dataset.state = 'error'; note(el, '获取失败，' + why); }
    });
  }
  function limitText(r) {
    if (r && r.status === 403 && r.headers.get('X-RateLimit-Remaining') === '0') {
      var reset = +r.headers.get('X-RateLimit-Reset') * 1000;
      return reset ? '接口限流中，约 ' + hhmm(reset) + ' 恢复' : '接口限流中，稍后刷新';
    }
    return '稍后刷新';
  }
  /* 1) 站内 stars.json（由 Actions 定时生成，不占访客的 API 额度） 2) GitHub API 兜底 */
  function fromStatic() {
    return fetch('stars.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (d) { return d && d.repos ? d : null; })
      .catch(function () { return null; });
  }
  function loadAll(force) {
    var cache = readCache(), stale = [];
    chips.forEach(function (el) {
      var c = cache[el.dataset.repo];
      if (c && typeof c.n === 'number') paint(el, c.n, false);   // 先画缓存，失败也不会显示假的 0
      if (force || !c || Date.now() - c.t > CACHE_TTL) stale.push(el);
    });
    if (!stale.length) return;
    fromStatic().then(function (st) {
      var rest = stale;
      if (st && !force) {
        var map = {}; Object.keys(st.repos).forEach(function (k) { map[k.toLowerCase()] = st.repos[k]; });
        var upd = Date.parse(st.updated);
        if (!(Date.now() - upd < STATIC_MAX)) {          // 过期（> 8 天，说明工作流已停；或 updated 缺失/无法解析）：优先 API，静态值只作兜底
          fromApi(stale, force, map, upd);
          return;
        }
        rest = stale.filter(function (el) {
          var n = map[el.dataset.repo.toLowerCase()];
          if (typeof n !== 'number') return true;
          paint(el, n, false); setCount(el.dataset.repo, n); note(el, ''); el.removeAttribute('data-state');
          return false;
        });
      }
      if (rest.length) fromApi(rest, force);
    });
  }
  function fromApi(stale, force, fb, upd) {
    var owner = stale[0].dataset.repo.split('/')[0], resp = null;
    fetch(API + '/users/' + owner + '/repos?per_page=100', { headers: hdr() })
      .then(function (r) { resp = r; if (!r.ok) throw 0; return r.json(); })
      .then(function (list) {
        var map = {};
        list.forEach(function (d) { map[d.full_name.toLowerCase()] = d.stargazers_count; });
        stale.forEach(function (el) {
          var n = map[el.dataset.repo.toLowerCase()];
          if (typeof n === 'number') { paint(el, n, force); setCount(el.dataset.repo, n); note(el, ''); el.removeAttribute('data-state'); }
          else loadOne(el, false);
        });
      })
      .catch(function () { markFail(stale, limitText(resp), fb, upd); });
  }
  function markStarred() {
    if (!tok()) { chips.forEach(function (c) { c.classList.remove('done'); }); return; }
    chips.forEach(function (el) {
      fetch(API + '/user/starred/' + el.dataset.repo, { headers: hdr() })
        .then(function (r) { el.classList.toggle('done', r.status === 204); })
        .catch(function () {});
    });
  }

  /* ---------- 登录态 UI ---------- */
  function setUser(u) {
    USER = u;
    if (u) {
      ava.src = u.avatar_url; txt.textContent = u.login;
      btn.classList.add('on'); btn.title = '已登录 ' + u.login + '（点击退出）';
    } else {
      ava.src = AVA_PH; txt.textContent = '登录';
      btn.classList.remove('on'); btn.title = '用 GitHub 账号登录';
    }
    chips.forEach(function (el) { note(el, el._x || ''); });
    markStarred();
  }
  function setTokenBlock(show) {
    $('tkInput').style.display = show ? '' : 'none';
    $('tkOk').style.display = show ? '' : 'none';
    $('tkTip').style.display = show ? '' : 'none';
  }
  function openModal() {
    lastFocus = document.activeElement;
    pollId++;                                   // 重新打开时让旧轮询失效
    modal.classList.add('show');
    err.textContent = ''; inp.value = '';
    $('lgWait').hidden = true;
    $('lgGh').disabled = false;
    setTokenBlock(true);
    var oa = !!CFG.proxy;
    $('lgOauth').hidden = !oa;
    $('lgDesc').textContent = '登录后，页面上每个项目旁的 ★ 都能直接给对应仓库加星；再点一次即取消。' +
      (oa ? '' : '令牌只保存在你这台设备的浏览器里，不会发给本站。');
    setTimeout(function () { (oa ? $('lgGh') : inp).focus(); }, 60);
  }
  function closeModal() {
    pollId++;                                   // 取消 = 停止轮询，授权完成也不会再静默登录
    modal.classList.remove('show');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function verify(t) {
    return fetch(API + '/user', { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + t } })
      .then(function (r) {
        if (r.status === 401) throw new Error('令牌无效或已过期，请重新生成。');
        if (!r.ok) throw new Error('GitHub 返回 ' + r.status + '，请稍后再试。');
        var sc = r.headers.get('X-OAuth-Scopes');      // 经典令牌才有；细粒度令牌为 null
        var low = sc !== null && !/(^|,\s*)(public_repo|repo)(\s*,|$)/.test(sc);
        return r.json().then(function (u) { u._lowScope = low; return u; });
      });
  }
  function finishLogin(t) {
    verify(t).then(function (u) {
      try { localStorage.setItem(KEY, t); } catch (e) {}
      setUser(u); closeModal();
      loadAll(true);
      if (u._lowScope) toast('该令牌缺少 public_repo 权限，加星会失败，请重新生成。');
    }).catch(function (e2) {
      setTokenBlock(true); $('lgWait').hidden = true; $('lgOauth').hidden = !CFG.proxy;
      err.textContent = e2.message || '登录失败';
    });
  }

  /* ---------- 设备码授权 ---------- */
  function postJSON(url, body, ms) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms || 10000);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, signal: ctl.signal })
      .then(function (r) { clearTimeout(timer); return r.json(); },
            function (e) { clearTimeout(timer); throw e; });
  }
  function startDevice() {
    var px = CFG.proxy.replace(/\/$/, ''), my = ++pollId;
    err.textContent = '';
    $('lgGh').disabled = true;
    postJSON(px + '/device/code', '{}', 10000)
      .then(function (d) {
        if (my !== pollId) return;
        $('lgGh').disabled = false;
        if (!d || !d.device_code) throw new Error((d && (d.error_description || d.error)) || '拿不到设备码');
        $('lgCode').textContent = d.user_code;
        setTokenBlock(false);
        $('lgOauth').hidden = true;
        $('lgWait').hidden = false;
        pollDevice(my, d.device_code, (d.interval || 5) * 1000, Date.now() + (d.expires_in || 900) * 1000);
      })
      .catch(function (e) {
        if (my !== pollId) return;
        $('lgGh').disabled = false;
        err.textContent = (e && e.name === 'AbortError')
          ? '连不上授权服务（可能是网络拦截 workers.dev），请改用下方令牌登录。'
          : '授权服务暂时不可用，请改用下方令牌登录。';
      });
  }
  function pollDevice(my, code, wait, deadline) {
    var px = CFG.proxy.replace(/\/$/, ''), tip = $('lgPoll');
    if (my !== pollId) return;
    if (Date.now() > deadline) {
      tip.textContent = '代码已过期，请重新点击授权。';
      setTokenBlock(true); $('lgOauth').hidden = false; $('lgWait').hidden = true;
      return;
    }
    setTimeout(function () {
      if (my !== pollId) return;
      postJSON(px + '/device/token', JSON.stringify({ device_code: code }), 12000)
        .then(function (d) {
          if (my !== pollId) return;
          if (d && d.access_token) { finishLogin(d.access_token); return; }
          var e2 = (d && d.error) || '';
          if (e2 === 'authorization_pending') return pollDevice(my, code, wait, deadline);
          if (e2 === 'slow_down') return pollDevice(my, code, (d.interval ? d.interval * 1000 : wait + 5000), deadline);
          setTokenBlock(true);
          $('lgWait').hidden = true; $('lgOauth').hidden = false;
          err.textContent = e2 === 'expired_token' ? '代码已过期，请重试。'
            : e2 === 'access_denied' ? '你取消了授权。'
            : '授权失败：' + (e2 || '未知错误');
        })
        .catch(function () { pollDevice(my, code, wait + 3000, deadline); });
    }, wait);
  }

  $('lgGh').addEventListener('click', startDevice);
  $('lgCode').addEventListener('click', function () {
    var el = this, t = el.textContent.trim();
    if (!/^[A-Z0-9-]+$/.test(t)) return;
    HG.copy && HG.copy(t).then(function (ok) {
      if (!ok) return;
      el.textContent = '已复制 ' + t; setTimeout(function () { el.textContent = t; }, 1200);
    });
  });

  btn.addEventListener('click', function () {
    if (USER) {
      if (!confirm('退出 GitHub 登录？')) return;
      try { localStorage.removeItem(KEY); } catch (e) {}
      setUser(null);
    } else openModal();
  });
  $('tkCancel').addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (!modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeModal(); else if (HG.trapFocus) HG.trapFocus(sheet, e);
  });
  $('tkOk').addEventListener('click', function () {
    var t = inp.value.trim();
    if (!t) { err.textContent = '请先粘贴令牌。'; return; }
    err.textContent = '验证中…';
    verify(t).then(function (u) {
      try { localStorage.setItem(KEY, t); } catch (e) {}
      setUser(u); closeModal(); loadAll(true);
      if (u._lowScope) toast('该令牌缺少 public_repo 权限，加星会失败，请重新生成。');
    }).catch(function (e2) { err.textContent = e2.message || '登录失败'; });
  });
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') $('tkOk').click(); });

  /* ---------- 加星 / 取消加星（乐观更新，失败回滚并提示） ---------- */
  function star(el) {
    var repo = el.dataset.repo, on = !el.classList.contains('done');
    var b = el.querySelector('b'), prev = b.textContent, n = parseInt(prev, 10);
    el.disabled = true;
    el.classList.toggle('done', on);
    if (!isNaN(n)) paint(el, Math.max(0, n + (on ? 1 : -1)), on);
    fetch(API + '/user/starred/' + repo, { method: on ? 'PUT' : 'DELETE', headers: hdr() })
      .then(function (r) {
        if (r.status === 401) {
          try { localStorage.removeItem(KEY); } catch (e) {}
          setUser(null); openModal(); throw new Error('登录已失效，请重新登录。');
        }
        if (r.status === 403 || r.status === 404) throw new Error('GitHub 拒绝了请求（' + r.status + '）：令牌可能缺少 public_repo 权限，请退出后重新登录。');
        if (!r.ok && r.status !== 204) throw new Error('GitHub 返回 ' + r.status + '，请稍后再试。');
        setTimeout(function () { loadOne(el, false); }, 1500);     // 用真实数字校正
      })
      .catch(function (e) {
        el.classList.toggle('done', !on);
        b.textContent = prev;
        toast(e && e.message ? e.message : '网络错误，加星失败。');
      })
      .then(function () { el.disabled = false; });
  }

  chips.forEach(function (el) {
    el.setAttribute('aria-label', '给 ' + el.dataset.repo.split('/')[1] + ' 点 Star');
    el.addEventListener('click', function () {
      if (!tok()) { openModal(); return; }
      star(el);
    });
  });

  /* ---------- 初始化 ---------- */
  chips.forEach(function (el) { note(el, ''); });
  loadAll(false);
  if (tok()) verify(tok()).then(setUser).catch(function (e) {
    // 仅在令牌确实无效时清除；网络错误则保留
    if (e && /无效|过期/.test(e.message)) { try { localStorage.removeItem(KEY); } catch (x) {} setUser(null); }
  });
})();
