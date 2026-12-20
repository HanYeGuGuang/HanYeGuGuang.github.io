/**
 * GitHub 设备码登录代理（Cloudflare Worker）
 * ------------------------------------------------------------
 * 作用：把 GitHub 的 /login/device/code 与 /login/oauth/access_token
 *      两个接口转发一次并补上 CORS 头，让纯静态站点（GitHub Pages）
 *      能在浏览器里完成 GitHub 授权登录。
 *
 * 不含任何密钥：设备码流程只需要 client_id，不需要 client_secret。
 *
 * 安全约束：
 *  - 只接受允许来源（Origin）的请求，其余直接 403（浏览器之外的脚本通常不带 Origin，同样拒绝）
 *  - 只转发白名单字段：/device/code 不接受任何客户端参数，scope 由服务端固定；
 *    /device/token 只接受 device_code
 *  - 可选：绑定 Workers Rate Limiting（见 wrangler.toml 里被注释的 [[unsafe.bindings]]），自动按 IP 限流
 *
 * 自建账号（注册 / 登录）：
 *  - 邮箱验证码：配置了 SMTP_USER + SMTP_PASS 后，注册需先 /account/register/code 发验证码（经 SMTP_HOST:465 发送，默认 smtp.gmail.com）
 *  - 路径 /account/config|register/code|register|login|login2fa|me|logout 与 /account/2fa/setup|enable|disable
 *  - 注册用「用户名 + 邮箱 + 密码」，登录可用邮箱或用户名；邮箱目前不做验证邮件（需要邮件服务商时再接）
 *  - 可选两步验证：TOTP（Authenticator 类 App）+ 8 个一次性恢复码；开启后登录要多一步输入动态码
 *  - 数据存在 Workers KV（绑定名 ACCOUNTS）：密码用 PBKDF2-SHA256 + 随机盐哈希，不存明文
 *  - 会话令牌随机生成，KV 里只存其 SHA-256，30 天过期；同一用户名连续失败 8 次锁定 15 分钟
 *  - 未绑定 ACCOUNTS 时账号接口返回 503（accounts_disabled），GitHub 登录不受影响
 *  - 创建 KV：`npx wrangler kv namespace create ACCOUNTS`，把返回的 id 填进 wrangler.toml
 *
 * 部署：
 *  1. Cloudflare 控制台 → Workers & Pages → Create → Worker，粘贴本文件，Deploy
 *     （或在本目录执行 `npx wrangler deploy`）
 *  2. 把 worker 地址（https://xxx.workers.dev）填到 js/auth.js 顶部的 CFG.proxy
 */

const CLIENT_ID = 'Ov23li5s6rwiEFcgz4xJ';           // GitHub OAuth App 的 Client ID
const SCOPE = 'public_repo';                         // 给仓库加星所需的最小权限
const ALLOW_ORIGINS = [
  'https://hanyeguguang.github.io',      // GitHub Pages 主站
  'https://hanyeguguang.pages.dev',      // Cloudflare Pages（同内容镜像）
  'https://hanyeguguang.ccwu.cc',        // 自有域名（apex）
  'https://www.hanyeguguang.ccwu.cc',    // 自有域名（www）
  'http://localhost:8000',
  'http://127.0.0.1:8000'
];
// Pages 的预览部署形如 https://<hash>.hanyeguguang.pages.dev，一并放行
const isAllowedOrigin = (o) =>
  ALLOW_ORIGINS.includes(o) || /^https:\/\/[a-z0-9-]+\.hanyeguguang\.pages\.dev$/.test(o);

const CORS = (origin) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
});

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      origin ? CORS(origin) : {}
    )
  });
}

/* ---------- 自建账号：邮箱/用户名 + 密码，可选 TOTP 两步验证 ---------- */
const enc = new TextEncoder();
const SESSION_TTL = 30 * 24 * 3600;
const MAX_FAILS = 8, LOCK_SECONDS = 900;
const ISSUER = '寒夜孤光';

