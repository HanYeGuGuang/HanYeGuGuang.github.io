(function () {
  var el = document.getElementById('wkN');
  if (!el) return;

  var KEY = 'hg.works.count';
  var extra = window.HG_WORKS_EXTRA || {};

  function paint(n) {
    if (!n) return;
    try { localStorage.setItem(KEY, String(n)); } catch (e) {}
    el.textContent = String(n);
    el.hidden = false;
  }

  /* 先用上次的数量兜底，接口回来再校正，避免接口慢时角标整块不显示 */
  var cached = 0;
  try { cached = parseInt(localStorage.getItem(KEY), 10) || 0; } catch (e) {}
  if (cached) paint(cached);

  function count(d) {
    var n = 0;
    ((d && d.sources) || []).forEach(function (s) {
      n += (s.items || []).length + ((extra[s.platform] || []).length);
    });
    return n;
  }

  function load(tries) {
    fetch('https://api.hanyeguguang.ccwu.cc/works', { credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var n = count(d);
        if (n) { paint(n); return; }
        if (tries > 1) setTimeout(function () { load(tries - 1); }, 1200);
      })
      .catch(function () {
        if (tries > 1) setTimeout(function () { load(tries - 1); }, 1500);
      });
  }
  load(3);
})();
