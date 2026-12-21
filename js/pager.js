/*
  分页路由 /page/N 的前端部分。
  服务器（Cloudflare Pages `_redirects`）把 /page/N 重写到 /index.html，
  GitHub Pages 由 404.html 兜底注入，页面在这里识别当前页码。
*/
(function () {
  var m = /^\/page\/(\d{1,4})\/?$/.exec(location.pathname);
  var n = m ? parseInt(m[1], 10) : 0;
  if (!n || n < 1) return;

  window.HG_PAGE = n;
  document.documentElement.setAttribute('data-page', String(n));

  /* 标题带上页码，方便分享与书签区分 */
  var base = (document.title || '').replace(/\s*·\s*第 \d+ 页$/, '');
  document.title = n > 1 ? base + ' · 第 ' + n + ' 页' : base;

  /* 让浏览器知道前/后一页，便于翻页与收录 */
  function link(rel, href) {
    var l = document.createElement('link');
    l.rel = rel;
    l.href = href;
    document.head.appendChild(l);
  }
  if (n > 1) link('prev', n === 2 ? '/' : '/page/' + (n - 1));
  link('next', '/page/' + (n + 1));

  /* 首屏直接从顶部开始，别停在锚点 */
  if (!location.hash) window.scrollTo(0, 0);
})();
