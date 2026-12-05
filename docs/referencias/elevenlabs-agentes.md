# ElevenLabs Agents (hoy "ElevenAgents"): referencia práctica para la Hack Infra Futuro

Investigado el 05-12-2026 en las fuentes oficiales: docs (`llms.txt` / `llms-full.txt`), la referencia de la API, el changelog, los repos de GitHub (`elevenlabs-js`, `elevenlabs-python`, `packages`, `cli`, `elevenlabs-mcp`, `examples`) y npm/PyPI. No usé una API key ni hice llamadas autenticadas.

- Lo que no pude comprobar va marcado **(sin confirmar)**.
- Los nombres de campos son los de la API REST, en snake_case. En el SDK de TypeScript se escriben en camelCase: `conversation_config` pasa a `conversationConfig`.

**Nombres que cambiaron.** El producto se llamó "Conversational AI", después "Agents Platform" y hoy es **ElevenAgents**.
- La documentación se mudó de `/docs/agents-platform/...` a `/docs/eleven-agents/...`.
- La API **siguió en `/v1/convai/...`**.
- En los SDK el espacio de nombres sigue siendo `conversationalAi` (TS) y `conversational_ai` (Python).

### Paquetes verificados hoy

| Paquete | Versión | Estado |
|---|---|---|
| `@elevenlabs/elevenlabs-js` (SDK servidor TS) | 2.81.0 | vigente |
| `elevenlabs` (PyPI, SDK Python, Python >= 3.8) | 2.81.0 | vigente |
| `@elevenlabs/react` | 1.25.1 | vigente; desde v1 exige `<ConversationProvider>` |
| `@elevenlabs/client` (JS vanilla) | 1.39.1 | vigente (`@elevenlabs/react` lo re-exporta) |
| `@elevenlabs/react-native` | 1.3.2 | vigente |
| `@elevenlabs/convai-widget-embed` | 0.30.0 | vigente (script del widget) |
| `@elevenlabs/cli` (binario `elevenlabs`) | 1.16.1 | vigente, reemplaza a los de abajo |
| `@elevenlabs/agents-cli` | 0.6.1 | **DEPRECADO** → `@elevenlabs/cli` |
| `@elevenlabs/convai-cli` | 0.3.2 | **DEPRECADO** → `@elevenlabs/cli` |
| `elevenlabs` (npm) | 1.59.0 | **DEPRECADO** → `@elevenlabs/elevenlabs-js` |
| `elevenlabs-mcp` (PyPI) | 0.12.2 | **repo archivado**; lo reemplaza el MCP alojado (sección 9) |

---

## 0. Camino más corto: agente de voz en español + herramienta webhook + página web

Este camino arma un asistente que **busca farmacias de turno (MINSAL) por comuna**, con datos reales, sin mocks. Usa el mismo endpoint que `ejemplos/mcp-estado-chile`. Son 8 pasos y unos 30 minutos.

**Paso 1. Key y dependencias (Node 22).**

```bash
mkdir agente-voz && cd agente-voz && npm init -y && npm pkg set type=module
npm i @elevenlabs/elevenlabs-js express
npm i -D tsx @types/express typescript
```

`.env` (no se sube al repo):

```bash
# key: dashboard → Developers → API Keys
ELEVENLABS_API_KEY=sk_...
# secreto que ElevenLabs manda en cada llamada a tu webhook
TOOL_SECRET=un-texto-largo-al-azar
# se llenan en los pasos 3 y 4
URL_PUBLICA=
AGENT_ID=
```

**Paso 2. Servidor con la herramienta y la ruta de token** (`servidor.ts`):

```ts
process.loadEnvFile(); // Node >= 21.7 lee .env sin dotenv
import express from "express";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

const app = express();
const elevenlabs = new ElevenLabsClient(); // toma ELEVENLABS_API_KEY del entorno

type Turno = {
  local_nombre: string; local_direccion: string; comuna_nombre: string;
  funcionamiento_hora_apertura: string; funcionamiento_hora_cierre: string;
  local_telefono: string; fecha: string;
};
const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

// Herramienta webhook: la llama ElevenLabs cuando el LLM decide usarla
app.post("/tools/farmacias", express.json(), async (req, res) => {
  if (req.header("x-tool-secret") !== process.env.TOOL_SECRET) {
    res.status(401).json({ error: "no autorizado" });
    return;
  }
  const comuna = String(req.body?.comuna ?? "");
  try {
    const r = await fetch("https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php", {
      signal: AbortSignal.timeout(8000),
    });
    const lista = (await r.json()) as Turno[];
    const hits = lista.filter((f) => normalizar(f.comuna_nombre) === normalizar(comuna));
    // Responder 200 también cuando no hay datos: el agente LEE este JSON
    res.json({
      comuna,
      total: hits.length,
      farmacias: hits.slice(0, 3).map((f) => ({
        nombre: f.local_nombre,
        direccion: `${f.local_direccion}, ${f.comuna_nombre}`,
        horario: `${f.funcionamiento_hora_apertura.slice(0, 5)} a ${f.funcionamiento_hora_cierre.slice(0, 5)}`,
        telefono: f.local_telefono || null,
        fecha_dato: f.fecha,
      })),
      nota: hits.length ? undefined : "El MINSAL no informa turnos para esa comuna hoy.",
    });
  } catch (e) {
    res.json({ error: `El servicio del MINSAL no respondió: ${(e as Error).message}` });
  }
});

// Token para el navegador (agente privado, WebRTC). La API key nunca sale del servidor.
app.get("/api/token", async (_req, res) => {
  const { token } = await elevenlabs.conversationalAi.conversations.getWebrtcToken({
    agentId: process.env.AGENT_ID!,
  });
  res.json({ token });
});

app.listen(3000, () => console.log("http://localhost:3000"));
```

```bash
npx tsx servidor.ts
```

**Paso 3. Exponer el webhook a internet.** ElevenLabs llama desde su nube, así que `localhost` no sirve.

```bash
npx cloudflared tunnel --url http://localhost:3000
# copia https://<algo>.trycloudflare.com en URL_PUBLICA del .env
```

(ngrok también sirve.)

**Paso 4. Crear el secreto, la herramienta y el agente desde código** (`crear-agente.ts`; se corre una vez):

```ts
process.loadEnvFile();
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
const el = new ElevenLabsClient();

// a) Guardar TOOL_SECRET como secreto del workspace (no se vuelve a mostrar)
const { secretId } = await el.conversationalAi.secrets.create({
  name: "tool_secret_farmacias",
  value: process.env.TOOL_SECRET!,
});

// b) Herramienta webhook
const tool = await el.conversationalAi.tools.create({
  toolConfig: {
    type: "webhook",
    name: "buscar_farmacias_de_turno",
    description:
      "Busca las farmacias de turno de hoy en una comuna de Chile (fuente MINSAL). Úsala apenas la persona diga su comuna.",
    responseTimeoutSecs: 10,
    toolErrorHandlingMode: "passthrough", // por defecto ("auto") el agente NO ve los errores del webhook
    apiSchema: {
      url: `${process.env.URL_PUBLICA}/tools/farmacias`,
      method: "POST",
      requestHeaders: { "x-tool-secret": { secretId } },
      requestBodySchema: {
        type: "object",
        description: "Datos de la búsqueda",
        required: ["comuna"],
        properties: {
          comuna: {
            type: "string",
            description: 'Nombre de la comuna tal como lo dijo la persona, p. ej. "Ñuñoa" o "Concepción".',
          },
        },
      },
    },
  },
});

// c) Agente en español
const PROMPT = `# Personality
Eres "Turno", un asistente de voz que ayuda a encontrar farmacias de turno en Chile. Hablas español de Chile, cercano y claro, y tuteas.

# Environment
Conversas por voz desde una página web. La persona puede estar apurada o con alguien enfermo.

# Tone
Respuestas de 1 a 2 oraciones. Nada de listas ni markdown: todo se lee en voz alta. Di los horarios como "de nueve de la mañana a nueve de la noche".

# Goal
1. Si no sabes la comuna, pregúntala.
2. Llama a buscar_farmacias_de_turno con la comuna.
3. Lee como máximo 3 farmacias: nombre, dirección y horario. Ofrece repetir o dar el teléfono.
4. Si describe una emergencia, dile que llame al 131 (SAMU). Esto es importante.

# Guardrails
- No des diagnósticos ni recomiendes medicamentos. Esto es importante.
- No inventes farmacias, direcciones ni horarios.
- Si la herramienta trae "error" o no hay resultados, dilo con honestidad y sugiere Salud Responde, 600 360 7777.

# Tools
## buscar_farmacias_de_turno
Cuándo: cada vez que la persona diga una comuna.
Cómo: manda la comuna como la dijo.
Errores: discúlpate una sola vez y ofrece Salud Responde.`;

const { agentId } = await el.conversationalAi.agents.create({
  name: "Farmacias de turno",
  conversationConfig: {
    agent: {
      language: "es",
      firstMessage: "Hola, soy Turno. Te ayudo a encontrar una farmacia de turno. ¿En qué comuna estás?",
      prompt: {
        prompt: PROMPT,
        llm: "gpt-6-luna",          // alternativas: "glm-52", "claude-sonnet-5-5", "claude-haiku-5-5", "gemini-3.5-flash"
        temperature: 0,
        timezone: "America/Santiago",
        toolIds: [tool.id],
        builtInTools: {
          endCall: { type: "system", name: "end_call", description: "", params: { systemToolType: "end_call" } },
        },
      },
    },
    tts: { modelId: "eleven_v4_turbo" /* , voiceId: "<voz en español>" (ver sección 10) */ },
    conversation: {
      clientEvents: ["audio", "interruption", "user_transcript", "agent_response", "agent_response_correction"],
    },
  },
  platformSettings: { auth: { enableAuth: true } }, // privado: solo entra quien recibe token de tu backend
});
console.log({ agentId, toolId: tool.id, secretId });
```

