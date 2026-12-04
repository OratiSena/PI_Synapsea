// Gateway mínimo entre o backend do Synapsea e o Ollama local.
// Só é necessário quando o backend NÃO roda na mesma máquina do Ollama
// (ex.: backend na Vercel/Render). O Ollama não tem senha; este gateway exige
// um token, libera só /api/tags e /api/chat e fixa o modelo permitido.
//
// Uso (PowerShell, na máquina da LLM):
//   $env:GATEWAY_TOKEN = "<token longo gerado>"
//   node AI_LLM/gateway/ollama-gateway.js
// Depois expor a porta 8787 com túnel (ngrok/cloudflared), NUNCA a 11434.

const http = require("http");
const crypto = require("crypto");

const PORT = Number(process.env.GATEWAY_PORT) || 8787;
const HOST = process.env.GATEWAY_HOST || "127.0.0.1";
const OLLAMA_URL = String(process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
const MODEL = process.env.OLLAMA_MODEL || "qwen3.5:4b";
const TOKEN = process.env.GATEWAY_TOKEN || "";
const MAX_BODY = 64 * 1024;
const MAX_CONCURRENT = 2;

if (TOKEN.length < 24) {
  console.error("Defina GATEWAY_TOKEN com pelo menos 24 caracteres antes de iniciar.");
  process.exit(1);
}

let active = 0;

function send(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function authorized(request) {
  const header = request.headers.authorization || "";
  const received = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const expected = Buffer.from(TOKEN);
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Corpo muito grande"), { status: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

const server = http.createServer(async (request, response) => {
  const path = (request.url || "").split("?")[0];
  if (!authorized(request)) return send(response, 401, { error: "unauthorized" });

  try {
    if (request.method === "GET" && path === "/api/tags") {
      const upstream = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(5000) });
      const payload = await upstream.json();
      // Expõe só o modelo permitido.
      const models = (payload.models || []).filter((item) => item.name === MODEL || item.model === MODEL);
      return send(response, upstream.status, { models });
    }

    if (request.method === "POST" && path === "/api/chat") {
      if (active >= MAX_CONCURRENT) return send(response, 429, { error: "busy" });
      active += 1;
      try {
        const body = JSON.parse(await readBody(request));
        const payload = {
          model: MODEL,
          messages: Array.isArray(body.messages) ? body.messages.slice(-14) : [],
          stream: false,
          think: false,
          keep_alive: "30m",
          options: {
            num_ctx: Math.min(Number(body.options?.num_ctx) || 4096, 8192),
            temperature: Math.min(Number(body.options?.temperature) || 0.2, 1),
            num_predict: Math.min(Number(body.options?.num_predict) || 450, 800)
          }
        };
        const upstream = await fetch(`${OLLAMA_URL}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(120000)
        });
        const text = await upstream.text();
        response.writeHead(upstream.status, { "Content-Type": "application/json; charset=utf-8" });
        return response.end(text);
      } finally {
        active -= 1;
      }
    }

    return send(response, 404, { error: "not found" });
  } catch (error) {
    console.error("[gateway]", error.message);
    return send(response, error.status || 502, { error: "gateway error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Gateway Synapsea em http://${HOST}:${PORT} -> ${OLLAMA_URL} (modelo ${MODEL})`);
});
