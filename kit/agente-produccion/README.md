# Kit: núcleo de agente con estándar de producción

Núcleo de agente en TypeScript, preparado antes del evento. Trae lo que siempre se olvida cuando se pasa de la demo a gente real. Sigue los contratos del repo (`shared/CONTRATOS.md`) y la decisión D-004 (`USE_MOCKS`). El ejemplo es un asistente de cobros con Payku: se reemplazan las herramientas y el prompt, no la estructura.

> **Antes de usarlo en el producto:** confirmar en la apertura si se permite traer plantilla ("¿Se permite traer plantilla?" en `docs/evento.md`) y que el stack (D-001) sea TypeScript. Si se usa, se declara en el README del proyecto. Mientras tanto vive aislado en `kit/`, con su propio `package.json`, y no es parte de la app.

```
src/herramientas/   catálogo: cada herramienta UNA vez, con riesgo, source, límites e idempotencia
src/politicas.ts    la única puerta: apagado → validación → aprobación → idempotencia → timeout → auditoría + trace
src/fixtures.ts     respuestas grabadas para USE_MOCKS=1 (D-004)
src/auditoria.ts    JSONL con datos personales enmascarados
src/agente.ts       Claude + tool runner: {input, sessionId} → {answer, trace}
src/servidor.ts     /chat, /mcp, /tools/:nombre (webhooks), /salud, /aprobaciones
prompts/sistema.md  el prompt, versionado en git (su huella va en la auditoría)
test/               pruebas de las reglas, sin modelo (gratis)
evals/              conversaciones reales contra el modelo, siempre con USE_MOCKS=1
scripts/            gate, reporte de operación y grabar fixtures
AGENTE.md           ficha del agente (el gate la exige completa)
```

## Contratos (los de `shared/CONTRATOS.md`)

| Qué | Forma |
|---|---|
| Resultado de herramienta (`/tools/:nombre`) | `{ ok, data, error, source, ms, texto }` (`texto` es lo que lee el modelo) |
| Evento de trace | `{ t, kind: tool_call \| tool_result \| llm \| error, name, detail }` |
| Endpoint del agente (`POST /chat`) | entra `{ input, sessionId }` y sale `{ answer, trace }` |

## Partir

```bash
cd kit/agente-produccion
npm install
cp .env.example .env        # USE_MOCKS=1 por defecto: funciona sin llaves ni red
npm run dev                 # http://localhost:8787/salud
npm run gate                # chequeos gratis
```

## Cómo calza en el monolito modular (D-002)

- **Núcleo** (`politicas`, `auditoria`, `agente`, `servidor`, `fixtures`): va a `modules/agente/`, cuyo dueño es P2.
- **Herramientas:** cada integración es su propio módulo (`modules/pagos`, `modules/estado`…) y exporta sus herramientas con `definir()` desde su `index.ts`. El núcleo las junta en el catálogo.
- **Fixtures:** `FIXTURES_DIR=demo/fixtures` y cada herramienta graba en `<modulo>/<caso>.json`.
- **Check del demo:** `node kit/check-demo.mjs` (en la raíz del kit) corre `demo/casos.md` contra `POST /chat`.

## Probar sin gastar

```bash
curl -s localhost:8787/tools/crear_link_de_pago -d '{"email":"rosa@ejemplo.cl","monto":25000,"motivo":"Abono","sessionId":"demo1"}'
curl -s localhost:8787/tools/anular_cobro -d '{"id_transaccion":"trx123456","monto":25000,"motivo":"cobro doble"}'   # queda pendiente
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" localhost:8787/aprobaciones
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" localhost:8787/aprobaciones/apr_xxxx -d '{"quien":"Danilo","aprobar":true}'
npm run inspector   # MCP en http://localhost:8787/mcp
```

`/chat` y `npm run evals` sí llaman al modelo y cuestan tokens: unos centavos por corrida de evals. Se pide permiso antes de correrlos.

## Respuestas grabadas (D-004)

- `npm run fixtures` graba las lecturas sin parámetros.
- Para las demás: `GRABAR_FIXTURES=1 USE_MOCKS=0 npm run dev`, llamar cada herramienta una vez por `/tools/:nombre` y subir los archivos de `fixtures/`.

## Agregar una herramienta

1. `definir({...})` con nombre verbo_objeto, una descripción que diga cuándo usarla, `.describe()` en cada parámetro, su `riesgo` y su `source`.
2. Si es `escritura` o `irreversible`, ponle `idempotencia`. Si mueve plata, ponle `sobreLimite`.
3. Si es de lectura, envuélvela en `grabadoOReal()` y graba su fixture.
4. Una prueba en `test/` y un caso en `evals/casos.jsonl` (crítico si toca plata o datos).
5. Una fila en la tabla de herramientas de `AGENTE.md`.
6. `npm run gate`.

## Desplegar

El Dockerfile sirve en Railway, Render, Fly o Dokploy; usa `HEALTHCHECK` y `PORT`.

1. `npm run gate:completo` en verde, con la ficha al día.
2. Primero con `USE_MOCKS=1`, `MCP_TOKEN` y `ADMIN_TOKEN`; mirar `npm run reporte`.
3. Después `USE_MOCKS=0` con llaves de sandbox y `LIMITE_COBRO_CLP` bajo.
4. Las llaves de producción y el límite normal van solo con acuerdo del equipo.

Si algo sale mal: `HERRAMIENTAS_APAGADAS=<nombre>` y reiniciar corta esa herramienta sin tocar el código. Para volver atrás, `git revert` y redeploy.