```bash
npx tsx crear-agente.ts   # copia agentId en AGENT_ID del .env y reinicia servidor.ts
```

**Paso 5. Front en React** (Vite: `npm create vite@latest web -- --template react-ts`, luego `npm i @elevenlabs/react`):

```tsx
import { ConversationProvider, useConversationControls, useConversationStatus } from "@elevenlabs/react";

export default function App() {
  return (
    <ConversationProvider
      onConnect={() => console.log("conectado")}
      onError={(e) => console.error(e)}
      onMessage={(m) => console.log(m)} // transcripciones y respuestas
    >
      <Boton />
    </ConversationProvider>
  );
}

function Boton() {
  const { startSession, endSession } = useConversationControls();
  const { status } = useConversationStatus();
  const hablar = async () => {
    await navigator.mediaDevices.getUserMedia({ audio: true }); // pedir micrófono antes
    const { token } = await fetch("/api/token").then((r) => r.json());
    await startSession({ conversationToken: token }); // WebRTC
  };
  return status === "connected"
    ? <button onClick={() => endSession()}>Cortar</button>
    : <button onClick={hablar}>Hablar</button>;
}
```

En `vite.config.ts`, el proxy reenvía `/api` al servidor:

```ts
server: { proxy: { "/api": "http://localhost:3000" } }
```

**Paso 6. Probar.** Hay dos maneras:
- Abrir la página y decir "Estoy en Ñuñoa".
- Usar el botón **Test AI agent** del dashboard (`https://elevenlabs.io/app/agents`). El tráfico al webhook se ve en el log de `servidor.ts`.

**Paso 7. Revisar la conversación.** En el dashboard, en Conversations (transcripción, tool calls y latencias). Por API: `GET /v1/convai/conversations?agent_id=...` (sección 7).

**Paso 8. Atajos si falta tiempo.**
- **Widget sin backend:** si el agente es público (sin `enable_auth`), bastan 2 líneas de HTML (sección 5).
- **Talk-to page para compartir:** `https://elevenlabs.io/app/talk-to?agent_id=<id>&var_nombre=Ana`.
- **Agentes como código:** `elevenlabs agents init` + `elevenlabs agents push` (sección 2).

Fuentes: https://elevenlabs.io/docs/eleven-agents/quickstart · https://elevenlabs.io/docs/eleven-agents/customization/tools/webhook-tools · https://elevenlabs.io/docs/eleven-agents/libraries/react · https://elevenlabs.io/docs/eleven-agents/api-reference/workspace/secrets/create · https://github.com/elevenlabs/examples (agents/nextjs/quickstart)

---

## 1. Conceptos: LLM, español, turnos, interrupciones, latencia

**Arquitectura "cascada" (la normal).** Tiene 4 piezas:
- ASR: Scribe, ajustado para conversación.
- LLM, el que elijas.
- TTS: voces de ElevenLabs.
- Un modelo propio de **turn-taking** que decide cuándo terminó de hablar la persona.

**Arquitectura "Realtime" (alternativa nueva).** Es un solo modelo de voz a voz que se fija en `conversation_config.realtime_model`:
- `eleven_realtime_v1_mini`: por defecto, el más rápido y barato.
- `eleven_realtime_v1_max`: razona antes de responder; sirve para instrucciones complejas y tools en varios pasos.

Desde el 02-11-2026 está disponible en todos los workspaces. Con Realtime se **ignoran** los ajustes de LLM/TTS/ASR guardados, siempre corre tools en paralelo y **no** funciona con custom LLM ni en modo solo texto. El campo `realtime_model` no aparece en el esquema de `agents/create`: configúrenlo desde el dashboard (modo de voz Realtime) **(cómo hacerlo por API: sin confirmar)**. También hay una API compatible con OpenAI Realtime: `POST /v1/convai/realtime/client_secrets` da un secreto efímero para el navegador.

**LLM disponibles** (`conversation_config.agent.prompt.llm`, enum de la API):
- Claude:
  - `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-sonnet-4-6`, `claude-sonnet-4-5`
  - `claude-opus-5-5`, `claude-opus-5`, `claude-opus-4-8`, `claude-opus-4-7`, `claude-opus-4-6`
  - `claude-haiku-5-5`, `claude-haiku-4-5`
  - legados: `claude-sonnet-4`, `claude-3-7-sonnet`, `claude-3-5-sonnet`, `claude-3-haiku`
- GPT:
  - `gpt-6-luna`, `gpt-6-sol`, `gpt-6-astra`
  - `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-6.2-astra`
  - `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.4-nano`, ...
- Gemini:
  - `gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.7-flash`, `gemini-3.8-flash`
  - `gemini-4-argon`, `gemini-4-hydrogen`, `gemini-4-neon`
  - `gemini-3.1-pro-preview`, `gemini-3.1-flash-lite`
- Alojados por ElevenLabs: `glm-52`, `deepseek-v41-flash`, `qwen36-35b-a3b`, `qwen35-397b-a17b`, `nemotron-35-super-vl-nvfp4`, `gpt-oss-20b`, `gpt-oss-120b`.
- `custom-llm`: tu propio endpoint (abajo).

**Qué recomienda la guía de prompting:**
- Para empezar: **GLM 5.2** o **GPT-6 Luna**.
- Latencia mínima: **DeepSeek Flash 4.1** o **Gemini 3.5 Flash-Lite**.
- Razonamiento complejo: **Claude Sonnet 5.5**.
- La página de tools sugiere GPT-6 o Claude Sonnet 5.5 para usar herramientas de forma confiable.

**Deprecaciones:**
- `gpt-4o`, `gpt-4o-mini`, `gpt-4.1` y `gpt-4.1-mini` se apagan el 14-01-2027. Desde el 15-12-2026 el 10% del tráfico cae a `gpt-6-luna`, y desde el 09-01-2027 cae todo.
- Gemini 2.5 Flash y Flash Lite se retiraron el 30-11-2026.

**Otros campos de `prompt`:**
- Razonamiento y servicio:
  - `reasoning_effort` (`none|minimal|low|medium|high|xhigh|max`, solo algunos modelos)
  - `thinking_budget`, `enable_reasoning_summary`
  - `service_tier` (`standard|fast`)
  - `temperature` (por defecto 0), `max_tokens` (-1)
- Respaldo: `backup_llm_config` (`default|disabled|override`) y `cascade_timeout_seconds` (por defecto 4 s, rango 2-15), el tiempo antes de saltar al LLM de respaldo.
- Hora: **`timezone`**, por ejemplo `"America/Santiago"`. Sin esto el agente no sabe la hora.
- Herramientas:
  - `tool_ids`, `built_in_tools`, `mcp_server_ids`
  - `enable_parallel_tool_calls` (true)
  - `prompt.tools` está **deprecado**: usen `tool_ids`.
- Otros: `knowledge_base`, `rag`, `ignore_default_personality`.

**Custom LLM** (`llm: "custom-llm"` + `prompt.custom_llm`):
- Campos:
  - `url` (endpoint compatible con Chat Completions)
  - `model_id`
  - `api_key: { secret_id }`
  - `request_headers`, `api_version`
  - `api_type` (`chat_completions|responses|websocket`)
- El endpoint debe hacer **streaming SSE** (`Content-Type: text/event-stream`), con chunks `data: {json}\n\n` y cierre `data: [DONE]\n\n`. Con la Responses API se usan los eventos `response.output_text.delta` y `response.completed`.
- Desde el cliente se pueden mandar campos extra con `custom_llm_extra_body`.
- **(Sin confirmar)** si ElevenLabs agrega `/chat/completions` a la URL o hay que darle la ruta completa: prueben con un log en su servidor.

```ts
// Esqueleto de custom LLM en Express: responde con el formato chat.completion.chunk de OpenAI
app.post("/v1/chat/completions", express.json(), async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  const enviar = (texto: string) =>
    res.write(`data: ${JSON.stringify({
      id: "c1", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "mio",
      choices: [{ index: 0, delta: { content: texto }, finish_reason: null }],
    })}\n\n`);
  enviar("... "); // "buffer words" mientras piensa tu agente (la doc lo sugiere para LLM lentos)
  // ... aquí tu lógica (p. ej. Claude con el SDK de Anthropic) y enviar(delta) por cada trozo
  res.write("data: [DONE]\n\n");
  res.end();
});
```

**Español:** `agent.language: "es"`.
- Para más idiomas: `conversation_config.language_presets` (por idioma: `overrides.agent.first_message`, etc.) más la tool de sistema `language_detection`.
- **Trampa:** `eleven_flash_v2` y `eleven_turbo_v2` son **solo inglés**.
- Modelos TTS con español: `eleven_v4_turbo` (por defecto en la API, 90+ idiomas, unos 100 ms), `eleven_v4`, `eleven_flash_v2_5`, `eleven_turbo_v2_5`, `eleven_multilingual_v2` y `eleven_v3_conversational` (expresivo).
- La página de idiomas todavía dice que un agente nuevo parte con Flash v2 (solo inglés), y el centro de ayuda dice v4 Turbo. **Fijen `tts.model_id` explícito.**
- ASR: `asr.provider` por defecto `scribe_v3_live` desde el 30-11-2026 (antes `scribe_realtime`). Usen `asr.keywords` para reforzar palabras chilenas (comunas, "Fonasa", "ClaveÚnica", "RUT").

