# 寒夜孤光的个人博客

<https://hanyeguguang.github.io/> —— 纯静态站点，部署在 GitHub Pages，无构建步骤。

## 目录

| 路径 | 说明 |
| --- | --- |
| `index.html` | 主页（结构与文案） |
| `style.css` | 全站样式 |
| `cookies.html` | Cookie 与隐私声明（独立页面，提示条、隐私说明、页脚都指向它） |
| `assets/friends/` | 友链头像（`#friends` 区块） |
| `js/ui.js` | 公共工具（轻提示、复制、焦点管理）、二维码弹窗、点击复制 |
| `js/qr.js` | 浏览器端二维码生成（两步验证绑定用，来源与许可见文件头和 `qr.LICENSE.txt`） |
| `js/auth.js` | 自建账号（邮箱/用户名 + 密码 + 两步验证）、GitHub 登录（设备码 / 令牌）、Star 数缓存与加星 |
| `js/player.js` | 音乐播放器与歌词（歌单启动时从 `playlist.json` 或远端 `PLAYLIST_API` 拉取，本地 `LIST` 作兜底） |
| `js/ip.js` | IP 查询（点击后才请求第三方接口） |
| `js/spy.js` | 顶栏滚动高亮 |
| `js/cookie.js` | Cookie 同意提示（右下角小气泡）：只在没写过 `hg_consent` 时弹出，选择结果存 cookie（180 天）；页脚「Cookie 设置」可重新选择 |
| `worker/` | Cloudflare Worker：设备码登录代理，独立部署，见 `worker/worker.js` 顶部说明 |
| `ip-please/` | IP, PLEASE 小游戏镜像（原作者 ctnyanya，MIT），独立的 LICENSE |
| `ipo-please/` | IPO, PLEASE · 请出示资金证明 小游戏镜像（IP, PLEASE 续作，原作者 ctnyanya，MIT），独立的 LICENSE |
| `scripts/check_html.py` | HTML 标签配对、重复 id、本地资源引用检查（`/` 开头的绝对路径按仓库根解析） |
|  `scripts/check_csp.sh` | 严格 CSP 防回流：只允许 `<script src="…" defer></script>`，禁止内联事件 |
| `stars.json` | 由 `.github/workflows/stars.yml` 每天检查并按需更新的 Star 数；页面优先读它，缺失或失败时才直连 GitHub API |

## 本地预览

```bash
python3 -m http.server 8000   # 然后打开 http://localhost:8000
```

`localhost:8000` 已在 Worker 的来源白名单里，可直接测试 GitHub 登录。

## 修改提示

- **加歌**：把音频放进 `music/`，在 `js/player.js` 的 `LIST` 里加一行；同名 `.m4a/.jpg/.lrc` 自动关联。
- **更换账号服务地址**：改 `js/auth.js` 顶部 `CFG.proxy`（主用）和 `CFG.fallback`（备用，可留空），同时在 `index.html` 的 CSP（`connect-src`）里加上对应域名。主用地址请求失败会自动回退备用，并把可用的那个记在本页会话里。
- **地址分工**：账号接口在 `https://api.hanyeguguang.ccwu.cc`（Worker 自定义域，DNS 是 `AAAA 100::` + 代理）；`hanyeguguang.ccwu.cc` 与 `www.` 是 Cloudflare Pages 的站点，WAF 上挂了 JS Challenge，只能看网页，不能当 API 调。换域名时别把这两者弄混。
- **接 Cloudflare 自定义域时注意**：如果域名挂在 Cloudflare 代理后面并开了 Managed Challenge / Bot Fight，`/account/*`、`/device/*` 这类 XHR 会被挑战页拦掉（连 OPTIONS 预检都返回 403，且不带 CORS 头）。需要给这些路径配 WAF 跳过规则，并让源站返回 `Access-Control-Allow-Origin: https://hanyeguguang.github.io`。
- **新增第三方接口**：站点启用了严格 CSP（`<meta http-equiv="Content-Security-Policy">`），新域名必须加进 `connect-src` / `img-src`。
- **检查**：`for f in js/*.js; do node --check $f; done && python3 scripts/check_html.py index.html 404.html cookies.html ip-please/index.html ipo-please/index.html && bash scripts/check_csp.sh index.html 404.html cookies.html && npx html-validate@8 index.html 404.html`

