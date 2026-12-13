/* 星座粒子网络背景
 * 效果参考：www.xcnahida.cn 的 Floating Particles（effect: network / cursorEffect: halo）
 * 参数对齐：count≈80、白色、opacity 0.55、speed 1.0、移动端启用
 * 自托管，无外部依赖，遵守 CSP script-src 'self'
 */
(function () {
  'use strict';

  var canvas = document.getElementById('netCanvas');
  if (!canvas) return;

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reduce = false;
  try {
    reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {}

  var darkQuery = null;
  try {
    darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  } catch (e) {}

  var dpr = 1;
  var W = 0;
  var H = 0;
  var DOTS = [];
  var LINK = 132;          // 连线距离（CSS px，按屏宽微调）
  var SPEED = 1;           // 漂移速度系数（参考站为 1.0）
  var OPACITY = 0.55;      // 基础透明度（参考站为 0.55）
  var pointer = { x: -9999, y: -9999, active: false };
  var raf = 0;
  var running = false;

  function isDark() {
    return darkQuery ? darkQuery.matches : true;
  }

  function palette() {
    return isDark()
      ? { dot: '255,255,255', dotA: 0.62, lineA: 0.30, haloA: 0.5 }
      : { dot: '64,84,120', dotA: OPACITY * 0.62, lineA: 0.18, haloA: 0.28 };
  }

  function count() {
    var area = W * H;
    var n = Math.round((area / (1440 * 900)) * 80);
    return Math.max(W < 760 ? 46 : 40, Math.min(96, n || 80));
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    LINK = W < 760 ? 104 : 136;
    build();
  }

  function build() {
    var n = count();
    DOTS = [];
    for (var i = 0; i < n; i++) {
      DOTS.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.42 * SPEED,
        vy: (Math.random() - 0.5) * 0.42 * SPEED,
        r: 1.5 + Math.random() * 1.1
      });
    }
  }

  function step() {
    for (var i = 0; i < DOTS.length; i++) {
      var d = DOTS[i];
      d.x += d.vx;
      d.y += d.vy;
      if (d.x < -20) d.x = W + 20;
      if (d.x > W + 20) d.x = -20;
      if (d.y < -20) d.y = H + 20;
      if (d.y > H + 20) d.y = -20;
    }
  }

  function draw() {
    var p = palette();
    ctx.clearRect(0, 0, W, H);

    var i, j, a, b, dx, dy, dist;

    // 连线
    ctx.lineWidth = 1;
    for (i = 0; i < DOTS.length; i++) {
      a = DOTS[i];
      for (j = i + 1; j < DOTS.length; j++) {
        b = DOTS[j];
        dx = a.x - b.x;
        dy = a.y - b.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < LINK) {
          var alpha = (1 - dist / LINK) * p.lineA;
          ctx.strokeStyle = 'rgba(' + p.dot + ',' + alpha.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    // 光标光晕连线
    if (pointer.active) {
      for (i = 0; i < DOTS.length; i++) {
        a = DOTS[i];
        dx = a.x - pointer.x;
        dy = a.y - pointer.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 168) {
          var ha = (1 - dist / 168) * p.haloA * 0.5;
          ctx.strokeStyle = 'rgba(' + p.dot + ',' + ha.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.stroke();
        }
      }
      var g = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 76);
      g.addColorStop(0, 'rgba(' + p.dot + ',' + (p.haloA * 0.30).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + p.dot + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 76, 0, Math.PI * 2);
      ctx.fill();
    }

    // 圆点
    for (i = 0; i < DOTS.length; i++) {
      a = DOTS[i];
      var near = 1;
      if (pointer.active) {
        dx = a.x - pointer.x;
        dy = a.y - pointer.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 168) near = 1 + (1 - dist / 168) * 0.9;
      }
      ctx.fillStyle = 'rgba(' + p.dot + ',' + Math.min(0.95, p.dotA * near).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r * (near > 1 ? 1.15 : 1), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop() {
    step();
    draw();
    raf = window.requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    if (reduce) {
      draw();
      return;
    }
    raf = window.requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  var rt = 0;
  window.addEventListener('resize', function () {
    if (rt) window.clearTimeout(rt);
    rt = window.setTimeout(function () {
      resize();
      draw();
    }, 160);
  }, { passive: true });

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  }, { passive: true });

  window.addEventListener('pointerleave', function () {
    pointer.active = false;
  }, { passive: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  });

  if (darkQuery) {
    var onScheme = function () {
      draw();
    };
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', onScheme);
    else if (darkQuery.addListener) darkQuery.addListener(onScheme);
  }

  resize();
  start();
})();