**Turn-taking** (`conversation_config.turn`):
- Esperas y cortes:
  - `turn_timeout` (por defecto 7 s, rango 1-30): cuánto espera antes de retomar.
  - `initial_wait_time`.
  - `silence_end_call_timeout` (-1 = nunca).
- Ritmo del turno:
  - `turn_eagerness`: `patient|normal|eager`.
  - `spelling_patience` (`auto|off`): paciencia al deletrear un RUT, un correo, etc.
  - `speculative_turn` (false): empieza a generar antes de cerrar el turno; baja la latencia.
  - `turn_model`: `turn_v2|turn_v3`, por defecto v3.
- Pausas: `soft_timeout_config` (frase de relleno si el LLM se demora).
- Ruido: `noisy_environment_detection`.

**Interrupciones:**
- Se activan teniendo `"interruption"` en `conversation.client_events`.
- `agent.disable_first_message_interruptions` evita que corten el saludo.
- `turn.interruption_ignore_terms` lista palabras que no cuentan como interrupción ("ajá", "ya").
- Cada tool trae su `interruption_mode`: `allow|disable_during_tool|disable_during_tool_and_turn`.
- La tool de sistema `skip_turn` deja al agente callado si le dicen "espérame".

**Latencia, de mayor a menor impacto:**
1. El LLM: elijan uno rápido y bajen `reasoning_effort`, o usen `service_tier: "fast"`.
2. Prompt corto: más de unos 2000 tokens suma latencia, y el tope del system prompt es 2 MB.
3. RAG: suma unos 250 ms.
4. Tools: usen `pre_tool_speech: "auto|force|off"` (habla antes de la tool) y `tool_call_sound` (`typing`, `elevator1..4`) para tapar la espera.
5. `speculative_turn`.
6. Realtime models.

Además: `tts.optimize_streaming_latency` está deprecado y no hace nada.

Fuentes: https://elevenlabs.io/docs/eleven-agents/overview · https://elevenlabs.io/docs/eleven-agents/customization/llm · https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm · https://elevenlabs.io/docs/eleven-agents/customization/realtime-models · https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow · https://elevenlabs.io/docs/eleven-agents/customization/voice/customization/language · https://elevenlabs.io/docs/eleven-agents/api-reference/agents/create · https://elevenlabs.io/docs/changelog

---

## 2. Crear agentes: dashboard, API o CLI (agentes como código)

**Dashboard:** `https://elevenlabs.io/app/agents` → New agent. Es lo más rápido para iterar el prompt y escuchar voces. La pestaña Security tiene la autenticación y la allowlist de dominios.

**API:**
- `POST /v1/convai/agents/create` (header `xi-api-key`):
  - body: `conversation_config` (**obligatorio**), `platform_settings`, `workflow`, `name`, `tags`;
  - responde `{ agent_id }`.
- `PATCH /v1/convai/agents/{agent_id}` (query opcional `branch_id`).
- Todos los agentes quedan **versionados**, con ramas, borradores y deployments. `enable_versioning` está deprecado y se ignora.
- Hosts:
  - `https://api.elevenlabs.io` (global)
  - `api.us.elevenlabs.io`
  - `api.eu.residency.elevenlabs.io`
  - `api.in.residency.elevenlabs.io`
  - `api.sg.residency.elevenlabs.io`

Esqueleto de `conversation_config` con las claves reales de la API:

```json
{
  "name": "Mi agente",
  "conversation_config": {
    "agent": {
      "language": "es",
      "first_message": "Hola {{nombre}}, ¿en qué te ayudo?",
      "disable_first_message_interruptions": false,
      "dynamic_variables": { "dynamic_variable_placeholders": { "nombre": "vecino" } },
      "prompt": {
        "prompt": "# Personality\n...",
        "llm": "gpt-6-luna",
        "temperature": 0,
        "timezone": "America/Santiago",
        "tool_ids": ["<tool_id>"],
        "mcp_server_ids": [],
        "knowledge_base": [],
        "built_in_tools": {
          "end_call": { "type": "system", "name": "end_call", "description": "", "params": { "system_tool_type": "end_call" } }
        }
      }
    },
    "tts": { "model_id": "eleven_v4_turbo", "voice_id": "<voice_id>", "stability": 0.5, "similarity_boost": 0.8, "speed": 1 },
    "asr": { "provider": "scribe_v3_live", "quality": "high", "keywords": ["Ñuñoa", "Fonasa", "ClaveÚnica"] },
    "turn": { "turn_timeout": 7, "turn_eagerness": "normal", "turn_model": "turn_v3" },
    "conversation": {
      "max_duration_seconds": 600,
      "client_events": ["audio", "interruption", "user_transcript", "agent_response", "agent_response_correction"]
    }
  },
  "platform_settings": {
    "auth": { "enable_auth": true },
    "overrides": { "conversation_config_override": { "agent": { "first_message": true, "language": true } } }
  }
}
```

**Valores por defecto que conviene conocer:**
- `tts`:
  - `model_id` = `eleven_v4_turbo`, `voice_id` = `cjVigY5qzO86Huf0OWal`
  - `text_normalisation_type`: `system_prompt` (por defecto) o `elevenlabs`
  - `speed` no aplica a v3/v4
- `conversation.max_duration_seconds` = 600 (rango 60-7200).
- `conversation.text_only` = false.
- Las voces con moderación en vivo no se pueden usar en agentes.

**Python:**

```python
from elevenlabs import ElevenLabs
el = ElevenLabs()  # ELEVENLABS_API_KEY
agente = el.conversational_ai.agents.create(
    name="Mi agente",
    conversation_config={
        "agent": {"language": "es", "first_message": "Hola", "prompt": {"prompt": "...", "llm": "glm-52"}},
        "tts": {"model_id": "eleven_v4_turbo"},
    },
)
print(agente.agent_id)
```

**Builders del SDK** (JS y Python desde la v2.77-2.80 aprox.):
- TS exporta `Agent`, `Tool`, `SystemTool`, `Schema`, `Header`, `AuthConnection`, `Workflow` y `AgentProject`.
- Python: `elevenlabs.agent_builder`, `agent_tools`, `agent_workflows`.
- Métodos para subir y bajar: `conversationalAi.agents.push(agent, { agentId | project | branchId })`, `pull`, `validate`, `build`.

Ejemplo de tool con builder:

```ts
Tool.webhook("crear_reclamo", "Registra un reclamo municipal")
  .post("https://mi.app/tools/reclamo")
  .body(Schema.object().property("detalle", Schema.string().describe("Qué pasó, en una frase")))
  .header("x-tool-secret", Header.secret("<secret_id>"))
  .options({ responseTimeoutSecs: 10 });
```

**(Sin confirmar)** la firma exacta de cada builder: revisen `src/wrapper/agents` en `elevenlabs-js`.

**CLI, agentes como código:** paquete `@elevenlabs/cli`, binario `elevenlabs` (binario autónomo en Rust).

```bash
brew install elevenlabs/tap/elevenlabs        # o: npm install -g @elevenlabs/cli
npx -y @elevenlabs/cli@latest onboard init    # asistente guiado (opcional)
elevenlabs auth login                         # OAuth en el navegador; guarda en el keyring. En CI: ELEVENLABS_API_KEY
elevenlabs agents init                        # crea la estructura del proyecto
elevenlabs agents add "Farmacias" --template assistant   # plantillas: default|minimal|voice-only|text-only|customer-service|assistant
elevenlabs tools add "buscar_farmacias" --type webhook --config-path ./tool_configs/buscar_farmacias.json
elevenlabs agents push                        # sube todo; --agent <id>, --branch, --dry-run
elevenlabs agents pull --all                  # baja lo que editaron en el dashboard
elevenlabs agents status
elevenlabs agents widget embed <agent_id>     # imprime el snippet del widget
elevenlabs agents test <agent_id>             # corre los tests adjuntos
elevenlabs agents workflow diagram            # diagrama del workflow
elevenlabs generate-skills                    # escribe SKILL.md por comando en skills/ (útil para Claude Code)
```

Estructura que crea:

```
agents.json   tools.json   tests.json
agent_configs/   tool_configs/   test_configs/    # JSON, YAML o TOML
```

**Trampas de la CLI:**
- `push` **sobrescribe `main` a la fuerza**.
- La documentación muestra `--agent "<agent-name>"` y el README de la CLI muestra `--agent <agent_id>`: prueben con el ID.
- Desde la v1, `agents list` y `agents delete` son comandos de API con `--agent-id`.
- Los servidores MCP no se gestionan por CLI.

Fuentes: https://elevenlabs.io/docs/eleven-agents/api-reference/agents/create · https://elevenlabs.io/docs/eleven-agents/operate/cli · https://elevenlabs.io/docs/eleven-agents/customization/agents-as-code/agents · https://github.com/elevenlabs/cli · https://www.npmjs.com/package/@elevenlabs/cli

---

## 3. Herramientas: webhook (servidor), cliente, sistema y MCP remoto

Todas las tools (salvo las de sistema y MCP) se crean aparte con `POST /v1/convai/tools` (body `{ tool_config, response_mocks? }`) y se enlazan al agente por `conversation_config.agent.prompt.tool_ids`. CRUD: `GET/PATCH/DELETE /v1/convai/tools/{id}`.

