---
description: Cierra una tarea: prueba, actualiza TODO y hace commit
argument-hint: <qué terminé>
---
Cierro esta tarea: $ARGUMENTS

1. Corre lo que corresponda para probarla (el comando de check o typecheck de `CLAUDE.md`, o la prueba manual que tenga sentido). Si falla, detente y muéstrame el error.
2. Revisa `git status` y `git diff`. Si hay cambios fuera de mi módulo o en `shared/`, avísame antes de seguir.
3. Si cambió lo que expone el módulo, actualiza su `CLAUDE.md` y, si aplica, `shared/CONTRATOS.md` (solo con mi confirmación).
4. Mueve la tarea a "Hecho" en `TODO.md`.
5. Agrega los archivos por nombre (nunca `git add -A` ni `.env`) y haz commit con el prefijo del módulo: `[modulo] descripción`.
6. Corre `git pull --rebase` y dime si está listo para push. No hagas push sin que te lo pida.
