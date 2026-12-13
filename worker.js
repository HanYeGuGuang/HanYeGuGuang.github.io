/**
 * GitHub 设备码登录代理（Cloudflare Worker）
 * ------------------------------------------------------------
 * 作用：把 GitHub 的 /login/device/code 与 /login/oauth/access_token
 *      两个接口转发一次并补上 CORS 头，让纯静态站点（GitHub Pages）
 *      能在浏览器里完成 GitHub 授权登录。
 *
 * 不含任何密钥：设备码流程只需要 client_id，不需要 client_secret。
 *
 * 用法：
 *  1. Cloudflare 控制台 → Workers & Pages → Create → Worker，粘贴本文件，Deploy
 *  2. 把 worker 地址（https://xxx.workers.dev）填到站点脚本顶部的 CFG.proxy
 */

const CLIENT_ID = 'Ov23li5s6rwiEFcgz4xJ';           // GitHub OAuth App 的 Client ID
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
      CORS(origin)
    )
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOW_ORIGINS.includes(origin) ? origin : ALLOW_ORIGINS[0];

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS(allowed) });
    }
    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, allowed);
    }

    const url = new URL(request.url);
    let target;
    if (url.pathname === '/device/code') {
      target = 'https://github.com/login/device/code';
    } else if (url.pathname === '/device/token') {
      target = 'https://github.com/login/oauth/access_token';
    } else {
      return json({ error: 'not_found' }, 404, allowed);
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: 'bad_request' }, 400, allowed);
    }
    body.client_id = CLIENT_ID;                       // 固定 client_id，避免被冒用
    if (url.pathname === '/device/token') body.grant_type = 'urn:ietf:params:oauth:grant-type:device_code';

    const resp = await fetch(target, {
      method: 'POST',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const text = await resp.text();

    // 原样透传 GitHub 的 JSON（含 error / interval / access_token 等字段）
    return new Response(text, {
      status: resp.status,
      headers: Object.assign(
        { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        CORS(allowed)
      )
    });
  }
};