### 3.1 Webhook (server tool): `type: "webhook"`

**`api_schema`:**
- URL y método:
  - `url`: puede llevar `{placeholders}` de path, y tiene que ser https y pública.
  - `method`: `GET|POST|PUT|PATCH|DELETE` (por defecto **GET**).
- Esquemas de parámetros:
  - `path_params_schema`: las llaves deben calzar con los `{placeholders}` de la URL. El ejemplo de la documentación (open-meteo) los declara sin placeholders; no lo copien así.
  - `query_params_schema`: solo literales.
  - `request_body_schema`: un objeto con `type`, `description`, `required` y `properties`.
  - `response_body_schema`: solo documenta, el LLM no lo ve.
- `request_headers`: cada valor es un string, `{ secret_id }`, `{ variable_name }` (variable dinámica) o `{ env_var_label }`.
- `response_filter`: `{ mode: all|allow|hide_all, filters[] }` recorta respuestas grandes antes de que las vea el LLM.
- `content_type`: `application/json` (por defecto) o `application/x-www-form-urlencoded`.
- `auth_connection`: OAuth2 Client Credentials, OAuth2 JWT, Basic, Bearer o headers propios. Se configura en el dashboard.

**Cada propiedad (`LiteralJsonSchemaProperty`)** lleva `type` y **una sola** fuente de valor:
- `description`: lo llena el LLM.
- `dynamic_variable`: sale de una variable, p. ej. `"system__conversation_id"`.
- `constant_value`.
- `is_system_provided`.
- `is_omitted`.

Además acepta `enum` y `allowed_values` (el servidor rechaza valores fuera de la lista sin mostrársela al LLM).

**Campos de la tool:**
- Tiempos y ejecución:
  - `response_timeout_secs`: por defecto 20, rango 5-300.
  - `execution_mode`: `immediate|post_tool_speech|async`.
- Voz y turnos:
  - `pre_tool_speech`: `auto|force|off`.
  - `interruption_mode`.
  - `tool_call_sound` y `tool_call_sound_behavior` (`auto|always`).
- `tool_error_handling_mode`: `auto|summarized|passthrough|hide`. **Trampa:** `auto` equivale a `hide` en webhooks propios, así que el agente no se entera de por qué falló. Usen `passthrough` o respondan 200 con un campo `error`.
- `assignments`: guarda parte de la respuesta en una variable dinámica, p. ej. `[{ dynamic_variable: "id_reclamo", value_path: "data.id", source: "response", sanitize: false }]`. Con `sanitize: true` el valor se saca de lo que ve el LLM.
- Redirecciones: `follow_redirects` + `follow_redirects_allowed_domains`.
- Deprecados: `disable_interruptions` (usen `interruption_mode`) y `force_pre_tool_speech` (usen `pre_tool_speech`).

**Seguridad:** las tool calls **no traen firma HMAC** (eso es solo para los webhooks post-llamada). Protejan el endpoint con un header secreto guardado como secreto del workspace:
- Crear el secreto: `POST /v1/convai/secrets` con body `{ "type": "new", "name": "...", "value": "..." }`, que responde `{ secret_id }`.
- En el SDK de TS: `conversationalAi.secrets.create({ name, value })`, que devuelve `secretId`.

**Respuesta:** el JSON (o texto) que devuelvas es lo que lee el LLM. Devuelvan poco y en lenguaje claro.

```ts
// Ejemplo GET con parámetro de path y variable de sistema en el query
const tool = await el.conversationalAi.tools.create({
  toolConfig: {
    type: "webhook",
    name: "estado_tramite",
    description: "Consulta el estado de un trámite por su número de folio.",
    apiSchema: {
      url: "https://mi.app/tramites/{folio}",
      method: "GET",
      pathParamsSchema: { folio: { type: "string", description: "Número de folio, solo dígitos, p. ej. 123456" } },
      queryParamsSchema: {
        properties: { conversacion: { type: "string", dynamicVariable: "system__conversation_id" } },
      },
      requestHeaders: { Authorization: { secretId: "<secret_id cuyo valor es 'Bearer xxx'>" } },
    },
  },
});
```

### 3.2 Client tools: se ejecutan en el navegador o la app, `type: "client"`

**Configuración:**
- `name`: distingue mayúsculas, y tiene que ser **igual** al nombre del handler.
- `description` y `parameters` (esquema de objeto).
- **`expects_response`**: por defecto false. Pónganlo en true para que el LLM espere y lea lo que devuelve la función; si no, asume éxito y sigue. En el dashboard se llama "Wait for response".
- `response_timeout_secs`: 1-120, o -1, que exige `expects_response`.

**Para qué sirven:** abrir un modal, navegar, leer el carrito, mostrar un mapa.

**No confíen en su resultado** para pagos o identidad. La documentación lo advierte: esas cosas van por webhook.

```tsx
// Opción A: en el provider (los mismos nombres que en la config de la tool)
<ConversationProvider clientTools={{
  mostrarMapa: async ({ lat, lng }: { lat: number; lng: number }) => { abrirMapa(lat, lng); return "mapa abierto"; },
}}>

// Opción B: desde un componente con acceso a su estado (se desregistra al desmontar)
import { useConversationClientTool } from "@elevenlabs/react";
useConversationClientTool("leerCarrito", () => JSON.stringify(carrito));
```

Hay un callback `onUnhandledClientToolCall` para ver llamadas a tools que no registraron.

### 3.3 Tools de sistema (`prompt.built_in_tools`)

Las llaves posibles son:
- `end_call`
- `language_detection` (param `only_at_conversation_start`)
- `transfer_to_agent` (param `transfers[]`; los campos de cada transfer quedan **sin confirmar**)
- `transfer_to_number` (`transfers` o `transfer_rules`, `enable_client_message`)
- `skip_turn` (`wait_timeout_secs`)
- `play_keypad_touch_tone` (DTMF)
- `voicemail_detection` (`voicemail_message`)

Forma: `{ type: "system", name: "<llave>", description: "" (vacía = prompt por defecto optimizado), params: { system_tool_type: "<llave>" } }`.

También existen:
- `knowledge_base`: la tool nueva de RAG; la vieja "RAG tool" opcional está deprecada y da 400 `legacy_rag_tool_deprecated`.
- `start_procedure` y `end_procedure`.
- "Code tools" (JS en sandbox): **solo enterprise**.

### 3.4 MCP remoto (servidores MCP en el agente)

**Endpoint y campos de `config`:** `POST /v1/convai/mcp-servers`.
- `url`: https; puede ser un secreto.
- `name`.
- `transport`: `SSE` (**por defecto**) o `STREAMABLE_HTTP`.
- `approval_policy`: `auto_approve_all`, `require_approval_all` (**por defecto**) o `require_approval_per_tool`.
- Autenticación:
  - `secret_token`: va al header Authorization; es un secreto del workspace o en el lugar.
  - `request_headers`.
  - `request_meta`: valores para el `_meta` de `tools/call`.
  - `auth_connection`.
- Comportamiento:
  - `response_timeout_secs`: por defecto 30, rango 5-300.
  - `pre_tool_speech`, `interruption_mode`, `execution_mode`.
  - `tool_config_overrides`: overrides por tool.
  - `disable_compression`.

Se enlaza en `prompt.mcp_server_ids`.

**Trampas del MCP:**
- **Viene desactivado por workspace.** Se activa aceptando los términos en el dashboard o con `conversationalAi.settings.update({ canUseMcpServers: true })` (REST: `can_use_mcp_servers`).
- El ejemplo de la documentación usa `approvalPolicy: "always_ask"`, que **no existe en el enum**. Usen los tres valores de arriba.
- Con `require_approval_all` (el valor por defecto) cada llamada espera aprobación del cliente: `sendMCPToolApprovalResult(toolCallId, true)` en el SDK, eventos `mcp_tool_call` en `client_events`. Para una demo, `auto_approve_all` (solo con tools de lectura).
- No funciona con ZRM/HIPAA.
- **(Sin confirmar)** si `secret_token` agrega el prefijo "Bearer". Lo seguro es usar `request_headers: { Authorization: { secret_id } }` con un secreto cuyo valor ya sea `Bearer <token>`.

**Con el MCP del kit** (`ejemplos/mcp-estado-chile`): lo levantan en modo HTTP, lo exponen con cloudflared y lo registran así:

```ts
// MCP_TOKEN=secreto PORT=3000 npm run http ; npx cloudflared tunnel --url http://localhost:3000
const { secretId } = await el.conversationalAi.secrets.create({ name: "mcp_estado", value: `Bearer ${process.env.MCP_TOKEN}` });
const server = await el.conversationalAi.mcpServers.create({
  config: {
    url: "https://<sub>.trycloudflare.com/mcp",
    name: "Estado de Chile",
    transport: "STREAMABLE_HTTP",          // (sin confirmar que el kit hable exactamente este transporte; si falla, prueben SSE)
    approvalPolicy: "auto_approve_all",
    requestHeaders: { Authorization: { secretId } },
  },
});
await el.conversationalAi.agents.update(agentId, { conversationConfig: { agent: { prompt: { mcpServerIds: [server.id] } } } });
```

Fuentes: https://elevenlabs.io/docs/eleven-agents/customization/tools/webhook-tools · https://elevenlabs.io/docs/eleven-agents/customization/tools/client-tools · https://elevenlabs.io/docs/eleven-agents/customization/tools/system-tools · https://elevenlabs.io/docs/eleven-agents/customization/tools/mcp · https://elevenlabs.io/docs/eleven-agents/api-reference/tools/create · https://elevenlabs.io/docs/eleven-agents/api-reference/mcp/create

