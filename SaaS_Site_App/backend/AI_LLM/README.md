# Synapsea – Assistente de análise com LLM local

Assistente educacional da aba **Assistente de análise** (`pages/analysis.html`).
Roda o modelo **Qwen3.5 4B** localmente pelo **Ollama**, sem API paga. Não faz diagnóstico
e não controla alertas: os alertas continuam vindo das regras fixas do backend.

## Como funciona

```
Navegador (analysis.js)
   │  GET/POST /api/analysis  (token JWT)
   ▼
Backend Express ── busca no PostgreSQL só as medições que o usuário pode ver (últimas 24 h)
   │               calcula resumo (mín/média/máx, última leitura, qualidade)
   │  POST /api/chat
   ▼
Ollama + qwen3.5:4b  (máquina com GPU)
```

O front da aba **já está pronto no site** e já chama:

| Rota | Envia | Recebe |
|------|-------|--------|
| `GET /api/analysis` | – | `{ data: { available, measurementsAvailable } }` |
| `POST /api/analysis` | `{ question, history, includeMeasurements, groupId? }` | `{ data: { answer } }` |

Ou seja, **não é preciso mexer no HTML/JS do site**.

## Arquivos

```
SaaS_Site_App/backend/           (já integrados)
  routes/analysis.routes.js        rotas GET/POST /api/analysis
  services/llm.service.js          cliente do Ollama (timeout, erros, status)
  services/analysis-context.service.js  resumo das medições a partir do PostgreSQL
  services/analysis-prompt.js      prompt de sistema + aviso
SaaS_Site_App/backend/AI_LLM/    (fora do deploy da Vercel, ver .vercelignore)
  README.md                        este guia
  .env.example                     variáveis (sem segredos)
  prompts/system-prompt.txt        cópia do prompt (para testes)
  examples/contexto-exemplo.txt    exemplo do que a LLM recebe
  scripts/testar-ollama.ps1        teste + medição de tempo no Windows
  gateway/ollama-gateway.js        só se o backend NÃO estiver na mesma máquina
  tests/casos-de-teste.md          checklist de testes
```

---

## Passo 1 – Instalar e testar o modelo (máquina com GPU)

1. Instalar o Ollama: https://ollama.com/download
2. No PowerShell:

```powershell
ollama --version
ollama pull qwen3.5:4b        # ~4 GB
ollama run qwen3.5:4b         # perguntar algo em português; sair com /bye
ollama ps                     # confirma se está rodando na GPU (coluna PROCESSOR)
nvidia-smi                    # VRAM usada
```

3. Rodar o teste automático (mede tempo e grava o resultado):

```powershell
powershell -ExecutionPolicy Bypass -File SaaS_Site_App\backend\AI_LLM\scripts\testar-ollama.ps1
```

Se a máquina não aguentar (resposta muito lenta, `ollama ps` mostrando 100% CPU), usar `qwen3:4b`
e trocar `OLLAMA_MODEL`. Não começar pelo 9B.

## Passo 2 – Configurar o backend

As rotas já estão registradas em `server.js` (`app.use("/api/analysis", ...)`).

1. No `.env` do backend, adicionar (ver `SaaS_Site_App/backend/.env.example`):

```
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b-instruct
OLLAMA_TIMEOUT_MS=60000
```

2. Reiniciar o backend (`npm run dev` em `SaaS_Site_App`), entrar no site, abrir **Assistente de análise**.
   O status deve sair de "Verificando o serviço de IA…" para disponível.

Requisitos: Node 20.19+ (o do projeto; usa `fetch` nativo). Não precisa instalar pacote novo.

## Passo 3 – Onde cada coisa roda (decidir com o João Pedro)

O site chama `/api/...` no mesmo domínio da Vercel. Primeiro confirmar **onde esse `/api` roda de verdade**.

**Opção A – Backend e Ollama na mesma máquina (recomendada para a apresentação)**
O backend roda no PC com GPU (apontando para o PostgreSQL do Supabase pelo `DATABASE_URL`).
`OLLAMA_BASE_URL=http://127.0.0.1:11434` e pronto. O Ollama não fica exposto para fora.

**Opção B – Backend remoto (Vercel/Render) e Ollama no PC**
`localhost` no servidor remoto **não alcança** o PC. Nesse caso:

1. No PC da LLM, gerar um token e subir o gateway (ele exige token, só libera `/api/tags` e `/api/chat`
   e trava o modelo):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:GATEWAY_TOKEN = "<token gerado>"
node SaaS_Site_App\backend\AI_LLM\gateway\ollama-gateway.js
```

2. Abrir um túnel para a porta **8787** (nunca para a 11434):

```powershell
ngrok http 8787
# ou: cloudflared tunnel --url http://127.0.0.1:8787
```

3. No ambiente do backend remoto (variáveis da Vercel/Render, nunca em `NEXT_PUBLIC_*`):

```
OLLAMA_BASE_URL=https://<endereco-do-tunel>
OLLAMA_API_KEY=<mesmo token do gateway>
```

4. Conferir o limite de duração das funções do provedor: uma resposta pode levar de 10 a 40 s.
   Se o limite for menor, reduzir `OLLAMA_NUM_PREDICT` ou usar a Opção A.

## O que o backend manda para a LLM

Nunca o banco inteiro, nunca os pixels do mapa térmico. Só um resumo como o de
`examples/contexto-exemplo.txt`:

- FC e SpO2: quantidade de leituras, leituras com dedo detectado, mín/média/máx em 24 h, média da última hora, última leitura e qualidade do sinal;
- térmica: mín/média/máx de superfície em 24 h e do último quadro;
- idade dos dados ("há 2 min", "há 3 dias").

Os dados vêm do banco filtrados pelas regras de acesso do projeto (`utils/access.js`):
em "Minhas medições", só pacientes e dispositivos do próprio usuário; com um grupo selecionado,
a rota confere `groupVisibility` (403 se o grupo estiver fora do acesso) e resume as leituras
daquele grupo. Nada que o navegador envia é tratado como medição. HRV, estresse e respiração
ficam de fora de propósito (estimativas frágeis para o sensor de dedo).

## Proteções incluídas

- rotas exigem login (JWT); 8 perguntas por minuto por usuário;
- pergunta limitada a 800 caracteres e histórico às 4 últimas trocas;
- aviso fixo do SAMU 192 quando a pergunta cita sintoma grave (não depende do modelo);
- prompt com regras contra diagnóstico, invenção de valores e prompt injection;
- logs só com metadados (usuário, tempo), sem o texto da pergunta (LGPD);
- se o Ollama cair: erro amigável (503/504) e o resto do SaaS segue normal.

## Checklist de entrega

- [ ] Modelo instalado e respondendo em português no terminal
- [ ] `testar-ollama.ps1` rodado; tempo e VRAM anotados em `tests/resultado-teste.txt`
- [ ] Rotas copiadas, `server.js` ajustado, `.env` configurado
- [ ] Aba Assistente de análise respondendo no site
- [ ] Casos de `tests/casos-de-teste.md` marcados **[real]** testados
- [ ] Alertas funcionando com o Ollama desligado
- [ ] Demonstração ensaiada (deixar o modelo carregado antes: a 1ª resposta é mais lenta)

## Referências

- Ollama – download: https://ollama.com/download
- Modelo: https://ollama.com/library/qwen3.5:4b
- API de chat: https://docs.ollama.com/api/chat
