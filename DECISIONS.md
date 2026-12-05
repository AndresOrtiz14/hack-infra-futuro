# Decisiones

No se reabren sin hablarlo con el equipo. Una línea por decisión; las grandes además tienen ADR en `docs/adr/`.
Claude Code: lee esto antes de cambiar stack, librerías o arquitectura, y no contradigas lo que dice.

| # | Cuándo | Decisión | Por qué | Descartado |
|---|---|---|---|---|
| D-001 | vie 4 noche | Stack: **por decidir** | | |
| D-002 | vie 4 noche | Monolito modular: una app, un deploy, un módulo por capacidad con un dueño | 4 personas con Claude Code sin pisarse y sin perder el contexto | servicios separados; carpetas por capa |
| D-003 | vie 4 noche | Todo a `main`, sin revisión de PR; revert inmediato si se rompe el demo | revisar le quita tiempo al demo | PRs con revisión |
| D-004 | vie 4 noche | Mocks y respuestas grabadas para cada sistema externo (`USE_MOCKS=1`) | el wifi de 500 personas puede caerse en el demo | depender solo de la red |
| D-005 | vie 4 noche | Sin login ni multiusuario | no suma al jurado | auth |
| D-006 | vie 4 noche | Registro liviano de decisiones + ADR solo para 2 o 3 decisiones grandes | contexto común sin perder tiempo | ADR para todo |
| D-007 | sáb 17:30 | Track: … | | |
| D-008 | sáb 18:30 | Idea y caso del demo: … | | |
