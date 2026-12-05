# Servidor MCP: datos públicos de Chile

Ejemplo probado el 05-12-2026 contra las APIs reales, con el SDK v2 de MCP (`@modelcontextprotocol/server`).

| Tool | Fuente |
|---|---|
| `farmacias_de_turno` | MINSAL: separa turnos del día de farmacias 24 horas, avisa si un turno no es el vigente, caché de 5 min |
| `indicadores_economicos` | mindicador.cl (UF, UTM, dólar, euro, IPC) |
| `buscar_datos_abiertos` | datos.gob.cl (CKAN) |
| `licitaciones_activas` | Mercado Público (necesita `MERCADOPUBLICO_TICKET`) |

```bash
npm install
npm run stdio                          # para Claude Code (ya está en ../../.mcp.json)
MCP_TOKEN=secreto PORT=3000 npm run http   # HTTP en /mcp para ElevenLabs u otros agentes
npm run inspector                      # probar las tools a mano

# El modo HTTP expone las mismas herramientas de dos formas:
#   POST /mcp               servidor MCP (para agentes que hablan MCP)
#   GET  /tools             lista con JSON Schema (para configurar un agente)
#   POST /tools/<nombre>    webhook JSON (server tools de ElevenLabs)
curl -H "Authorization: Bearer secreto" -X POST localhost:3000/tools/farmacias_de_turno -H 'Content-Type: application/json' -d '{"comuna":"Hualpén"}'
npm run typecheck
```

Exponerlo a internet desde el notebook: `npx cloudflared tunnel --url http://localhost:3000` y usar `https://<subdominio>.trycloudflare.com/mcp` con `Authorization: Bearer <MCP_TOKEN>`.