const hex = (buf) => Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
async function sha256hex(str) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(str))); }
async function pbkdf2(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const NAME_RE = /^[A-Za-z0-9_一-龥]{2,16}$/;
const MAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const normName = (n) => (typeof n === 'string' ? n.normalize('NFKC').trim() : '');
const normMail = (m) => (typeof m === 'string' ? m.normalize('NFKC').trim().toLowerCase() : '');
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

/* TOTP（RFC 6238，HMAC-SHA1，6 位，30 秒；与 Google/Microsoft Authenticator、1Password 等通用） */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(bytes) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) {
    val = ((val << 8) | b) & 0xfffff; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32dec(str) {
  let bits = 0, val = 0; const out = [];
  for (const c of str) {
    const i = B32.indexOf(c); if (i < 0) continue;
    val = ((val << 5) | i) & 0xfffff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function hotp(secretBytes, counter) {
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const buf = new ArrayBuffer(8), dv = new DataView(buf);
  dv.setUint32(0, Math.floor(counter / 4294967296)); dv.setUint32(4, counter >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, buf));
  const o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, '0');
}
/* 校验通过返回该验证码对应的时间步（用于防重放），失败返回 0；允许前后各 1 步的时钟误差 */
async function totpCheck(secret, code, lastStep) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return 0;
  const now = Math.floor(Date.now() / 30000), sb = b32dec(secret);
  for (const d of [0, -1, 1]) {
    const st = now + d;
    if (st <= (lastStep || 0)) continue;
    if (safeEq(await hotp(sb, st), code)) return st;
  }
  return 0;
}
const RC_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
function newRecoveryCode() {
  const r = rand(8); let s = '';
  for (let i = 0; i < 8; i++) { s += RC_ALPHA[r[i] % RC_ALPHA.length]; if (i === 3) s += '-'; }
  return s;
}

/* ---------- 邮件（SMTP over TLS，Worker TCP socket）：发送邮箱验证码 ----------
 * 需要：wrangler.toml [vars] 里的 SMTP_USER（发件邮箱），以及用 `wrangler secret put SMTP_PASS` 设置的邮箱「应用专用密码 / 授权码」。
 * 没设置 SMTP_PASS 时注册直接 503 mail_disabled（不会跳过验证码）。可用 GET /account/mail-check 自检发件配置。 */
const mailOn = (env) => !!(env.SMTP_USER && env.SMTP_PASS);
const b64 = (str) => btoa(String.fromCharCode.apply(null, Array.from(enc.encode(str))));
async function sendMail(env, to, subject, text, probe) {
  const connect = env.SMTP_CONNECT || (await import('cloudflare:sockets')).connect;   // SMTP_CONNECT 仅供测试注入
  const host = env.SMTP_HOST || 'smtp.gmail.com', user = env.SMTP_USER;
  const sock = connect({ hostname: host, port: 465 }, { secureTransport: 'on', allowHalfOpen: false });
  const writer = sock.writable.getWriter(), reader = sock.readable.getReader();
  const dec = new TextDecoder(); let buf = '';
  const send = (line) => writer.write(enc.encode(line + '\r\n'));
  async function reply() {
    for (;;) {
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3}( |$)/.test(lines[i])) {
          buf = lines.slice(i + 1).join('\r\n');
          return { code: parseInt(lines[i].slice(0, 3), 10), text: lines.slice(0, i + 1).join(' ') };
        }
      }
      const r = await reader.read();
      if (r.done) throw new Error('smtp_closed');
      buf += dec.decode(r.value, { stream: true });
    }
  }
  async function expect(ok, cmd) {
    if (cmd !== undefined) await send(cmd);
    const r = await reply();
    if (ok.indexOf(r.code) < 0) throw new Error('smtp_' + r.code);
    return r;
  }
  const body = b64(text).replace(/(.{76})/g, '$1\r\n');
  const msg = [
    'From: =?UTF-8?B?' + b64(ISSUER) + '?= <' + user + '>',
    'To: <' + to + '>',
    'Subject: =?UTF-8?B?' + b64(subject) + '?=',
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + hex(rand(12)) + '@' + user.split('@')[1] + '>',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body
  ].join('\r\n');
  const run = (async () => {
    try {
      await expect([220]);
      await expect([250], 'EHLO hanyeguguang');
      await expect([334], 'AUTH LOGIN');
      await expect([334], b64(user));
      await expect([235], b64(env.SMTP_PASS));
      if (probe) { try { await send('QUIT'); } catch (e) {} return; }
      await expect([250], 'MAIL FROM:<' + user + '>');
      await expect([250, 251], 'RCPT TO:<' + to + '>');
      await expect([354], 'DATA');
      await expect([250], msg + '\r\n.');
      try { await send('QUIT'); } catch (e) {}
    } finally { try { sock.close(); } catch (e) {} }
  })();
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('smtp_timeout')), 15000); });
  try { await Promise.race([run, timeout]); } finally { clearTimeout(timer); }
}
function code6() {
  for (;;) {                                   // 拒绝采样，避免取模偏差
    const n = new DataView(rand(4).buffer).getUint32(0);
    if (n < 4294000000) return String(n % 1000000).padStart(6, '0');
  }
}
const CODE_TTL = 600, CODE_COOLDOWN = 60, CODE_TRIES = 5, IP_HOURLY = 10;