## 许可

保留所有权利，见 `LICENSE`：除正常浏览、本地学习查看与法律允许的合理使用外，任何使用（转载、复用代码、镜像、二次开发、商用）都需先取得作者书面同意。`ip-please/`、`ipo-please/` 沿用其原作者许可；`music/` 内素材版权归原权利人。

## 自建账号（注册 / 登录）

账号接口由 `worker/worker.js` 提供（`/account/register|login|login2fa|me|logout`、`/account/2fa/setup|enable|disable`），数据存在 Cloudflare KV。注册用「用户名 + 邮箱 + 密码」，登录可填邮箱或用户名。**注册必须先通过邮箱验证码**：没配发件邮箱（`SMTP_PASS` 缺失）时注册接口直接返回 503 `mail_disabled`，前端也会把「发送验证码」和「注册」置灰并提示原因（见下一节）。两步验证为标准 TOTP（Google/Microsoft Authenticator、1Password 等通用），启用时给 8 个一次性恢复码；验证码带防重放，单个登录票据最多试 5 次。

1. `cd worker && npx wrangler kv namespace create ACCOUNTS`，把输出的 `id` 填进 `wrangler.toml` 里被注释的 `[[kv_namespaces]]` 并取消注释。
2. `npx wrangler deploy`。未绑定 KV 时账号接口返回 503，页面会提示「账号服务暂未开启」，GitHub 登录不受影响。
3. 密码用 PBKDF2-SHA256 + 随机盐存储；会话令牌 30 天过期；同一用户名连续输错 8 次锁定 15 分钟。建议同时启用 `wrangler.toml` 里的 IP 限流。
4. 给仓库加星仍然需要 GitHub 令牌；仅用站内账号登录的用户点 ★ 时会被引导去绑定 GitHub。

### 邮箱验证码（发件邮箱：leyitian3553956350@gmail.com）

Worker 通过 `smtp.gmail.com:465`（TLS）直接发信，不依赖第三方邮件服务。

1. Google 账号需先开启「两步验证」，然后到 <https://myaccount.google.com/apppasswords> 创建一个**应用专用密码**（16 位，不是 Gmail 登录密码）。
2. 应用专用密码只放在 Cloudflare 密钥里，**不要写进代码或仓库**：`cd worker && npx wrangler secret put SMTP_PASS`（粘贴那 16 位，空格可去掉）。发件地址 `SMTP_USER` 与服务器 `SMTP_HOST` 已写在 `wrangler.toml` 的 `[vars]`。
3. `npx wrangler deploy`。**没设置 `SMTP_PASS` 时注册会被直接拒绝**（接口返回 503 `mail_disabled`，页面上「发送验证码」和「注册」置灰并提示原因），这是刻意的：注册必须经过邮箱验证码。
4. 自检：浏览器打开 `https://gh-login.hanyeguguang.workers.dev/account/mail-check`，只做 SMTP 登录不发信。`{"smtp":"ok"}` 表示发件配置可用；`{"smtp":"off"}` 是缺 `SMTP_USER`/`SMTP_PASS`；`{"smtp":"fail","reason":"smtp_535"}` 是应用专用密码不对（`smtp_timeout` 则是 465 端口不通）。

### 不开命令行也能配（Cloudflare 控制台）

