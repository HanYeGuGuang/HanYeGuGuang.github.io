/**
 * 寒夜孤光的个人博客 · AI 助手前端组件
 * 纯原生 JS，无依赖，自动注入样式（仿 iOS 液态玻璃，与你站点风格一致）
 *
 * 引入方式（放在 </body> 前）：
 *   <script>
 *     window.AI_CHAT = { endpoint: '/api/ai/chat', title: '寒夜孤光 · AI 助手' };
 *   </script>
 *   <script src="/assets/ai-chat.js" defer></script>
 *
 * 本地预览：把 endpoint 换成 demo:true（demo.html 里有示例）
 */
(function () {
  "use strict";

  var CFG = Object.assign(
    {
      endpoint: "/api/ai/chat",
      demo: false,
      title: "寒夜孤光 · AI 助手",
      subtitle: "由 AMD Radeon 云算力驱动",
      greeting: "你好呀，我是这个站点的小助手。可以问我关于寒夜孤光的项目、世界时钟、VPN 检测，或者随便聊聊。",
      suggestions: ["介绍一下这个站点", "世界时钟支持哪些平台？", "VPN 泄漏检测怎么用？"],
      maxHistory: 16,
      storageKey: "hygg-ai-chat",
      offsetBottom: null, // 手动指定最低高度；不填则用 96/84（手机）
      // 会挡住按钮的固定元素（音乐播放器、cookie 条等），自动抬到它们上方
      avoidSelectors: ["#mp", ".mp", "#cookieBar", ".cookie"],
      // 吸附模式：填了选择器就把 AI 收成小图标，贴在它右边同一行（例如音乐播放器 '#mp'）
      dockSelector: "",
      dockSize: 46,
      dockGap: 10,
    },
    window.AI_CHAT || {},
  );

  // CSP 友好：配置也可以写在 <script src=".../ai-chat.js" data-endpoint="..." data-title="...">
  // 你站点 script-src 'self' 禁内联脚本，这种写法不需要任何 inline script。
  var SELF_SCRIPT =
    document.currentScript || document.querySelector('script[src*="ai-chat"]');
  var DATA = (SELF_SCRIPT && SELF_SCRIPT.dataset) || {};
  ["endpoint", "title", "subtitle", "greeting", "model", "storageKey"].forEach(function (k) {
    if (DATA[k]) CFG[k] = DATA[k];
  });
  if (DATA.demo === "true") CFG.demo = true;
  if (DATA.dockSelector) CFG.dockSelector = DATA.dockSelector;
  if (DATA.dockSize) CFG.dockSize = Number(DATA.dockSize) || 46;
  if (DATA.dockGap) CFG.dockGap = Number(DATA.dockGap) || 10;
  if (DATA.offsetBottom) CFG.offsetBottom = Number(DATA.offsetBottom) || null;
  if (DATA.suggestions) CFG.suggestions = DATA.suggestions.split("|");

  /* ------------------------------ 样式 ------------------------------ */
  var CSS = `
  .hygg-ai-btn{position:fixed;right:22px;bottom:var(--hygg-ai-bottom,96px);z-index:2;pointer-events:auto;width:56px;height:56px;border:0;border-radius:50%;
    cursor:pointer;display:flex;align-items:center;justify-content:center;
    background:
      radial-gradient(120% 120% at 22% 12%,rgba(255,255,255,.42) 0%,rgba(255,255,255,0) 46%),
      linear-gradient(150deg,#5b93ff 0%,#3f6cff 48%,#7b5cff 100%);
    box-shadow:0 10px 26px rgba(63,108,255,.42),inset 0 1px 0 rgba(255,255,255,.55);
    border:1px solid rgba(255,255,255,.5);transition:transform .25s ease,box-shadow .25s ease}
  .hygg-ai-btn:hover{transform:translateY(-2px) scale(1.05);box-shadow:0 14px 32px rgba(63,108,255,.54),inset 0 1px 0 rgba(255,255,255,.65)}
  .hygg-ai-btn:active{transform:scale(.96)}
  .hygg-ai-btn svg{width:26px;height:26px;fill:#fff;stroke:none;filter:drop-shadow(0 1px 2px rgba(30,50,140,.35))}

  .hygg-ai-panel{position:fixed;right:22px;bottom:var(--hygg-ai-bottom,96px);z-index:3;width:380px;max-width:calc(100vw - 32px);
    height:min(560px,72vh);display:flex;flex-direction:column;overflow:hidden;border-radius:20px;
    background:linear-gradient(160deg,rgba(255,255,255,.52),rgba(255,255,255,.34));
    -webkit-backdrop-filter:blur(26px) saturate(180%);backdrop-filter:blur(26px) saturate(180%);
    border:1px solid rgba(255,255,255,.42);box-shadow:0 22px 60px rgba(0,0,0,.26),inset 0 1px 0 rgba(255,255,255,.5);
    color:#1d1f24;font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
    opacity:0;transform:translateY(12px) scale(.98);pointer-events:none;transition:opacity .22s ease,transform .22s ease}
  .hygg-ai-panel.open{opacity:1;transform:none;pointer-events:auto}
  .hygg-ai-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.28);
    background:rgba(255,255,255,.16)}
  .hygg-ai-head b{font-size:14px;font-weight:600}
  .hygg-ai-head small{display:block;font-size:11px;opacity:.66;font-weight:400}
  .hygg-ai-dot{width:8px;height:8px;border-radius:50%;background:#43d67f;box-shadow:0 0 10px #43d67f}
  .hygg-ai-spacer{flex:1}
  .hygg-ai-icon{width:30px;height:30px;border:0;border-radius:9px;cursor:pointer;background:rgba(255,255,255,.26);
    color:inherit;font-size:15px;line-height:1;display:flex;align-items:center;justify-content:center;
    transition:background .18s ease}
  .hygg-ai-icon:hover{background:rgba(255,255,255,.44)}

  .hygg-ai-body{flex:1;overflow-y:auto;padding:14px 14px 6px;display:flex;flex-direction:column;gap:10px;
    scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.5) transparent}
  .hygg-ai-body::-webkit-scrollbar{width:6px}
  .hygg-ai-body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.45);border-radius:99px}

  .hygg-ai-msg{max-width:86%;padding:9px 13px;border-radius:15px;word-break:break-word;white-space:pre-wrap;
    font-size:13.5px;box-shadow:0 2px 10px rgba(0,0,0,.06)}
  .hygg-ai-msg.user{align-self:flex-end;background:linear-gradient(135deg,#7fb6ff,#5a8dfb);color:#fff;border-bottom-right-radius:5px}
  .hygg-ai-msg.bot{align-self:flex-start;background:rgba(255,255,255,.66);border:1px solid rgba(255,255,255,.5);border-bottom-left-radius:5px}
  .hygg-ai-msg.err{align-self:stretch;max-width:100%;background:rgba(255,120,120,.16);border:1px solid rgba(255,90,90,.4);
    color:#a12222;font-size:12.5px}
  .hygg-ai-src{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:-4px 0 2px;max-width:86%}
  .hygg-ai-src b{font-size:11px;font-weight:400;opacity:.55}
  .hygg-ai-src span{font-size:11px;padding:3px 9px;border-radius:99px;background:rgba(255,255,255,.34);
    border:1px solid rgba(255,255,255,.52);opacity:.85;white-space:nowrap;max-width:11em;overflow:hidden;text-overflow:ellipsis}
  @media (prefers-color-scheme:dark){.hygg-ai-src span{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.16)}}

  .hygg-ai-typing::after{content:"";display:inline-block;width:7px;height:14px;margin-left:2px;vertical-align:-2px;
    background:currentColor;opacity:.7;animation:hygg-blink 1s steps(1) infinite}
  @keyframes hygg-blink{50%{opacity:0}}

  .hygg-ai-sugs{display:flex;flex-wrap:wrap;gap:7px;padding:0 14px 10px}
  .hygg-ai-sug{border:1px solid rgba(255,255,255,.62);background:rgba(255,255,255,.5);border-radius:99px;
    padding:5px 11px;font-size:12px;cursor:pointer;color:inherit;transition:background .18s ease}
  .hygg-ai-sug:hover{background:rgba(255,255,255,.5)}

  .hygg-ai-foot{display:flex;align-items:flex-end;gap:8px;padding:10px 12px 12px;border-top:1px solid rgba(255,255,255,.28);
    background:rgba(255,255,255,.14)}
  .hygg-ai-input{flex:1;resize:none;box-sizing:border-box;height:38px;max-height:96px;min-height:38px;padding:9px 12px;border-radius:12px;font:inherit;
    font-size:13.5px;color:inherit;border:1px solid rgba(255,255,255,.7);background:rgba(255,255,255,.7);outline:none}
  .hygg-ai-input:focus{border-color:rgba(120,170,255,.9);box-shadow:0 0 0 3px rgba(120,170,255,.2)}
  .hygg-ai-send{width:38px;height:38px;flex:0 0 38px;border:0;border-radius:12px;cursor:pointer;color:#fff;
    background:linear-gradient(135deg,#7fb6ff,#5a8dfb);display:flex;align-items:center;justify-content:center;
    transition:filter .18s ease}
  .hygg-ai-send:hover{filter:brightness(1.07)}
  .hygg-ai-send[disabled]{opacity:.5;cursor:not-allowed}
  .hygg-ai-send svg{width:18px;height:18px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}

  @media (prefers-color-scheme:dark){
    .hygg-ai-panel{color:#eef1f6;background:linear-gradient(160deg,rgba(38,42,55,.62),rgba(24,26,34,.42));
      border-color:rgba(255,255,255,.18);box-shadow:0 22px 60px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.16)}
    .hygg-ai-head,.hygg-ai-foot{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.12)}
    .hygg-ai-msg.bot{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.14)}
    .hygg-ai-input{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.18)}
    .hygg-ai-sug{background:rgba(255,255,255,.09);border-color:rgba(255,255,255,.18)}
    .hygg-ai-sug:hover{background:rgba(255,255,255,.2)}
    .hygg-ai-icon{background:rgba(255,255,255,.1)}
    .hygg-ai-icon:hover{background:rgba(255,255,255,.2)}
  }
  /* 手机端：iOS 独有的几个坑逐个处理 */
  @media (max-width:520px){
    .hygg-ai-panel{right:12px;left:12px;
      bottom:calc(82px + env(safe-area-inset-bottom, 0px));
      width:auto;
      height:min(70vh, 560px);
      height:min(70dvh, 560px);
      border-radius:18px;
      -webkit-backdrop-filter:blur(18px) saturate(160%);backdrop-filter:blur(18px) saturate(160%)}
    .hygg-ai-btn{right:16px;
      bottom:calc(84px + env(safe-area-inset-bottom, 0px));
      width:50px;height:50px}
    /* 输入框字号低于 16px 时 iOS Safari 会把整页放大，这条必须留 */
    .hygg-ai-input{font-size:16px;line-height:1.5;padding:10px 12px}
    .hygg-ai-msg{font-size:14px;max-width:90%}
    .hygg-ai-foot{padding-bottom:calc(12px + env(safe-area-inset-bottom, 0px))}
    .hygg-ai-body{-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
    .hygg-ai-send{width:40px;height:40px;flex:0 0 40px}
    .hygg-ai-head{padding:12px 14px}
  }
  @media (pointer:coarse){
    .hygg-ai-input::placeholder{font-size:15px}
  }
  `;

  /* ------------------------------ 结构 ------------------------------ */
  // 用 Shadow DOM 隔离站点全局 CSS：站点里的 section/footer/textarea 规则不会串进来
  var host = null;
  var root = null;

  function ensureHost() {
    if (host) return;
    host = document.createElement("div");
    host.id = "hygg-ai-root";
    host.style.cssText = "all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:9990;";
    document.body.appendChild(host);
    root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  }

  function injectStyle() {
    ensureHost();
    if (root.getElementById ? root.getElementById("hygg-ai-style") : null) return;
    if (root.querySelector && root.querySelector("#hygg-ai-style")) return;
    var s = document.createElement("style");
    s.id = "hygg-ai-style";
    s.textContent = CSS;
    root.appendChild(s);
  }

  var els = {};
  var history = []; // {role, content}
  var busy = false;
  var controller = null;

  function build() {
    var btn = document.createElement("button");
    btn.className = "hygg-ai-btn";
    btn.setAttribute("aria-label", "打开 AI 助手");
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M10.6 2.6c.2-.6 1-.6 1.2 0l1.7 4.6c.1.2.2.3.4.4l4.6 1.7c.6.2.6 1 0 1.2l-4.6 1.7c-.2.1-.3.2-.4.4l-1.7 4.6c-.2.6-1 .6-1.2 0l-1.7-4.6c-.1-.2-.2-.3-.4-.4L3.9 10.5c-.6-.2-.6-1 0-1.2l4.6-1.7c.2-.1.3-.2.4-.4z"/>' +
      '<path d="M17.9 14.2c.1-.3.5-.3.6 0l.9 2.3c0 .1.1.2.2.2l2.3.9c.3.1.3.5 0 .6l-2.3.9c-.1 0-.2.1-.2.2l-.9 2.3c-.1.3-.5.3-.6 0l-.9-2.3c0-.1-.1-.2-.2-.2l-2.3-.9c-.3-.1-.3-.5 0-.6l2.3-.9c.1 0 .2-.1.2-.2z"/>' +
      '</svg>';
    btn.onclick = toggle;
    root.appendChild(btn);

    var panel = document.createElement("section");
    panel.className = "hygg-ai-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", CFG.title);
    panel.innerHTML = `
      <header class="hygg-ai-head">
        <span class="hygg-ai-dot"></span>
        <div><b></b><small></small></div>
        <span class="hygg-ai-spacer"></span>
        <button class="hygg-ai-icon" data-act="clear" title="清空对话">⟳</button>
        <button class="hygg-ai-icon" data-act="close" title="收起">✕</button>
      </header>
      <div class="hygg-ai-body"></div>
      <div class="hygg-ai-sugs"></div>
      <footer class="hygg-ai-foot">
        <textarea class="hygg-ai-input" rows="1" placeholder="问点什么…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button class="hygg-ai-send" title="发送">
          <svg viewBox="0 0 24 24"><path d="M12 19V6M6 12l6-6 6 6"/></svg>
        </button>
      </footer>`;
    root.appendChild(panel);

    els.btn = btn;
    els.panel = panel;
    els.body = panel.querySelector(".hygg-ai-body");
    els.sugs = panel.querySelector(".hygg-ai-sugs");
    els.input = panel.querySelector(".hygg-ai-input");
    els.send = panel.querySelector(".hygg-ai-send");
    panel.querySelector(".hygg-ai-head b").textContent = CFG.title;
    panel.querySelector(".hygg-ai-head small").textContent = CFG.subtitle;

    panel.querySelector('[data-act="close"]').onclick = close;
    panel.querySelector('[data-act="clear"]').onclick = clearAll;

    els.input.addEventListener("input", autoGrow);
    els.input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });
    els.send.onclick = function () {
      if (busy) stop();
      else send();
    };

    // 触屏设备：不显示 Enter/Shift+Enter 提示
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (coarse) {
      els.input.placeholder = "问点什么…";
      els.input.setAttribute("enterkeyhint", "send");
    }

    // 与站点底部固定栏（音乐播放器、cookie 条等）动态错位
    applyBottom();
    window.addEventListener("resize", applyBottom);
    window.addEventListener("orientationchange", applyBottom);
    window.addEventListener("scroll", throttled(applyBottom, 250), { passive: true });
    // cookie 条被点掉、播放器收起来之后，重新量一次
    document.addEventListener("click", function () { setTimeout(applyBottom, 320); }, true);


    // iOS：键盘弹出会压缩可视高度，按 visualViewport 限制面板高度
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", function () {
        if (!els.panel.classList.contains("open")) return;
        var vh = window.visualViewport.height;
        els.panel.style.maxHeight = Math.max(260, vh - 90) + "px";
        scrollToEnd();
      });
    }

    renderSuggestions();
    restore();
    if (!history.length) addMsg("bot", CFG.greeting);
  }

  function renderSuggestions() {
    els.sugs.innerHTML = "";
    if (history.length) return; // 聊起来之后就不再占地方
    (CFG.suggestions || []).forEach(function (t) {
      var b = document.createElement("button");
      b.className = "hygg-ai-sug";
      b.type = "button";
      b.textContent = t;
      b.onclick = function () {
        els.input.value = t;
        send();
      };
      els.sugs.appendChild(b);
    });
  }

  function autoGrow() {
    els.input.style.height = "auto";
    els.input.style.height = Math.max(38, Math.min(96, els.input.scrollHeight)) + "px";
  }

  function toggle() {
    els.panel.classList.contains("open") ? close() : open();
  }
  function open() {
    applyBottom();
    els.panel.classList.add("open");
    els.btn.style.display = "none";
    setTimeout(function () { els.input.focus(); }, 120);
  }
  function close() {
    els.panel.classList.remove("open");
    els.btn.style.display = "";
  }

  function addMsg(kind, text) {
    var d = document.createElement("div");
    d.className = "hygg-ai-msg " + kind;
    d.textContent = text;
    els.body.appendChild(d);
    scrollToEnd();
    return d;
  }
  function scrollToEnd() {
    els.body.scrollTop = els.body.scrollHeight;
  }

  function throttled(fn, wait) {
    var last = 0;
    return function () {
      var now = Date.now();
      if (now - last < wait) return;
      last = now;
      fn();
    };
  }

  /** 量一遍底部被哪些固定元素占了，取最大值，让按钮浮在它们上面 */
  function currentBottom() {
    var vh = window.innerHeight || 0;
    var narrow = window.innerWidth <= 520;
    var base = CFG.offsetBottom != null ? Number(CFG.offsetBottom) : narrow ? 84 : 96;
    var need = 0;
    (CFG.avoidSelectors || []).forEach(function (sel) {
      var nodes;
      try { nodes = document.querySelectorAll(sel); } catch (e) { return; }
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var cs = window.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        if (cs.position !== "fixed" && cs.position !== "sticky") continue;
        var r = el.getBoundingClientRect();
        if (r.height < 24 || r.width < 40) continue;
        var occupied = vh - r.top; // 从它的上沿到视口底，都被占了
        if (occupied <= 0 || occupied > vh * 0.7) continue; // 全屏遮罩忽略
        need = Math.max(need, occupied + 12);
      }
    });
    return Math.max(base, need);
  }

  function dockTarget() {
    if (!CFG.dockSelector) return null;
    try { return document.querySelector(CFG.dockSelector); } catch (e) { return null; }
  }

  function applyBottom() {
    if (!els.btn) return;
    var vh = window.innerHeight || 0;

    // —— 吸附模式：AI 收成小图标，播放器让出右侧空间 ——
    var t = dockTarget();
    if (t) {
      var size = Number(CFG.dockSize) || 46;
      var gap = Number(CFG.dockGap) || 10;
      var cs = window.getComputedStyle(t);
      var vw = window.innerWidth || 390;
      // 等比缩小而不是压宽度：压宽度会把播放器内部的按钮挤到换行。
      // 每次都先还原再量，避免播放器晚插入/换尺寸时用错基准
      var sc = 1;
      if (cs.position === "fixed" || cs.position === "absolute") {
        t.style.transform = "none";
        var nat = t.getBoundingClientRect();
        var natL = nat.left || 10;
        var natW = nat.width || 370;
        var avail = vw - natL - size - gap - natL;
        sc = Math.min(1, Math.max(0.6, avail / natW));
        t.style.transformOrigin = "left center";
        t.style.transform = "scale(" + sc.toFixed(3) + ")";
      }
      var r = t.getBoundingClientRect();
      els.btn.style.left = Math.round(r.right + gap) + "px";
      els.btn.style.top = Math.round(r.top + (r.height - size) / 2) + "px";
      els.btn.style.right = "auto";
      els.btn.style.bottom = "auto";
      els.btn.style.width = size + "px";
      els.btn.style.height = size + "px";

      var panelBottom = Math.round(vh - r.top + gap);
      // 面板与图标右对齐，桌面上不会跑到屏幕最左边
      var btnRight = r.right + gap + size;
      var pr = Math.max(12, Math.round(vw - btnRight));
      els.panel.style.left = "auto";
      els.panel.style.right = pr + "px";
      els.panel.style.width = Math.min(400, vw - pr - 12) + "px";
      els.panel.style.bottom = panelBottom + "px";
      els.panel.style.maxHeight = Math.max(240, vh - panelBottom - 16) + "px";
      return;
    }

    var b = currentBottom();
    els.panel.style.width = "";
    els.btn.style.left = "auto";
    els.btn.style.top = "auto";
    els.btn.style.right = narrowRight();
    els.btn.style.bottom = b + "px";
    els.btn.style.width = "";
    els.btn.style.height = "";
    els.panel.style.left = "";
    els.panel.style.right = "";
    els.panel.style.bottom = b + "px";
    els.panel.style.maxHeight = Math.max(240, vh - b - 16) + "px";
  }

  function retryDock(n) {
    if (!CFG.dockSelector || n <= 0) return;
    if (!dockTarget()) {
      setTimeout(function () {
        applyBottom();
        retryDock(n - 1);
      }, 600);
    }
  }

  function tuneDock(n) {
    if (!CFG.dockSelector || n <= 0) return;
    setTimeout(function () {
      applyBottom();
      tuneDock(n - 1);
    }, 350);
  }

  function observeDock() {
    if (!CFG.dockSelector || typeof ResizeObserver === "undefined") return;
    var t = dockTarget();
    if (!t || t.dataset.hyggRo === "1") return;
    t.dataset.hyggRo = "1";
    try {
      new ResizeObserver(function () { applyBottom(); }).observe(t);
    } catch (e) {}
  }

  function narrowRight() {
    return window.innerWidth <= 520 ? "16px" : "22px";
  }

  function clearAll() {
    stop();
    history = [];
    save();
    els.body.innerHTML = "";
    addMsg("bot", CFG.greeting);
    renderSuggestions();
  }

  /* --------------------------- 存储 / 恢复 --------------------------- */
  function save() {
    try {
      localStorage.setItem(CFG.storageKey, JSON.stringify(history.slice(-CFG.maxHistory)));
    } catch (e) {}
  }
  function restore() {
    try {
      var raw = localStorage.getItem(CFG.storageKey);
      if (!raw) return;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return;
      history = arr.filter(function (m) {
        return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
      });
      history.forEach(function (m) {
        addMsg(m.role === "user" ? "user" : "bot", m.content);
      });
    } catch (e) {}
  }

  /* ------------------------------ 发送 ------------------------------ */
  async function send() {
    if (busy) return;
    var text = els.input.value.trim();
    if (!text) return;

    els.input.value = "";
    autoGrow();
    els.sugs.innerHTML = "";
    addMsg("user", text);
    history.push({ role: "user", content: text });

    var botEl = addMsg("bot", "正在思考…");
    botEl.classList.add("hygg-ai-typing");
    var acc = "";
    var waited = 0;
    var firstArrived = false;

    // 这个模型首字经常要十几秒，超过 6 秒就换个说法，别让访客以为卡死
    var waitTimer = setInterval(function () {
      waited += 2;
      if (!firstArrived && waited >= 6) botEl.textContent = "还在思考…（模型首字有点慢，别急）";
      if (!firstArrived && waited >= 30) botEl.textContent = "还在等上游响应，慢的话可以点⏹停止。";
    }, 2000);

    var push = function (chunk) {
      if (!firstArrived) {
        firstArrived = true;
        acc = "";
        botEl.textContent = "";
        botEl.classList.remove("hygg-ai-typing");
        clearInterval(waitTimer);
      }
      acc += chunk;
      botEl.textContent = acc;
      scrollToEnd();
    };

    setBusy(true);
    controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    try {
      var payload = {
        messages: history.slice(-CFG.maxHistory).map(function (m) {
          return { role: m.role, content: m.content };
        }),
        stream: true,
      };
      if (CFG.model) payload.model = CFG.model;

      if (CFG.demo) {
        await demoStream(push, controller && controller.signal);
      } else {
        var meta = await realStream(payload, push, controller && controller.signal);
        if (meta && meta.sources && meta.sources.length) renderSources(meta.sources);
      }

      clearInterval(waitTimer);
      botEl.classList.remove("hygg-ai-typing");
      if (!acc.trim()) botEl.textContent = "（没有返回内容，稍后再试试）";
      else history.push({ role: "assistant", content: acc });
      save();
    } catch (err) {
      clearInterval(waitTimer);
      botEl.classList.remove("hygg-ai-typing");
      if (err && err.name === "AbortError") {
        botEl.textContent = acc || "（已停止）";
        if (acc) { history.push({ role: "assistant", content: acc }); save(); }
      } else {
        botEl.remove();
        var e = addMsg("err", friendlyError(err));
        e.dataset.retry = text;
        if (window.console) console.warn("[ai-chat]", err);
      }
    } finally {
      setBusy(false);
      controller = null;
    }
  }

  /** 在最新一条回答下面加“参考”标签 */
  function renderSources(list) {
    var wrap = document.createElement("div");
    wrap.className = "hygg-ai-src";
    var label = document.createElement("b");
    label.textContent = "参考";
    wrap.appendChild(label);
    list.slice(0, 4).forEach(function (s) {
      if (!s || !s.title) return;
      var chip = document.createElement("span");
      chip.textContent = s.title;
      chip.title = s.title + (s.score ? "（相关度 " + s.score + "）" : "");
      wrap.appendChild(chip);
    });
    if (wrap.children.length <= 1) return;
    els.body.appendChild(wrap);
    scrollToEnd();
  }

  function setBusy(v) {
    busy = v;
    els.send.disabled = false;
    els.send.title = v ? "停止生成" : "发送";
    els.send.innerHTML = v
      ? '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M12 19V6M6 12l6-6 6 6"/></svg>';
  }

  function stop() {
    if (controller) controller.abort();
  }

  function friendlyError(err) {
    var code = err && err.code;
    if (code === "upstream_rate_limited") {
      var s = err.retryAfter ? err.retryAfter + " 秒" : "一会儿";
      return "问的人有点多（上游限流），等 " + s + " 再试一次吧。";
    }
    if (code === "rate_limited") return err.message || "请求太频繁，休息一下再来～";
    if (code === "upstream_auth_failed") return "助手暂时不可用（服务端密钥异常），我已经记下来啦。";
    if (code === "missing_key") return "助手还没配置好密钥，稍后再来～";
    if (code === "network") return "网络好像断了一下，请重试。";
    if (code === "http_429") return "问的人有点多，等一会儿再试一次吧。";
    return (err && err.message) || "出了点小问题，请稍后再试。";
  }

  /* --------------------------- 真实流式请求 --------------------------- */
  async function realStream(payload, onChunk, signal) {
    var res;
    try {
      res = await fetch(CFG.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: signal,
      });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      var ne = new Error("网络好像断了一下，请重试。");
      ne.code = "network";
      throw ne;
    }

    var ctype = res.headers.get("content-type") || "";
    var sources = readSources(res);

    if (!res.ok) {
      var info = {};
      try { info = await res.json(); } catch (e) {}
      var err = new Error(info.message || "请求失败（HTTP " + res.status + "）");
      err.code = info.error || "http_" + res.status;
      err.retryAfter = info.retry_after || Number(res.headers.get("Retry-After")) || 0;
      throw err;
    }

    // 上游/代理意外给了 JSON，也兼容
    if (ctype.indexOf("application/json") > -1) {
      var data = await res.json();
      var full = data && data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content : "";
      if (full) onChunk(full);
      return { sources: sources };
    }

    if (!res.body || !res.body.getReader) {
      var all = await res.text();
      onChunk(parseSSEText(all));
      return { sources: sources };
    }

    var reader = res.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buf = "";
    var done = false;

    while (!done) {
      var step = await reader.read();
      if (step.done) break;
      buf += decoder.decode(step.value, { stream: true });

      var idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        var line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line || line.charAt(0) === ":") continue;
        if (line.indexOf("data:") !== 0) continue;
        var payloadStr = line.slice(5).trim();
        if (payloadStr === "[DONE]") { done = true; break; }
        var chunk = safeParse(payloadStr);
        if (!chunk) continue;
        var delta =
          (chunk.choices && chunk.choices[0] && (chunk.choices[0].delta || chunk.choices[0].message)) || null;
        var piece = delta && typeof delta.content === "string" ? delta.content : "";
        if (piece) onChunk(piece);
      }
    }
    try { reader.releaseLock(); } catch (e) {}
    return { sources: sources };
  }

  /** 读代理塞在响应头里的参考来源（URI 编码的 JSON） */
  function readSources(res) {
    try {
      var raw = res.headers.get("X-RAG-Sources");
      if (!raw) return [];
      var arr = JSON.parse(decodeURIComponent(raw));
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function parseSSEText(text) {
    var out = "";
    text.split(/\n+/).forEach(function (line) {
      line = line.trim();
      if (line.indexOf("data:") !== 0) return;
      var p = line.slice(5).trim();
      if (!p || p === "[DONE]") return;
      var o = safeParse(p);
      var d = o && o.choices && o.choices[0] && (o.choices[0].delta || o.choices[0].message);
      if (d && typeof d.content === "string") out += d.content;
    });
    return out;
  }

  function safeParse(s) {
    try { return JSON.parse(s); } catch (e) { return null; }
  }

  /* ------------------------------ 演示 ------------------------------ */
  function demoStream(onChunk, signal) {
    var full =
      "这是本地预览模式（没有真的调接口）。\n\n部署后我会接到 AMD Radeon 开发者云的模型上，" +
      "由你的 Worker 代理转发，密钥不会出现在网页里。你现在看到的圆角、毛玻璃和暗色适配，就是上线后的样子。";
    return new Promise(function (resolve, reject) {
      var i = 0;
      var timer = setInterval(function () {
        if (signal && signal.aborted) { clearInterval(timer); var e = new Error("aborted"); e.name = "AbortError"; reject(e); return; }
        var n = 1 + Math.floor(Math.random() * 3);
        onChunk(full.slice(i, i + n));
        i += n;
        if (i >= full.length) { clearInterval(timer); resolve(); }
      }, 28);
    });
  }

  /* ------------------------------ 启动 ------------------------------ */
  function boot() {
    ensureHost();
    injectStyle();
    build();
    retryDock(6);
    tuneDock(8);
    observeDock();
    window.addEventListener("load", function () { applyBottom(); observeDock(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && els.panel && els.panel.classList.contains("open")) close();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
