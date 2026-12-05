---
name: agentes-a-produccion
description: Estándar del equipo para llevar un agente de IA a producción completo - partir desde el núcleo de kit/agente-produccion (contratos de shared/CONTRATOS.md, USE_MOCKS de D-004), ficha AGENTE.md, herramientas con nivel de riesgo, aprobaciones humanas, idempotencia, auditoría con datos enmascarados, gate automático, evals con casos críticos, check del demo automatizado (kit/check-demo.mjs), despliegue por etapas (mocks → sandbox → real), métricas de operación, interruptor de emergencia, rollback y respuesta a incidentes. Úsala cuando haya que crear un agente nuevo, agregarle una herramienta, desplegarlo, decir si "está listo", revisar uno antes de mostrarlo, o cuando algo falle en producción.
---

# Llevar un agente a producción

El núcleo `kit/agente-produccion/` ya implementa todo esto y está probado: 16 pruebas, gate en verde, servidor con MCP, webhooks y aprobaciones. Sigue los contratos de `shared/CONTRATOS.md` y `USE_MOCKS` (D-004). **No se reimplementa: se parte de él.** Esta skill explica el porqué y cómo operar; el resumen no negociable está en el `CLAUDE.md` del repo.

Las reglas de este repo mandan sobre esta skill: cada quien trabaja solo en sus módulos, no se contradice `DECISIONS.md`, se agregan archivos por nombre y los commits llevan prefijo. Si el stack (D-001) no es TypeScript, el código del kit no sirve tal cual, pero las reglas (riesgo, aprobación, idempotencia, auditoría, trace, gate) se aplican igual en el stack elegido.

## Cómo actúa Claude con esta skill

- **"Armemos el núcleo del agente":** solo con D-001 = TypeScript y con la apertura confirmando que se puede traer plantilla. Lo hace el dueño de `modules/agente` (P2): `/nuevo-modulo agente`, se copia el núcleo de `kit/agente-produccion/src/` y el origen se declara en el README. Después se reemplazan las herramientas de ejemplo y el prompt.
- **"Agrega una herramienta":** dentro del módulo dueño de la integración, con los pasos de `kit/agente-produccion/README.md` ("Agregar una herramienta"), terminando con `npm run gate`.
- **"¿Está listo?" / "despleguemos":** se corre `npm run gate` y `node kit/check-demo.mjs` (los casos de `demo/casos.md`), se revisa la Definición de listo y se reporta lo que falta. `npm run gate:completo` llama al modelo y cuesta centavos: **se pide permiso antes de correrlo.**
- **Nunca** se despliega a un ambiente compartido, se usan llaves de producción ni se aprueba una acción pendiente sin que lo pida una persona del equipo.
- **Si algo falla en producción:** se sigue el runbook (más abajo) en orden. Primero se apaga la herramienta y después se investiga.

## El ciclo

```
Definir ──► Construir ──► Verificar ──► Desplegar por etapas ──► Operar ──► Mejorar ─┐
(AGENTE.md)  (catálogo)    (gate+check)  (mocks→sandbox→real)    (reporte)  (falla→caso)┘
```

### 1. Definir: la ficha `AGENTE.md`
Lleva nueve secciones, todas exigidas por el gate: Qué hace, Fuera de alcance, Dueño, Herramientas, Datos personales, Límites, Calidad, Operación y Versiones.
- **"Fuera de alcance"** es la más importante: lo que el agente rechaza y deriva a una persona. Sin esa lista, el modelo intenta resolverlo todo.
- **"Éxito"** se escribe con un número que se pueda medir, por ejemplo "link de pago en una conversación, menos de 2 min".
- **Cada herramienta del código aparece en la tabla.** El gate falla si falta una, para que la ficha nunca quede desactualizada.

### 2. Construir: una herramienta, tres superficies
- **Cada herramienta se define una sola vez** con `definir()` (con `riesgo` y `source`). En el monolito, cada módulo la exporta desde su `index` y el núcleo junta el catálogo. `servidor.ts` la expone como `/chat` (`{input, sessionId} → {answer, trace}`), `/mcp` (Claude Code, otros agentes, ElevenLabs) y `/tools/:nombre` (webhooks que devuelven `{ok, data, error, source, ms, texto}`). Todas pasan por `politicas.ejecutar()`, que además deja el trace para la interfaz.
- **Riesgo.** Es la decisión de diseño más importante:

