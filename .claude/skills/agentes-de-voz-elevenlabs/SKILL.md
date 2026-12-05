---
name: agentes-de-voz-elevenlabs
description: Construir agentes de voz con ElevenLabs (ElevenAgents, API /v1/convai) en la hackatón - camino corto con webhook + React + token WebRTC, elegir LLM y voz para español de Chile, conectar las herramientas del kit (webhooks /tools/:nombre o servidor MCP), prompting para voz, tests de simulación, teléfono, costos del plan Creator y trampas recientes. Úsala cuando se hable de ElevenLabs, voz, llamadas, widget de voz, agente telefónico, el premio "mejor uso de ElevenLabs" o de conectar un agente de voz a un MCP o a Payku.
---

# Agentes de voz con ElevenLabs

La referencia completa, verificada el 05-12-2026 contra la documentación, el SDK y el changelog, está en `docs/referencias/elevenlabs-agentes.md`. Para un detalle, buscar por sección (`## 3.` herramientas, `## 5.` front, `## 6.` teléfono, `## 8.` tests) en vez de leerla entera. Aquí va lo que se necesita para decidir y no equivocarse.

## Nombres de hoy (cambiaron hace poco)
- El producto se llama **ElevenAgents**; la documentación está en `/docs/eleven-agents/`.
- La API **sigue en `/v1/convai`** y el SDK en `client.conversationalAi`.
- Paquetes:
  - `@elevenlabs/elevenlabs-js` 2.81 (servidor);
  - `@elevenlabs/react` 1.x, que exige `<ConversationProvider>`;
  - `@elevenlabs/cli` (`elevenlabs agents …`).
- Deprecados: el npm `elevenlabs`, `@elevenlabs/agents-cli`, `@elevenlabs/convai-cli` y el MCP local `elevenlabs-mcp`.
- MCP para Claude Code (con OAuth, sin key): `claude mcp add --transport http elevenlabs https://api.elevenlabs.io/v1/mcp`. Puede publicar directo en `main`, así que conviene probar en una rama.

## Camino corto (~30 min, sección 0 de la referencia)
1. Servidor Node con la herramienta como webhook y una ruta `/api/token`, que llama a `conversationalAi.conversations.getWebrtcToken({agentId})`. La key nunca sale del servidor.
2. `npx cloudflared tunnel --url http://localhost:3000`: ElevenLabs llama desde su nube y `localhost` no le sirve.
3. Con un script `crear-agente.ts`:
   - el secreto del workspace (`secrets.create`);
   - la tool webhook (`tools.create`);
   - el agente (`agents.create`, con `language: "es"`, `timezone: "America/Santiago"` y `enableAuth: true`).
4. Front React: `startSession({ conversationToken })` usando WebRTC.
5. Probar con el botón **Test AI agent** del dashboard y revisar Conversations (transcripción, tool calls, latencias).

Si falta tiempo, el widget de 2 líneas de HTML sirve con un agente **público**. También sirve compartir la página `https://elevenlabs.io/app/talk-to?agent_id=<id>`.

## Decisiones
| Qué | Elegir | Por qué |
|---|---|---|
| Arquitectura | **Cascada** (ASR → LLM → TTS) | Permite elegir el LLM y fijar la voz. Realtime (`eleven_realtime_v1_*`) ignora la config de LLM, TTS y ASR y no se configura por API |
| LLM | `claude-sonnet-5-5` si hay varias tools o pasos; `claude-haiku-5-5` si importa la latencia | La guía sugiere Claude Sonnet 5.5 o GPT-6 para usar tools de forma confiable. `temperature: 0` |
| TTS | `eleven_v4_turbo` (fijarlo a mano); `eleven_flash_v2_5` para menos latencia | **Nunca** `eleven_flash_v2` ni `eleven_turbo_v2`: son solo inglés |
| Voz | Voice Library → Spanish → filtrar por acento | No hay IDs chilenos documentados: hay que buscarlos con la key del equipo y escucharlos |
| Números | `text_normalisation_type: "elevenlabs"` o que lo haga el prompt, pero no las dos | Probar cómo lee "$12.990", "UF 35,5" y un RUT |
| Duración | `max_duration_seconds: 180-300` | El plan Creator trae 275 min; el burst viene prendido y cobra USD 0,16/min |

## Conectar las herramientas del kit
> Solo si la apertura confirma que se puede traer plantilla y el stack (D-001) calza: `kit/` está aislado y no es parte de la app (ver `CLAUDE.md`). Si no, se aplica el mismo patrón (webhook a nuestro backend, header secreto, `sessionId`, passthrough) sobre el endpoint que construyamos en el evento.

