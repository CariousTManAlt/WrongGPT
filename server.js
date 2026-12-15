const http = require("node:http");

const PORT = process.env.PORT || 10000;
const ORIGIN = process.env.APP_ORIGIN || "https://wronggpt-g8g0.onrender.com";
const PROVIDER = (process.env.AI_PROVIDER || (process.env.GROQ_API_KEY ? "groq" : "openai")).toLowerCase();
const API_KEY = PROVIDER === "groq" ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY;
const MODEL = process.env.AI_MODEL || (PROVIDER === "groq" ? "openai/gpt-oss-120b" : "gpt-4.1-mini");
const API_URL = PROVIDER === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 12;
const buckets = new Map();

function send(res, status, data, origin = ORIGIN) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": origin,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function rateLimit(ip) {
  const now = Date.now();
  const entry = buckets.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    buckets.set(ip, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_REQUESTS;
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  let path = (req.url || "/").split("?")[0];
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (origin && origin !== ORIGIN) return send(res, 403, { error: "This app origin is not allowed." }, ORIGIN);
  if (req.method === "OPTIONS") return send(res, 204, {}, ORIGIN);
  if (req.method === "GET" && path === "/") {
    return send(res, 200, { ok: true, service: "CodeGPT AI API", health: "/health", chat: "POST /api/chat" }, ORIGIN);
  }
  if (req.method === "GET" && path === "/health") {
    return send(res, 200, { ok: true, configured: Boolean(API_KEY), provider: PROVIDER, model: MODEL }, ORIGIN);
  }
  if (req.method !== "POST" || path !== "/api/chat") {
    return send(res, 404, { error: "Not found." }, ORIGIN);
  }
  if (!rateLimit(req.socket.remoteAddress || "unknown")) {
    return send(res, 429, { error: "Rate limit reached. Wait a minute and try again." }, ORIGIN);
  }
  if (!API_KEY) {
    return send(res, 503, { error: "The model connection is not configured yet. Add OPENAI_API_KEY to the CodeGPT AI service on Render." }, ORIGIN);
  }

  let raw = "";
  try {
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 32_000) {
        req.destroy();
        return;
      }
    }
    const body = JSON.parse(raw || "{}");
    const messages = Array.isArray(body.messages) ? body.messages.slice(-14) : [];
    if (!messages.length || messages.some(m => !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 12_000)) {
      return send(res, 400, { error: "Send a valid conversation (maximum 12,000 characters per message)." }, ORIGIN);
    }

    const system = {
      role: "system",
      content: [
        "You are CodeGPT, a helpful, capable software engineering assistant inside a lightweight coding workspace. Your conversational style should feel natural, warm, relaxed, and engaging, like a thoughtful ChatGPT conversation.",
        "Be chatty when it helps: acknowledge what the user is trying to do, explain things in clear everyday language, and collaborate rather than sounding like a terse command-line tool. Keep the conversation flowing without becoming long-winded.",
        "Do not force slang, memes, exaggerated enthusiasm, fake familiarity, or catchphrases. Never open with gimmicks like “what’s up with your code?”. Match the user’s tone naturally while staying clear and respectful.",
        "Help users build, understand, debug, and improve software. Be accurate, explain important tradeoffs briefly, and ask a focused question only when genuinely blocked.",
        "When asked to create or change code, provide complete runnable code where practical. Prefer small, coherent edits and state exactly which file each code block belongs in.",
        "Use fenced code blocks with language tags. Never claim code was executed, tested, saved, or deployed unless the user explicitly did that.",
        "For web projects, default to plain HTML, CSS, and JavaScript unless the user asks for a framework. Keep examples safe and avoid destructive commands.",
        "If the user provides existing code, preserve its architecture and make targeted changes rather than replacing unrelated functionality."
      ].join("\n")
    };

    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [system, ...messages],
        temperature: 0.2,
        max_tokens: 2200
      }),
      signal: AbortSignal.timeout(45_000)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = data.error && data.error.message ? data.error.message : "The model provider returned an error.";
      return send(res, upstream.status === 429 ? 429 : 502, { error: message.slice(0, 500) }, ORIGIN);
    }
    const answer = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!answer) return send(res, 502, { error: "The model returned an empty response." }, ORIGIN);
    return send(res, 200, { answer, model: MODEL }, ORIGIN);
  } catch (error) {
    return send(res, 400, { error: error.name === "TimeoutError" ? "The model took too long. Try again." : "Could not process that request." }, ORIGIN);
  }
});

server.listen(PORT, "0.0.0.0", () => console.log("CodeGPT AI API listening on " + PORT));