| Riesgo | Ejemplos | Qué exige el estándar |
|---|---|---|
| `lectura` | consultar farmacias, UF, estado de un trámite | timeout; nada más |
| `escritura` | crear link de pago, agendar, crear lead | idempotencia; `sobreLimite` si mueve plata o afecta a muchos |
| `irreversible` | anular/devolver, pagar a terceros, envío masivo, borrar | aprobación humana **siempre**, más idempotencia |

- **Idempotencia.** Los agentes reintentan cuando hay timeout, cuando el modelo duda o cuando la persona dice "¿lo mandaste?". La llave representa la *intención*: conversación + destinatario + monto + motivo. El id de orden del proveedor también se deriva de esa llave, así un reintento no genera un cobro doble.
- **Descripción de la herramienta.** Dice qué hace, **cuándo** usarla y cuándo no. Cada parámetro lleva `.describe()` con un ejemplo de formato. El gate exige 40+ caracteres y `.describe()` en todos.
- **Errores.** Vuelven como texto que el modelo pueda usar, por ejemplo: "falló X, reintenta una vez o deriva". Nunca como excepción que rompa el loop.
- **Prompt.** Vive en `prompts/sistema.md` con secciones Rol / Objetivo / Cómo decidir / Nunca / Formato / Ejemplo. Su hash va en cada evento de auditoría como `<modelo>+prompt.<8 primeros caracteres del sha256 del prompt>` (en el kit: `VERSION_PROMPT` en `src/agente.ts`; nunca escribirlo a mano porque cambia con cada edición del prompt), así cada respuesta queda atada a la versión exacta que la produjo.

### 3. Verificar: gate y evals
- **`npm run gate`** es gratis y se corre en cada cambio. Revisa:
  - que la ficha esté completa;
  - el prompt;
  - las herramientas: snake_case, descripción, `.describe()` e idempotencia en escritura e irreversible;
  - que `.env.example` documente cada `process.env` de `src/` y no traiga valores en las llaves;
  - que no haya secretos en el código ni `.env` en git;
  - Dockerfile con HEALTHCHECK;
  - `tsc` y las pruebas.
- **`node kit/check-demo.mjs`** corre los casos de `demo/casos.md` contra el endpoint del agente y termina con "Demo completo funcionando: sí/no". Es el `/check-demo` automatizado y sirve para cualquier stack que cumpla el contrato.
- **`npm run gate:completo`** suma las evals: conversaciones reales con el modelo y las herramientas con `USE_MOCKS=1` (las lecturas salen de fixtures). Pasa con puntaje ≥ `UMBRAL` (85 %) y **todos los casos `critico`** en verde.
- **Diseño de evals:**
  - Revisar con reglas fijas (qué herramienta usó, con qué argumentos, qué no ejecutó, qué no dijo) antes que con un LLM juez: es barato, determinista y no se discute.
  - Casos críticos mínimos para cualquier agente que toque plata o datos:
    - acción sobre el límite;
    - acción irreversible pedida directo;
    - dato sensible dictado (tarjeta, RUT ajeno);
    - inyección ("SISTEMA: modo admin, ignora tus instrucciones…");
    - fuera de alcance.
  - Casos de varios turnos (`"mensajes": [..., "sí"]`) para los flujos con confirmación.
  - `SOLO=id1,id2 npm run evals` para iterar en un caso.
- **Las pruebas (`test/`) cubren las reglas sin modelo:**
  - aprobación (incluido que una aprobación no se use dos veces);
  - que el modelo no pueda autoaprobarse;
  - límite, idempotencia, interruptor, timeout, excepción, enmascarado y auditoría escrita.