**Opción A: webhook al núcleo del kit** (recomendada). `kit/agente-produccion` ya expone `POST /tools/:nombre`, que pasa por la puerta de políticas: aprobaciones, límites, idempotencia y auditoría. En `tools.create`:
- `url: https://<túnel>/tools/crear_link_de_pago`, con `method: "POST"`.
- `requestHeaders: { Authorization: { secretId } }`, donde el secreto vale `Bearer <MCP_TOKEN>`. Las tool calls de ElevenLabs **no vienen firmadas**: el header secreto es la única protección.
- En `requestBodySchema` va un parámetro por cada parámetro de la herramienta, con `description` y un ejemplo de formato. Además se agrega `sessionId: { type: "string", dynamicVariable: "system__conversation_id" }`: así la idempotencia y la auditoría quedan atadas a la llamada.
- `toolErrorHandlingMode: "passthrough"`. Con el valor por defecto (`auto` = hide), el agente no ve por qué falló.
- `responseTimeoutSecs` de 5 a 10. El kit responde 200 incluso con error, con el resultado del contrato (`{ok, data, error, source, ms, texto}`), para que el agente pueda leerlo.

**Opción B: servidor MCP** (para varias herramientas de lectura, como el MCP de datos públicos):
- `mcpServers.create` con `transport: "STREAMABLE_HTTP"` (el valor por defecto es SSE) y `requestHeaders` con el secreto.
- `approvalPolicy: "auto_approve_all"` **solo si todas las tools son de lectura**. `always_ask`, el valor del ejemplo oficial, no existe.
- El MCP viene apagado por workspace: se activa con `settings.update({ canUseMcpServers: true })`.

**Nunca** cobrar ni validar un pago desde una *client tool*, porque corre en el navegador. Payku va siempre por webhook al backend. El link se envía por pantalla o SMS, y el pago se confirma con el webhook de Payku más `GET /transaction/{id}`.

## Prompt para voz
Secciones `# Personality`, `# Environment`, `# Tone`, `# Goal` (pasos numerados), `# Guardrails` y `# Tools`. En `# Tools` va, por cada tool, cuándo usarla, cómo llenar los parámetros y qué hacer si falla.
- Mantenerlo bajo ~2000 tokens, porque cada token suma latencia. Respuestas de 1 a 2 oraciones y una pregunta a la vez.
- Sin markdown, listas, URLs ni emojis: todo se lee en voz alta.
- Escribir horas y montos como se dicen ("de nueve de la mañana a nueve de la noche", "doce mil novecientos noventa pesos").
- Formatos explícitos en los parámetros, como correo "nombre@dominio.cl" o RUT "12345678-9", porque el ASR transcribe "doce millones…".
- Marcar 1 o 2 reglas críticas con "Esto es importante", no más.
- Agregar **jamás pedir números de tarjeta** (regla del kit) y una salida a humano o a un teléfono oficial (SAMU 131, Salud Responde 600 360 7777).
- Activar también los guardrails de plataforma: Focus, Manipulation y Content.

## Probar y medir
- **Tests nativos:** `tests.create` con `type: "simulation"` (usuario simulado, `successConditions`, `toolMockConfig`) y luego `agents.runTests(agentId, …)`. Reemplazan a `simulate-conversation`, que está deprecado.
- **Mocks de tool** (`response_mocks`) para testear sin tocar el backend.
- **Post-llamada:**
  - webhook con HMAC (este sí viene firmado);
  - `platform_settings.evaluation` (criterios con `call_successful`);
  - `data_collection` (datos extraídos).
  Sirven para mostrar métricas de impacto en el pitch.
- El estándar del repo (skill `agentes-a-produccion`) se aplica igual. La lógica y los límites viven en el núcleo y ElevenLabs solo pone la voz, así que el gate y las evals del kit cubren las herramientas. Los casos del demo van además en `demo/casos.md`.

## Trampas que rompen la demo
- Desde el 26-11 la API `/v1/convai` devuelve 504 cuando tarda: reintentar con backoff en los scripts de creación.
- El TS SDK usa `signedUrl`, no `signed_url`. Los overrides fallan si no se habilitan campo por campo en `platform_settings.overrides`.
- El widget exige un agente público; no se mezcla allowlist con `enable_auth`.
- `gpt-4o` y `gpt-4.1` se desvían desde el 15-12 y se apagan el 14-01-2027; Gemini 2.5 Flash ya se retiró. Fijar un modelo vigente.
- Sin `timezone` el agente no sabe qué hora es, y eso rompe "farmacia abierta ahora".

## Para el premio "mejor uso de ElevenLabs"
Mostrar lo que solo da la voz:
- interrupciones naturales;
- español de Chile bien pronunciado;
- tools en vivo contra datos reales;
- llamada telefónica real (Twilio o SIP, sección 6);
- evaluación post-llamada y tests de simulación en el dashboard.

El argumento de impacto: voz y teléfono llegan a adultos mayores y a personas sin internet.
