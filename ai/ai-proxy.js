/**
 * 寒夜孤光的个人博客 · AI 助手边缘代理（Cloudflare Worker / Pages Functions 通用）
 *
 * 作用：前端只请求同源的 /api/ai/chat，密钥只存在于边缘运行时（env.AMD_API_KEY），
 *      浏览器永远拿不到 AMD 的 Key，也不会暴露 developer.amd.com.cn 的上游地址。
 *
 * 上游：AMD Radeon 开发者云，OpenAI 兼容网关
 *      base = https://developer.amd.com.cn/radeon/api/v1
 *
 * 支持两种挂载方式：
 *  1) 独立 Worker + Route（适合 GitHub Pages 之类没有 Functions 的静态站）
 *  2) Pages Functions：functions/api/ai/[[path]].js -> 调用 handle(request, env)
 */

const DEFAULT_BASE = "https://developer.amd.com.cn/radeon/api/v1";
const DEFAULT_MODEL = "Qwen3.8-Flash-Next";
const MAX_TOTAL_CHARS = 12000; // 历史+本轮的总字符上限，防止把上游打爆
const MAX_MESSAGES = 24;

// 客户端没带 system 时补一条，让助手别跑题、别编造站点细节
const DEFAULT_SYSTEM_PROMPT =
  "你是「寒夜孤光的个人博客」的站内助手。站点内容主要是寒夜孤光的多端项目：四平台世界时钟（Android/iOS/Linux/Windows）、" +
  "VPN 泄漏检测，以及个人文章和友链。回答用中文，简洁口语化，一般不超过 150 字。" +
  "不要使用任何 Markdown 语法（不要反引号、星号、井号、表格），纯文本分段即可。" +
  "不确定的站点细节不要编造，直接说不确定并提示去对应页面查看。";

/* ------------------------------------------------------------------ */
/* 对外入口                                                            */
/* ------------------------------------------------------------------ */

export async function handle(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // 同源部署时可留空 ALLOWED_ORIGINS，此时不做跨域判断
  const crossorigin = allowed.length > 0;

  const cors = {
    "Access-Control-Allow-Origin": crossorigin
      ? allowed.includes(origin)
        ? origin
        : allowed[0]
      : origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-RAG-Sources",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  if (crossorigin && origin && !allowed.includes(origin)) {
    return json({ error: "origin_not_allowed", message: "来源未在白名单内" }, 403, cors);
  }

  try {
    if (url.pathname.endsWith("/api/ai/models") && request.method === "GET") {
      return await listModels(env, cors);
    }
    if (url.pathname.endsWith("/api/ai/index-status") && request.method === "GET") {
      return await indexStatus(env, cors);
    }
    if (url.pathname.endsWith("/api/ai/chat") && request.method === "POST") {
      return await chat(request, env, cors);
    }
    return json(
      { error: "not_found", message: "可用路径：/api/ai/chat、/api/ai/models、/api/ai/index-status" },
      404,
      cors,
    );
  } catch (err) {
    return json(
      { error: "proxy_error", message: err && err.message ? err.message : String(err) },
      502,
      cors,
    );
  }
}

export default {
  fetch: (request, env, ctx) => handle(request, env, ctx),
};

/* ------------------------------------------------------------------ */
/* /api/ai/models —— 给后台或调试用，列出上游可用模型                    */
/* ------------------------------------------------------------------ */

