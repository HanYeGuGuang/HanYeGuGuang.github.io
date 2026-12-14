/* GitHub Pages 域名 → 自有域名跳转
 * - 只在本站 github.io 域名下生效，ccwu.cc 及其它域名不受影响
 * - 任意页面加 ?stay=1 可停留原站（预览 / 对照用）
 */
(function () {
  'use strict';

  if (location.hostname !== 'hanyeguguang.github.io') return;
  if (/[?&]stay=1(&|$)/.test(location.search)) return;

  var target = 'https://www.hanyeguguang.ccwu.cc' + location.pathname + location.search + location.hash;

  try {
    window.location.replace(target);
  } catch (e) {
    window.location.href = target;
  }
})();