1. Cloudflare → Workers & Pages → `gh-login` → **Settings → Variables and Secrets**：确认有明文变量 `SMTP_USER`、`SMTP_HOST`；再加一条 **Secret**，名字 `SMTP_PASS`，值是邮箱应用专用密码。
2. 同一页面 → **Edit code / Quick edit**：把仓库里的 `worker/worker.js` 整个粘进去 → Deploy。控制台只改了变量不会自动带上新代码。
3. 刷新 `https://gh-login.hanyeguguang.workers.dev/account/mail-check` 看是否 `smtp: ok`。
4. 若换邮箱：`SMTP_USER` / `SMTP_HOST` 一起改（126 用 `smtp.126.com`，授权码在 126 邮箱「设置 → POP3/SMTP/IMAP」里生成）。
5. 防滥用：同一邮箱 60 秒内只能发一次；同一 IP 每小时最多发 10 封；验证码 10 分钟有效，输错 5 次作废。Gmail 个人账号每天发信上限约 500 封，博客量级足够。
6. 想换回 126 邮箱：把 `SMTP_USER` / `SMTP_HOST` 改成 `xcnahida@126.com` / `smtp.126.com`，`SMTP_PASS` 换成 126 的客户端授权码。

## 部署顺序（改动登录相关代码时）

1. 先部署 Worker：`cd worker && npx wrangler deploy`（改仓库文件**不会**更新 Cloudflare 上已部署的 `gh-login`）。
2. 再推送前端。新前端配旧 Worker 时，Worker 不会补 `scope`，OAuth 令牌加星仍会失败。
3. Worker 的来源白名单（`ALLOW_ORIGINS`）含 `hanyeguguang.github.io`、`hanyeguguang.pages.dev`（及任意 `*.hanyeguguang.pages.dev` 预览域）、`hanyeguguang.ccwu.cc`、`www.hanyeguguang.ccwu.cc` 与本地 `localhost:8000`；换新域名要加进去，否则会拿到 403 `forbidden_origin`。
4. 部署后手动走一遍：登录 → 给任意仓库加星 → 取消 → 退出。

## 关于 404.html

`404.html` 使用 `/style.css`、`/favicon.png` 这类**绝对路径**，这是有意的：GitHub Pages 会在任意缺失路径（如 `/a/b/c`）下返回它，相对路径会解析错。前提是站点部署在域名根（本仓库即 `hanyeguguang.github.io`）。若改成项目站（`user.github.io/repo/`），需把前缀改为 `/repo/`。

## Star 数的显示逻辑

1. 先读本地缓存（1 小时）→ 2. 读站内 `stars.json` → 3. 直连 GitHub API。
全部失败时显示 “–”，按钮会带 `data-state="error"`（虚线边框）和悬停提示，写明原因（如限流恢复时间）；显示的是缓存旧值时为 `data-state="stale"`。
首次启用：到 GitHub → Actions → `stars` → Run workflow 手动跑一次，生成第一份 `stars.json`。

`stars.json` 的更新策略：`stars` 工作流每天检查一次，**只有数字变了、或 `updated` 已超过 6 天（心跳）才提交**，所以平时没有无意义提交，数字变化最迟次日落盘。页面把 `updated` 超过 8 天（或缺失）视为陈旧——这意味着工作流已经停了——此时改为优先走 API；API 也失败时仍显示静态值，但标为 `data-state="stale"` 并在提示里写明更新时间。心跳提交同时让仓库保持活跃，避免 60 天无活动被 GitHub 停用定时任务。`stars` 任务带 `repository_owner` 守卫，fork 后不会运行。

关于发布：**用内置 `GITHUB_TOKEN` 推送的提交不会触发 Pages 构建**（GitHub 为防止递归，规定 `GITHUB_TOKEN` 产生的事件不新建 workflow 运行；而 Pages 的构建自 2021 年起本身就是 `pages build and deployment` 这个 workflow）。所以 `stars.yml` 在提交之后会显式调用 `POST /repos/{owner}/{repo}/pages/builds` 触发一次重建，为此申请了 `pages: write` 权限。