---

## 4. Base de conocimiento (RAG), variables dinámicas, overrides, workflows y subagentes

### Base de conocimiento

**Endpoints:**
- `POST /v1/convai/knowledge-base/url` con `{ url, name, parent_folder_id? }`.
- `POST /v1/convai/knowledge-base/text` con `{ text, name }`.
- `POST /v1/convai/knowledge-base/file` (multipart `file`). Formatos: pdf, docx, txt, md, html y epub, de hasta 20 MB.

**Enlazar al agente:** `prompt.knowledge_base: [{ type: "file"|"url"|"text"|"folder", name, id, usage_mode: "prompt"|"auto" }]`.

**RAG** (`prompt.rag`):
- `enabled`.
- `embedding_model`: `e5_mistral_7b_instruct` o `multilingual_e5_large_instruct`. Para español elegiría el multilingüe (recomendación propia).
- `max_vector_distance` 0.6, `max_documents_length` 50000, `max_retrieved_rag_chunks_count` 20.
- `query_rewrite_prompt_override`.

**Comportamiento y límites:**
- Sin RAG, todo el contenido va al prompt, hasta unos 300 mil caracteres.
- Los documentos de menos de 500 bytes siempre van al prompt.
- RAG suma unos 250 ms.
- Tamaño de la base por plan: Free 1 MB, Starter 2 MB, Creator 20 MB, Pro 100 MB, Scale 500 MB, Business 1 GB.

```ts
const doc = await el.conversationalAi.knowledgeBase.documents.createFromUrl({
  url: "https://www.chileatiende.gob.cl/fichas/...", name: "Ficha ChileAtiende",
});
await el.conversationalAi.agents.update(agentId, {
  conversationConfig: { agent: { prompt: {
    knowledgeBase: [{ type: "url", name: "Ficha ChileAtiende", id: doc.id, usageMode: "auto" }],
    rag: { enabled: true, embeddingModel: "multilingual_e5_large_instruct" },
  } } },
});
// también: createFromText({ text, name }) y createFromFile({ file, name })
```

**(Sin confirmar)** si el PATCH de `prompt` reemplaza el objeto completo o mezcla con lo que había. Los ejemplos oficiales mandan solo `toolIds`, lo que sugiere mezcla. Revisen el agente después con un GET.

### Variables dinámicas

**Sintaxis:** `{{nombre}}` en el prompt, el primer mensaje, los parámetros de tools y los headers. Para valores por defecto: `agent.dynamic_variables.dynamic_variable_placeholders`.

**Variables de sistema:**
- Conversación y agente:
  - `system__agent_id`, `system__current_agent_id`, `system__conversation_id`, `system__user_id`
  - `system__conversation_history`, `system__channel`, `system__is_text_only`, `system__environment`, `system__uploaded_file_ids`
- Teléfono: `system__caller_id`, `system__called_number`, `system__call_sid`, `system__call_id`.
- Tiempo: `system__time`, `system__time_utc`, `system__timezone`, `system__conversation_start_time`, `system__call_duration_secs`.

**Prefijo `secret__`:** la variable **nunca llega al LLM** y aparece redactada en la API. Sirve para tokens de usuario que reenvían en headers de tools.

**Variables de entorno:** `{{system__env_<label>}}` en URLs y headers.

**Cómo se pasan:**
- React o JS: `startSession({ dynamicVariables: { nombre: "Ana", comuna: "Ñuñoa" } })` (valores string, number o boolean).
- Widget: `dynamic-variables='{"nombre":"Ana"}'`.
- Talk-to: `?agent_id=...&var_nombre=Ana` o `&vars=<base64 de JSON>`.
- Teléfono, batch o API: `conversation_initiation_client_data.dynamic_variables`.

### Overrides

Cambian el prompt, el primer mensaje, el idioma, la voz, etc. en cada conversación. **Hay que habilitarlos campo por campo** en `platform_settings.overrides.conversation_config_override`, p. ej.:
- `{ agent: { first_message: true, language: true, prompt: { prompt: true } }, tts: { voice_id: true } }`
- También se pueden habilitar `reasoning_effort`, `tool_ids`, `knowledge_base` y `asr.keywords`.

Si mandan un override que no está habilitado, la conversación falla (salvo las keywords de ASR, que se ignoran). La documentación prefiere variables dinámicas cuando alcanzan.

```ts
startSession({
  conversationToken: token,
  overrides: { agent: { firstMessage: "Hola Ana", language: "es", prompt: { prompt: "..." } }, tts: { voiceId: "..." } },
});
```

### Workflows, procedures y subagentes

**Workflow** (campo de nivel superior `workflow { nodes, edges }`, editor visual en el dashboard).

Tipos de nodo:
- start y end
- subagente (`override_agent`: `additional_prompt`, LLM, voz, base de conocimiento y tools propios)
- say (frase fija)
- tool (con aristas de éxito y fracaso)
- update state
- start procedure
- transferencia a otro agente
- transferencia a un número

Las aristas usan `forward_condition`: incondicional o con condición evaluada por LLM. Para ver el grafo: `elevenlabs agents workflow diagram` / `elevenlabs agents graph`.

**El JSON exacto de cada nodo: (sin confirmar).** Armen el flujo en el dashboard y bájenlo con `elevenlabs agents pull`.

**Procedures:** guiones libres (free-form) o estructurados. Se arrancan desde el cliente con `procedure_ids` / `start_procedure_ids`, y eso requiere `enable_procedure_ids_from_client`.

**Subagentes** (`agent.subagent_config`):
- `agents[]` con `{ agent_id, description, execution_mode: "immediate"|"async", timeout_secs (60), branch_id, parameters }`, más `self_subagent`.
- Cada subagente responde **un solo turno** y no ve la conversación.

**Para traspasar la conversación completa:** la tool de sistema `transfer_to_agent`. Patrón recomendado: un orquestador que deriva a especialistas.

Fuentes: https://elevenlabs.io/docs/eleven-agents/customization/knowledge-base · https://elevenlabs.io/docs/eleven-agents/customization/knowledge-base/rag · https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables · https://elevenlabs.io/docs/eleven-agents/customization/personalization/overrides · https://elevenlabs.io/docs/eleven-agents/customization/agent-workflows · https://elevenlabs.io/docs/eleven-agents/customization/procedures

---

## 5. Front: widget, React, JS vanilla, signed URL / token, WebRTC vs WebSocket

### Widget (sin backend, agente público)

```html
<elevenlabs-convai agent-id="agent_xxx" override-language="es"></elevenlabs-convai>
<script src="https://unpkg.com/@elevenlabs/convai-widget-embed" async type="text/javascript"></script>
```

**Requisitos y opciones:**
- Requiere un agente **sin autenticación**. Limiten los dominios en la pestaña Security (allowlist, máximo 10 hostnames).
- **No combinen `enable_auth` con la allowlist** en el mismo agente.
- Existe el atributo `signed-url` como alternativa a `agent-id`.
- Otros atributos: `override-prompt`, `override-first-message`, `override-voice-id`, `dynamic-variables='{"k":"v"}'`, `variant`, `server-location`.

Client tools en el widget:

```js
document.querySelector("elevenlabs-convai").addEventListener("elevenlabs-convai:call", (e) => {
  e.detail.config.clientTools = { abrirMapa: ({ lat, lng }) => { /* ... */ return "ok"; } };
});
```

### React (`@elevenlabs/react` 1.x)

**Cambio importante:** desde la v1 **todos los hooks requieren `<ConversationProvider>`**. El código 0.x que usaba `useConversation()` suelto se rompe; ElevenLabs tiene un skill de migración: `npx skills add elevenlabs/packages`.

**Hooks:**
- Granulares (re-renderizan menos): `useConversationControls`, `useConversationStatus`, `useConversationInput`, `useConversationMode`, `useConversationFeedback`, `useRawConversation`, `useConversationClientTool`.
- `useConversation`: los junta todos.

**Opciones del provider o de `useConversation`:** `clientTools`, `overrides`, `textOnly`, `serverLocation` (`"us"` por defecto, `"eu-residency"`, `"in-residency"`, `"global"`) e `isMuted`/`onMutedChange`.

**Callbacks:** `onConnect`, `onDisconnect`, `onMessage`, `onError`, `onModeChange` (hablando o escuchando), `onStatusChange`, `onVadScore`, `onAudioAlignment`, `onAgentChatResponsePart`, `onUnhandledClientToolCall`.

**`startSession`:**
- Acepta `{ agentId | signedUrl | conversationToken, userId, dynamicVariables, overrides, connectionType }`.
- Devuelve el `conversationId`.

**Métodos:** `endSession`, `sendUserMessage` (texto), `sendContextualUpdate` (contexto sin pedir respuesta, p. ej. "el usuario abrió el carrito"), `sendUserActivity`, `sendFeedback`, `setVolume`, `sendMCPToolApprovalResult`.

En el paso 0 hay un ejemplo mínimo completo.

### JS vanilla (`@elevenlabs/client`)

```ts
import { Conversation } from "@elevenlabs/client";
const conv = await Conversation.startSession({
  conversationToken: token,               // o agentId (público) o signedUrl (WebSocket)
  onMessage: (m) => console.log(m),
  onModeChange: (m) => console.log(m),
});
// conv.sendUserMessage("hola"); conv.endSession();
```

### Backend Node: token (WebRTC) o signed URL (WebSocket)

