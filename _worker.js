/* Pages Functions：/page/... 已下线，直接回 404（绕开旧的重写缓存） */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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
