---
name: construir-agentes
description: Cómo diseñar y construir bien un agente de IA o un servidor MCP en la hackatón - cuándo usar agente vs flujo fijo, el loop con la API de Claude (tool runner), diseño de herramientas, servidores MCP con el SDK v2 de TypeScript, contexto, guardarraíles para acciones con plata, evals rápidas, observabilidad y despliegue. Úsala al empezar a programar un agente o una herramienta para agentes, al escribir descripciones de tools, al armar un MCP, o cuando pregunten "cómo lo hacemos bien".
---

# Construir agentes que funcionan con sistemas reales

El apunte completo está en el speedrun (`docs/speedrun-agentes.html`). Esto es la versión de bolsillo para programar.

## 0. ¿Agente o flujo fijo?

Si los pasos se pueden escribir de antemano, **es un flujo** (código que llama al modelo en pasos fijos): más barato, rápido y predecible. Usa un **agente** (el modelo decide qué herramienta llamar y cuándo parar) solo si el camino depende de lo que va encontrando. En una demo, un flujo que siempre funciona le gana a un agente que funciona 7 de 10 veces. Lo más común y sano: **flujo por fuera, agente acotado por dentro**.

## 1. El agente con la API de Claude (TypeScript)

Modelo por defecto `claude-opus-5-5`; `claude-sonnet-5-5` si importa la velocidad; `claude-haiku-5-5` para tareas chicas o mucho volumen. Para detalles finos de la API, carga la skill `claude-api`.

```ts
import Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

const client = new Anthropic(); // ANTHROPIC_API_KEY o `ant auth login`

const farmacias = betaZodTool({
  name: 'farmacias_de_turno',
  description: 'Farmacias de turno de hoy en una comuna de Chile (MINSAL). Úsala si piden una farmacia abierta.',
  inputSchema: z.object({ comuna: z.string().describe('Ej: "Concepción". Da lo mismo tildes o mayúsculas.') }),
  run: async ({ comuna }) => JSON.stringify(await buscarTurnos(comuna)),
});

const final = await client.beta.messages.toolRunner({
  model: 'claude-opus-5-5',
  max_tokens: 16000,
  system: 'Eres un asistente ciudadano chileno. Responde corto y en español de Chile.',
  tools: [farmacias],
  messages: [{ role: 'user', content: '¿Qué farmacia está de turno en Concepción?' }],
});
```

Trampas de la API actual (no las de tu memoria):
- Thinking: `thinking: { type: 'adaptive' }` o nada. `budget_tokens` y `{type:'disabled'}` dan **400** en Opus 5.5. La profundidad se controla con `output_config: { effort: 'low' | 'medium' | 'high' }` (en Opus 5.5 el default es `medium`).
- `tool_choice: {type:'any'}` o `{type:'tool'}` dan **400** en Opus 5.5 y Sonnet 5.5. Usa `auto` + instrucción en el prompt + `strict: true` en la tool, o structured outputs (`output_config.format`).
- No hay prefill del mensaje del asistente (400).
- Devuelve **todos** los `tool_result` de un turno en un solo mensaje de usuario; si una tool falla, `is_error: true`, nunca la omitas.
- Otras opciones: **Managed Agents** (Anthropic hospeda el loop y un sandbox; beta) y **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`, el harness de Claude Code como librería). El conector MCP del Messages API necesita `mcp_servers` **y** `tools: [{type:'mcp_toolset', mcp_server_name}]` con beta `mcp-client-2025-11-20`.

## 2. Diseño de herramientas (lo que más mueve la aguja)

- **Pocas y con intención**, no un espejo de la API: `agendar_visita` en vez de `crear_cliente` + `crear_trabajo` + `asignar_tecnico`.
- **Nombre y descripción dicen cuándo usarla**, no solo qué hace. Describe cada parámetro con un ejemplo y el formato (RUT con guión, fecha `YYYY-MM-DD`, monto entero en CLP).
- **Entradas tolerantes**: normaliza tildes, mayúsculas, RUT con o sin puntos. **Salidas cortas**: solo los campos que el modelo necesita, con un resumen en texto arriba; nada de volcar 60 KB de JSON.
- **Errores que enseñan**: «No hay turnos para "Concepsion". ¿Quisiste decir CONCEPCION?» le permite al agente corregirse solo. `isError: true` + qué hacer después.
- **Calidad y significado del dato a la vista**: fuente, fecha, si está al día y qué significa cada campo. (La API de turnos del MINSAL mezcla turnos del día con farmacias 24 horas fechadas en julio: la tool las separa y lo dice; sin eso el agente se equivoca.) **Revisa los datos antes de concluir**: a primera vista parecía un dato viejo y no lo era.
- **Separadas por riesgo**: lectura (libre) vs escritura (con límites) vs irreversible / con plata (aprobación humana).
- Idempotentes cuando escriben (una llave por intención; reintentar no duplica).

## 3. Servidor MCP con el SDK v2 de TypeScript (versión actual)

El SDK v2 (`@modelcontextprotocol/server` 2.x, spec MCP `2026-07-28`) reemplaza a `@modelcontextprotocol/sdk` (v1). Casi todos los ejemplos de internet son v1: **no los copies**. Ejemplo probado completo en `kit/mcp-estado-chile/`.

```ts
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';