const kvGetJSON = (env, k) => env.ACCOUNTS.get(k, 'json');
const kvPutJSON = (env, k, v, opt) => env.ACCOUNTS.put(k, JSON.stringify(v), opt);
async function locked(env, fkey) { return parseInt((await env.ACCOUNTS.get(fkey)) || '0', 10) >= MAX_FAILS; }
async function bump(env, fkey) {
  const n = parseInt((await env.ACCOUNTS.get(fkey)) || '0', 10) + 1;
  await env.ACCOUNTS.put(fkey, String(n), { expirationTtl: LOCK_SECONDS });
}

async function newSession(env, display) {
  const token = hex(rand(32));
  await kvPutJSON(env, 's:' + (await sha256hex(token)), { name: display }, { expirationTtl: SESSION_TTL });
  return token;
}
function bearer(request) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1] : '';
}
/* 会话 → 用户记录；失败返回 null */
async function authed(request, env) {
  const token = bearer(request);
  if (!token) return null;
  const skey = 's:' + (await sha256hex(token));
  const sess = await kvGetJSON(env, skey);
  if (!sess) return null;
  const ukey = 'u:' + sess.name.toLowerCase();
  const rec = await kvGetJSON(env, ukey);
  if (!rec) return null;
  return { skey, ukey, rec, id: sess.name.toLowerCase() };
}
/* 密码校验（用户不存在时也做一次哈希，抹平响应时间差） */
async function checkPassword(rec, pw) {
  const hash = await pbkdf2(pw, rec ? unhex(rec.salt) : new Uint8Array(16));
  return !!rec && safeEq(hash, rec.hash);
}
const okPw = (pw) => typeof pw === 'string' && pw.length >= 8 && pw.length <= 64;

