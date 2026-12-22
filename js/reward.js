/* 打赏弹窗：微信 / 支付宝两个收款码，图片缺失时显示占位提示 */
(function () {
  'use strict';

  var modal = document.getElementById('rwModal');
  if (!modal) return;

  var box = modal.querySelector('.rw-box');
  var tabs = [].slice.call(modal.querySelectorAll('.rw-tab'));
  var panels = {
    wechat: document.getElementById('rwWechat'),
    alipay: document.getElementById('rwAlipay')
  };
  var lastFocus = null;

  function show(pane) {
    tabs.forEach(function (t) {
      var on = t.dataset.pane === pane;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Object.keys(panels).forEach(function (k) {
      var p = panels[k];
      if (!p) return;
      var on = k === pane;
      p.classList.toggle('on', on);
      if (on) p.removeAttribute('hidden'); else p.setAttribute('hidden', '');
    });
  }

  function open() {
    lastFocus = document.activeElement;
    modal.hidden = false;
    show('wechat');
    var x = modal.querySelector('.modal-x');
    if (x) x.focus();
  }

  function close() {
    if (modal.hidden) return;
    modal.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* 图片缺失：换成虚线占位，不显示破图 */
  function markEmpty(img) {
    var wrap = img.closest ? img.closest('.rw-qr') : null;
    if (!wrap || wrap.dataset.empty === '1') return;
    wrap.dataset.empty = '1';
    wrap.classList.add('is-empty');
    var name = img.dataset.name || '收款码';
    wrap.innerHTML = '<span class="rw-empty">' + name + '还没上传<br>加作者微信索取，或直接转账</span>' +
      '<button type="button" class="rw-copy">复制微信号 HanYeGuGuang</button>';
    var copyBtn = wrap.querySelector('.rw-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var done = function () {
          copyBtn.textContent = '已复制，去微信粘贴';
          copyBtn.classList.add('ok');
          setTimeout(function () {
            copyBtn.textContent = '复制微信号 HanYeGuGuang';
            copyBtn.classList.remove('ok');
          }, 2600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText('HanYeGuGuang').then(done, function () {});
        } else {
          var ta = document.createElement('textarea');
          ta.value = 'HanYeGuGuang';
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); done(); } catch (e) {}
          document.body.removeChild(ta);
        }
      });
    }
  }

  [].slice.call(modal.querySelectorAll('[data-rw-img]')).forEach(function (img) {
    img.addEventListener('error', function () { markEmpty(img); });
    img.addEventListener('load', function () {
      if (!img.naturalWidth) markEmpty(img);
    });
    if (img.complete && img.naturalWidth === 0) markEmpty(img);
  });

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { show(t.dataset.pane); });
  });

  [].forEach.call(document.querySelectorAll('[data-reward]'), function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      open();
    });
  });

  modal.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-rw-close')) close();
  });

  document.addEventListener('keydown', function (e) {
    if (modal.hidden) return;
    if (e.key === 'Escape') { close(); return; }
    if (window.HG && window.HG.trapFocus) window.HG.trapFocus(box, e);
  });

  /* 点二维码全屏放大，方便扫码 */
  var zoomEl = null;
  function closeZoom() {
    if (zoomEl) { zoomEl.remove(); zoomEl = null; }
  }
  document.addEventListener('click', function (e) {
    var img = e.target.closest && e.target.closest('.rw-qr img');
    if (img) {
      if (!img.naturalWidth) return;
      closeZoom();
      zoomEl = document.createElement('div');
      zoomEl.className = 'rw-zoom';
      var big = document.createElement('img');
      big.src = img.currentSrc || img.src;
      big.alt = img.alt || '收款码';
      zoomEl.appendChild(big);
      zoomEl.addEventListener('click', closeZoom);
      document.body.appendChild(zoomEl);
      return;
    }
    if (zoomEl && (zoomEl === e.target || zoomEl.contains(e.target))) closeZoom();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && zoomEl) { closeZoom(); e.stopPropagation(); }
  });
})();