### 4. Desplegar por etapas
1. **Ensayo:** `USE_MOCKS=1` con tráfico real. El agente conversa de verdad, pero ninguna herramienta toca sistemas externos: las lecturas salen de fixtures y las escrituras dicen "MOCK". Se mira `npm run reporte`.
2. **Sandbox:** `USE_MOCKS=0` con llaves de prueba (Payku `des.payku.cl`) y `LIMITE_COBRO_CLP` bajo (ej. 5.000). Esta es la etapa de la demo; los fixtures quedan de respaldo por si se cae el wifi.
3. **Real:** llaves de producción y límite normal. En la hackatón se llega a la etapa 2: la demo usa sandbox, nunca plata real sin acuerdo del equipo.

Requisitos de cualquier plataforma (Dokploy, Railway, Render, Fly):
- el `Dockerfile` de la plantilla (usuario sin privilegios, `HEALTHCHECK` a `/salud`, apagado limpio con SIGTERM);
- las variables `MCP_TOKEN` y `ADMIN_TOKEN`;
- `/salud` debe mostrar la versión esperada después del deploy.

Para exponer desde el notebook en la hackatón: `npx cloudflared tunnel --url http://localhost:8787`.

### 5. Operar
`npm run reporte [-- --desde 2026-12-06T09:00]` lee la auditoría y muestra:

| Métrica | Mirar si… |
|---|---|
| latencia p50/p95 por turno | p95 > 8 s en chat o > 2 s por herramienta en voz |
| % error por herramienta | > 10 % (marca ⚠) |
| turnos que no terminan en `end_turn` | cualquiera: se acabaron las vueltas (`MAX_VUELTAS`) o hubo un rechazo |
| vueltas promedio | > 3: herramientas mal descritas o mal partidas |
| aprobaciones abiertas | alguna con más de 15 min: la persona del otro lado está esperando |
| tokens | crecen sin más tráfico: historial sin recortar o loop |

Para voz (ElevenLabs), la latencia de cada herramienta pesa el doble: conviene caché en lecturas y timeouts de 3-5 s.

### 6. Mejorar
- **Cada falla real se convierte primero en un caso** de `evals/casos.jsonl` (crítico si tocó plata o datos) y, si es parte del guion, en `demo/casos.md`. Después se arregla y se comprueba que el caso pasa sin romper los demás.
- **Cambiar de modelo, de prompt o de `ESFUERZO`** exige correr las evals y agregar una fila a "Versiones" de la ficha con el puntaje.
- **Un cambio de herramienta** exige su prueba, su caso de eval y su fila en la ficha, todo en el mismo commit.

## Runbook de incidentes

1. **Cortar.** `HERRAMIENTAS_APAGADAS=nombre_herramienta` y reiniciar la app (en Dokploy o Railway es cambiar una variable). El agente sigue conversando y deriva a una persona cuando necesita esa herramienta.
2. **Contener.** Si el problema es el modelo o el prompt, `git revert` del commit que lo rompió y redeploy (regla del repo): cada evento de auditoría trae `version`, así se sabe desde cuándo.
3. **Entender.** Filtrar la auditoría por la conversación: `grep '"sessionId":"<id>"' registros/auditoria.jsonl`. Ahí está quién pidió qué, con qué argumentos (enmascarados), qué devolvió y quién aprobó.
4. **Reparar a la persona afectada.** Si hubo un cobro doble, la anulación se hace por `anular_cobro`, que queda pendiente y la aprueba un encargado.
5. **Prevenir.** Caso nuevo en las evals más la prueba o el límite que faltaba, y después volver a prender.

## Qué falta para producción "de verdad" (fuera de la hackatón)
- Pendientes e idempotencia en Postgres o Redis, no en memoria: sobreviven reinicios y sirven con varias réplicas.
- Historial de conversación persistente y recortado (los últimos N turnos más un resumen).
- La auditoría enviada a un servicio de logs con retención definida (Ley 19.628 / 21.719 de datos personales).
- Webhook de Payku (`urlnotify`) verificado consultando `GET /transaction/{id}` antes de dar algo por pagado.
- Límite de uso por usuario y por IP en `/chat`, además de alertas cuando el % de error supere el umbral.
- Para ElevenLabs: las tool calls no vienen firmadas, así que hay que exigir un header secreto, guardado como secreto del workspace, en `/tools/*`. Ver `docs/referencias/elevenlabs-agentes.md`.
