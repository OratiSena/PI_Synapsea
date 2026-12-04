// Cliente do modelo local (Ollama) usado pelo Assistente de análise.
// Toda comunicação com a LLM passa por aqui; as rotas não chamam o Ollama direto.

const DEFAULT_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_MODEL = "qwen3.5:4b";
const STATUS_CACHE_MS = 15000;

let statusCache = { checkedAt: 0, available: false };

function config() {
  return {
    baseUrl: String(process.env.OLLAMA_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    model: process.env.OLLAMA_MODEL || DEFAULT_MODEL,
    timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS) || 60000,
    numCtx: Number(process.env.OLLAMA_NUM_CTX) || 4096,
    numPredict: Number(process.env.OLLAMA_NUM_PREDICT) || 450,
    apiKey: process.env.OLLAMA_API_KEY || ""
  };
}

function buildHeaders() {
  const { apiKey } = config();
  const headers = {
    "Content-Type": "application/json",
    // Evita a página de aviso do ngrok gratuito quando o Ollama estiver atrás de túnel.
    "ngrok-skip-browser-warning": "true"
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

function serviceError(message, status = 503) {
  const error = new Error(message);
  error.status = status;
  error.publicMessage = message;
  return error;
}

// Verifica se o Ollama responde e se o modelo configurado está baixado.
async function checkAvailability({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - statusCache.checkedAt < STATUS_CACHE_MS) return statusCache;

  const { baseUrl, model } = config();
  let available = false;
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      headers: buildHeaders(),
      signal: AbortSignal.timeout(3000)
    });
    if (response.ok) {
      const payload = await response.json();
      const names = (payload.models || []).flatMap((item) => [item.name, item.model]);
      available = names.includes(model) || names.includes(`${model}:latest`);
    }
  } catch (_error) {
    available = false;
  }
  statusCache = { checkedAt: now, available };
  return statusCache;
}

// Remove blocos de raciocínio caso o modelo devolva <think> mesmo com think=false.
function cleanAnswer(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

async function askLocalModel(messages) {
  const { baseUrl, model, timeoutMs, numCtx, numPredict } = config();
  let response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: buildHeaders(),
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        think: false,
        keep_alive: "30m",
        options: { num_ctx: numCtx, temperature: 0.2, num_predict: numPredict }
      })
    });
  } catch (error) {
    statusCache = { checkedAt: Date.now(), available: false };
    if (error?.name === "TimeoutError") {
      throw serviceError("O assistente demorou demais para responder. Tente uma pergunta mais curta.", 504);
    }
    throw serviceError("O serviço de IA está indisponível no momento.");
  }

  if (!response.ok) {
    throw serviceError(`O serviço de IA respondeu com erro (${response.status}).`, 502);
  }
  const result = await response.json();
  const answer = cleanAnswer(result?.message?.content);
  if (!answer) throw serviceError("O assistente não gerou uma resposta. Tente novamente.", 502);

  return {
    answer,
    model,
    durationMs: result.total_duration ? Math.round(result.total_duration / 1e6) : null
  };
}

module.exports = { askLocalModel, checkAvailability, config, cleanAnswer };
