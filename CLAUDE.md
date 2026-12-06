# Hack Infra Futuro 2026 · equipo de 4

Hackathon presencial en la UDD. Equipo: Martín, Andrés, Marco y Danilo (roles abajo). Hacking del sábado 5 a las 17:30 al domingo 6 a las 13:00 (hora de Santiago).
Objetivo: **un demo que funcione con un sistema real**, mostrado al jurado en la mesa (13:45) y, si quedamos, en el escenario (16:15).
Velocidad antes que elegancia. Todo lo que no sale en el guion del demo es fuera de alcance.

Los cuatro programamos con Claude Code sobre este mismo repo. Este archivo es el contexto común: si algo de aquí está desactualizado, se corrige aquí primero.

## Quién soy: roles y dueños
Cada persona crea en su copia un `CLAUDE.local.md` (no se sube al repo) con **su línea** de la tabla de abajo, por ejemplo:
`Soy Marco, modelo de riesgo. Mis carpetas: modules/riesgo, demo/fixtures/pymes.`
Así cada sesión de Claude Code sabe qué puede tocar sin preguntar. Si `CLAUDE.local.md` no existe, pregunta quién es la persona antes de cambiar archivos.

| Persona | Rol | Es dueño de (puede cambiar sin preguntar) | No toca (pide al dueño) |
|---|---|---|---|
| **Martín** | Comercial: validación del problema, modelo de negocio, pitch | `docs/idea.md`, `docs/problema-scoring.md`, `docs/demo-guion.md`, `docs/evento.md`, `docs/negocio/`, `docs/pitch/`, `README.md` (texto para el jurado) | `modules/`, `kit/`, `shared/` |
| **Andrés** | Apoyo comercial ahora; comodín para lo que falte | `docs/validacion/` (entrevistas y evidencia), `docs/pitch/` junto con Martín, video de respaldo y publicación en redes | código, salvo una tarea que el dueño del módulo le asigne en `TODO.md` con su nombre |
| **Marco** | Matemática: modelo estadístico del puntaje de riesgo, fraude y números de las carteras | `modules/riesgo/`, `demo/fixtures/pymes/` (las pymes ficticias del demo) | la interfaz, las integraciones y el agente |
| **Danilo** | Full stack: frontend, backend, integraciones, agente y despliegue | `modules/identidad/`, `modules/senales/`, `modules/entrevista/`, `modules/carteras/`, `modules/agente/`, `modules/web/`, `modules/gestion/`, `modules/fidelizacion/`, `kit/`, el resto de `demo/fixtures/`, Dokploy | `modules/riesgo/` por dentro |

Archivos de todos (se cambian avisando en el grupo y con una línea en el commit):
- `DECISIONS.md`: cualquiera anota; una decisión que cambia la idea o el stack la confirma el equipo.
- `TODO.md`: cada uno mueve sus propias líneas.
- `shared/CONTRATOS.md`: lo cambian juntos los dos dueños de cada lado del contrato.
- `demo/casos.md`: Martín decide qué casos hay (sale del guion); Danilo y Marco ajustan cómo se prueban.
- `CLAUDE.md`: Martín mantiene esta sección de roles; los cambios técnicos los propone Danilo.

Puntos de contacto (dónde se cruzan los trabajos):
- **Marco ↔ Danilo**: el puntaje. Marco expone `evaluarPyme` y `resumirCartera` desde `modules/riesgo/index.*`; Danilo las llama y no reimplementa ninguna cuenta. La forma exacta está en `shared/CONTRATOS.md`. Mientras Marco no termina, `modules/riesgo` devuelve un puntaje fijo con la misma forma, para que Danilo no se bloquee.
- **Martín ↔ Danilo y Marco**: el guion y los casos. Si el producto no puede hacer algo del guion, se avisa a Martín y él ajusta el guion; nadie construye fuera del guion.
- **Andrés**: antes de ayudar en código, el dueño del módulo escribe la tarea en `TODO.md` con el nombre de Andrés.

## Leer antes de trabajar (en este orden)
1. `docs/evento.md`: tracks, horario, sponsors, premios y dónde corre lo nuestro.
2. `docs/idea.md`: qué construimos, para quién y el momento "wow" (D-013 en propuesta: preparamos a la pyme para pedir crédito con su flujo de caja, una entrevista de voz y un informe por áreas; el banco paga por buscar pymes que aceptaron compartir sus datos, D-014 en `docs/negocio/modelo.md`). Problema, validación y riesgos en `docs/problema-scoring.md`.
3. `docs/demo-guion.md`: los 90 segundos que ve el jurado. Si no está en el guion, no se construye.
4. `DECISIONS.md`: decisiones tomadas. **No las contradigas**; si crees que hay que cambiar una, pregunta al humano.
5. `TODO.md`: quién hace qué ahora.
   El diagrama `docs/arquitectura/sistema-v4.excalidraw` es de la idea anterior (fiado) y está por rehacer.