async function account(path, request, env, origin) {
  if (!env.ACCOUNTS) return json({ error: 'accounts_disabled' }, 503, origin);
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  if (!body || typeof body !== 'object') body = {};
  const err = (code, status) => json({ error: code }, status || 400, origin);

  /* ---- 是否启用了邮箱验证码（前端据此显示验证码输入框） ---- */
  if (path === '/account/config') return json({ email_verify: mailOn(env) }, 200, origin);

  /* ---- 发件配置自检：只登录 SMTP，不发信。正常返回 {"smtp":"ok"} ---- */
  if (path === '/account/mail-check') {
    if (!mailOn(env)) return json({ smtp: 'off', host: env.SMTP_HOST || 'smtp.gmail.com', user: env.SMTP_USER || '' }, 200, origin);
    try {
      await sendMail(env, '', '', '', true);
      return json({ smtp: 'ok', host: env.SMTP_HOST || 'smtp.gmail.com', user: env.SMTP_USER }, 200, origin);
    } catch (e) {
      return json({ smtp: 'fail', host: env.SMTP_HOST || 'smtp.gmail.com', user: env.SMTP_USER, reason: String(e && e.message || e) }, 200, origin);
    }
  }

  /* ---- 发送注册验证码 ---- */
  if (path === '/account/register/code') {
    if (!mailOn(env)) return err('mail_disabled', 503);
    const email = normMail(body.email);
    if (email.length > 254 || !MAIL_RE.test(email)) return err('bad_email');
    if (await env.ACCOUNTS.get('e:' + email)) return err('email_taken', 409);
    if (await env.ACCOUNTS.get('vc:' + email)) return err('too_fast', 429);
    const ikey = 'vi:' + (request.headers.get('CF-Connecting-IP') || 'anon');
    const used = parseInt((await env.ACCOUNTS.get(ikey)) || '0', 10);
    if (used >= IP_HOURLY) return err('rate_limited', 429);
    const code = code6();
    await kvPutJSON(env, 'v:' + email, { hash: await sha256hex(code + ':' + email), tries: 0 }, { expirationTtl: CODE_TTL });
    await env.ACCOUNTS.put('vc:' + email, '1', { expirationTtl: CODE_COOLDOWN });
    await env.ACCOUNTS.put(ikey, String(used + 1), { expirationTtl: 3600 });
    try {
      await sendMail(env, email, ISSUER + ' 注册验证码：' + code,
        '你的注册验证码是：' + code + '\r\n\r\n验证码 10 分钟内有效，请勿告诉他人。\r\n如果这不是你本人的操作，请忽略这封邮件。');
    } catch (e) {
      await env.ACCOUNTS.delete('v:' + email); await env.ACCOUNTS.delete('vc:' + email);
      return err('mail_failed', 502);
    }
    return json({ ok: true, cooldown: CODE_COOLDOWN }, 200, origin);
  }

  /* ---- 注册 ---- */
  if (path === '/account/register') {
    if (!mailOn(env)) return err('mail_disabled', 503);   // 注册必须经过邮箱验证码
    const display = normName(body.username), email = normMail(body.email), pw = body.password;
    if (!NAME_RE.test(display)) return err('bad_username');
    if (email.length > 254 || !MAIL_RE.test(email)) return err('bad_email');
    if (!okPw(pw)) return err('bad_password');
    const id = display.toLowerCase();
    if (await env.ACCOUNTS.get('u:' + id)) return err('username_taken', 409);
    if (await env.ACCOUNTS.get('e:' + email)) return err('email_taken', 409);
    {                                          // 必须带正确的邮箱验证码
      const vkey = 'v:' + email, v = await kvGetJSON(env, vkey);
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!v || !/^\d{6}$/.test(code)) return err('bad_code');
      if (!safeEq(await sha256hex(code + ':' + email), v.hash)) {
        if (++v.tries >= CODE_TRIES) await env.ACCOUNTS.delete(vkey);
        else await kvPutJSON(env, vkey, v, { expirationTtl: CODE_TTL });
        return err('bad_code');
      }
      await env.ACCOUNTS.delete(vkey);
    }
    const salt = rand(16);
    await kvPutJSON(env, 'u:' + id, { name: display, email, salt: hex(salt), hash: await pbkdf2(pw, salt), created: Date.now() });
    await env.ACCOUNTS.put('e:' + email, id);
    return json({ token: await newSession(env, display), username: display, email, mfa: false }, 200, origin);
  }

  /* ---- 登录第一步：邮箱或用户名 + 密码 ---- */
  if (path === '/account/login') {
    const typed = normName(body.username).toLowerCase(), pw = body.password;
    if (!typed || typed.length > 254 || typeof pw !== 'string' || pw.length > 128) return err('invalid_credentials', 401);
    const fkey = 'f:' + typed;
    if (await locked(env, fkey)) return err('locked', 429);
    let id = typed;
    if (typed.indexOf('@') > -1) id = (await env.ACCOUNTS.get('e:' + typed)) || '';
    const rec = id ? await kvGetJSON(env, 'u:' + id) : null;
    if (!(await checkPassword(rec, pw))) { await bump(env, fkey); return err('invalid_credentials', 401); }
    await env.ACCOUNTS.delete(fkey);
    if (rec.totp) {
      const ticket = hex(rand(32));
      await kvPutJSON(env, 'm:' + (await sha256hex(ticket)), { id, tries: 0 }, { expirationTtl: 300 });
      return json({ mfa: true, ticket }, 200, origin);
    }
    return json({ token: await newSession(env, rec.name), username: rec.name, email: rec.email || '', mfa: false }, 200, origin);
  }

  /* ---- 登录第二步：验证器动态码 或 恢复码 ---- */
  if (path === '/account/login2fa') {
    const ticket = body.ticket, code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
    if (typeof ticket !== 'string' || !/^[0-9a-f]{64}$/.test(ticket)) return err('bad_code', 401);
    const mkey = 'm:' + (await sha256hex(ticket));
    const t = await kvGetJSON(env, mkey);
    if (!t) return err('ticket_expired', 401);
    const ukey = 'u:' + t.id, rec = await kvGetJSON(env, ukey);
    if (!rec || !rec.totp) { await env.ACCOUNTS.delete(mkey); return err('ticket_expired', 401); }
    let good = false;
    if (/^\d{6}$/.test(code)) {
      const st = await totpCheck(rec.totp.secret, code, rec.totp.last);
      if (st) { rec.totp.last = st; good = true; }
    } else if (/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(code)) {
      const h = await sha256hex(code), i = (rec.recovery || []).indexOf(h);
      if (i > -1) { rec.recovery.splice(i, 1); good = true; }
    }
    if (!good) {
      t.tries++;
      if (t.tries >= 5) { await env.ACCOUNTS.delete(mkey); return err('ticket_expired', 401); }
      await kvPutJSON(env, mkey, t, { expirationTtl: 300 });
      return err('bad_code', 401);
    }
    await kvPutJSON(env, ukey, rec);
    await env.ACCOUNTS.delete(mkey);
    return json({ token: await newSession(env, rec.name), username: rec.name, email: rec.email || '', mfa: true }, 200, origin);
  }

  /* ---- 以下都需要已登录 ---- */
  const a = await authed(request, env);
  if (!a) return err('unauthorized', 401);
  const rec = a.rec;

  if (path === '/account/logout') { await env.ACCOUNTS.delete(a.skey); return json({ ok: true }, 200, origin); }
  if (path === '/account/me') {
    return json({ username: rec.name, email: rec.email || '', mfa: !!rec.totp, recovery_left: (rec.recovery || []).length }, 200, origin);
  }

  /* 开启两步验证：先 setup 拿密钥（扫码），再 enable 提交一个动态码确认 */
  if (path === '/account/2fa/setup') {
    if (rec.totp) return err('already_enabled', 409);
    const secret = b32enc(rand(20));
    rec.pending = secret;
    await kvPutJSON(env, a.ukey, rec);
    const label = encodeURIComponent(ISSUER + ':' + (rec.email || rec.name));
    const uri = 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(ISSUER) + '&algorithm=SHA1&digits=6&period=30';
    return json({ secret, uri }, 200, origin);
  }
  if (path === '/account/2fa/enable') {
    if (rec.totp) return err('already_enabled', 409);
    if (!rec.pending) return err('no_pending');
    const fkey = 'f2:' + a.id;
    if (await locked(env, fkey)) return err('locked', 429);
    const st = await totpCheck(rec.pending, typeof body.code === 'string' ? body.code.trim() : '', 0);
    if (!st) { await bump(env, fkey); return err('bad_code'); }
    const codes = []; for (let i = 0; i < 8; i++) codes.push(newRecoveryCode());
    rec.totp = { secret: rec.pending, last: st };
    rec.recovery = await Promise.all(codes.map(sha256hex));
    delete rec.pending;
    await kvPutJSON(env, a.ukey, rec);
    await env.ACCOUNTS.delete(fkey);
    return json({ codes }, 200, origin);
  }
  if (path === '/account/2fa/disable') {
    if (!rec.totp) return err('not_enabled', 409);
    const fkey = 'f2:' + a.id;
    if (await locked(env, fkey)) return err('locked', 429);
    const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
    let good = false;
    if (typeof body.password === 'string' && body.password.length <= 128 && (await checkPassword(rec, body.password))) {
      if (/^\d{6}$/.test(code)) good = !!(await totpCheck(rec.totp.secret, code, rec.totp.last));
      else good = (rec.recovery || []).indexOf(await sha256hex(code)) > -1;
    }
    if (!good) { await bump(env, fkey); return err('invalid_credentials', 401); }
    delete rec.totp; delete rec.recovery;
    await kvPutJSON(env, a.ukey, rec);
    await env.ACCOUNTS.delete(fkey);
    return json({ ok: true }, 200, origin);
  }
  return err('not_found', 404);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!isAllowedOrigin(origin)) return json({ error: 'forbidden_origin' }, 403);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS(origin) });
    }
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);

    // 可选限流（需要在 wrangler.toml 里绑定 RATE_LIMITER）
    if (env && env.RATE_LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') || 'anon';
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return json({ error: 'rate_limited' }, 429, origin);
    }

    const url = new URL(request.url);
    if (url.pathname.indexOf('/account/') === 0) return account(url.pathname, request, env, origin);
    let target, payload;

    if (url.pathname === '/device/code') {
      target = 'https://github.com/login/device/code';
      payload = { client_id: CLIENT_ID, scope: SCOPE };
    } else if (url.pathname === '/device/token') {
      let body;
      try { body = await request.json(); } catch (e) { return json({ error: 'bad_request' }, 400, origin); }
      const code = body && body.device_code;
      if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(code)) {
        return json({ error: 'bad_request' }, 400, origin);
      }
      target = 'https://github.com/login/oauth/access_token';
      payload = {
        client_id: CLIENT_ID,
        device_code: code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      };
    } else {
      return json({ error: 'not_found' }, 404, origin);
    }

    let resp;
    try {
      resp = await fetch(target, {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      return json({ error: 'upstream_unreachable' }, 502, origin);
    }
    const text = await resp.text();

    // 原样透传 GitHub 的 JSON（含 error / interval / access_token 等字段）
    return new Response(text, {
      status: resp.status,
      headers: Object.assign(
        { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        CORS(origin)
      )
    });
  }
};
