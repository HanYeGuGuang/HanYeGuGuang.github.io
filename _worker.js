/* Pages Functions：/page/... 已下线，直接回 404（绕开旧的重写缓存）
   另：/api/ai/* 交给同源 AI 代理（密钥只在 Pages 环境变量里，前端看不到） */
import { handle as aiHandle } from './ai/ai-proxy.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/ai/')) {
      return aiHandle(request, env, ctx);
    }

    if (url.pathname === '/page' || url.pathname.indexOf('/page/') === 0) {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/404.html', { headers: request.headers }));
      const html = await r.text();
      return new Response(html, {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