6. El `CLAUDE.md` del módulo en el que estás trabajando (`modules/<nombre>/CLAUDE.md`).
7. Según la tarea, la skill del kit que corresponda (ver "Kit de preparación"). Se cargan solas.

## Stack
Lo reciclado ya trae el suyo (D-009); D-001 sigue abierta solo para lo que se escribe nuevo.
- `modules/gestion`: NestJS 11 + TypeScript + Postgres 16 (`api/`) y React + Vite (`web/`). Es HiGestio.
- `modules/fidelizacion`: Express + TypeScript (tsx) + Postgres. Es LoyalGrowth.
- Base: un solo Postgres para todo, `hack-postgres` en el puerto 5434, con las bases `gestio` y `fidelizacion` (D-010).
- Lo nuevo (`identidad`, `senales`, `entrevista`, `riesgo`, `carteras`, `agente`): por decidir (D-001). Lo que ya existe en TypeScript es `kit/agente-produccion`, con el SDK de Anthropic.
- Dónde se despliega: Dokploy de Danilo, proyecto `hackaton` (ver `docs/evento.md`).
- Modelo y SDK del agente: Claude con el SDK de Anthropic. Velum da tokens; su URL y sus modelos están por confirmar.
- Comandos:
  - cómo levantar cada parte: el `CLAUDE.md` de su módulo;
  - `check`: `node kit/check-demo.mjs`, que corre `demo/casos.md` contra el endpoint del agente (`CHECK_URL=<url>` si no es `http://localhost:8787/chat`).

## Arquitectura: monolito modular
- Una sola app y un solo deploy.
- Cada capacidad del producto es un módulo en `modules/<nombre>/`, con **un dueño**.
- Cada módulo expone **un único punto de entrada** (`index.*` o `__init__.py`). Otros módulos importan solo desde ahí, nunca archivos internos.
- Los tipos y contratos que cruzan módulos viven en `shared/` y se describen en `shared/CONTRATOS.md`.
- Toda integración con un sistema externo tiene un **mock** y respuestas grabadas en `demo/fixtures/`, activables con `USE_MOCKS=1`.
- Toda llamada a una herramienta del agente se registra en el trace, para mostrarla en la interfaz.
- Nuevo módulo: copiar `modules/_template/` (o usar `/nuevo-modulo`).

## Kit de preparación (hecho antes del evento)
Conocimiento y herramientas probadas el 5-12 en la madrugada. **`kit/` está aislado y no es parte de la app.** Se usa en el producto solo si la apertura confirma que se puede traer plantilla y si el stack (D-001) calza; en ese caso se declara en el README.

| Skill (`.claude/skills/`, se carga sola) | Para qué |
|---|---|
| `hack-infra-futuro` | Tracks, sponsors, ideas por track, estrategia de mesa y pitch (el horario manda en `docs/evento.md`) |
| `construir-agentes` | Agente vs flujo, loop con la API de Claude, diseño de herramientas, MCP v2, contexto, guardarraíles |
| `agentes-a-produccion` | El estándar de abajo en detalle: gate, evals, despliegue por etapas, operación e incidentes |
| `agentes-de-voz-elevenlabs` | ElevenLabs: camino corto, LLM y voz para español de Chile, conectar tools o MCP, trampas, premio |
| `datos-publicos-chile` | 26 APIs del Estado probadas, trampas y argumento "agent-ready" para el pitch |
| `pagos-payku` | Cobros con Payku: link de pago, webhook, firma `Sign` verificada, sandbox, tarjetas de prueba |
| `flyra` | API REST y MCP de Flyra (si se confirma su track) |

- `docs/referencias/`: documentación oficial de Payku (366 KB: buscar por `### `, no leerla entera), ElevenLabs, el catálogo de APIs públicas de Chile y Flyra.
- `kit/mcp-estado-chile/`: servidor MCP probado (farmacias de turno, indicadores, datos.gob.cl, licitaciones). Está en `.mcp.json` como `datos-publicos-chile`; requiere `npm install` una vez en esa carpeta.
- `kit/agente-produccion/`: núcleo de agente en TypeScript con el estándar de producción. Usa los contratos de `shared/CONTRATOS.md` y `USE_MOCKS`, y trae su gate (`npm run gate`).
- `kit/check-demo.mjs`: el `/check-demo` automatizado, para cualquier stack que cumpla el contrato del endpoint.
- `docs/speedrun-agentes.html`: apunte de 40 minutos sobre agentes, para humanos.

