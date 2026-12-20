/* 登录：自建账号（注册/登录）+ GitHub（设备码 / 令牌）；仓库 Star 数与加星 */
(function () {
  var HG = window.HG || {};
  var KEY = 'hg_token', ACC_KEY = 'hg_acc', ACC = null, CACHE_KEY = 'hg_stars_v1', CACHE_TTL = 60 * 60 * 1000, STATIC_MAX = 8 * 24 * 60 * 60 * 1000, USER = null;
  var API = 'https://api.github.com';
  // 账号 / GitHub 设备码中转地址（结尾不要斜杠）。proxy 留空则只用令牌登录。
  // proxy 打不通（跨域被拦、403、超时）时自动回退到 fallback，成功的那个记住在本页会话里。
  // 注意：接口在 api.hanyeguguang.ccwu.cc（Worker 自定义域）；www.hanyeguguang.ccwu.cc 是 Pages 站点，
  // 带 JS Challenge，只能看网页、不能当 API 用。
  var CFG = {
    proxy: 'https://api.hanyeguguang.ccwu.cc',
    fallback: 'https://gh-login.hanyeguguang.workers.dev'
  };
  var LIVE = '';   // 实际可用的那一个，空表示还没定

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
  function initialAva(n) {
    var c = (n || '?').charAt(0).toUpperCase().replace(/[<>&"']/g, '?'), h = 0, i;
    for (i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><rect width="44" height="44" fill="hsl(' + h + ',55%,48%)"/>' +
      '<text x="22" y="30" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">' + c + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function paintBtn() {
    if (USER) {
      ava.src = USER.avatar_url; txt.textContent = USER.login;
      btn.classList.add('on'); btn.title = '已登录 ' + USER.login + '（点击退出）';
    } else if (ACC) {
      ava.src = initialAva(ACC.name); txt.textContent = ACC.name;
      btn.classList.add('on'); btn.title = '已登录 ' + ACC.name + '（点击退出）';
    } else {
      ava.src = AVA_PH; txt.textContent = '登录';
      btn.classList.remove('on'); btn.title = '登录 / 注册';
    }
  }
  function setUser(u) {
    USER = u;
    paintBtn();
    chips.forEach(function (el) { note(el, el._x || ''); });
    markStarred();
  }
  function setAcc(a) {
    ACC = a;
    try { if (a) localStorage.setItem(ACC_KEY, JSON.stringify(a)); else localStorage.removeItem(ACC_KEY); } catch (e) {}
    paintBtn();
  }
  function readAcc() {
    try { var a = JSON.parse(localStorage.getItem(ACC_KEY)); return a && a.token && a.name ? a : null; } catch (e) { return null; }
  }
  function showTokenBox(show) {
    $('tkBox').hidden = !show;
    $('tkToggle').setAttribute('aria-expanded', show ? 'true' : 'false');
    $('tkToggle').textContent = show ? '收起令牌登录' : '改用 GitHub 令牌登录';
  }
  /* ---------- 弹窗视图切换 ---------- */
  var VIEWS = { main: 'lgMain', wait: 'lgWait', mfa: 'lgMfa', acct: 'lgAcct', setup: 'lgSetup', codes: 'lgCodes', off: 'lgOff' };
  var TITLES = {
    main: '欢迎回来', wait: '在 GitHub 完成授权', mfa: '两步验证', acct: '我的账号',
    setup: '启用两步验证', codes: '保存恢复码', off: '关闭两步验证'
  };
  var DESCS = {
    main: '登录或注册本站账号；绑定 GitHub 后，页面上的 ★ 还能直接给仓库加星。',
    wait: '', mfa: '为了账号安全，请再验证一次。', acct: '', setup: '', codes: '', off: ''
  };
  function view(v) {
    Object.keys(VIEWS).forEach(function (k) { $(VIEWS[k]).hidden = k !== v; });
    $('lgTitle').textContent = TITLES[v];
    $('lgDesc').textContent = DESCS[v]; $('lgDesc').hidden = !DESCS[v];
  }
  function showWait(on) { view(on ? 'wait' : 'main'); }
  var mode = 'in', ticket = '', lastCodes = [], emailVerify = null, cfgState = 'idle', cdTimer = 0;
  function setMode(m) {
    mode = m;
    var up = m === 'up';
    $('tabIn').setAttribute('aria-selected', up ? 'false' : 'true');
    $('tabUp').setAttribute('aria-selected', up ? 'true' : 'false');
    $('acMailBox').hidden = !up; $('acPass2Box').hidden = !up;
    $('acCodeBox').hidden = !up;                 // 注册始终显示邮箱验证码一栏
    if (up && cfgState === 'idle' && CFG.proxy) loadCfg();
    applyMailState();
    $('acUserLb').textContent = up ? '用户名' : '邮箱或用户名';
    $('acUser').placeholder = up ? '2–16 位，中英文 / 数字 / 下划线' : 'you@example.com';
    $('acUser').setAttribute('autocomplete', 'username');
    $('acGo').textContent = up ? '注册并登录' : '登录';
    $('acPass').setAttribute('autocomplete', up ? 'new-password' : 'current-password');
    $('acErr').textContent = '';
  }
  function resetModal() {
    pollId++;                                   // 重新打开时让旧轮询失效
    ticket = '';
    err.textContent = ''; inp.value = ''; $('ghErr').textContent = '';
    ['acUser', 'acMail', 'acCode', 'acPass', 'acPass2', 'mfaCode', 'setCode', 'offPass', 'offCode'].forEach(function (id) { $(id).value = ''; });
    ['acErr', 'mfaErr', 'acctErr', 'setErr', 'offErr'].forEach(function (id) { $(id).textContent = ''; });
    ['lgGh', 'acGo', 'mfaGo', 'mfaToggle', 'setOk', 'offOk'].forEach(function (id) { $(id).disabled = false; });
    showTokenBox(false);
  }
  function openMain(ghOnly) {
    var oa = !!CFG.proxy, needAcc = !ghOnly && oa;
    view('main');
    $('acBox').hidden = !needAcc;
    $('lgOauth').hidden = !oa;
    $('lgTitle').textContent = needAcc ? '欢迎回来' : '绑定 GitHub';
    $('lgDesc').hidden = false;
    $('lgDesc').textContent = needAcc ? DESCS.main
      : (oa ? '绑定 GitHub 后，页面上每个项目旁的 ★ 都能直接给仓库加星；再点一次即取消。'
            : '用 GitHub 令牌登录后，页面上的 ★ 能直接给仓库加星。令牌只保存在你这台设备的浏览器里。');
    if (!oa) showTokenBox(true);
    setMode('in');
    setTimeout(function () { (needAcc ? $('acUser') : oa ? $('lgGh') : inp).focus(); }, 60);
  }
  function openAcct() {
    view('acct');
    renderAcct();
    if (!CFG.proxy) return;
    post('/account/me', {}, ACC.token).then(function (d) {
      if (d && d.username) { setAcc({ name: d.username, token: ACC.token, email: d.email, mfa: !!d.mfa }); renderAcct(); }
      else if (d && d.error === 'unauthorized') { setAcc(null); openMain(false); }
    }).catch(function () {});
    setTimeout(function () { $('mfaToggle').focus(); }, 60);
  }
  function renderAcct() {
    if (!ACC) return;
    $('acctName').textContent = ACC.name;
    $('acctMail').textContent = ACC.email || '未填写';
    $('acctMfa').textContent = ACC.mfa ? '已开启' : '未开启';
    $('mfaToggle').textContent = ACC.mfa ? '关闭两步验证' : '启用两步验证';
    $('acctGh').textContent = USER ? USER.login : '未绑定';
    $('acctBind').hidden = !!USER;
  }
  function openModal(ghOnly) {
    lastFocus = document.activeElement;
    modal.classList.add('show');
    resetModal();
    if (ACC && !ghOnly) openAcct(); else openMain(!!ghOnly);
  }
  function closeModal() {
    pollId++;                                   // 取消 = 停止轮询，授权完成也不会再静默登录
    modal.classList.remove('show');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ---------- 自建账号 ---------- */
  var ACC_ERR = {
    bad_username: '用户名需 2–16 位，只能用中英文、数字、下划线。',
    bad_email: '邮箱格式不正确。',
    bad_password: '密码需 8–64 位。',
    username_taken: '这个用户名已被占用，换一个试试。',
    email_taken: '这个邮箱已经注册过了，请直接登录。',
    invalid_credentials: '账号或密码错误。',
    locked: '尝试次数过多，请 15 分钟后再试。',
    rate_limited: '操作太频繁，请稍后再试。',
    accounts_disabled: '账号服务暂未开启，请先用 GitHub 登录。',
    bad_code: '验证码不对或已过期，请核对后重试。',
    too_fast: '发送太频繁，请 1 分钟后再试。',
    mail_failed: '邮件发送失败，请稍后重试或检查邮箱地址。',
    mail_disabled: '注册需要邮箱验证码，但站点还没配置发件邮箱（Worker 缺 SMTP_PASS），暂不能注册。',
    ticket_expired: '验证已过期，请返回重新登录。',
    already_enabled: '两步验证已经开启了。',
    no_pending: '请重新开始启用流程。',
    unauthorized: '登录已失效，请重新登录。'
  };
  function base() { return (LIVE || CFG.proxy).replace(/\/$/, ''); }
  function alt() { return CFG.fallback ? CFG.fallback.replace(/\/$/, '') : ''; }
  /* 请求失败时并不区分“网络不通”还是“被 Cloudflare 挑战拦掉”，一律回退备用地址 */
  function req(path, body, ms, token) {
    return postJSON(base() + path, body, ms, token).catch(function (e) {
      if (!alt() || base() === alt()) throw e;
      return postJSON(alt() + path, body, ms, token).then(function (d) { LIVE = alt(); return d; });
    });
  }
  function post(path, obj, token) {
    return req(path, JSON.stringify(obj), 15000, token);
  }
  function msg(d) { return ACC_ERR[d && d.error] || '服务暂时不可用，请稍后再试。'; }
  function netErr() { return '连不上账号服务，请检查网络后重试。'; }
  function expired(d) { if (d && d.error === 'unauthorized') { setAcc(null); openMain(false); return true; } return false; }
  function busy(id, on) { $(id).disabled = !!on; }

  function accDone(d, text) {
    setAcc({ name: d.username, token: d.token, email: d.email || '', mfa: !!d.mfa });
    closeModal();
    toast(text + d.username);
  }
  /* 是否启用了邮箱验证码（Worker 配置了发件邮箱才会启用） */
  function loadCfg() {
    emailVerify = false; cfgState = 'checking'; applyMailState();   // 先按检查中处理，避免误报“未配置”
    post('/account/config', {}).then(function (d) {
      emailVerify = !!(d && d.email_verify); cfgState = emailVerify ? 'ok' : 'off'; applyMailState();
    }).catch(function () { emailVerify = null; cfgState = 'error'; applyMailState(); });
  }
  /* 注册必须经过邮箱验证码：未配置发件邮箱时禁掉「发送验证码」和「注册」，
     并把原因写在表单里，避免出现“不填验证码也能注册”的漏洞 */
  function applyMailState() {
    var need = mode === 'up';
    var ok = cfgState === 'ok';
    var note = $('acNote');
    if (note) {
      note.hidden = !(need && !ok);
      note.textContent = cfgState === 'checking'
        ? '正在检查邮箱验证配置…'
        : (cfgState === 'error'
          ? '连不上账号服务（可能是网络拦截 workers.dev），注册暂不可用。'
          : '当前未配置发件邮箱，注册暂不可用：需要在 Worker 里设置 SMTP_PASS 后重试。');
    }
    var send = $('acSend');
    if (send) send.disabled = !ok;
    var go = $('acGo');
    if (go) go.disabled = need && !ok;
  }
  function cooldown(sec) {
    var b = $('acSend'); clearInterval(cdTimer); b.disabled = true;
    cdTimer = setInterval(function () {
      sec--;
      if (sec <= 0) { clearInterval(cdTimer); b.disabled = false; b.textContent = '发送验证码'; }
      else b.textContent = sec + ' 秒后重发';
    }, 1000);
    b.textContent = sec + ' 秒后重发';
  }
  function sendCode() {
    var em = $('acMail').value.trim(), aerr = $('acErr');
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(em)) { aerr.textContent = ACC_ERR.bad_email; return; }
    aerr.textContent = ''; busy('acSend', true);
    post('/account/register/code', { email: em })
      .then(function (d) {
        if (d && d.ok) { cooldown(d.cooldown || 60); toast('验证码已发送，请查收邮件（没收到请看垃圾箱）。'); $('acCode').focus(); return; }
        busy('acSend', false); aerr.textContent = msg(d);
      })
      .catch(function () { busy('acSend', false); aerr.textContent = netErr(); });
  }
  function accSubmit() {
    var u = $('acUser').value.trim(), p = $('acPass').value, aerr = $('acErr');
    if (!CFG.proxy) { aerr.textContent = ACC_ERR.accounts_disabled; return; }
    if (!u || !p) { aerr.textContent = '请输入' + (mode === 'up' ? '用户名、邮箱和密码。' : '账号和密码。'); return; }
    var body = { username: u, password: p };
    if (mode === 'up') {
      var em = $('acMail').value.trim();
      if (!/^[A-Za-z0-9_一-龥]{2,16}$/.test(u)) { aerr.textContent = ACC_ERR.bad_username; return; }
      if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(em)) { aerr.textContent = ACC_ERR.bad_email; return; }
      if (p.length < 8 || p.length > 64) { aerr.textContent = ACC_ERR.bad_password; return; }
      if (p !== $('acPass2').value) { aerr.textContent = '两次输入的密码不一致。'; return; }
      body.email = em;
      if (cfgState !== 'ok') { aerr.textContent = cfgState === 'error' ? '连不上账号服务，请稍后重试。' : ACC_ERR.mail_disabled; return; }
      var cd = $('acCode').value.trim();
      if (!/^\d{6}$/.test(cd)) { aerr.textContent = '请先点「发送验证码」，并填写邮件里的 6 位验证码。'; return; }
      body.code = cd;
    }
    aerr.textContent = ''; busy('acGo', true);
    post('/account/' + (mode === 'up' ? 'register' : 'login'), body)
      .then(function (d) {
        if (d && d.token) { accDone(d, mode === 'up' ? '注册成功，欢迎 ' : '欢迎回来，'); return; }
        if (d && d.mfa && d.ticket) {
          ticket = d.ticket; $('mfaCode').value = ''; $('mfaErr').textContent = '';
          view('mfa'); setTimeout(function () { $('mfaCode').focus(); }, 60);
          return;
        }
        aerr.textContent = msg(d);
      })
      .catch(function () { aerr.textContent = netErr(); })
      .then(function () { busy('acGo', false); });
  }
  function mfaSubmit() {
    var c = $('mfaCode').value.trim();
    if (!c) { $('mfaErr').textContent = '请输入验证码。'; return; }
    $('mfaErr').textContent = ''; busy('mfaGo', true);
    post('/account/login2fa', { ticket: ticket, code: c })
      .then(function (d) {
        if (d && d.token) { accDone(d, '欢迎回来，'); return; }
        $('mfaErr').textContent = msg(d);
        if (d && d.error === 'ticket_expired') setTimeout(function () { openMain(false); }, 1200);
      })
      .catch(function () { $('mfaErr').textContent = netErr(); })
      .then(function () { busy('mfaGo', false); });
  }
  function startSetup() {
    $('acctErr').textContent = ''; busy('mfaToggle', true);
    post('/account/2fa/setup', {}, ACC.token)
      .then(function (d) {
        if (expired(d)) return;
        if (!d || !d.secret) { $('acctErr').textContent = msg(d); return; }
        $('mfaQr').src = window.HGQR ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(window.HGQR.svg(d.uri)) : $('mfaQr').src;
        $('setSecret').textContent = d.secret.replace(/(.{4})/g, '$1 ').trim();
        $('setSecret').dataset.raw = d.secret;
        $('setUri').href = d.uri;
        $('setCode').value = ''; $('setErr').textContent = '';
        view('setup'); setTimeout(function () { $('setCode').focus(); }, 60);
      })
      .catch(function () { $('acctErr').textContent = netErr(); })
      .then(function () { busy('mfaToggle', false); });
  }
  function enableSubmit() {
    var c = $('setCode').value.trim();
    if (!/^\d{6}$/.test(c)) { $('setErr').textContent = '请输入 App 里显示的 6 位数字。'; return; }
    $('setErr').textContent = ''; busy('setOk', true);
    post('/account/2fa/enable', { code: c }, ACC.token)
      .then(function (d) {
        if (expired(d)) return;
        if (!d || !d.codes) { $('setErr').textContent = msg(d); return; }
        lastCodes = d.codes;
        $('rcList').innerHTML = '';
        d.codes.forEach(function (x) { var s2 = document.createElement('span'); s2.textContent = x; $('rcList').appendChild(s2); });
        setAcc({ name: ACC.name, token: ACC.token, email: ACC.email, mfa: true });
        view('codes');
      })
      .catch(function () { $('setErr').textContent = netErr(); })
      .then(function () { busy('setOk', false); });
  }
  function disableSubmit() {
    var pw = $('offPass').value, c = $('offCode').value.trim();
    if (!pw || !c) { $('offErr').textContent = '请填写密码和验证码。'; return; }
    $('offErr').textContent = ''; busy('offOk', true);
    post('/account/2fa/disable', { password: pw, code: c }, ACC.token)
      .then(function (d) {
        if (expired(d)) return;
        if (d && d.ok) { setAcc({ name: ACC.name, token: ACC.token, email: ACC.email, mfa: false }); openAcct(); toast('两步验证已关闭。'); return; }
        $('offErr').textContent = d && d.error === 'invalid_credentials' ? '密码或验证码不对。' : msg(d);
      })
      .catch(function () { $('offErr').textContent = netErr(); })
      .then(function () { busy('offOk', false); });
  }
  function accCheck() {
    if (!ACC || !CFG.proxy) return;
    post('/account/me', {}, ACC.token).then(function (d) {
      if (d && d.error === 'unauthorized') setAcc(null);              // 仅明确失效才清除；网络错误保留
      else if (d && d.username) setAcc({ name: d.username, token: ACC.token, email: d.email, mfa: !!d.mfa });
    }).catch(function () {});
  }
  function accLogout() {
    var t = ACC && ACC.token;
    setAcc(null);
    if (t && CFG.proxy) post('/account/logout', {}, t).catch(function () {});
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
      showWait(false); showTokenBox(true);
      err.textContent = e2.message || '登录失败';
    });
  }

  /* ---------- 设备码授权 ---------- */
  function postJSON(url, body, ms, token) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms || 10000);
    var h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(url, { method: 'POST', headers: h, body: body, signal: ctl.signal })
      .then(function (r) { clearTimeout(timer); return r.json(); },
            function (e) { clearTimeout(timer); throw e; });
  }
  function startDevice() {
    var my = ++pollId;
    err.textContent = ''; $('ghErr').textContent = '';
    $('lgGh').disabled = true;
    req('/device/code', '{}', 10000)
      .then(function (d) {
        if (my !== pollId) return;
        $('lgGh').disabled = false;
        if (!d || !d.device_code) throw new Error((d && (d.error_description || d.error)) || '拿不到设备码');
        $('lgCode').textContent = d.user_code;
        showWait(true);
        pollDevice(my, d.device_code, (d.interval || 5) * 1000, Date.now() + (d.expires_in || 900) * 1000);
      })
      .catch(function (e) {
        if (my !== pollId) return;
        $('lgGh').disabled = false;
        $('ghErr').textContent = (e && e.name === 'AbortError')
          ? '连不上授权服务（可能是网络拦截），请改用下方令牌登录。'
          : '授权服务暂时不可用，请改用下方令牌登录。';
      });
  }
  function pollDevice(my, code, wait, deadline) {
    if (my !== pollId) return;
    if (Date.now() > deadline) {
      showWait(false); $('ghErr').textContent = '代码已过期，请重新点击授权。';
      return;
    }
    setTimeout(function () {
      if (my !== pollId) return;
      req('/device/token', JSON.stringify({ device_code: code }), 12000)
        .then(function (d) {
          if (my !== pollId) return;
          if (d && d.access_token) { finishLogin(d.access_token); return; }
          var e2 = (d && d.error) || '';
          if (e2 === 'authorization_pending') return pollDevice(my, code, wait, deadline);
          if (e2 === 'slow_down') return pollDevice(my, code, (d.interval ? d.interval * 1000 : wait + 5000), deadline);
          showWait(false);
          $('ghErr').textContent = e2 === 'expired_token' ? '代码已过期，请重试。'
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
    if (ACC) openModal();                       // 账号面板：两步验证 / 绑定 GitHub / 退出
    else if (USER) {
      if (!confirm('退出 GitHub 登录？')) return;
      try { localStorage.removeItem(KEY); } catch (e) {}
      setUser(null);
    } else openModal();
  });
  $('tkCancel').addEventListener('click', closeModal);
  $('lgClose').addEventListener('click', closeModal);
  $('lgBack').addEventListener('click', function () { pollId++; showWait(false); });
  $('mfaGo').addEventListener('click', mfaSubmit);
  $('mfaBack').addEventListener('click', function () { ticket = ''; openMain(false); });
  $('mfaToggle').addEventListener('click', function () {
    if (ACC.mfa) { $('offPass').value = ''; $('offCode').value = ''; $('offErr').textContent = ''; view('off'); setTimeout(function () { $('offPass').focus(); }, 60); }
    else startSetup();
  });
  $('acctBind').addEventListener('click', function () { openMain(true); });
  $('acctOut').addEventListener('click', function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    accLogout(); setUser(null); closeModal(); toast('已退出登录。');
  });
  $('setCancel').addEventListener('click', openAcct);
  $('setOk').addEventListener('click', enableSubmit);
  $('offCancel').addEventListener('click', openAcct);
  $('offOk').addEventListener('click', disableSubmit);
  $('rcDone').addEventListener('click', function () { lastCodes = []; $('rcList').innerHTML = ''; openAcct(); toast('两步验证已启用。'); });
  $('rcCopy').addEventListener('click', function () {
    HG.copy && HG.copy(lastCodes.join('\n')).then(function (ok) { if (ok) toast('恢复码已复制。'); });
  });
  $('setSecret').addEventListener('click', function () {
    var raw = this.dataset.raw; if (raw && HG.copy) HG.copy(raw).then(function (ok) { if (ok) toast('密钥已复制。'); });
  });
  [['mfaCode', mfaSubmit], ['setCode', enableSubmit], ['offCode', disableSubmit], ['offPass', disableSubmit], ['acCode', accSubmit]].forEach(function (p2) {
    $(p2[0]).addEventListener('keydown', function (e) { if (e.key === 'Enter') p2[1](); });
  });
  $('tkToggle').addEventListener('click', function () { showTokenBox($('tkBox').hidden); if (!$('tkBox').hidden) inp.focus(); });
  $('tabIn').addEventListener('click', function () { setMode('in'); });
  $('tabUp').addEventListener('click', function () { setMode('up'); });
  $('acGo').addEventListener('click', accSubmit);
  $('acSend').addEventListener('click', sendCode);
  ['acUser', 'acPass', 'acPass2'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') accSubmit(); });
  });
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
      if (!tok()) { openModal(!!ACC); if (ACC) toast('加星需要绑定 GitHub 账号。'); return; }
      star(el);
    });
  });

  /* ---------- 初始化 ---------- */
  chips.forEach(function (el) { note(el, ''); });
  loadAll(false);
  ACC = readAcc(); paintBtn(); accCheck();
  if (tok()) verify(tok()).then(setUser).catch(function (e) {
    // 仅在令牌确实无效时清除；网络错误则保留
    if (e && /无效|过期/.test(e.message)) { try { localStorage.removeItem(KEY); } catch (x) {} setUser(null); }
  });
})();
