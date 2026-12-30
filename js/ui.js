/* 公共工具 + 二维码弹窗 + 点击复制 */
(function () {
  var HG = window.HG = window.HG || {};

  /* 轻提示 */
  var toastEl = null, toastTimer = 0;
  HG.toast = function (msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  };

  /* 复制到剪贴板（返回 Promise，失败也 resolve(false)） */
  HG.copy = function (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    var t = document.createElement('textarea'), ok = false;
    t.value = text; t.setAttribute('readonly', '');
    t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(t);
    return Promise.resolve(ok);
  };

  /* 弹窗焦点管理：打开时聚焦、Tab 循环、关闭后还原焦点 */
  HG.trapFocus = function (box, e) {
    if (e.key !== 'Tab') return;
    var f = [].slice.call(box.querySelectorAll('a[href],button:not([disabled]),input,[tabindex]:not([tabindex="-1"])'))
      .filter(function (n) { return n.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  /* 二维码弹窗 */
  var modal = document.getElementById('wxModal');
  if (modal) {
    var img = document.getElementById('qrImg'), title = document.getElementById('qrTitle'),
        note = document.getElementById('qrNote'), box = modal.querySelector('.modal-box'),
        closeBtn = modal.querySelector('.modal-x'), lastFocus = null;
    var hide = function () {
      if (modal.hidden) return;
      modal.hidden = true;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    };
    [].forEach.call(document.querySelectorAll('[data-qr]'), function (el) {
      el.addEventListener('click', function () {
        lastFocus = el;
        img.src = el.dataset.qr;
        title.textContent = el.dataset.title || '扫码添加';
        note.textContent = el.dataset.note || '';
        modal.hidden = false;
        closeBtn.focus();
      });
    });
    modal.addEventListener('click', function (e) { if (e.target.hasAttribute('data-close')) hide(); });
    document.addEventListener('keydown', function (e) {
      if (modal.hidden) return;
      if (e.key === 'Escape') hide(); else HG.trapFocus(box, e);
    });
  }

  /* 点击复制 */
  [].forEach.call(document.querySelectorAll('[data-copy]'), function (btn) {
    btn.addEventListener('click', function () {
      HG.copy(btn.dataset.copy).then(function (ok) {
        var span = btn.querySelector('span');
        if (!span) {                       // 只有图标的按钮（页脚那排），用轻提示反馈
          HG.toast(ok ? (btn.dataset.label || '内容') + ' 已复制：' + btn.dataset.copy
                      : '复制失败，请手动记录：' + btn.dataset.copy);
          btn.classList.toggle('copied', ok);
          setTimeout(function () { btn.classList.remove('copied'); }, 1600);
          return;
        }
        var old = span.dataset.old || span.textContent;
        span.dataset.old = old;
        span.textContent = ok ? btn.dataset.label + ' 已复制，去 App 里粘贴添加' : '复制失败，请手动选择：' + btn.dataset.copy;
        btn.classList.toggle('copied', ok);
        setTimeout(function () { span.textContent = old; btn.classList.remove('copied'); }, 1800);
      });
    });
  });
})();

/* AI 助手：自行注入组件（站点 CSP 只允许同源脚本，配置走 data-*，无需任何内联脚本） */
(function () {
  if (window.__hyggAiLoader) return;
  window.__hyggAiLoader = true;
  // *.github.io 是纯静态镜像，没有 Pages Functions，注入了也点不开，直接跳过
  if (/\.github\.io$/i.test(location.hostname)) return;
  if (document.querySelector('script[src*="ai-chat"]')) return;
  var s = document.createElement('script');
  s.src = 'js/ai-chat.js?v=20261230b';
  s.async = true;
  s.dataset.endpoint = '/api/ai/chat';
  s.dataset.dockSelector = '#mp';
  s.dataset.dockSize = '46';
  s.dataset.dockGap = '10';
  s.dataset.title = '寒夜孤光 · AI 助手';
  s.dataset.subtitle = '由 AMD Radeon 云算力驱动';
  s.dataset.model = 'Qwen3.8-Flash-Next';
  document.body.appendChild(s);
})();