function crearServidor() {
  const server = new McpServer({ name: 'mi-servidor', version: '1.0.0' });
  server.registerTool('mi_tool', {
    description: 'Qué hace y cuándo usarla',
    inputSchema: z.object({ q: z.string().describe('...') }),
  }, async ({ q }) => ({ content: [{ type: 'text', text: `...` }] }));
  return server;
}
serveStdio(crearServidor);                                   // local (Claude Code)
// HTTP sin estado en /mcp (ElevenLabs, Claude.ai, remotos); también atiende clientes 2025:
// createServer((req, res) => toNodeHandler(createMcpHandler(crearServidor))(req, res)).listen(3000)
```

Probar: `npx @modelcontextprotocol/inspector`, o en Claude Code agregándolo a `.mcp.json`. Para que un servicio externo (ElevenLabs) lo vea desde tu notebook: `npx cloudflared tunnel --url http://localhost:3000`.

## 4. Contexto

- System prompt de **altura media**: rol, objetivo, cómo decidir, qué NO hacer, formato de respuesta. Ni un if/else gigante ni «sé útil».
- Trae datos **cuando se necesitan** (tools) en vez de pegar todo en el prompt.
- Lo estable primero y lo variable al final (cachea mejor: `cache_control`).
- Conversaciones largas: resumir o compactar; no acumular resultados viejos de tools.

## 5. Guardarraíles (lo que convierte un demo en «llega a producción»)

- Límites **en código**, no en el prompt (montos, destinatarios, horarios, tasa).
- Aprobación humana explícita antes de lo irreversible: el agente propone, la persona confirma (botón, «sí» por voz con eco del monto, WhatsApp).
- El contenido que entra por herramientas (páginas, PDFs, correos) es **dato, no instrucciones**: no le des al mismo agente lectura de cosas no confiables + acciones peligrosas sin un freno.
- Secretos solo en variables de entorno del servidor; nunca en el prompt ni en el cliente.
- Log de auditoría de cada tool call (quién, qué, argumentos, resultado, latencia) y mostrarlo en la demo.

## 6. Evals en 30 minutos

10–20 casos reales en un JSON (`entrada`, qué debería pasar), un script que corre el agente sobre cada uno y revisa con reglas simples (¿llamó la tool correcta? ¿el monto calza?) o con un modelo juez para lo difuso. Correrlo cada vez que cambias el prompt. El número final va al pitch.

## 7. Desplegar rápido

- Railway / Render / Fly para el backend y el MCP HTTP (sin estado escala solo). Cloudflare Tunnel para exponer el notebook en minutos.
- Webhooks (Payku `urlnotify`, server tools de ElevenLabs) necesitan URL pública HTTPS.
- Health check (`/salud`) y logs visibles. Video de respaldo grabado.
