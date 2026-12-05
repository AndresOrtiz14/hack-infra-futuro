---
description: Crea un módulo nuevo desde la plantilla
argument-hint: <nombre-del-modulo> <dueño P1-P4> <qué hace>
---
Crea el módulo con estos datos: $ARGUMENTS

1. Si `modules/<nombre>/` ya existe, detente y avísame.
2. Copia `modules/_template/` a `modules/<nombre>/` y completa su `CLAUDE.md` (dueño, qué hace, paso del guion que cubre si está en `docs/demo-guion.md`). Estado: mock.
3. Crea el punto de entrada único según el stack de `CLAUDE.md` (`index.*` o `__init__.py`) con funciones que devuelvan datos de ejemplo en el formato de `shared/CONTRATOS.md`.
4. Crea `demo/fixtures/<nombre>/` vacío.
5. Agrega la fila del módulo en la tabla de piezas de `docs/idea.md` y una tarea en `TODO.md`.
6. Muéstrame qué archivos creaste. No hagas commit todavía.
