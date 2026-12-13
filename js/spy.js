(function () {
  var links = [].slice.call(document.querySelectorAll('.navlinks a[data-spy]'));
  var secs = links.map(function (a) { return document.getElementById(a.dataset.spy); }).filter(Boolean);
  if (!secs.length) return;
  function set(id) {
    links.forEach(function (a) { a.classList.toggle('on', a.dataset.spy === id); });
  }
  var io = new IntersectionObserver(function (es) {
    var vis = es.filter(function (e) { return e.isIntersecting; })
                .sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; });
    if (vis[0]) set(vis[0].target.id);
  }, { rootMargin: '-60px 0px -55% 0px', threshold: [0.05, 0.25, 0.5] });
  secs.forEach(function (s) { io.observe(s); });
  links.forEach(function (a) {
    a.addEventListener('click', function () { set(a.dataset.spy); });
  });
})();

/* 回到页面顶部时清除高亮 */
(function () {
  var links = [].slice.call(document.querySelectorAll('.navlinks a[data-spy]'));
  window.addEventListener('scroll', function () {
    if (window.scrollY < 160) links.forEach(function (a) { a.classList.remove('on'); });
  }, { passive: true });
})();