## Estándar para llevar el agente a producción
Detalle en la skill `agentes-a-produccion`. Esto aplica en cualquier stack:
- **Una sola puerta.** Toda acción del agente pasa por la misma función de políticas, en este orden: interruptor (`HERRAMIENTAS_APAGADAS`) → validación de argumentos → riesgo/aprobación → idempotencia → timeout → auditoría y trace. No hay atajos al sistema externo.
- **Riesgo declarado en cada herramienta.** `lectura` corre libre. `escritura` lleva llave de idempotencia y, si mueve plata, un límite en código. `irreversible` (plata que sale, anulaciones, envíos masivos, borrar) espera siempre una aprobación humana, que nunca puede dar el modelo.
- **Los límites van en el código, no en el prompt.** El prompt orienta y el `if` garantiza.
- **Auditoría y trace.** Cada llamada queda registrada con versión de modelo y de prompt, con RUT, correos, teléfonos y tarjetas enmascarados. El trace es el que se muestra en la interfaz.
- **Tope de vueltas y timeouts** en el loop y en cada herramienta.
- **Datos de tarjeta nunca**, ni por voz ni por chat: se paga por link.
- **Etapas de despliegue:** primero `USE_MOCKS=1`, después sandbox con un límite bajo. Plata real, solo con acuerdo del equipo.
- **Listo para el demo:** check del demo en verde, gate del kit en verde si se usa el núcleo, alguien sabe aprobar pendientes y apagar una herramienta, y hay video de respaldo.
- Cada falla real se convierte en un caso (`demo/casos.md` o las evals) antes de arreglarla.

## Reglas para Claude Code
1. **Trabaja solo en las carpetas de tu humano** (tabla de roles). Si necesitas cambiar otra carpeta o `shared/`, detente y pregunta: eso se coordina entre personas.
2. Cambios chicos y verificables. Nada de refactorizar lo que funciona.
3. No agregues dependencias ni cambies el stack sin una línea nueva en `DECISIONS.md`, aprobada por el humano.
4. Nunca escribas keys ni secretos en el código. Usa variables de entorno y agrégalas a `.env.example` sin valor. No leas `.env`.
5. Antes de decir que algo está listo, córrelo. Si no lo pudiste probar, dilo.
6. Al terminar una tarea: actualiza `TODO.md` y el `CLAUDE.md` de tu módulo si cambió lo que expone.
7. Fuera de alcance salvo que `DECISIONS.md` diga lo contrario: login, multiusuario, panel de admin, tests exhaustivos, optimización de rendimiento.

## Git
- Todo va a `main`. Commits chicos con prefijo del módulo: `[busqueda] agrega filtro por región`.
- `git pull --rebase` antes de cada push. Antes de push, el check del demo en verde.
- Nunca `git add -A` ni `git add .` a ciegas: agrega archivos por nombre y revisa que no entre `.env`.
- Si un push rompe el demo, se revierte (`git revert`) de inmediato.
- Cada vez que el demo completo funcione: `git tag demo-N && git push --tags`.
- Congelado desde las 08:30 del domingo: solo arreglos que hagan fallar el demo.

## Automático (nadie tiene que acordarse de nada)
- **Al abrir Claude Code** (hook `SessionStart`): se trae lo último del remoto si es seguro hacerlo y recibes como contexto los últimos commits, el TODO, las últimas decisiones y quién es la persona. En tu primera respuesta resume eso en 3 líneas.
- **Al terminar cada respuesta** (hook `Stop`): se avisa si hay cambios fuera de los módulos de la persona o cambios sin commit hace más de 45 minutos.
- **Antes de `git push`** (hook `PreToolUse` + hook de git `pre-push`): si falta algo de lo que hace `/listo`, se pide confirmación mostrando qué falta.

## Lenguaje natural → procedimiento
No hace falta que la persona escriba comandos. Cuando diga algo así, sigue el procedimiento del archivo indicado:
- "terminé", "listo", "ya está", "cierra esto", "commitea" → `.claude/commands/listo.md`
- "decidimos…", "anota que…", "cambiemos X por Y" → `.claude/commands/decision.md`
- "nuevo módulo…", "creemos la parte de…" → `.claude/commands/nuevo-modulo.md`
- "¿funciona el demo?", "prueba el demo" → `.claude/commands/check-demo.md` (el script es `node kit/check-demo.mjs`)
- "¿está listo para producción?", "agrega una herramienta al agente", "algo falló en el agente" → skill `agentes-a-produccion`
- "¿qué hay de nuevo?", "sincroniza", "qué me toca" → `.claude/commands/sync.md`
- **"push", "sube", "súbelo"** → antes de hacer `git push`, recomienda correr `/listo` si en esta tarea no se hizo. Si ya se hizo, haz el push.

Los mismos procedimientos existen como atajos: `/sync`, `/listo`, `/decision`, `/nuevo-modulo`, `/check-demo`.
