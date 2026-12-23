(function () {
  var el = document.getElementById('wkN');
  if (!el) return;
  fetch('https://api.hanyeguguang.ccwu.cc/works', { credentials: 'omit' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var extra = window.HG_WORKS_EXTRA || {};
      var n = 0;
      ((d && d.sources) || []).forEach(function (s) {
        n += (s.items || []).length + ((extra[s.platform] || []).length);
      });
      if (!n) return;
      el.textContent = String(n);
      el.hidden = false;
    })
    .catch(function () {});
})();
