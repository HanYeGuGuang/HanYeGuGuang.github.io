/* Pages Functions
   - /api/ai/*  → 同源 AI 代理（密钥只存在 Pages 环境变量里，前端看不到）
   - /page/...  → 已下线，直接回 404（绕开旧的重写缓存）
   - /ai/ /worker/ /scripts/ /rag/ → 服务端源码与构建脚本，不作为静态资源对外
*/
import { handle as aiHandle } from './ai/ai-proxy.js';

const BLOCKED_PREFIXES = ['/ai/', '/worker/', '/scripts/', '/rag/'];

function notFound() {
  return new Response('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.indexOf('/api/ai/') === 0) {
      return aiHandle(request, env, ctx);
    }

    if (path === '/page' || path.indexOf('/page/') === 0) {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/404.html', { headers: request.headers }));
      const html = await r.text();
      return new Response(html, {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    if (BLOCKED_PREFIXES.some((p) => path === p.slice(0, -1) || path.indexOf(p) === 0)) {
      return notFound();
    }

    return env.ASSETS.fetch(request);
  },
};
