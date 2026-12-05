# Hack Infra Futuro 2026 · equipo de 4

Hackathon presencial en la UDD. Hacking del sábado 5 a las 17:30 al domingo 6 a las 13:00 (hora de Santiago).
Objetivo: **un demo que funcione con un sistema real**, mostrado al jurado en la mesa (13:45) y, si quedamos, en el escenario (16:15).
Velocidad antes que elegancia. Todo lo que no sale en el guion del demo es fuera de alcance.

Los cuatro programamos con Claude Code sobre este mismo repo. Este archivo es el contexto común: si algo de aquí está desactualizado, se corrige aquí primero.

## Quién soy
Cada persona crea en su copia un `CLAUDE.local.md` (no se sube al repo) con una línea:
`Soy P2 (Nombre), núcleo del agente. Mis módulos: modules/agente.`
Así Claude Code sabe en qué módulo puede trabajar sin preguntar.

## Leer antes de trabajar (en este orden)
1. `docs/evento.md`: tracks, horario, sponsors y premios.
2. `docs/idea.md`: qué construimos, para quién y el momento "wow".
3. `docs/demo-guion.md`: los 90 segundos que ve el jurado. Si no está en el guion, no se construye.
4. `DECISIONS.md`: decisiones tomadas. **No las contradigas**; si crees que hay que cambiar una, pregunta al humano.
5. `TODO.md`: quién hace qué ahora.
6. El `CLAUDE.md` del módulo en el que estás trabajando (`modules/<nombre>/CLAUDE.md`).

## Stack
Por decidir esta noche (ver D-001 en `DECISIONS.md`). Cuando se decida, completar esta sección:
- Lenguaje y framework: …
- Dónde se despliega: …
- Modelo y SDK del agente: …
- Comandos: `dev` …, `check` (corre `demo/casos.md`) …, `typecheck/lint` …

## Arquitectura: monolito modular
- Una sola app y un solo deploy.
- Cada capacidad del producto es un módulo en `modules/<nombre>/`, con **un dueño**.
- Cada módulo expone **un único punto de entrada** (`index.*` o `__init__.py`). Otros módulos importan solo desde ahí, nunca archivos internos.
- Los tipos y contratos que cruzan módulos viven en `shared/` y se describen en `shared/CONTRATOS.md`.
- Toda integración con un sistema externo tiene un **mock** y respuestas grabadas en `demo/fixtures/`, activables con `USE_MOCKS=1`.
- Toda llamada a una herramienta del agente se registra en el trace, para mostrarla en la interfaz.
- Nuevo módulo: copiar `modules/_template/` (o usar `/nuevo-modulo`).

## Reglas para Claude Code
1. **Trabaja solo dentro del módulo de tu humano.** Si necesitas cambiar otro módulo o `shared/`, detente y pregunta: eso se coordina entre personas.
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
- "¿funciona el demo?", "prueba el demo" → `.claude/commands/check-demo.md`
- "¿qué hay de nuevo?", "sincroniza", "qué me toca" → `.claude/commands/sync.md`
- **"push", "sube", "súbelo"** → antes de hacer `git push`, recomienda correr `/listo` si en esta tarea no se hizo. Si ya se hizo, haz el push.

Los mismos procedimientos existen como atajos: `/sync`, `/listo`, `/decision`, `/nuevo-modulo`, `/check-demo`.
