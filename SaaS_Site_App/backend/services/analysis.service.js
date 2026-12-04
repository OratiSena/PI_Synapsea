function analysisConfig() {
  const token = process.env.LLM_ANALYSIS_TOKEN?.trim();
  const address = process.env.LLM_ANALYSIS_URL?.trim();
  if (!address || !token) return null;
  try {
    const url = new URL(address);
    const local = process.env.NODE_ENV !== "production"
      && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if ((!local && url.protocol !== "https:") || url.username || url.password || url.hash) return null;
    return { url, token, includeMeasurements: process.env.LLM_MEASUREMENTS_ENABLED === "true" };
  } catch (_error) { return null; }
}

async function requestAnalysis({ url, token }, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ version: 1, ...payload }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/json")) {
    await response.body?.cancel();
    throw new Error("Invalid analysis response");
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 32_768) throw new Error("Analysis response exceeded size limit");
    chunks.push(chunk);
  }
  const answer = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.answer;
  if (typeof answer !== "string" || !answer.trim() || answer.length > 4000) {
    throw new Error("Invalid analysis answer");
  }
  return answer.trim();
}

module.exports = { analysisConfig, requestAnalysis };