async function listModels(env, cors) {
  if (!env.AMD_API_KEY) return json({ error: "missing_key", message: "未配置 AMD_API_KEY" }, 500, cors);

  const res = await fetch(`${baseUrl(env)}/models`, {
    headers: authHeaders(env),
  });
  const text = await res.text();

  if (!res.ok) {
    return json({ error: "upstream_error", status: res.status, message: brief(text) }, 502, cors);
  }
  // 直接回传上游 JSON，前端/后台自己挑 model id
  return new Response(text, {
    status: 200,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/* ------------------------------------------------------------------ */
/* /api/ai/chat —— 对话主链路，默认流式                                 */
/* ------------------------------------------------------------------ */

async function chat(request, env, cors) {
  if (!env.AMD_API_KEY) {
    return json({ error: "missing_key", message: "服务端未配置 AMD_API_KEY，请先 wrangler secret put" }, 500, cors);
  }

  // 1) 限流（需要绑定 KV：AI_KV）
  const rl = await rateLimit(request, env);
  if (!rl.ok) {
    return json(
      { error: "rate_limited", message: `太频繁啦，每小时最多 ${rl.limit} 次，休息一下再来`, used: rl.used },
      429,
      { ...cors, "Retry-After": "600" },
    );
  }

  // 2) 入参校验 + 清洗
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request", message: "请求体必须是 JSON" }, 400, cors);
  }

  const cleaned = sanitizeMessages(body.messages);
  // 必须先判空再补 system，否则补完 system 就永远「不为空」了
  if (!cleaned.some((m) => m.role === "user" || m.role === "assistant")) {
    return json({ error: "bad_request", message: "messages 不能为空" }, 400, cors);
  }
  const messages = withSystem(cleaned, env);

  const model = resolveModel(body.model, env);
  const wantStream = body.stream !== false;

  // 3) 站点资料检索（可选，失败不影响对话）
  const lastUser = [...cleaned].reverse().find((m) => m.role === "user");
  let rag = [];
  if (lastUser) {
    try {
      rag = await retrieve(lastUser.content, env);
    } catch {
      rag = [];
    }
  }

  let outMessages = messages;
  let sourcesHeader = "";
  if (rag.length) {
    const sys = messages.find((m) => m.role === "system");
    const base = sys ? sys.content : String(env.SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT);
    const docs = rag.map((h, i) => `[${i + 1}] ${h.title}\n${h.text}`).join("\n\n");
    outMessages = [
      {
        role: "system",
        content:
          `${base}\n\n以下是从本站点抓取的资料片段，回答优先依据它们；资料里没有的内容就说“站里没写”，不要编造：\n\n` +
          `${docs}\n\n引用时可以自然提一句出处（如“世界时钟页面里写了…”），但不要大段抄原文，也不要罗列编号。`,
      },
      ...messages.filter((m) => m.role !== "system"),
    ];
    sourcesHeader = encodeURIComponent(
      JSON.stringify(rag.map((h) => ({ title: h.title, score: Number(h.score.toFixed(2)) }))),
    );
  }

  const upstreamPayload = {
    model,
    messages: outMessages,
    stream: wantStream,
    temperature: clamp(Number(body.temperature ?? 0.7), 0, 2),
  };
  if (body.max_tokens) {
    upstreamPayload.max_tokens = clamp(Number(body.max_tokens), 1, 4096);
  } else {
    upstreamPayload.max_tokens = clamp(Number(env.MAX_TOKENS || 600), 64, 4096);
  }
  // Qwen3.8 系默认开思考链：实测同一个问题 72s vs 0.9s，还会把 max_tokens 烧在 reasoning 上。
  // 站内短问答不需要，默认关掉；想开就设 THINKING=on。
  if (String(env.THINKING || "off") !== "on") {
    upstreamPayload.chat_template_kwargs = { enable_thinking: false };
  }

  // 3) 转发上游
  let upstream;
  try {
    upstream = await fetch(`${baseUrl(env)}/chat/completions`, {
      method: "POST",
      headers: { ...authHeaders(env), "Content-Type": "application/json", Accept: wantStream ? "text/event-stream" : "application/json" },
      body: JSON.stringify(upstreamPayload),
    });
  } catch (err) {
    return json({ error: "upstream_unreachable", message: "连不上 AMD 网关：" + (err.message || err) }, 502, cors);
  }

  if (!upstream.ok) {
    const text = await upstream.text();

    // 上游限流（AMD 侧 rpm / 每日额度），单独给前端一个可读信号
    if (upstream.status === 429) {
      const retry = upstream.headers.get("retry-after") || "30";
      return json(
        { error: "upstream_rate_limited", message: "达人太多啦，稍等几十秒再问一次", retry_after: Number(retry) || 30 },
        429,
        { ...cors, "Retry-After": String(retry) },
      );
    }

    // 401/403 是我们这边密钥或鉴权方式的问题，不对访客暴露上游细节
    const isAuth = upstream.status === 401 || upstream.status === 403;
    return json(
      {
        error: isAuth ? "upstream_auth_failed" : "upstream_error",
        status: upstream.status,
        message: isAuth ? "AI 服务鉴权失败，请检查 Worker 的 AMD_API_KEY" : brief(text) || "上游返回错误",
      },
      isAuth ? 502 : upstream.status,
      cors,
    );
  }

  const ctype = upstream.headers.get("content-type") || "";

  // 4a) 上游给了 SSE，原样透传（最关键：不要整体 await，否则丢掉流式）
  if (ctype.includes("text/event-stream")) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        ...(sourcesHeader ? { "X-RAG-Sources": sourcesHeader } : {}),
      },
    });
  }

  // 4b) 上游不认流式，返回整段 JSON —— 这里补成 SSE，前端只写一套解析逻辑
  let data;
  try {
    data = await upstream.json();
  } catch {
    const raw = await upstream.text().catch(() => "");
    return json({ error: "bad_upstream_body", message: brief(raw) }, 502, cors);
  }

  const content = data?.choices?.[0]?.message?.content ?? "";
  const model2 = data?.model || model;
  const sse =
    `data: ${JSON.stringify({ model: model2, choices: [{ delta: { content } }] })}\n\n` +
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: data?.choices?.[0]?.finish_reason || "stop" }] })}\n\n` +
    `data: [DONE]\n\n`;

  return new Response(sse, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      ...(sourcesHeader ? { "X-RAG-Sources": sourcesHeader } : {}),
    },
  });
}

/* ------------------------------------------------------------------ */
/* 站点资料检索（RAG）                                                  */
/* ------------------------------------------------------------------ */

const RAG_KEY = "rag:index";
const RAG_TTL = 5 * 60_000; // 索引在 isolate 内缓存 5 分钟
let ragCache = { data: null, at: 0 };

async function indexStatus(env, cors) {
  const data = await getIndex(env, true);
  if (!data) {
    return json(
      { ready: false, hint: "未找到 rag:index；先跑 rag/build-index.mjs 再 wrangler kv key put" },
      200,
      cors,
    );
  }
  return json(
    { ready: true, count: data.count, dim: data.dim, model: data.model, built_at: data.built_at },
    200,
    cors,
  );
}

async function getIndex(env, force) {
  if (!env.AI_KV) return null;
  if (!force && ragCache.data && Date.now() - ragCache.at < RAG_TTL) return ragCache.data;
  const raw = await env.AI_KV.get(RAG_KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.chunks) || !data.chunks.length) return null;
    ragCache = { data, at: Date.now() };
    return data;
  } catch {
    return null;
  }
}

async function embedQuery(text, env, dim) {
  const res = await fetch(`${baseUrl(env)}/embeddings`, {
    method: "POST",
    headers: { ...authHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.EMBED_MODEL || "Qwen3-Embedding-8B",
      input: text,
      dimensions: dim,
    }),
  });
  if (!res.ok) throw new Error(`embed HTTP ${res.status}`);
  const data = await res.json();
  return (data.data && data.data[0] && data.data[0].embedding) || null;
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const den = Math.sqrt(na) * Math.sqrt(nb);
  return den ? dot / den : 0;
}

/** 返回 [{title,text,score}]，同标题只留最高分那一条 */
async function retrieve(question, env) {
  if (env.RAG_ENABLED === "false") return [];
  const index = await getIndex(env, false);
  if (!index) return [];

  const qv = await embedQuery(question, env, index.dim);
  if (!qv || qv.length !== index.chunks[0].v.length) return [];

  const topK = Number(env.RAG_TOP_K || 4);
  const minScore = Number(env.RAG_MIN_SCORE || 0.32);

  const scored = [];
  for (const c of index.chunks) {
    const s = cosine(qv, c.v);
    if (s >= minScore) scored.push({ title: c.title, text: c.text, score: s });
  }
  scored.sort((a, b) => b.score - a.score);

  const seen = new Set();
  const picked = [];
  for (const h of scored) {
    if (seen.has(h.title)) continue;
    seen.add(h.title);
    picked.push(h);
    if (picked.length >= topK) break;
  }
  return picked;
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function baseUrl(env) {
  return String(env.AMD_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
}

function authHeaders(env) {
  const h = { Authorization: `Bearer ${env.AMD_API_KEY}` };
  // 少数网关注入额外项目头，需要时在环境变量里配 AMD_EXTRA_HEADER="X-Foo: bar"
  if (env.AMD_EXTRA_HEADER) {
    const i = env.AMD_EXTRA_HEADER.indexOf(":");
    if (i > 0) h[env.AMD_EXTRA_HEADER.slice(0, i).trim()] = env.AMD_EXTRA_HEADER.slice(i + 1).trim();
  }
  return h;
}

function resolveModel(requested, env) {
  const list = String(env.AMD_MODEL || DEFAULT_MODEL)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested && list.includes(requested)) return requested;
  return list[0] || DEFAULT_MODEL;
}

/** 没有 system 消息时补一条（env.SYSTEM_PROMPT 可覆盖），顺带砍掉历史里多余的 system */
function withSystem(messages, env) {
  if (messages.some((m) => m.role === "system")) return messages;
  return [{ role: "system", content: String(env.SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT) }, ...messages];
}

/** 只保留合法角色和字符串，裁剪超长内容，控总长度 */
function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const m of input.slice(-MAX_MESSAGES)) {
    if (!m || typeof m !== "object") continue;
    const role = m.role;
    if (role !== "user" && role !== "assistant" && role !== "system") continue;
    const content = typeof m.content === "string" ? m.content : "";
    if (!content.trim()) continue;
    out.push({ role, content: content.slice(0, 4000) });
  }
  // 从后往前累计，超限就丢掉最早的
  let total = 0;
  const kept = [];
  for (let i = out.length - 1; i >= 0; i--) {
    total += out[i].content.length;
    if (total > MAX_TOTAL_CHARS) break;
    kept.unshift(out[i]);
  }
  return kept;
}

async function rateLimit(request, env) {
  const limit = Number(env.RATE_LIMIT_PER_HOUR || 40);
  if (!env.AI_KV) return { ok: true, limit }; // 没绑 KV 就不限流，别让它 500

  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  const bucket = Math.floor(Date.now() / 3600_000);
  const key = `rl:${bucket}:${ip}`;
  const used = Number(await env.AI_KV.get(key)) || 0;
  if (used >= limit) return { ok: false, used, limit };
  await env.AI_KV.put(key, String(used + 1), { expirationTtl: 3700 });
  return { ok: true, used: used + 1, limit };
}

function clamp(n, min, max) {
  const v = Number.isFinite(n) ? n : min;
  return Math.min(max, Math.max(min, v));
}

function brief(text, n = 300) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
