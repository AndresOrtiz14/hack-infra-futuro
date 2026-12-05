---
name: flyra
description: Usar la API REST y el servidor MCP de Flyra (CRM y back-office para empresas de servicios a domicilio - clientes, leads, trabajos y agenda, presupuestos, facturas, pagos, SMS, automatizaciones). Úsala cuando se hable de Flyra, del track de Flyra, de agendar trabajos o cotizar para una empresa de servicios con un agente.
---

# Flyra

Referencia oficial para LLMs copiada en `docs/referencias/flyra-llms.txt`. Fuente viva: https://developers.flyra.io/llms.txt · OpenAPI 3.1: https://developers.flyra.io/openapi.json

## Dos superficies, las mismas acciones

- **MCP**: `https://mcp.flyra.io/mcp` (Streamable HTTP, spec MCP `2025-11-25`). Más de 170 tools: clientes y leads, lista de precios, presupuestos, facturas, pagos y nómina, trabajos y agenda, mapa puerta a puerta, mensajes, correo y voz, tareas y automatizaciones.
  - En Claude.ai: conector personalizado con esa URL y login de Flyra (OAuth, sin API key).
  - En Claude Code: ya está en `.mcp.json` del kit; autenticar con `/mcp`. Con llave: header `Authorization: Bearer flr_live_…`.
- **REST**: `https://app.flyra.io/v2026-06-01/...` con `Authorization: Bearer flr_live_…` (la crea un admin en *Developer*, con permisos por recurso × lectura/escritura; sin permiso → 4xx). Cada llamada queda auditada.
  - Toda tool del MCP es también `POST /v2026-06-01/actions/{tool_name}` con el input como JSON → `{"data": …}`.
  - `GET /v2026-06-01/actions` lista todas las acciones con sus scopes y JSON Schemas: úsalo para descubrir qué hay antes de programar.
  - Listas paginan con `limit` y `offset`.

## Operaciones típicas

| Qué | Endpoint | Scope |
|---|---|---|
| Listar / crear clientes | `GET/POST /v2026-06-01/customers` (dedup por email + teléfono) | `customers:read/write` |
| Listar / crear leads | `GET/POST /v2026-06-01/leads` (idempotente con `external_lead_id`; dispara la automatización de lead nuevo) | `leads:read/write` |
| Lista de precios | `GET /v2026-06-01/services` | `services:read` |
| Presupuestos | `GET /v2026-06-01/estimates` | `estimates:read` |
| Trabajos | `GET/POST /v2026-06-01/jobs` (upsert de cliente y agenda) | `jobs:read/write` |

## Para el track

Flyra ya es «agent-ready» (MCP, permisos, auditoría). El valor está **encima**: agentes que operan el negocio (atender llamadas, cotizar, agendar, cobrar, hacer seguimiento) o lo que Flyra no tiene. Ojo: los datos de ejemplo usan teléfonos y precios de EE. UU. Combinación fuerte: recepcionista de voz de ElevenLabs + Flyra (agenda) + Payku (abono).
