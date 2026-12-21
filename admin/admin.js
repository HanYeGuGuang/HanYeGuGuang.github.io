/* 管理后台前端：对接 api.hanyeguguang.ccwu.cc 的 /admin/* 接口
   登录 POST /admin/login {user,pass} -> {token}；其余请求带 Authorization: Bearer <token> */
(function () {
  'use strict';
  var API = 'https://api.hanyeguguang.ccwu.cc';
  var TKEY = 'hg_admin_token';
  var token = '';
  try { token = sessionStorage.getItem(TKEY) || ''; } catch (e) { token = ''; }

  var $ = function (id) { return document.getElementById(id); };
  var toastTimer = null;

  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, ms || 2600);
  }

  function api(path, opt) {
    opt = opt || {};
    var headers = opt.headers || {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opt.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: headers, body: opt.body })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.status === 401 && path !== '/admin/login') { dropLogin(); throw new Error('登录已过期，请重新登录'); }
          if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
          return d;
        });
      });
  }

  function fmtTime(ms) {
    if (!ms) return '—';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function cell(tr, text, cls) {
    var td = document.createElement('td');
    if (cls) td.className = cls;
    td.textContent = text == null || text === '' ? '—' : String(text);
    tr.appendChild(td);
    return td;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function errText(e) {
    var m = {
      bad_credentials: '账号或密码不对',
      admin_disabled: '后台未配置管理账号（ADMIN_USER / ADMIN_PASS 未设置）',
      cannot_lock_owner: '站长账号不能封禁或删除',
      not_found: '目标不存在',
      bad_id: '参数不合法',
      bad_data: '歌单数据格式不对'
    };
    return m[e.message] || e.message || '请求失败';
  }

  /* ---------- 身份与改密 ---------- */
  var ME = null;
  function permText(perms) {
    if (!ME || !ME.labels) return '';
    return (perms || []).map(function (k) { return ME.labels[k] || k; }).join('、');
  }
  function loadMe(who, perms, mustChange) {
    return api('/admin/me').then(function (d) {
      ME = d;
      $('whoami').textContent = '已登录 · ' + (d.who || who || '') + (d.owner ? '（所有者）' : '（管理员：' + permText(d.perms) + '）');
      var MAP = { overview: 'overview', comments: 'comments', users: 'users', roles: 'roles', playlist: 'playlist', admins: 'accounts' };
      Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
        var p = MAP[b.dataset.pane];
        b.hidden = !!(p && !d.owner && (d.perms || []).indexOf(p) === -1);
      });
      if (d.owner) {
        $('pwBtn').hidden = true;
      } else {
        $('pwBtn').hidden = false;
        if (d.mustChange) {
          $('pwBox').hidden = false;
          $('pwNote').textContent = '这是首次登录，请先把邮件里的初始密码改掉再使用后台。';
        }
      }
    }).catch(function () { $('whoami').textContent = '已登录 · 会话有效'; });
  }
  $('pwBtn').addEventListener('click', function () {
    $('pwBox').hidden = !$('pwBox').hidden;
    $('pwNote').textContent = ME && ME.owner ? '所有者密码保存在 Cloudflare 的 secrets 里，不在后台改。' : '改完其他标签页的登录会失效，需要重新登录。';
  });
  $('pwCancel').addEventListener('click', function () { $('pwBox').hidden = true; });
  $('pwSave').addEventListener('click', function () {
    var o = $('pwOld').value, n = $('pwNew').value;
    if (!o || !n) { toast('请填写当前密码和新密码'); return; }
    if (n.length < 8 || n.length > 64) { toast('新密码请 8～64 位'); return; }
    var b = $('pwSave'); b.disabled = true; b.textContent = '保存中…';
    api('/admin/password', { body: JSON.stringify({ old: o, new: n }) })
      .then(function () {
        $('pwOld').value = ''; $('pwNew').value = '';
        $('pwBox').hidden = true;
        toast('密码已更新，请用新密码重新登录');
        dropLogin();
      })
      .catch(function (e) { toast(errText(e)); })
      .then(function () { b.disabled = false; b.textContent = '保存新密码'; });
  });

  /* ---------- 登录态 ---------- */
  function showApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    $('whoami').textContent = '已登录';
    loadMe().catch(function () {});
    loadOverview();
  }
  function dropLogin() {
    token = '';
    try { sessionStorage.removeItem(TKEY); } catch (e) {}
    $('app').hidden = true;
    $('login').hidden = false;
    $('whoami').textContent = '未登录';
  }
  function saveToken(t) {
    token = t;
    try { sessionStorage.setItem(TKEY, t); } catch (e) {}
  }

  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('loginBtn');
    var u = $('lu').value.trim(), p = $('lp').value;
    if (!u || !p) { toast('请填写账号和密码'); return; }
    btn.disabled = true; btn.textContent = '登录中…';
    api('/admin/login', { body: JSON.stringify({ user: u, pass: p }) })
      .then(function (d) {
        if (!d.token) throw new Error('没有返回令牌');
        saveToken(d.token);
        $('whoami').textContent = '已登录 · 会话有效至 ' + fmtTime(d.expires);
        $('lp').value = '';
        toast('登录成功');
        showApp();
      })
      .catch(function (e) { toast(errText(e)); })
      .then(function () { btn.disabled = false; btn.textContent = '登录'; });
  });

  $('tokenBtn').addEventListener('click', function () {
    var t = $('lt').value.trim();
    if (!/^[0-9a-f]{64}$/.test(t)) { toast('令牌应是 64 位十六进制字符'); return; }
    saveToken(t);
    $('whoami').textContent = '已用令牌登录';
    api('/admin/overview').then(function () { toast('令牌有效'); showApp(); })
      .catch(function (e) { dropLogin(); toast(errText(e)); });
  });

  $('logoutBtn').addEventListener('click', function () {
    api('/admin/logout', { body: '{}' }).catch(function () {}).then(function () {
      dropLogin();
      toast('已退出');
    });
  });

  /* ---------- 标签切换 ---------- */
  $('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-pane]');
    if (!b) return;
    Array.prototype.forEach.call($('tabs').children, function (x) { x.classList.toggle('on', x === b); });
    ['overview', 'comments', 'users', 'roles', 'admins', 'playlist'].forEach(function (p) {
      $('pane-' + p).hidden = p !== b.dataset.pane;
    });
    if (b.dataset.pane === 'comments') loadComments();
    if (b.dataset.pane === 'users') loadUsers();
    if (b.dataset.pane === 'roles') loadRoles();
    if (b.dataset.pane === 'admins') loadAdmins();
    if (b.dataset.pane === 'playlist') loadPlaylist();
  });

  $('roleReload').addEventListener('click', loadRoles);

  /* ---------- 概览 ---------- */
  function statCard(label, value, extra) {
    var d = document.createElement('div');
    d.className = 'stat';
    var b = document.createElement('b'); b.textContent = value;
    var s = document.createElement('span'); s.textContent = label;
    d.appendChild(b); d.appendChild(s);
    if (extra != null) {
      var m = document.createElement('div');
      m.className = 'meter';
      var i = document.createElement('i');
      i.style.width = Math.max(0, Math.min(100, extra)) + '%';
      i.style.background = extra > 66 ? 'var(--bad)' : extra > 33 ? 'var(--warn)' : 'var(--ok)';
      m.appendChild(i); d.appendChild(m);
    }
    return d;
  }

  function loadOverview() {
    api('/admin/overview').then(function (d) {
      var box = $('stats'); clear(box);
      box.appendChild(statCard('注册用户', d.users != null ? d.users : '—'));
      box.appendChild(statCard('评论', d.comments != null ? d.comments : '—'));
      box.appendChild(statCard('讨论页面', d.posts != null ? d.posts : '—'));
      box.appendChild(statCard('歌单曲目', d.tracks != null ? d.tracks : '—'));

      var hb = $('health'); clear(hb);
      hb.appendChild(statCard('健康度', (d.health != null ? d.health : '—'), d.health));
      hb.appendChild(statCard('压力值', (d.pressure != null ? d.pressure : '—'), d.pressure));
      hb.appendChild(statCard('活跃会话', d.sessions != null ? d.sessions : '—'));
      hb.appendChild(statCard('近 50 次操作', d.req != null ? d.req : '—'));
      hb.appendChild(statCard('登录失败', d.fail != null ? d.fail : '—'));

      var tb = $('logs').tBodies[0]; clear(tb);
      var logs = d.logs || [];
      if (!logs.length) {
        var tr0 = document.createElement('tr');
        var td0 = document.createElement('td');
        td0.className = 'empty'; td0.colSpan = 4; td0.textContent = '暂无日志';
        tr0.appendChild(td0); tb.appendChild(tr0);
        return;
      }
      logs.slice(0, 30).forEach(function (l) {
        var tr = document.createElement('tr');
        cell(tr, fmtTime(l.time));
        cell(tr, (l.event || '—') + (l.detail ? ' · ' + l.detail : ''));
        cell(tr, l.ip || '—');
        cell(tr, (l.ua || '—').slice(0, 40));
        tb.appendChild(tr);
      });
    }).catch(function (e) { toast(errText(e)); });
  }

  /* ---------- 评论 ---------- */
  function loadComments() {
    api('/admin/comments').then(function (d) {
      var list = d.comments || [];
      $('cmtCount').textContent = '共 ' + list.length + ' 条评论';
      var tb = $('cmtTable').tBodies[0]; clear(tb);
      if (!list.length) {
        var tr0 = document.createElement('tr'), td0 = document.createElement('td');
        td0.className = 'empty'; td0.colSpan = 5; td0.textContent = '还没有评论';
        tr0.appendChild(td0); tb.appendChild(tr0); return;
      }
      list.forEach(function (c) {
        var tr = document.createElement('tr');
        cell(tr, fmtTime(c.createdAt));
        cell(tr, c.author || c.authorId || '匿名');
        cell(tr, c.content || '', 'msg');
        cell(tr, c.post || '/');
        var td = document.createElement('td');
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'danger sm'; b.textContent = '删除';
        b.addEventListener('click', function () {
          if (!confirm('确定删除这条评论？\n\n' + (c.content || '').slice(0, 60))) return;
          b.disabled = true;
          api('/admin/comments/delete', { body: JSON.stringify({ id: c.id }) })
            .then(function () { tr.remove(); toast('已删除'); loadComments(); })
            .catch(function (e) { b.disabled = false; toast(errText(e)); });
        });
        td.appendChild(b); tr.appendChild(td);
        tb.appendChild(tr);
      });
    }).catch(function (e) { toast(errText(e)); });
  }

  /* ---------- 角色审核 ---------- */
  function loadRoles() {
    api('/admin/roles').then(function (d) {
      var list = d.apps || [];
      $('roleCount').textContent = list.length ? ('待审核 ' + list.length + ' 条') : '暂无待审核申请';
      var tb = $('roleTable').tBodies[0]; clear(tb);
      if (!list.length) {
        var tr0 = document.createElement('tr'), td0 = document.createElement('td');
        td0.className = 'empty'; td0.colSpan = 6; td0.textContent = '没有待审核的角色申请';
        tr0.appendChild(td0); tb.appendChild(tr0); return;
      }
      list.forEach(function (a) {
        var tr = document.createElement('tr');
        cell(tr, fmtTime(a.at));
        cell(tr, a.name || a.id);
        cell(tr, [].concat(a.from || ['普通用户']).join('、'));
        var tdTo = cell(tr, [].concat(a.to || []).join('、') || '—');
        if ([].concat(a.to || []).indexOf('管理员') > -1) {
          var tip = document.createElement('div');
          tip.className = 'note';
          tip.style.margin = '2px 0 0';
          tip.textContent = '通过后不会自动发账号密码；需要该用户在「我的账号 → 角色」点「开通后台账号」，或你在用户表点「开通后台账号」代开';
          tdTo.appendChild(tip);
        }
        cell(tr, a.reason || '—');
        var td = document.createElement('td');
        var ok = document.createElement('button');
        ok.className = 'sm'; ok.type = 'button'; ok.textContent = '通过';
        ok.addEventListener('click', function () { decideRole(a.id, true, ok); });
        var no = document.createElement('button');
        no.className = 'sm ghost'; no.type = 'button'; no.textContent = '驳回';
        no.style.marginLeft = '6px';
        no.addEventListener('click', function () { decideRole(a.id, false, no); });
        td.appendChild(ok); td.appendChild(no); tr.appendChild(td);
        tb.appendChild(tr);
      });
    }).catch(function (e) { toast(errText(e)); });
  }
  function decideRole(id, approve, btn) {
    btn.disabled = true;
    api('/admin/roles/decision', { body: JSON.stringify({ id: id, approve: approve }) })
      .then(function (d) {
        toast(approve ? ('已通过，当前角色：' + [].concat(d.roles || []).join('、')) : '已驳回');
        loadRoles();
      })
      .catch(function (e) { btn.disabled = false; toast(errText(e)); });
  }

  /* ---------- 管理员与权限 ---------- */
  var ADM_ALL = [], ADM_LABELS = {};
  function loadAdmins() {
    api('/admin/admins').then(function (d) {
      ADM_ALL = d.all || []; ADM_LABELS = d.labels || {};
      var list = d.admins || [];
      $('admCount').textContent = list.length ? ('共 ' + list.length + ' 个后台账号') : '还没有开通后台账号的管理员';
      var tb = $('admTable').tBodies[0]; clear(tb);
      if (!list.length) {
        var tr0 = document.createElement('tr'), td0 = document.createElement('td');
        td0.className = 'empty'; td0.colSpan = 5;
        td0.textContent = '还没有开通后台账号的管理员。到「用户」页给管理员角色的人点「开通后台账号」即可。';
        tr0.appendChild(td0); tb.appendChild(tr0); return;
      }
      list.forEach(function (a) {
        var tr = document.createElement('tr');
        var tdName = cell(tr, a.name + '（' + a.id + '）');
        tdName.style.whiteSpace = 'nowrap';
        var tdP = document.createElement('td');
        tdP.style.minWidth = '260px';
        var wrap = document.createElement('div');
        wrap.style.display = 'flex'; wrap.style.flexWrap = 'wrap'; wrap.style.gap = '4px 12px';
        var boxes = [];
        ADM_ALL.forEach(function (k) {
          var lb = document.createElement('label');
          lb.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:12.5px;white-space:nowrap';
          var cb = document.createElement('input');
          cb.type = 'checkbox'; cb.value = k;
          cb.checked = (a.perms || []).indexOf(k) > -1;
          boxes.push(cb);
          lb.appendChild(cb);
          lb.appendChild(document.createTextNode(ADM_LABELS[k] || k));
          wrap.appendChild(lb);
        });
        tdP.appendChild(wrap);
        tr.appendChild(tdP);
        cell(tr, a.lastLogin ? fmtTime(a.lastLogin) : '从未登录');
        var tdS = document.createElement('td');
        var sp = document.createElement('span');
        sp.className = 'pill ' + (a.disabled ? 'bad' : 'ok');
        sp.textContent = a.disabled ? '已停用' : '正常';
        tdS.appendChild(sp); tr.appendChild(tdS);

        var td = document.createElement('td');
        var save = document.createElement('button');
        save.className = 'sm'; save.type = 'button'; save.textContent = '保存权限';
        save.style.whiteSpace = 'nowrap';
        save.addEventListener('click', function () {
          var perms = boxes.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
          save.disabled = true; save.textContent = '保存中…';
          api('/admin/admins/perms', { body: JSON.stringify({ id: a.id, perms: perms }) })
            .then(function () { toast('已保存：' + (perms.map(function (k) { return ADM_LABELS[k] || k; }).join('、') || '无权限')); loadAdmins(); })
            .catch(function (e) { toast(errText(e)); save.disabled = false; save.textContent = '保存权限'; });
        });
        var tg = document.createElement('button');
        tg.className = 'ghost sm'; tg.style.marginLeft = '6px'; tg.style.whiteSpace = 'nowrap'; tg.type = 'button';
        tg.textContent = a.disabled ? '启用' : '停用';
        tg.addEventListener('click', function () {
          if (!a.disabled && !confirm('停用 ' + a.name + ' 的后台账号？对方会被立刻踢出后台。')) return;
          tg.disabled = true;
          api('/admin/admins/status', { body: JSON.stringify({ id: a.id, disabled: !a.disabled }) })
            .then(function () { toast(a.disabled ? '已启用' : '已停用'); loadAdmins(); })
            .catch(function (e) { toast(errText(e)); tg.disabled = false; });
        });
        td.appendChild(save); td.appendChild(tg); tr.appendChild(td);
        tb.appendChild(tr);
      });
    }).catch(function (e) { toast(errText(e)); });
  }

  /* ---------- 用户 ---------- */
  function loadUsers() {
    api('/admin/users').then(function (d) {
      var list = d.users || [];
      $('usrCount').textContent = '共 ' + list.length + ' 个账号';
      var tb = $('usrTable').tBodies[0]; clear(tb);
      if (!list.length) {
        var tr0 = document.createElement('tr'), td0 = document.createElement('td');
        td0.className = 'empty'; td0.colSpan = 6; td0.textContent = '还没有注册用户';
        tr0.appendChild(td0); tb.appendChild(tr0); return;
      }
      list.forEach(function (u) {
        var owner = u.id === '寒夜孤光';
        var tr = document.createElement('tr');
        var tdName = cell(tr, u.name ? u.name + '（' + u.id + '）' : u.id);
        if (owner) {
          var p = document.createElement('span');
          p.className = 'pill'; p.textContent = '站长';
          tdName.appendChild(document.createTextNode(' '));
          tdName.appendChild(p);
        }
        cell(tr, u.email || '—');
        var tdRole = cell(tr, u.role || '普通用户');
        if (u.admin) {
          var ap = document.createElement('span');
          ap.className = 'pill';
          ap.style.marginLeft = '6px';
          ap.textContent = '有后台账号';
          tdRole.appendChild(ap);
        } else if ((u.role || '').indexOf('管理员') > -1) {
          var ib = document.createElement('button');
          ib.className = 'sm ghost'; ib.type = 'button';
          ib.textContent = '开通后台账号';
          ib.style.marginLeft = '6px';
          ib.addEventListener('click', function () {
            if (!confirm('给「' + (u.name || u.id) + '」开通后台账号？初始密码会发到 ' + (u.email || '（无邮箱）'))) return;
            ib.disabled = true; ib.textContent = '开通中…';
            api('/admin/admins/issue', { body: JSON.stringify({ id: u.id }) })
              .then(function (d) {
                toast(d.sent ? '已开通，账号与初始密码已发到邮箱' : '已开通，但邮件没发出去（检查 SMTP 配置）');
                loadUsers();
              })
              .catch(function (e) { toast(errText(e)); ib.disabled = false; ib.textContent = '开通后台账号'; });
          });
          tdRole.appendChild(ib);
        }
        cell(tr, fmtTime(u.created));
        cell(tr, u.twoFA ? '已开' : '未开');
        var tdS = document.createElement('td');
        var st = document.createElement('span');
        st.className = 'pill ' + (u.banned ? 'bad' : 'ok');
        st.textContent = u.banned ? '已封禁' : '正常';
        tdS.appendChild(st); tr.appendChild(tdS);

        var td = document.createElement('td');
        if (!owner) {
          var bb = document.createElement('button');
          bb.type = 'button'; bb.className = 'ghost sm';
          bb.textContent = u.banned ? '解封' : '封禁';
          bb.addEventListener('click', function () {
            bb.disabled = true;
            api('/admin/users/ban', { body: JSON.stringify({ id: u.id, banned: !u.banned }) })
              .then(function () { toast(u.banned ? '已解封' : '已封禁'); loadUsers(); })
              .catch(function (e) { bb.disabled = false; toast(errText(e)); });
          });
          var db = document.createElement('button');
          db.type = 'button'; db.className = 'danger sm'; db.style.marginLeft = '6px';
          db.textContent = '删除';
          db.addEventListener('click', function () {
            if (!confirm('删除账号 ' + u.id + '？此操作不可恢复。')) return;
            db.disabled = true;
            api('/admin/users/delete', { body: JSON.stringify({ id: u.id }) })
              .then(function () { toast('已删除'); loadUsers(); })
              .catch(function (e) { db.disabled = false; toast(errText(e)); });
          });
          td.appendChild(bb); td.appendChild(db);
        }
        tr.appendChild(td);
        tb.appendChild(tr);
      });
    }).catch(function (e) { toast(errText(e)); });
  }

  /* ---------- 歌单 ---------- */
  function plRow(t) {
    var tr = document.createElement('tr');
    tr.className = 'plrow';
    var td0 = document.createElement('td');
    td0.className = 'muted'; td0.textContent = '';
    tr.appendChild(td0);
    ['name', 'artist', 'url', 'pic', 'lrc'].forEach(function (k) {
      var td = document.createElement('td');
      var inp = document.createElement('input');
      inp.dataset.k = k;
      inp.value = (t && t[k]) || '';
      inp.placeholder = k === 'lrc' || k === 'pic' ? '可留空' : '';
      td.appendChild(inp); tr.appendChild(td);
    });
    var td = document.createElement('td');
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'ghost sm'; b.textContent = '删';
    b.addEventListener('click', function () { tr.remove(); renumber(); });
    td.appendChild(b); tr.appendChild(td);
    return tr;
  }
  function renumber() {
    Array.prototype.forEach.call($('plTable').tBodies[0].rows, function (tr, i) {
      tr.cells[0].textContent = String(i + 1);
    });
  }

  function loadPlaylist() {
    api('/admin/playlist').then(function (d) {
      var tb = $('plTable').tBodies[0]; clear(tb);
      var rows = d.data || [];
      if (!rows.length) tb.appendChild(plRow({}));
      else rows.forEach(function (t) { tb.appendChild(plRow(t)); });
      renumber();
    }).catch(function (e) { toast(errText(e)); });
  }

  $('plAdd').addEventListener('click', function () {
    $('plTable').tBodies[0].appendChild(plRow({}));
    renumber();
  });

  $('plSave').addEventListener('click', function () {
    var rows = [];
    Array.prototype.forEach.call($('plTable').tBodies[0].rows, function (tr) {
      var o = {};
      Array.prototype.forEach.call(tr.querySelectorAll('input'), function (inp) {
        o[inp.dataset.k] = inp.value.trim();
      });
      if (o.name && o.url) rows.push(o);
    });
    if (!rows.length) { toast('至少要有歌名和音频地址'); return; }
    var b = $('plSave'); b.disabled = true;
    api('/admin/playlist', { body: JSON.stringify({ data: rows }) })
      .then(function (d) { toast('已保存 ' + (d.count != null ? d.count : rows.length) + ' 首'); loadPlaylist(); })
      .catch(function (e) { toast(errText(e)); })
      .then(function () { b.disabled = false; });
  });

  /* ---------- 初始化 ---------- */
  $('cmtReload').addEventListener('click', loadComments);
  $('usrReload').addEventListener('click', loadUsers);
  $('admReload').addEventListener('click', loadAdmins);

  if (token) {
    $('whoami').textContent = '正在校验登录状态…';
    api('/admin/overview').then(showApp).catch(dropLogin);
  } else {
    $('login').hidden = false;
  }
})();