```ts
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
const el = new ElevenLabsClient();
// WebRTC (por defecto para voz):
const { token } = await el.conversationalAi.conversations.getWebrtcToken({ agentId });
// WebSocket:
const { signedUrl } = await el.conversationalAi.conversations.getSignedUrl({ agentId }); // ojo: camelCase
```

| Ruta REST | Responde | Uso |
|---|---|---|
| `GET /v1/convai/conversation/token?agent_id=...` | `{ token }` | WebRTC |
| `GET /v1/convai/conversation/get-signed-url?agent_id=...` | `{ signed_url }` | WebSocket |

El signed URL **vale 15 minutos para iniciar** la conversación; la sesión puede durar más. La validez del token WebRTC queda **(sin confirmar)**.

**Trampa:** un snippet JS de la documentación lee `response.signed_url`, pero el SDK de TS devuelve `signedUrl`.

**WebRTC vs WebSocket:**
- Voz usa **WebRTC** por defecto (audio fijo en `pcm_48000`); texto usa **WebSocket**.
- Se fuerza con `connectionType: "webrtc" | "websocket"`.
- WebSocket crudo: `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=...`. Eventos del cliente: `conversation_initiation_client_data`, `user_message`, `contextual_update`, `user_activity`.
- Para apps solo de texto también existe una API REST (alpha): `POST /v1/convai/conversations`, luego `POST .../{id}/messages` y `.../messages/stream` (SSE).

### Python (probar el agente desde la terminal)

```python
# pip install "elevenlabs[pyaudio]"
import os
from elevenlabs.client import ElevenLabs
from elevenlabs.conversational_ai.conversation import Conversation
from elevenlabs.conversational_ai.default_audio_interface import DefaultAudioInterface

el = ElevenLabs(api_key=os.environ["ELEVENLABS_API_KEY"])
conv = Conversation(el, os.environ["AGENT_ID"], requires_auth=True,
                    audio_interface=DefaultAudioInterface(),
                    callback_agent_response=lambda r: print("Agente:", r),
                    callback_user_transcript=lambda t: print("Tú:", t))
conv.start_session()
print("conversation_id:", conv.wait_for_session_end())
```

Fuentes: https://elevenlabs.io/docs/eleven-agents/customization/widget · https://elevenlabs.io/docs/eleven-agents/libraries/react · https://elevenlabs.io/docs/eleven-agents/libraries/java-script · https://elevenlabs.io/docs/eleven-agents/libraries/python · https://elevenlabs.io/docs/eleven-agents/customization/authentication · https://elevenlabs.io/docs/eleven-agents/api-reference/conversations/get-signed-url

---

## 6. Telefonía: Twilio, SIP, llamadas salientes, batch/campañas y WhatsApp

### Importar un número: `POST /v1/convai/phone-numbers`

- **Twilio:** `{ "provider": "twilio", "label", "phone_number", "sid", "token", "agent_id"?, "enable_sms"? }`.
  - `sid` puede ser `AC…` (cuenta) o `SK…` (API key, con `account_auth_token`).
  - ElevenLabs configura el número en Twilio automáticamente.
  - Los "verified caller IDs" de Twilio solo sirven para **llamadas salientes**.
- **SIP trunk:** `{ "provider": "sip_trunk", "label", "phone_number", "agent_id", "inbound_trunk_config", "outbound_trunk_config" }`.
  - Endpoint: `sip:sip.rtc.elevenlabs.io:5060` (TCP/UDP); TLS en `sip:sip.rtc.elevenlabs.io:5061;transport=tls`; IP estática en `sip-static.rtc.elevenlabs.io`.
  - Códecs G.722/G.711; autenticación digest o ACL.
- También existe `exotel`.
- **(Sin confirmar)** la disponibilidad de números chilenos en Twilio y los requisitos regulatorios. Para la demo, lo más simple es verificar su propio celular como caller ID y hacer llamadas salientes. Lo que permite una cuenta trial de Twilio hacia Chile también queda **(sin confirmar)**.

### Llamada saliente

```ts
const r = await el.conversationalAi.twilio.outboundCall({
  agentId, agentPhoneNumberId: "<phone_number_id>", toNumber: "+569XXXXXXXX",
  conversationInitiationClientData: { dynamicVariables: { nombre: "Ana" } },
});
// SIP: el.conversationalAi.sipTrunk.outboundCall({ ...mismo, sin grabación })
```

**Endpoints REST:**
- `POST /v1/convai/twilio/outbound-call` con `{ agent_id, agent_phone_number_id, to_number, conversation_initiation_client_data, call_recording_enabled, telephony_call_config }`.
- `POST /v1/convai/sip-trunk/outbound-call`.
- `POST /v1/convai/twilio/register-call`: devuelve TwiML si quieren controlar la llamada desde su propio flujo de Twilio.

**`conversation_initiation_client_data`** acepta `dynamic_variables`, `conversation_config_override`, `user_id`, `branch_id`, `environment`, `custom_llm_extra_body`, `starting_workflow_node_id` y `procedure_ids`.

### Batch calling → Campaigns

**Batch calling:**
- REST: `POST /v1/convai/batch-calling/submit` con `{ call_name, agent_id, agent_phone_number_id, recipients: [{ id?, phone_number | whatsapp_user_id, conversation_initiation_client_data }], scheduled_time_unix?, timezone?, target_concurrency_limit? }`.
- SDK: `conversationalAi.batchCalls.create(...)`.
- Concurrencia: el mínimo entre el 50% de la del workspace y el 70% de la del agente.
- No funciona con ZRM.

**La documentación avisa que las Campaigns reemplazan al batch calling.** Campaigns:
- REST: `POST /v1/convai/outbound-campaigns/campaigns/submit`.
- SDK: `conversationalAi.outboundCampaigns.create(...)`.
- CLI: `elevenlabs agents outbound-campaigns create --json ...`.
- Tienen reintentos, ventanas horarias, callbacks y canal teléfono o WhatsApp.

### WhatsApp

**Configuración:** se conecta la cuenta de WhatsApp Business en el dashboard (Channels → WhatsApp, autorizando con Meta).

**Endpoints:**
- `POST /v1/convai/whatsapp/outbound-message`: `{ whatsapp_phone_number_id, whatsapp_user_id, template_name, template_language_code, template_params, agent_id }`.
- `POST /v1/convai/whatsapp/outbound-call`: `{ whatsapp_phone_number_id, whatsapp_user_id, whatsapp_call_permission_request_template_name, whatsapp_call_permission_request_template_language_code, agent_id }`. Pide permiso para llamar mediante una plantilla.

**Detalles:**
- El `whatsapp_user_id` es el número con código de país, solo dígitos (p. ej. `569XXXXXXXX`).
- Un chat inactivo se cierra 15 minutos después de la última respuesta del agente.
- Requiere plantillas aprobadas por Meta, así que en 24 horas es arriesgado.

Fuentes: https://elevenlabs.io/docs/eleven-agents/phone-numbers/twilio-integration/native-integration · https://elevenlabs.io/docs/eleven-agents/phone-numbers/sip-trunking · https://elevenlabs.io/docs/eleven-agents/phone-numbers/batch-calls · https://elevenlabs.io/docs/eleven-agents/phone-numbers/campaigns · https://elevenlabs.io/docs/eleven-agents/whatsapp/outbound

---

## 7. Después de la llamada: webhooks con HMAC, transcripciones, evaluación, extracción de datos y la API de conversaciones

### Webhook post-llamada

**Cómo se configura:**
- Webhook del workspace: Agents → Settings, o `elevenlabs.webhooks.create({ settings: { authType: "hmac", name, webhookUrl, requestHeaders } })`.
- Por agente: `platform_settings.workspace_overrides.webhooks` con `{ post_call_webhook_id, events }`. Eventos: transcript, audio, call_initiation_failure, answering_machine_detection, unredacted_*.

**Tipos de payload** (`{ type, event_timestamp, data }`):
- `post_call_transcription`: `data` incluye `agent_id`, `conversation_id`, `status`, `transcript[]`, `metadata`, `analysis` y `conversation_initiation_client_data`. Dentro de `analysis` van `call_successful`, `transcript_summary`, `evaluation_criteria_results` y `data_collection_results`.
- `post_call_audio`: `full_audio` en base64, MP3.
- `call_initiation_failure`.

**Reglas de entrega:**
- **Respondan 200.** Tras 10 fallos seguidos, y si no hubo ningún éxito en 7 días, se desactiva solo.
- Los reintentos son opcionales: hasta 5, el último a los 30 minutos. Hagan el handler idempotente.

**Firma:** header `ElevenLabs-Signature: t=<timestamp>,v0=<hex>`, donde `v0 = HMAC-SHA256(secret, "<t>.<rawBody>")`, con tolerancia de 30 minutos.

```ts
import express from "express";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
const el = new ElevenLabsClient();
const app = express();

// El cuerpo debe quedar CRUDO para verificar la firma
app.post("/webhooks/elevenlabs", express.text({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    event = await el.webhooks.constructEvent(req.body, req.header("elevenlabs-signature")!, process.env.EL_WEBHOOK_SECRET!);
  } catch {
    res.status(401).send("firma inválida");
    return;
  }
  if (event.type === "post_call_transcription") {
    const { conversation_id, analysis } = event.data;
    console.log(conversation_id, analysis.call_successful, analysis.transcript_summary, analysis.data_collection_results);
  }
  res.sendStatus(200);
});
```

