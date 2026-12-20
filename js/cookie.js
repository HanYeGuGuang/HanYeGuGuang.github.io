/* Cookie 同意提示
   只要一条 cookie：hg_consent（all / essential），记 180 天。
   不做跟踪、不接第三方统计，所以「仅必要」和「全部接受」实际记录的能力一致，
   只是给访客一个明确的选择入口，后续若要加统计脚本，据此判断即可。 */
(function () {
  'use strict';

  var NAME = 'hg_consent';
  var MAX_AGE = 60 * 60 * 24 * 180;
  var bar = document.getElementById('cookieBar');

  function read() {
    var m = document.cookie.match(new RegExp('(?:^|; )' + NAME + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function save(value) {
    var bits = [NAME + '=' + encodeURIComponent(value), 'path=/', 'max-age=' + MAX_AGE, 'samesite=lax'];
    if (location.protocol === 'https:') bits.push('secure');
    document.cookie = bits.join('; ');
  }

  function hide() {
    if (!bar || bar.hidden) return;
    bar.classList.remove('on');
    document.documentElement.classList.remove('cookie-on');
    window.setTimeout(function () { bar.hidden = true; }, 240);
  }

  function show() {
    if (!bar) return;
    bar.hidden = false;
    /* 强制一次回流，保证过渡动画生效 */
    void bar.offsetHeight;
    bar.classList.add('on');
    /* 告诉 CSS 提示条当前高度，好把音乐播放器顶起来 */
    document.documentElement.style.setProperty('--cookie-h', bar.offsetHeight + 'px');
    document.documentElement.classList.add('cookie-on');
  }

  if (!bar) return;

  if (!read()) window.setTimeout(show, 1200);

  bar.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-consent]');
    if (!btn) return;
    save(btn.getAttribute('data-consent'));
    hide();
  });

  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-cookie-open]')) return;
    e.preventDefault();
    show();
    var first = bar.querySelector('[data-consent]');
    if (first) first.focus();
  });
})();
