# Contratos entre módulos

Se acuerdan entre 17:30 y 18:30, apenas estén las piezas de `docs/idea.md`. Con esto cada dueño avanza en paralelo contra mocks.
Cambiar un contrato = avisar al equipo y anotarlo en `DECISIONS.md`. Claude Code no cambia este archivo sin que el humano lo pida.

## Formatos comunes (cualquier stack)

**Resultado de una herramienta o integración**
- `ok`: sí/no
- `data`: el resultado, si `ok`
- `error`: mensaje legible, si no `ok`
- `source`: de dónde vino (`croma`, `firecrawl`, `mock`, …)
- `ms`: cuánto tardó

**Evento de trace** (lo que la interfaz muestra del agente trabajando)
- `t`: timestamp
- `kind`: `tool_call` | `tool_result` | `llm` | `error`
- `name`: herramienta o paso
- `detail`: datos resumidos

**Endpoint del agente**
- Entrada: `input` (texto del usuario), `sessionId` opcional
- Salida: `answer` (texto) y `trace` (lista de eventos)

## Contratos de la idea elegida
| Módulo que expone | Función | Entrada | Salida | Quién lo usa |
|---|---|---|---|---|
| … | | | | |