```python
# Python (FastAPI): los nombres de los argumentos son rawBody / sig_header / secret
event = el.webhooks.construct_event(rawBody=(await request.body()).decode(),
                                    sig_header=request.headers.get("elevenlabs-signature"),
                                    secret=os.environ["EL_WEBHOOK_SECRET"])  # devuelve dict
```

### Evaluación y extracción de datos (`platform_settings`)

```json
{
  "evaluation": { "criteria": [
    { "id": "resolvio", "name": "Resolvió la consulta", "type": "prompt",
      "conversation_goal_prompt": "¿El agente entregó al menos una farmacia de turno con dirección y horario?" }
  ]},
  "data_collection": {
    "comuna": { "type": "string", "description": "Comuna que pidió la persona" },
    "emergencia": { "type": "boolean", "description": "¿La persona describió una emergencia médica?" }
  }
}
```

- `criteria` también acepta `use_knowledge_base`, `scope`, `llm` (solo modelos GPT) y `scoring_mode` (`binary` o `numeric_uniform`).
- Otros campos relacionados: `analysis_items`, `analysis_llm` y `summary_language` (pónganlo en español).
- Guardrails de plataforma (`platform_settings.guardrails`): `focus`, `prompt_injection`, `content` y `custom`, con salida `end_call` o `retry`.

### API de conversaciones

**Endpoints:**
- `GET /v1/convai/conversations`. Filtros: `agent_id`, `cursor`, `call_successful`, `user_id`, `tool_names`, …
- `GET /v1/convai/conversations/{id}`: transcripción, tool calls, análisis y metadata.
- `GET /v1/convai/conversations/{id}/audio`.
- `GET /v1/convai/conversations/{id}/files/{file_id}`: archivos que subió el usuario.

```ts
const { conversations } = await el.conversationalAi.conversations.list({ agentId });
const detalle = await el.conversationalAi.conversations.get(conversations[0].conversationId);
```

**Errores 504:** desde el 26-11-2026 la API `/v1/convai` corta las peticiones lentas con **504**. Reintenten con backoff.

Fuentes: https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks · https://elevenlabs.io/docs/eleven-agents/customization/agent-analysis/success-evaluation · https://elevenlabs.io/docs/eleven-agents/customization/agent-analysis/data-collection · https://elevenlabs.io/docs/eleven-agents/best-practices/guardrails · https://elevenlabs.io/docs/eleven-agents/api-reference/conversations/list · https://elevenlabs.io/docs/changelog

---

## 8. Tests y evals

**Crear un test:** `POST /v1/convai/agent-testing/create`, con `type` igual a `llm`, `tool` o `simulation`.
- **`llm`:** `chat_history` más `success_condition` y `success_examples` / `failure_examples`. Evalúa la siguiente respuesta.
- **`tool`:** `chat_history` más `tool_call_parameters` (qué tool y qué parámetros se esperan; **estructura exacta sin confirmar**) y `check_any_tool_matches`.
- **`simulation`:** un usuario simulado conversa con el agente.
  - `simulation_scenario` (persona y situación).
  - `success_conditions[]`.
  - `simulation_max_turns` (5 por defecto, máximo 50).
  - `tool_mock_config` / `tool_mock_overrides`.
  - `simulated_user_model` y `evaluation_model`.
  - `dynamic_variables`.

**Correr los tests:**
- `POST /v1/convai/agents/{agent_id}/run-tests` con `{ tests: [{ test_id }], repeat_count (2-20), branch_id, agent_config_override }`.
- Resultado: `GET /v1/convai/test-invocations/{id}`.
- Se pueden adjuntar tests al agente con `platform_settings.testing.attached_tests`.

**Deprecado:** `POST /v1/convai/agents/{id}/simulate-conversation` (y su versión stream) → usen los tests de tipo `simulation`.

**Mocks de tools:** `response_mocks` al crear la tool (`mock_result`, `parameter_conditions`, `is_error`).

```ts
const { id } = await el.conversationalAi.tests.create({
  type: "simulation",
  name: "Vecina apurada en Ñuñoa",
  simulationScenario: "Eres una señora mayor en Ñuñoa que necesita una farmacia abierta ahora; hablas rápido y das la comuna a la segunda pregunta.",
  successConditions: ["El agente llamó a buscar_farmacias_de_turno con comuna Ñuñoa", "No recomendó medicamentos"],
  simulationMaxTurns: 8,
});
const run = await el.conversationalAi.agents.runTests(agentId, { tests: [{ testId: id }] });
```

**CLI:**
- `elevenlabs tests add "<nombre>" --template <...>` (los nombres de las plantillas quedan **sin confirmar**).
- `elevenlabs tests push` / `pull`.
- `elevenlabs agents test <agent_id>`.

Fuentes: https://elevenlabs.io/docs/eleven-agents/customization/agent-testing · https://elevenlabs.io/docs/eleven-agents/api-reference/tests/create · https://elevenlabs.io/docs/eleven-agents/operate/cli

---

## 9. MCP oficial para Claude Code

**Cambio importante:** el repo `elevenlabs/elevenlabs-mcp` (PyPI `elevenlabs-mcp` 0.12.2, `uvx elevenlabs-mcp`, Python >= 3.11) está **archivado/deprecado**. Lo reemplaza el **MCP alojado** en `https://api.elevenlabs.io/v1/mcp`: entra con OAuth, **no necesita API key ni uv**.

**Solo el MCP:**

```bash
claude mcp add --transport http elevenlabs https://api.elevenlabs.io/v1/mcp
# dentro de Claude Code: /mcp → elevenlabs → autenticar en el navegador
```

**Plugin oficial (MCP + skills):**

```bash
claude plugin marketplace add elevenlabs/plugin
claude plugin install elevenlabs@elevenlabs
claude mcp login plugin:elevenlabs:elevenlabs
# luego /reload-plugins
```

**Solo los skills** (sin MCP): `npx skills add elevenlabs/skills`, o `--skill agents` para el de agentes.

**Qué hace el MCP alojado:**
- Crea y edita agentes, workflows, tools, la base de conocimiento, tests y simulaciones.
- Importa números, lanza batch calls y gestiona secretos, conversaciones, ramas, signed URLs, WhatsApp, TTS y otros.
- El changelog del 17-11-2026 anunció 39 tools nuevas.

**Contradicción:** el changelog del 17-11 dice que las ediciones quedan en **borrador** y solo la tool de publicar las deja vivas, pero la página del MCP alojado todavía advierte que **publica directo en `main`**. Asuman lo peor: prueben en una rama.

**Si igual quieren el MCP local antiguo** (sin mantenimiento):

```bash
claude mcp add elevenlabs -e ELEVENLABS_API_KEY=sk_... -- uvx elevenlabs-mcp
```

- Variables de entorno opcionales: `ELEVENLABS_MCP_BASE_PATH`, `ELEVENLABS_MCP_OUTPUT_MODE` (`files|resources|both`) y `ELEVENLABS_API_RESIDENCY`.
- Sus tools: `text_to_speech`, `speech_to_text`, `search_voices`, `search_voice_library`, `create_agent`, `add_knowledge_base_to_agent`, `list_agents`, `get_agent`, `list_conversations`, `get_conversation`, `simulate_conversation` (usa el endpoint deprecado), `make_outbound_call`, `list_phone_numbers`, `voice_clone`, `compose_music`, …
- Para la hackatón no lo recomiendo.

**Alternativa para Claude Code:** `elevenlabs generate-skills` genera los SKILL.md de toda la CLI, sin key y offline.

Fuentes: https://elevenlabs.io/docs/eleven-agents/operate/hosted-mcp · https://github.com/elevenlabs/elevenlabs-mcp · https://pypi.org/project/elevenlabs-mcp/ · https://elevenlabs.io/docs/changelog (17-11-2026)

---

## 10. Límites, costos y voces para español de Chile

**Planes de agentes** (precio mensual en USD; leídos en elevenlabs.io/pricing/agents el 05-12-2026):

| Plan | USD/mes | Minutos de agente incluidos | Llamadas concurrentes |
|---|---|---|---|
| Free | 0 | 15 | 4 |
| Starter | 6 | 75 | 6 |
| **Creator** (el que regala la hackatón por 1 mes) | 22 | **275** | **10** |
| Pro | 99 | 1.238 | 20 |
| Scale | 299 | 3.738 | 30 |
| Business | 990 | 12.375 | 40 |

**Cobros adicionales:**
- Minuto extra: USD 0,080.
- Mensaje de texto: USD 0,010.
- **Burst:** viene activo por defecto, permite hasta 3 veces la concurrencia (tope 300) y cobra esos minutos a USD 0,160.
- **El LLM se cobra aparte**, al costo del proveedor. Algunos Gemini y Claude regionales vía Vertex llevan +10%. El precio por minuto de cada modelo Claude queda **(sin confirmar)**: lo muestra el dashboard al elegir el modelo.
- El silencio de más de 10 segundos tiene 95% de descuento.
- La telefonía (Twilio/SIP) la cobra su proveedor.

**Límites que ya vimos:**
- Duración máxima de la conversación: `max_duration_seconds`, por defecto 600 s.
- System prompt: 2 MB.
- Archivos de la base de conocimiento: 20 MB; RAG según el plan (sección 4).
- Hasta 50 keywords de ASR por conversación.
- Allowlist: 10 dominios.
- Las cuentas Free no pueden usar algunas voces de la Voice Library.

**Para la demo:** 275 minutos alcanzan para unas 25 a 30 conversaciones de prueba de 10 minutos. Bajen `max_duration_seconds` a 180-300 para no quemar minutos.