若这一步报 403/404，按顺序检查：仓库 Settings → Pages 是否已经启用并在用分支发布；workflow 顶部 `permissions` 是否包含 `pages: write`；组织策略是否禁止该权限。实在不行可以退到两个替代方案：把推送改用个人访问令牌（fine-grained token，Contents: Read/Write），或干脆删掉 `stars` workflow、让页面只走 API + 缓存 + 失败提示。

验证方法：跑完 workflow 后打开 `https://hanyeguguang.github.io/stars.json`，看 `updated` 字段是否变成刚才的时间（Pages 有 `cache-control: max-age=600`，必要时加随机 query）。

## 点击特效

首页的点击爆发 / 鼠标拖尾效果来自 [VanillaNahida/BA-Spark-Cursor](https://github.com/VanillaNahida/BA-Spark-Cursor)（GPL-3.0），粒子逻辑源自 [DoomVoss/BASpark](https://github.com/DoomVoss/BASpark)。代码以 `js/spark.js` 自托管（不走 CDN，符合页面 `script-src 'self'` 的 CSP），`#sparkCanvas` 的定位样式写在 `style.css` 末尾。

鼠标指针同样来自该仓库的 `BlueArchiveCursor`（`makipom/BlueArchive-Cursors`）：4 个素材放在 `assets/cursor/`，规则追加在 `style.css` 末尾——全站铺 `millennium_base`，链接/按钮/播放器/星标切 `millennium_link`，输入框保留原生文本光标。优先用 `.cur`（含 32/48/64 三种尺寸，高分屏清晰、热点内置），后面串了同名 `.png` 作兜底：Firefox 在非 Windows 上不认 `.cur`，会落到 PNG。

与上游的唯一差异：系统开启「减弱动态效果」（`prefers-reduced-motion: reduce`）时不初始化特效；同时 CSS 里直接隐藏了画布。想调颜色可以在 `js/spark.js` 末尾调用 `window.updateColor('45,175,255')`，可调缩放/速度的接口是 `window.updateEffectSettings(scale, opacity, trailSpeed, clickSpeed)`。

## 播放器与歌单接口

播放器的歌单不再是写死在 `js/player.js` 里的数组，而是启动时向 `PLAYLIST_API` 拉一份 **MetingJS 兼容**的歌单 JSON。默认值是同站的 `playlist.json`（结构参照 [custom-meting-api](https://github.com/VanillaNahida/custom-meting-api) 的 `/api/playlist`）：

```json
{ "success": true, "period": "daytime", "folder": "daytime",
  "data": [ { "name": "曲名", "artist": "歌手", "url": "音乐直链", "pic": "封面", "lrc": "歌词" } ] }
```

播放器对这三个字段都比较宽容：`url` 没有扩展名也按可播处理（接口常见 `/api/song?id=1` 这种直链）；`lrc` 既可以是 `.lrc` 地址，也可以是歌词正文，正文会直接解析不再多发请求；`pic` 为空时退回默认封面。拉取失败就静默退回 `js/player.js` 里那份本地歌单，用户无感。

想换成自己跑的 custom-meting-api：

1. 把仓库丢到一台能常驻 Node 的机器（VPS / 家宽 NAS），`npm install` → 复制 `.env` → 改 `EXTERNAL_URL` 和端口 → `./cma.sh start`；歌丢进 `playlist/daytime` 和 `playlist/night`，它会按服务器时间自动切换日夜歌单。
2. 把 `js/player.js` 顶部的 `PLAYLIST_API` 改成 `https://<你的域名>/api/playlist`。
3. 同时在 `index.html` 的 CSP `connect-src` 里加上这个域名，否则请求会被浏览器的 CSP 直接拦掉。
4. 若接口域和站点不同源，`pic` 是外链封面时还要把域名加进 `img-src`。

GitHub Pages 只能托管静态文件，跑不了这个 Node 服务（它要读本地文件系统扫歌、提取内嵌封面），所以接口要么自己部署，要么继续用仓库里的静态 `playlist.json`。
