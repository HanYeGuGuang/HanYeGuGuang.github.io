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
 * 部署：
 *  1. Cloudflare 控制台 → Workers & Pages → Create → Worker，粘贴本文件，Deploy
 *     （或在本目录执行 `npx wrangler deploy`）
 *  2. 把 worker 地址（https://xxx.workers.dev）填到 js/auth.js 顶部的 CFG.proxy
 */

const CLIENT_ID = 'Ov23li5s6rwiEFcgz4xJ';           // GitHub OAuth App 的 Client ID
const SCOPE = 'public_repo';                         // 给仓库加星所需的最小权限
const ALLOW_ORIGINS = [
  'https://hanyeguguang.github.io',
  'http://localhost:8000',
  'http://127.0.0.1:8000'
];

const CORS = (origin) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOW_ORIGINS.includes(origin)) return json({ error: 'forbidden_origin' }, 403);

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