**Voces y modelos para español de Chile:**
- **TTS:** `eleven_v4_turbo` (por defecto, multilingüe, unos 100 ms). Si quieren más expresividad, `eleven_v3_conversational`; si quieren latencia mínima, `eleven_flash_v2_5`. **Nunca** `eleven_flash_v2` ni `eleven_turbo_v2`, que son solo inglés.
- **IDs de voces chilenas: (sin confirmar).** La documentación solo lista voces en inglés. Búsquenlas con su key:
  - En el dashboard: Voice Library → filtro Language: Spanish → Accent.
  - Por API: `GET /v1/shared-voices?language=es&accent=<...>&locale=<...>`, que requiere autenticación. Los valores exactos de `accent` y `locale` para Chile quedan **(sin confirmar)**.
  - Una voz de la librería hay que agregarla a "My Voices" antes de usarla en un agente **(sin confirmar)**.
- **Otra opción:** clonar una voz propia (Instant Voice Cloning) o diseñar una con Voice Design. Qué incluye cada plan queda **(sin confirmar)**.
- **Pronunciación:**
  - `pronunciation_dictionary_locators` sirve para siglas ("RUT", "SII", "Fonasa").
  - `text_normalisation_type: "elevenlabs"` normaliza números, montos y fechas en el TTS; con `system_prompt` lo hace el LLM siguiendo el prompt.
  - Prueben cómo lee "$12.990" y "UF 35,5".
- **Acento en el prompt:** pidan "español de Chile, neutro, sin modismos de España" y den ejemplos de cómo decir horas y montos.

Fuentes: https://elevenlabs.io/pricing/agents · https://elevenlabs.io/docs/help-center/product/eleven-agents/how-much-does-eleven-agents-cost · https://elevenlabs.io/docs/overview/models · https://elevenlabs.io/docs/eleven-agents/customization/voice · https://elevenlabs.io/docs/eleven-agents/customization/voice/pronunciation-dictionary · https://elevenlabs.io/docs/help-center/product/eleven-agents/which-languages-can-i-use-with-eleven-agents

---

## 11. Guía de prompting: lo que funciona

**Estructura.** Usen secciones markdown con estos títulos (la guía los da en inglés, pero el contenido puede ir en español):
- `# Personality` (quién es)
- `# Environment` (dónde y con quién habla: voz, teléfono, web)
- `# Tone` (largo de las respuestas, muletillas, cómo leer números)
- `# Goal` (pasos numerados)
- `# Guardrails` (lo que nunca debe hacer)
- `# Tools` (por cada tool: **cuándo** usarla, **cómo** llenar los parámetros y **qué hacer si falla**)

**Reglas prácticas de la guía:**
- **Corto y concreto.** El mínimo viable es rol + objetivo + guardrails + tools. Más de unos 2000 tokens agrega latencia.
- **Énfasis.** Marquen lo crítico ("Esto es importante") y repitan 1 o 2 reglas clave; no más, porque si todo es importante nada lo es.
- **Escritura para la voz.** Nada de markdown, listas, URLs ni emojis en las respuestas. Respuestas de 1 a 3 oraciones, y una pregunta a la vez.
- **Normalización de texto.** Elijan entre `system_prompt` (el LLM escribe "nueve y media") y `elevenlabs` (lo hace el TTS) y sean consistentes.
- **Formatos explícitos en las tools.** Pongan ejemplos en la descripción de cada parámetro: correo "nombre@dominio.cl", teléfono "+56912345678", RUT "12345678-9". El LLM transcribe "doce millones..." y hay que decirle cómo normalizarlo.
- **Errores de tools.** Digan qué hacer si una tool falla (disculparse una vez, ofrecer una alternativa, no inventar). Recuerden la trampa de `tool_error_handling_mode`.
- **Especialización.** Un agente, un objetivo. Para varios objetivos: un orquestador más especialistas (transfer_to_agent o workflow).
- **Fecha y hora.** Definan `timezone: "America/Santiago"` o pasen `{{system__time}}`.
- **Guardrails.** Usen también los de plataforma (Focus, Manipulation/prompt injection, Content, Custom), no solo el prompt.

Fuentes: https://elevenlabs.io/docs/eleven-agents/best-practices/prompting-guide · https://elevenlabs.io/docs/eleven-agents/best-practices/guardrails

---

## 12. Trampas, deprecaciones y cambios recientes (resumen)

1. **Nombres:**
   - Rebrand a ElevenAgents con docs en `/docs/eleven-agents/`, pero la API sigue en `/v1/convai` y los SDK en `conversationalAi`.
   - El paquete npm `elevenlabs` está deprecado: usen `@elevenlabs/elevenlabs-js`.
2. **CLI:** `@elevenlabs/agents-cli` y `@elevenlabs/convai-cli` están deprecados. Usen `@elevenlabs/cli` (comando `elevenlabs agents ...`). `push` sobrescribe `main`.
3. **MCP local archivado:** `elevenlabs-mcp` quedó atrás; usen el MCP alojado `https://api.elevenlabs.io/v1/mcp` (OAuth). La documentación se contradice sobre si publica directo o deja borradores.
4. **React v1:** obligatorio `<ConversationProvider>`; hay hooks granulares nuevos.
5. **TTS:**
   - `eleven_flash_v2` y `eleven_turbo_v2` son solo inglés.
   - El valor por defecto de la API es `eleven_v4_turbo`, pero la página de idiomas habla de Flash v2. Fijen el modelo a mano.
6. **Errores de webhook invisibles:** `tool_error_handling_mode: "auto"` = `hide`. Usen `passthrough` o respondan 200 con `error`.
7. **Tools sin HMAC:** protéjanlas con un header secreto (`{ secret_id }`). El HMAC existe solo en los webhooks post-llamada.
8. **MCP:**
   - Viene apagado por workspace.
   - `always_ask` del ejemplo oficial no es válido.
   - La aprobación por defecto exige aprobar cada llamada.
   - El transporte por defecto es SSE: pidan `STREAMABLE_HTTP` si su servidor es Streamable HTTP.
9. **`signedUrl` vs `signed_url`:** el SDK de TS usa camelCase.
10. **Overrides:** fallan si no están habilitados en `platform_settings.overrides`.
11. **Deprecados:** `simulate-conversation` (usen tests `simulation`), la RAG tool legacy, `prompt.tools`, `enable_versioning`, `optimize_streaming_latency`, `disable_interruptions` y `force_pre_tool_speech`.
12. **Modelos:**
    - `gpt-4o`, `gpt-4o-mini`, `gpt-4.1` y `gpt-4.1-mini` empiezan a desviarse a `gpt-6-luna` el 15-12-2026 y se apagan el 14-01-2027.
    - Gemini 2.5 Flash y Flash-Lite se retiraron el 30-11-2026.
    - El ASR por defecto es `scribe_v3_live` desde el 30-11-2026.
13. **Batch calling → Campaigns** (`outboundCampaigns`).
14. **504 en `/v1/convai`** desde el 26-11-2026: reintentar con backoff.
15. **Realtime models** (`eleven_realtime_v1_mini|max`) para todos desde el 02-11-2026: ignoran la configuración de LLM, TTS y ASR, y no sirven con custom LLM.
16. **Widget:** necesita un agente público; no mezclen allowlist con `enable_auth`.
17. **Client tools:** sin `expects_response: true` el LLM no espera la respuesta. Nunca las usen para validar pagos.

---

## 13. Pistas para los tracks de la hackatón

- **Agent-ready government:**
  - Agente de voz o teléfono que consulta datos del Estado vía el MCP del kit (`farmacias_de_turno`, `indicadores_economicos`, `buscar_datos_abiertos`, `licitaciones_activas`) registrado como MCP server (sección 3.4), o con webhooks directos (paso 0).
  - Voz más teléfono sirve para adultos mayores o personas sin internet: es el argumento del pitch.
  - Usen `data_collection` para mostrar métricas de impacto (comunas consultadas, emergencias derivadas).
- **Agent infrastructure:**
  - Un custom LLM propio (sección 1) o un servidor MCP que otros agentes de ElevenLabs puedan usar.
  - El A2A server de ElevenLabs está en alpha y se habilita por workspace: `https://api.elevenlabs.io/v1/convai/a2a/{agent_id}` y `/.well-known/agent-card.json`. Para la hackatón queda **(sin confirmar)**.
- **Payku:**
  - El agente nunca cobra desde una client tool.
  - Una **webhook tool** en su backend crea el link de pago en Payku. El agente lo envía por SMS, WhatsApp o pantalla; la confirmación llega por el webhook de Payku a su backend, que la pasa al agente con `sendContextualUpdate` o una tool de consulta.
  - Confirmen con la persona antes de generar cualquier cobro (regla del kit). Ver `referencias/payku-docs-oficial-es.md`.
- **Flyra:** webhook tools contra la API REST de Flyra (agendar trabajo, cotizar), o su servidor MCP registrado en el agente (ver el skill `flyra`).
- **Premio "Mejor uso de ElevenLabs":**
  - Muestren lo que solo da la voz: interrupciones naturales, español chileno bien pronunciado, tools en vivo, teléfono real, evaluación automática post-llamada y tests de simulación.
  - Lleven al pitch el dashboard de conversaciones con `call_successful` y los datos extraídos.

Fuentes: https://elevenlabs.io/docs/eleven-agents/customization/tools/mcp · https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables · https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks · https://elevenlabs.io/docs/llms.txt
