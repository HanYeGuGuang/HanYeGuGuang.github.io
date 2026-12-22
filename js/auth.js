/* 登录：自建账号（注册/登录）+ GitHub（设备码 / 令牌）；仓库 Star 数与加星 */
(function () {
  var HG = window.HG || {};
  var CRED_KEY = 'hg_rmb', KEY = 'hg_token', ACC_KEY = 'hg_acc', ACC = null, CACHE_KEY = 'hg_stars_v1', NOTIFY_KEY = 'hg_notify', PROFILE_KEY = 'hg_profile', CACHE_TTL = 60 * 60 * 1000, STATIC_MAX = 8 * 24 * 60 * 60 * 1000, USER = null;
  var API = 'https://api.github.com';
  // Cloudflare Worker 代理地址（结尾不要斜杠）。留空则只用令牌登录。
  // 账号 / 评论 / 歌单接口。proxy 打不通（跨域被拦、403、超时）时自动回退 fallback。
  var CFG = {
    proxy: 'https://api.hanyeguguang.ccwu.cc',
    fallback: 'https://gh-login.hanyeguguang.workers.dev'
  };
  var LIVE = '';
  function base() { return (LIVE || CFG.proxy).replace(/\/$/, ''); }
  function alt() { return CFG.fallback ? CFG.fallback.replace(/\/$/, '') : ''; }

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
  function readNotify() { try { return JSON.parse(localStorage.getItem(NOTIFY_KEY)) || {}; } catch (e) { return {}; } }
  function saveNotify(n) { try { localStorage.setItem(NOTIFY_KEY, JSON.stringify(n)); } catch (e) {} }
  /* 本机资料：显示昵称、简介、头像存浏览器；登录用户名/邮箱仍以后端为准 */
  function readProfile() { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || {}; } catch (e) { return {}; } }
  function saveProfile(p) { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch (e) {} }
  function localName() { var p = readProfile(); return (p.display || '').trim(); }
  function localBio() { return (readProfile().bio || '').trim(); }
  function localAvatar() { return (readProfile().avatar || '').trim(); }
  function dispName() { return localName() || (ACC ? ACC.name : ''); }
  var AVA_COLORS = ['#2f6fe4', '#3fb950', '#e05d7a', '#b0832f', '#6a5acd', '#208a8a'];
  var NOTIFY_EVENTS = ['comment', 'login', 'reply'], NOTIFY_CHANNELS = ['mail'];
  function prefsFlat(prefs) {
    var out = {};
    if (!prefs) return out;
    NOTIFY_EVENTS.forEach(function (ev) { if (prefs[ev]) NOTIFY_CHANNELS.forEach(function (ch) { out[ev + ':' + ch] = !!prefs[ev][ch]; }); });
    return out;
  }
  function prefsNested(flat) {
    var out = {};
    NOTIFY_EVENTS.forEach(function (ev) { out[ev] = { mail: !!flat[ev + ':mail'] }; });
    return out;
  }
  function applyNotify(prefs) {
    var flat = prefsFlat(prefs);
    document.querySelectorAll('.pc-pane[data-pane="notify"] input[data-n]').forEach(function (cb) {
      var k = cb.dataset.n + ':' + cb.dataset.c;
      if (flat[k] !== undefined) { cb.checked = !!flat[k]; var t = readNotify(); t[k] = cb.checked; saveNotify(t); }
    });
  }
  function syncNotify() {
    if (!ACC || !ACC.token || !CFG.proxy) return;
    var flat = readNotify();
    post('/account/notify/prefs', { prefs: prefsNested(flat) }, ACC.token).catch(function () {});
  }
  function initNotify() {
    document.querySelectorAll('.pc-pane[data-pane="notify"] input[data-n]').forEach(function (cb) {
      var k = cb.dataset.n + ':' + cb.dataset.c, s = readNotify();
      if (s[k] !== undefined) cb.checked = !!s[k];
      cb.addEventListener('change', function () { var t = readNotify(); t[k] = cb.checked; saveNotify(t); syncNotify(); });
    });
  }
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
  function svgAvatar(letter, color) {
    var c = (letter || '?').charAt(0).toUpperCase().replace(/[<>&"']/g, '?');
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="' + color + '"/>' +
      '<text x="25" y="33" font-size="24" text-anchor="middle" fill="#fff" font-family="sans-serif">' + c + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function initialAva(n) {
    var h = 0, i;
    for (i = 0; i < (n || '').length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    return svgAvatar(n, 'hsl(' + h + ',55%,48%)');
  }
  /* 头像优先级：本机图片/预设底色 > GitHub 头像 > 字母头像 */
  function avatarSrc() {
    var av = localAvatar();
    if (av.indexOf('data:') === 0) return av;
    if (av.indexOf('#') === 0) return svgAvatar(dispName(), av);
    if (USER) return USER.avatar_url;
    return initialAva(ACC ? ACC.name : '?');
  }
  function paintAvatar() {
    var src = avatarSrc();
    var pc = $('pcAvatar'); if (pc) pc.src = src;
    ava.src = src;
  }
  function paintBtn() {
    if (USER) {
      ava.src = USER.avatar_url; txt.textContent = USER.login;
      btn.classList.add('on'); btn.title = '已登录 ' + USER.login + '（点击退出）';
    } else if (ACC) {
      ava.src = avatarSrc(); txt.textContent = dispName();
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
  /* ---------- 记住账号与邮箱（不存密码；自动登录用可撤销令牌） ---------- */
  var CRED_DAYS = 30;
  function ckGet(n) {
    var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + n + '=([^;]*)'));
    try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
  }
  function ckSet(n, v, days) {
    var sec = location.protocol === 'https:' ? '; secure' : '';
    document.cookie = n + '=' + encodeURIComponent(v) + '; path=/; max-age=' + Math.round(days * 86400) +
      '; samesite=strict' + sec;
  }
  function ckDel(n) {
    var sec = location.protocol === 'https:' ? '; secure' : '';
    document.cookie = n + '=; path=/; max-age=0; samesite=strict' + sec;
  }
  function readCred() {
    var raw = ckGet(CRED_KEY);
    if (!raw) return null;
    try { var o = JSON.parse(raw); return (o && o.u) ? o : null; } catch (e) { return null; }
  }
  function saveCred(u, m, rt) {
    if (!u) { ckDel(CRED_KEY); return; }
    try { ckSet(CRED_KEY, JSON.stringify({ u: u, m: m || '', rt: rt || '', t: Date.now() }), CRED_DAYS); } catch (e) {}
  }
  function clearCred() {
    var c = readCred();
    if (c && c.rt) post('/account/remember/revoke', { rt: c.rt }, ACC && ACC.token).catch(function () {});
    ckDel(CRED_KEY);
  }
  function fillCred() {
    var c = readCred();
    if (!c) return false;
    if (!$('acUser').value) $('acUser').value = c.u;
    if (!$('acMail').value && c.m) $('acMail').value = c.m;
    return true;
  }
  /* 用「记住」令牌静默换一份会话，免输密码 */
  function autoLogin() {
    var c = readCred();
    if (!c || !c.rt || ACC) return;
    post('/account/auto', { rt: c.rt }).then(function (d) {
      if (d && d.token) {
        setAcc({ name: d.username, token: d.token, email: d.email || '', mfa: !!d.mfa, role: d.role || '普通用户', roles: d.roles || null, adminOpened: !!d.adminOpened, adminReq: !!d.adminReq, roleReq: d.roleReq || null });
        paintBtn();
        loadAll(true);
        toast('已自动登录：' + d.username);
      } else if (d && (d.error === 'bad_token' || d.error === 'banned')) {
        ckDel(CRED_KEY);
      }
    }).catch(function () {});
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
  var VIEWS = { main: 'lgMain', wait: 'lgWait', mfa: 'lgMfa', email: 'lgEmail', acct: 'lgAcct', setup: 'lgSetup', codes: 'lgCodes', off: 'lgOff', forgot: 'lgForgot', reset: 'lgReset' };
  var TITLES = {
    main: '欢迎回来', wait: '在 GitHub 完成授权', mfa: '两步验证', email: '邮箱验证', acct: '我的账号',
    setup: '启用两步验证', codes: '保存恢复码', off: '关闭两步验证', forgot: '忘记密码', reset: '重置密码'
  };
  var DESCS = {
    main: '登录或注册本站账号；绑定 GitHub 后，页面上的 ★ 还能直接给仓库加星。',
    wait: '', mfa: '为了账号安全，请再验证一次。', email: '', acct: '', setup: '', codes: '', off: '',
    forgot: '', reset: ''
  };
  function view(v) {
    Object.keys(VIEWS).forEach(function (k) { $(VIEWS[k]).hidden = k !== v; });
    $('lgTitle').textContent = TITLES[v];
    $('lgDesc').textContent = DESCS[v]; $('lgDesc').hidden = !DESCS[v];
  }
  function showWait(on) { view(on ? 'wait' : 'main'); }
  var mode = 'in', ticket = '', lastCodes = [], emailVerify = null, cdTimer = 0, resetToken = '';
  function setMode(m) {
    mode = m;
    var up = m === 'up';
    $('tabIn').setAttribute('aria-selected', up ? 'false' : 'true');
    $('tabUp').setAttribute('aria-selected', up ? 'true' : 'false');
    $('acMailBox').hidden = !up; $('acPass2Box').hidden = !up;
    $('acCodeBox').hidden = !(up && emailVerify);
    if (up && emailVerify === null && CFG.proxy) loadCfg();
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
    ['acUser', 'acMail', 'acCode', 'acPass', 'acPass2', 'mfaCode', 'setCode', 'offPass', 'offCode', 'fgMail', 'rsPass', 'rsPass2', 'emCode'].forEach(function (id) { $(id).value = ''; });
    ['acErr', 'mfaErr', 'acctErr', 'setErr', 'offErr', 'fgErr', 'rsErr', 'emErr'].forEach(function (id) { $(id).textContent = ''; });
    ['lgGh', 'acGo', 'mfaGo', 'mfaToggle', 'setOk', 'offOk', 'fgGo', 'rsGo', 'emGo'].forEach(function (id) { $(id).disabled = false; });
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
    var filled = needAcc ? fillCred() : false;
    if (needAcc && $('acRemember')) $('acRemember').checked = true;
    setTimeout(function () {
      if (filled && $('acPass').value) $('acPass').focus();
      else (needAcc ? $('acUser') : oa ? $('lgGh') : inp).focus();
    }, 60);
  }
  function openAcct() {
    resetEditUi();
    view('acct');
    switchPc('detail');
    renderAcct();
    loadTokens();
    if (!CFG.proxy) return;
    post('/account/me', {}, ACC.token).then(function (d) {
      if (d && d.username) { setAcc({ name: d.username, token: ACC.token, email: d.email, mfa: !!d.mfa, created: d.created, role: d.role, roles: d.roles || null, adminOpened: !!d.adminOpened, adminReq: !!d.adminReq, roleReq: d.roleReq || null }); renderAcct(); applyNotify(d.prefs); }
      else if (d && d.error === 'unauthorized') { setAcc(null); openMain(false); }
    }).catch(function () {});
    setTimeout(function () { $('mfaToggle').focus(); }, 60);
  }
  /* ---- 角色：展示 + 申批（多角色，最多 3 个） ---- */
  var ROLES = ['普通用户', '认证用户', '贡献者', '所有者', '管理员'];
  var ROLE_MAX = 3;
  function myRoles() {
    if (!ACC) return ['普通用户'];
    if (ACC.roles && ACC.roles.length) return ACC.roles;
    return [ACC.role || '普通用户'];
  }
  function roleReqOf() { return (ACC && ACC.roleReq && ACC.roleReq.status === 'pending') ? ACC.roleReq : null; }
  function renderRole() {
    if (!$('pcRole')) return;
    var rs = myRoles();
    $('pcRole').textContent = rs.join('、');
    if ($('admStat')) {
      var isAdm = rs.indexOf('管理员') > -1, isOwner = rs.indexOf('所有者') > -1, ob = $('admOpen');
      var showStat = !!(ACC && ACC.name);   /* 只要有账号就显示这行：管理员看状态，其他人看「怎么才能开」 */
      $('admStat').hidden = !showStat;
      ob.hidden = !showStat;
      /* 所有者本来就是站长，后台账号不需要申请；即便历史上有过期申请也一律忽略 */
      if (isOwner) {
        $('admStat').textContent = '后台账号：站长账号（无需申请）';
        ob.disabled = false;
        ob.dataset.go = 'admin';
        ob.textContent = '进入后台';
      } else if (isAdm) {
        ob.dataset.go = '';
        if (ACC.adminOpened) {
          $('admStat').textContent = '后台账号：已开通';
          ob.disabled = false;
          ob.dataset.go = 'admin';
          ob.textContent = '进入后台';
        } else if (ACC.adminReq) {
          $('admStat').textContent = '后台账号：已提交申请，等站长开通';
          ob.disabled = true;
          ob.textContent = '申请审核中';
        } else {
          $('admStat').textContent = '后台账号：未开通';
          ob.disabled = false;
          ob.textContent = '申请开通后台账号';
        }
      } else {
        /* 没有管理员角色：先注册账号，再申请「管理员」角色，经所有者或有「角色」权限的管理员通过后才能申请后台账号 */
        var rq2 = roleReqOf();
        ob.dataset.go = '';
        if (rq2 && [].concat(rq2.to).indexOf('管理员') > -1) {
          $('admStat').textContent = '后台账号：管理员角色审核中，通过后才可申请';
          ob.disabled = true;
          ob.textContent = '等待角色审核';
        } else {
          $('admStat').textContent = '后台账号：需先申请并通过「管理员」角色';
          ob.disabled = false;
          ob.dataset.apply = 'adm';
          ob.textContent = '申请管理员角色';
        }
      }
    }
    var rq = roleReqOf(), pend = $('rolePend'), btn = $('roleApply');
    if (rq) {
      pend.hidden = false;
      pend.textContent = '已提交申请：' + [].concat(rq.to).join('、') + '（待管理员审核，24 小时内不可重复提交）';
      btn.disabled = true; btn.textContent = '审核中';
      $('roleBox').hidden = true;
    } else {
      pend.hidden = true; btn.disabled = false; btn.textContent = '申请修改';
    }
  }
  function pickedRoles() {
    return Array.prototype.slice.call(document.querySelectorAll('#rolePick input:checked')).map(function (i) { return i.value; });
  }
  function syncPick() {
    var n = pickedRoles().length;
    Array.prototype.forEach.call(document.querySelectorAll('#rolePick label'), function (lb) {
      var inp = lb.querySelector('input');
      lb.classList.toggle('on', inp.checked);
      var off = !inp.checked && n >= ROLE_MAX;
      lb.classList.toggle('off', off);
      inp.disabled = off;
    });
    var tip = $('roleTip');
    if (tip) tip.textContent = '已选 ' + n + ' / ' + ROLE_MAX + ' 个';
  }
  function openRoleBox() {
    var box = $('rolePick'), cur = myRoles();
    box.innerHTML = '';
    ROLES.forEach(function (r) {
      var lb = document.createElement('label');
      var inp = document.createElement('input');
      inp.type = 'checkbox'; inp.value = r; inp.checked = cur.indexOf(r) > -1;
      inp.addEventListener('change', syncPick);
      lb.appendChild(inp);
      lb.appendChild(document.createTextNode(r));
      box.appendChild(lb);
    });
    $('roleWhy').value = '';
    $('roleErr').textContent = '';
    $('roleBox').hidden = false;
    syncPick();
    setTimeout(function () { $('roleWhy').focus(); }, 60);
  }
  function submitRole() {
    var want = pickedRoles(), why = $('roleWhy').value.trim(), e = $('roleErr');
    if (!want.length) { e.textContent = '至少选一个角色。'; return; }
    if (want.length > ROLE_MAX) { e.textContent = '最多只能选 ' + ROLE_MAX + ' 个。'; return; }
    var cur = myRoles();
    if (want.length === cur.length && want.every(function (r) { return cur.indexOf(r) > -1; })) {
      e.textContent = '这和你当前的角色一样。'; return;
    }
    e.textContent = ''; busy('roleGo', true);
    post('/account/role/apply', { roles: want, reason: why }, ACC.token).then(function (d) {
      busy('roleGo', false);
      if (d && d.ok) {
        ACC.roleReq = d.roleReq;
        try { localStorage.setItem(ACC_KEY, JSON.stringify(ACC)); } catch (err) {}
        $('roleBox').hidden = true;
        renderRole();
        toast('申请已提交，等管理员审核');
        return;
      }
      e.textContent = ({ bad_role: '这个角色不可申请。', same_role: '这和你当前的角色一样。', too_many_roles: '最多只能选 ' + ROLE_MAX + ' 个。', already_pending: '你已有一份待审核申请，请等结果或 24 小时后再提交。' })[d && d.error] || msg(d);
    }).catch(function () { busy('roleGo', false); e.textContent = netErr(); });
  }
  function fmtTime(ts) {
    if (!ts) return '暂未记录';
    var d = new Date(ts); if (isNaN(d)) return '暂未记录';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function uaInfo() {
    var u = navigator.userAgent || '', os = '未知设备', br = '浏览器';
    var m = /Android\s+([\d.]+)/.exec(u);
    if (/Android/i.test(u)) os = 'Android' + (m ? ' ' + m[1] : '');
    else if (/iPhone|iPad/i.test(u)) os = 'iOS';
    else if (/Windows/i.test(u)) os = 'Windows';
    else if (/Mac OS X/i.test(u)) os = 'macOS';
    else if (/Linux/i.test(u)) os = 'Linux';
    if (/Edg\//i.test(u)) br = 'Edge';
    else if (/Chrome\//i.test(u)) br = 'Chrome';
    else if (/Firefox\//i.test(u)) br = 'Firefox';
    else if (/Safari\//i.test(u)) br = 'Safari';
    return { os: os, br: br };
  }
  function renderDevices() {
    var d = uaInfo(), el = $('pcDevList'); el.innerHTML = '';
    var row = document.createElement('div'); row.className = 'pc-dev';
    var dot = document.createElement('span'); dot.className = 'dot on';
    var meta = document.createElement('div'); meta.className = 'pc-dev-meta';
    var b = document.createElement('b'); b.textContent = d.os;
    var badge = document.createElement('span'); badge.className = 'pc-badge'; badge.textContent = '当前设备';
    var p = document.createElement('p'); p.textContent = d.br + ' · 本机浏览器';
    b.appendChild(badge); meta.appendChild(b); meta.appendChild(p);
    row.appendChild(dot); row.appendChild(meta); el.appendChild(row);
  }
  function switchPc(tab) {
    document.querySelectorAll('#pcTabs button').forEach(function (b) {
      var on = b.dataset.pc === tab;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.pc-pane').forEach(function (p) { p.hidden = p.dataset.pane !== tab; });
  }
  function renderAcct() {
    if (!ACC) return;
    if (!editing) {
      $('pcName').textContent = dispName();
      $('pcHandle').textContent = '@' + ACC.name;
      $('pcRealName').textContent = dispName();
      $('pcUsername').textContent = ACC.name;
      $('pcBio').textContent = localBio() || '这个人很懒，什么都没写';
    }
    paintAvatar();
    $('pcMailText').textContent = ACC.email || '未填写';
    var badge = $('pcMailBadge'); if (badge) badge.hidden = !ACC.email;
    $('pcCreated').textContent = fmtTime(ACC.created);
    var mfa = !!ACC.mfa;
    $('pcMfaCheck').checked = mfa;
    $('pcMfaDot').classList.toggle('on', mfa);
    $('pcMfaDesc').textContent = mfa ? '已配置' : '未配置';
    $('mfaToggle').textContent = mfa ? '关闭两步验证' : '启用两步验证';
    renderRole();
    $('acctBind').hidden = !!USER;
    renderDevices();
  }
  /* ---- 资料编辑：昵称/简介/头像存本机；登录用户名走后端 ---- */
  var editing = false;
  function renderColorDots() {
    var box = $('avaColors'); box.innerHTML = '';
    var cur = localAvatar();
    AVA_COLORS.forEach(function (c) {
      var d = document.createElement('button'); d.type = 'button';
      d.className = 'ava-dot' + (cur === c ? ' on' : ''); d.style.background = c;
      d.title = c;
      d.addEventListener('click', function () {
        var p = readProfile(); p.avatar = c; saveProfile(p);
        renderColorDots(); paintAvatar();
      });
      box.appendChild(d);
    });
  }
  function fileToAvatar(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      var timer = setTimeout(function () { URL.revokeObjectURL(url); rej(new Error('图片读取失败')); }, 12000);
      img.onload = function () {
        clearTimeout(timer);
        var size = 96, s = Math.min(img.width, img.height), x = (img.width - s) / 2, y = (img.height - s) / 2;
        var c = document.createElement('canvas'); c.width = c.height = size;
        c.getContext('2d').drawImage(img, x, y, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { clearTimeout(timer); URL.revokeObjectURL(url); rej(new Error('图片读取失败')); };
      img.src = url;
    });
  }
  function enterEdit() {
    if (!ACC) return;
    editing = true;
    $('editName').value = localName() || ACC.name;
    $('editUsername').value = ACC.name;
    $('editBio').value = localBio();
    $('pcRealName').hidden = true; $('editName').hidden = false;
    $('pcUsername').hidden = true; $('editUsername').hidden = false;
    $('pcBio').hidden = true; $('editBio').hidden = false;
    $('avaEdit').hidden = false;
    renderColorDots();
    $('pcEdit').textContent = '保存'; $('pcCancel').hidden = false;
    $('editName').focus();
  }
  function resetEditUi() {
    editing = false;
    $('editName').hidden = true; $('pcRealName').hidden = false;
    $('editUsername').hidden = true; $('pcUsername').hidden = false;
    $('editBio').hidden = true; $('pcBio').hidden = false;
    $('avaEdit').hidden = true;
    $('pcEdit').textContent = '编辑'; $('pcCancel').hidden = true;
  }
  function exitEdit() { resetEditUi(); renderAcct(); }
  function saveEdit() {
    var name = $('editName').value.trim(), bio = $('editBio').value.trim(), uname = $('editUsername').value.trim();
    if (name && !/^[A-Za-z0-9_一-龥]{2,16}$/.test(name)) { toast('显示名称需 2–16 位，只能用中英文、数字、下划线。'); return; }
    if (!/^[A-Za-z0-9_一-龥]{2,16}$/.test(uname)) { toast('用户名需 2–16 位，只能用中英文、数字、下划线。'); return; }
    var persistLocal = function () { var p = readProfile(); p.display = name; p.bio = bio; saveProfile(p); };
    if (uname.toLowerCase() === ACC.name.toLowerCase()) {
      persistLocal(); exitEdit(); toast('资料已保存。'); return;
    }
    busy('pcEdit', true);
    post('/account/profile/username', { username: uname }, ACC.token).then(function (d) {
      busy('pcEdit', false);
      if (expired(d)) return;
      if (!(d && d.ok)) { toast(msg(d)); return; }
      setAcc({ name: d.username, token: ACC.token, email: ACC.email, mfa: !!ACC.mfa, created: ACC.created });
      persistLocal(); exitEdit(); toast('用户名已更新。');
    }).catch(function () { busy('pcEdit', false); toast(netErr()); });
  }
  function readResetHash() {
    var m = /[#&]reset=([0-9a-f]{64})/.exec(location.hash || '');
    return m ? m[1] : '';
  }
  function clearResetHash() {
    if ((location.hash || '').indexOf('reset=') > -1) history.replaceState(null, '', location.pathname + location.search);
  }
  function openModal(ghOnly) {
    lastFocus = document.activeElement;
    modal.classList.add('show');
    resetModal();
    var rt = readResetHash();
    if (rt && !ACC) { resetToken = rt; view('reset'); setTimeout(function () { $('rsPass').focus(); }, 60); return; }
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
    mail_disabled: '邮箱验证暂未开启。',
    ticket_expired: '验证已过期，请返回重新登录。',
    already_enabled: '两步验证已经开启了。',
    no_pending: '请重新开始启用流程。',
    unauthorized: '登录已失效，请重新登录。',
    bad_label: '备注名需 1–32 位。',
    bad_token: '令牌不存在或已失效。',
    not_found: '请求的接口不存在，请刷新页面后重试。',
    bad_request: '请求参数不正确，请重试。',
    forbidden_origin: '当前访问来源不受信任，请通过官网域名访问。',
    method_not_allowed: '请求方式不被允许。',
    upstream_unreachable: '上游服务暂时不可用，请稍后再试。',
    reset_invalid: '重置链接无效或已过期，请重新申请。',
    no_email: '该账号未绑定邮箱，无法发送登录验证码。',
    no_email: '这个账号没有绑定邮箱，无法发送验证码。',
    code_expired: '验证码已过期或尝试次数过多，请重新发送。',
    ticket_invalid: '邮箱验证已失效，请重新验证邮箱。',
    bad_content: '评论内容为空或超过 500 字。',
    bad_post: '页面标识无效。',
    bad_parent: '被回复的评论不存在或已删除。',
    rate_limited: '操作太频繁，请稍后再试。'
  };
  function post(path, obj, token) {
    var body = JSON.stringify(obj);
    return postJSON(base() + path, body, 15000, token).catch(function (e) {
      if (!alt() || base() === alt()) throw e;
      return postJSON(alt() + path, body, 15000, token).then(function (d) { LIVE = alt(); return d; });
    });
  }
  function getJSON(url, token) {
    var h = { Accept: 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(url, { headers: h }).then(function (r) { return r.json(); });
  }
  function get(path, token) {
    return getJSON(base() + path, token).catch(function (e) {
      if (!alt() || base() === alt()) throw e;
      return getJSON(alt() + path, token).then(function (d) { LIVE = alt(); return d; });
    });
  }
  function msg(d) { return ACC_ERR[d && d.error] || '服务暂时不可用，请稍后再试。'; }
  function netErr() { return '连不上账号服务，请检查网络后重试。'; }
  function expired(d) { if (d && d.error === 'unauthorized') { setAcc(null); openMain(false); return true; } return false; }
  function busy(id, on) { $(id).disabled = !!on; }

  function accDone(d, text) {
    var keep = !($('acRemember') && $('acRemember').checked === false);
    var u = $('acUser').value.trim() || d.username, m = d.email || $('acMail').value.trim() || '';
    setAcc({ name: d.username, token: d.token, email: d.email || '', mfa: !!d.mfa, role: d.role || '普通用户', roles: d.roles || null, adminOpened: !!d.adminOpened, adminReq: !!d.adminReq, roleReq: d.roleReq || null });
    closeModal();
    toast(text + d.username);
    if (!keep) { clearCred(); return; }
    post('/account/remember', {}, d.token).then(function (r) {
      saveCred((r && r.username) || u, (r && r.email) || m, (r && r.rt) || '');
    }).catch(function () { saveCred(u, m, ''); });
  }
  /* 是否启用了邮箱验证码（Worker 配置了发件邮箱才会启用） */
  function loadCfg() {
    emailVerify = false;                                    // 先按未启用处理，避免重复请求；成功后更新
    post('/account/config', {}).then(function (d) {
      emailVerify = !!(d && d.email_verify);
      $('acSend').hidden = !emailVerify;
      if (mode === 'up') $('acCodeBox').hidden = !emailVerify;
    }).catch(function () { emailVerify = null; $('acSend').hidden = true; if (mode === 'up') $('acCodeBox').hidden = true; });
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
      if (emailVerify) {
        var cd = $('acCode').value.trim();
        if (!/^\d{6}$/.test(cd)) { aerr.textContent = '请先点「发送验证码」，并填写邮件里的 6 位验证码。'; return; }
        body.code = cd;
      }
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
        if (d && d.email_code && d.ticket) {
          ticket = d.ticket; $('emMail').textContent = maskEmail(d.email);
          $('emCode').value = ''; $('emErr').textContent = '';
          view('email'); setTimeout(function () { $('emCode').focus(); }, 60);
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
  function maskEmail(em) {
    if (!em || em.indexOf('@') < 0) return em || '';
    var at = em.indexOf('@');
    return em.slice(0, 2) + '***' + em.slice(at);
  }
  function emailSubmit() {
    var c = $('emCode').value.trim();
    if (!/^\d{6}$/.test(c)) { $('emErr').textContent = '请输入邮件里的 6 位数字验证码。'; return; }
    $('emErr').textContent = ''; busy('emGo', true);
    post('/account/login/email', { ticket: ticket, code: c })
      .then(function (d) {
        if (d && d.token) { accDone(d, '欢迎回来，'); return; }
        $('emErr').textContent = msg(d);
        if (d && d.error === 'ticket_expired') setTimeout(function () { openMain(false); }, 1200);
      })
      .catch(function () { $('emErr').textContent = netErr(); })
      .then(function () { busy('emGo', false); });
  }
  function openForgot() {
    resetToken = ''; $('fgErr').textContent = ''; view('forgot');
    setTimeout(function () { $('fgMail').focus(); }, 60);
  }
  function forgotSubmit() {
    var em = $('fgMail').value.trim(), ferr = $('fgErr');
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(em)) { ferr.textContent = ACC_ERR.bad_email; return; }
    ferr.textContent = ''; busy('fgGo', true);
    post('/account/forgot', { email: em })
      .then(function (d) {
        if (d && d.ok) { toast('若该邮箱已注册，重置邮件已发送，请查收（没收到请看垃圾箱）。'); return; }
        ferr.textContent = msg(d);
      })
      .catch(function () { ferr.textContent = netErr(); })
      .then(function () { busy('fgGo', false); });
  }
  function resetSubmit() {
    var p = $('rsPass').value, c = $('rsPass2').value, rerr = $('rsErr');
    if (!resetToken) { rerr.textContent = ACC_ERR.reset_invalid; return; }
    if (p.length < 8 || p.length > 64) { rerr.textContent = ACC_ERR.bad_password; return; }
    if (p !== c) { rerr.textContent = '两次输入的密码不一致。'; return; }
    rerr.textContent = ''; busy('rsGo', true);
    post('/account/reset', { token: resetToken, password: p })
      .then(function (d) {
        if (d && d.ok) {
          clearResetHash(); resetToken = '';
          toast('密码已重置，请用新密码登录。');
          openMain(false); return;
        }
        rerr.textContent = msg(d);
      })
      .catch(function () { rerr.textContent = netErr(); })
      .then(function () { busy('rsGo', false); });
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
        setAcc({ name: ACC.name, token: ACC.token, email: ACC.email, mfa: true, created: ACC.created });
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
        if (d && d.ok) { setAcc({ name: ACC.name, token: ACC.token, email: ACC.email, mfa: false, created: ACC.created }); openAcct(); toast('两步验证已关闭。'); return; }
        $('offErr').textContent = d && d.error === 'invalid_credentials' ? '密码或验证码不对。' : msg(d);
      })
      .catch(function () { $('offErr').textContent = netErr(); })
      .then(function () { busy('offOk', false); });
  }
  function accCheck() {
    if (!ACC || !CFG.proxy) return;
    post('/account/me', {}, ACC.token).then(function (d) {
      if (d && d.error === 'unauthorized') setAcc(null);              // 仅明确失效才清除；网络错误保留
      else if (d && d.username) setAcc({ name: d.username, token: ACC.token, email: d.email, mfa: !!d.mfa, created: d.created, role: d.role, roles: d.roles || null, adminOpened: !!d.adminOpened, adminReq: !!d.adminReq, roleReq: d.roleReq || null });
    }).catch(function () {});
  }
  function accLogout() {
    var t = ACC && ACC.token;
    setAcc(null);
    if (t && CFG.proxy) post('/account/logout', {}, t).catch(function () {});
  }

  /* ---------- 个人令牌（PAT） ---------- */
  function loadTokens() {
    if (!ACC || !CFG.proxy) return;
    post('/account/tokens/list', {}, ACC.token).then(function (d) {
      if (expired(d)) return;
      renderTokens((d && d.tokens) || []);
    }).catch(function () {});
  }
  function renderTokens(list) {
    var box = $('tokList'); box.innerHTML = '';
    $('tokEmpty').hidden = list.length > 0;
    list.forEach(function (t) {
      var row = document.createElement('div'); row.className = 'tok-row';
      var meta = document.createElement('div'); meta.className = 'tok-meta';
      var b = document.createElement('b'); b.textContent = t.label || '未命名';
      var s = document.createElement('span');
      var parts = [t.prefix, '创建 ' + fmtTime(t.created)];
      if (t.lastUsed) parts.push('最后使用 ' + fmtTime(t.lastUsed));
      if (t.expires) parts.push('过期 ' + fmtTime(t.expires));
      s.textContent = parts.join(' · ');
      meta.appendChild(b); meta.appendChild(s);
      var btn = document.createElement('button'); btn.className = 'sm ghost'; btn.textContent = '撤销'; btn.dataset.id = t.id;
      row.appendChild(meta); row.appendChild(btn);
      box.appendChild(row);
    });
  }
  function createToken() {
    var name = $('tokName').value.trim();
    if (!name) { toast('请填写令牌备注名。'); return; }
    if (name.length > 32) { toast('备注名不能超过 32 字。'); return; }
    busy('tokCreate', true);
    post('/account/tokens/create', { label: name }, ACC.token).then(function (d) {
      busy('tokCreate', false);
      if (expired(d)) return;
      if (d && d.token) {
        $('tokNewVal').textContent = d.token;
        $('tokNew').hidden = false;
        $('tokName').value = '';
        loadTokens();
      } else { toast(msg(d)); }
    }).catch(function () { busy('tokCreate', false); toast(netErr()); });
  }
  function revokeToken(id) {
    post('/account/tokens/revoke', { id: id }, ACC.token).then(function (d) {
      if (expired(d)) return;
      if (d && d.ok) { toast('令牌已撤销。'); loadTokens(); } else { toast(msg(d)); }
    }).catch(function () { toast(netErr()); });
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
    post('/device/code', {}, null)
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
      post('/device/token', { device_code: code }, null)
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
  $('emGo').addEventListener('click', emailSubmit);
  $('emBack').addEventListener('click', function () { ticket = ''; openMain(false); });
  $('forgotLink').addEventListener('click', openForgot);
  $('fgGo').addEventListener('click', forgotSubmit);
  $('fgBack').addEventListener('click', function () { openMain(false); });
  $('rsGo').addEventListener('click', resetSubmit);
  $('rsBack').addEventListener('click', function () { clearResetHash(); resetToken = ''; openMain(false); });
  $('mfaToggle').addEventListener('click', function () {
    if (ACC.mfa) { $('offPass').value = ''; $('offCode').value = ''; $('offErr').textContent = ''; view('off'); setTimeout(function () { $('offPass').focus(); }, 60); }
    else startSetup();
  });
  $('acctBind').addEventListener('click', function () { openMain(true); });
  $('admOpen').addEventListener('click', function () {
    if (!ACC) return;
    var b = $('admOpen');
    if (b.dataset.go === 'admin') { location.href = '/admin/'; return; }
    if (b.dataset.apply === 'adm') {                       /* 快捷入口：打开角色申请并预勾「管理员」 */
      openRoleBox();
      var box = $('rolePick');
      Array.prototype.forEach.call(box.querySelectorAll('input'), function (i) { if (i.value === '管理员') i.checked = true; });
      syncPick();
      $('roleBox').scrollIntoView({ block: 'nearest' });
      return;
    }
    b.disabled = true; b.textContent = '提交中…';
    post('/account/admin/issue', {}, ACC.token).then(function (d) {
      b.disabled = false;
      if (d && d.ok && d.pending) {
        ACC.adminReq = true;
        try { localStorage.setItem(ACC_KEY, JSON.stringify(ACC)); } catch (e) {}
        renderRole();
        toast('申请已提交，站长通过后会把登录账号和一次性密码发到 ' + (ACC.email || '你的邮箱'));
        return;
      }
      b.textContent = '申请开通后台账号';
      var m = { not_admin: '你还没有管理员角色。', already_open: '你已经有后台账号了。', already_pending: '你已经提交过申请了，等站长开通就行。', mail_unavailable: '系统没配好发信，请联系站长开通。', mail_failed: '通知站长失败，请稍后重试。' };
      toast((d && m[d.error]) || msg(d));
    }).catch(function () { b.disabled = false; b.textContent = '开通后台账号'; toast(netErr()); });
  });
  $('roleApply').addEventListener('click', function () { if ($('roleBox').hidden) openRoleBox(); else $('roleBox').hidden = true; });
  $('roleGo').addEventListener('click', submitRole);
  $('roleCancel').addEventListener('click', function () { $('roleBox').hidden = true; });
  $('pcEdit').addEventListener('click', function () { editing ? saveEdit() : enterEdit(); });
  $('pcCancel').addEventListener('click', exitEdit);
  $('avaUpload').addEventListener('click', function () { $('avaFile').click(); });
  $('avaFile').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    if (f.size > 15 * 1024 * 1024) { toast('图片超过 15 MB，换一张小一点的。'); this.value = ''; return; }
    fileToAvatar(f).then(function (dataUrl) {
      var p = readProfile(); p.avatar = dataUrl; saveProfile(p);
      renderColorDots(); paintAvatar(); toast('头像已更新（只存在这台设备上）。');
    }).catch(function (e) {
      toast(e && /读取失败/.test(e.message || '')
        ? '这张图片打不开：可能是 HEIC / RAW 等浏览器不支持的格式，换成 JPG 或 PNG 再试。'
        : '头像处理失败，请重试。');
    });
    this.value = '';
  });
  $('avaRemove').addEventListener('click', function () {
    var p = readProfile(); p.avatar = ''; saveProfile(p);
    renderColorDots(); paintAvatar();
  });
  $('pcTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-pc]'); if (b) switchPc(b.dataset.pc);
  });
  $('tokRefresh').addEventListener('click', loadTokens);
  $('tokCreate').addEventListener('click', createToken);
  $('tokCopy').addEventListener('click', function () {
    var v = $('tokNewVal').textContent;
    if (HG.copy) HG.copy(v).then(function (ok) { toast(ok ? '已复制令牌' : '复制失败，请手动复制'); });
  });
  $('tokList').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]'); if (b) revokeToken(b.dataset.id);
  });
  $('tokName').addEventListener('keydown', function (e) { if (e.key === 'Enter') createToken(); });

  /* ---------- 评论 ---------- */
  var replyTo = null, cmtMap = {};
  function cmtPostKey() {
    var p = (location.pathname || '/').replace(/[^A-Za-z0-9_\-\/]/g, '-').slice(0, 64);
    return p || '/';
  }
  function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function loadComments() {
    var box = $('cmtList'); if (!box || !CFG.proxy) return;
    get('/comment/list?post=' + encodeURIComponent(cmtPostKey())).then(function (d) {
      var list = (d && d.comments) || [];
      cmtMap = {}; list.forEach(function (c) { cmtMap[c.id] = c; });
      if (!list.length) { box.innerHTML = '<p class="cmt-empty">还没有评论，来抢沙发。</p>'; return; }
      var byParent = {};
      list.forEach(function (c) { var k = c.parentId || ''; (byParent[k] = byParent[k] || []).push(c); });
      var html = '';
      function node(c, depth) {
        html += '<div class="cmt' + (depth ? ' cmt-reply' : '') + '" data-id="' + escHtml(c.id) + '">';
        html += '<div class="cmt-head"><b>' + escHtml(c.author) + '</b><span>' + escHtml(fmtTime(c.createdAt)) + '</span></div>';
        html += '<p>' + escHtml(c.content) + '</p>';
        html += '<button type="button" class="link cmt-reply-btn">回复</button></div>';
        (byParent[c.id] || []).forEach(function (r) { node(r, depth + 1); });
      }
      (byParent[''] || []).forEach(function (c) { node(c, 0); });
      box.innerHTML = html;
    }).catch(function () {});
  }
  function setReply(c) {
    if (!ACC) { openModal(!!ACC); toast('登录后才能回复。'); return; }
    replyTo = c;
    $('cmtReplyName').textContent = c.author;
    $('cmtReplyHint').hidden = false;
    $('cmtInput').focus();
  }
  function cancelReply() { replyTo = null; $('cmtReplyHint').hidden = true; $('cmtInput').value = ''; }
  function submitComment() {
    var err = $('cmtErr'); err.textContent = '';
    if (!ACC) { openModal(!!ACC); toast('登录后才能发表评论。'); return; }
    var content = $('cmtInput').value.trim();
    if (!content) { err.textContent = '评论内容不能为空。'; return; }
    var payload = { post: cmtPostKey(), content: content };
    if (replyTo) payload.parentId = replyTo.id;
    post('/comment/post', payload, ACC.token).then(function (d) {
      if (expired(d)) return;
      if (d && d.ok) { $('cmtInput').value = ''; cancelReply(); loadComments(); toast('评论已发表。'); }
      else err.textContent = msg(d);
    }).catch(function () { err.textContent = '网络错误，发表失败。'; });
  }

  initNotify();
  $('cmtPost').addEventListener('click', submitComment);
  $('cmtReplyCancel').addEventListener('click', cancelReply);
  $('cmtList').addEventListener('click', function (e) {
    var b = e.target.closest('.cmt-reply-btn'); if (!b) return;
    var row = b.closest('.cmt'); if (!row) return;
    var c = cmtMap[row.dataset.id]; if (c) setReply(c);
  });
  loadComments();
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
  [['mfaCode', mfaSubmit], ['setCode', enableSubmit], ['offCode', disableSubmit], ['offPass', disableSubmit], ['acCode', accSubmit], ['editName', saveEdit], ['editUsername', saveEdit], ['fgMail', forgotSubmit], ['rsPass', resetSubmit], ['rsPass2', resetSubmit], ['emCode', emailSubmit]].forEach(function (p2) {
    $(p2[0]).addEventListener('keydown', function (e) { if (e.key === 'Enter') p2[1](); });
  });
  $('tkToggle').addEventListener('click', function () { showTokenBox($('tkBox').hidden); if (!$('tkBox').hidden) inp.focus(); });
  $('tabIn').addEventListener('click', function () { setMode('in'); });
  $('tabUp').addEventListener('click', function () { setMode('up'); });
  $('acGo').addEventListener('click', accSubmit);
  $('acRemember').addEventListener('change', function () { if (!this.checked) clearCred(); });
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
  ckDel('hg_cred');                                  // 旧版把密码写进 Cookie，统一清掉
  try { localStorage.removeItem('hg_cred'); } catch (e) {}
  ACC = readAcc(); paintBtn(); accCheck();
  autoLogin();
  if (!ACC && readResetHash()) openModal(false);   // 从重置邮件链接进入：直接打开重置密码视图
  if (tok()) verify(tok()).then(setUser).catch(function (e) {
    // 仅在令牌确实无效时清除；网络错误则保留
    if (e && /无效|过期/.test(e.message)) { try { localStorage.removeItem(KEY); } catch (x) {} setUser(null); }
  });
})();
