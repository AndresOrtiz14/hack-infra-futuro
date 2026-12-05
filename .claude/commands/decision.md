---
description: Registra una decisión en DECISIONS.md
argument-hint: <decisión, por qué y qué se descartó>
---
Registra esta decisión: $ARGUMENTS

1. Lee `DECISIONS.md`. Si contradice una decisión anterior, dímelo y pregúntame si la reemplaza antes de escribir.
2. Agrega una fila con el siguiente número D-XXX, la hora actual (día y hora), la decisión en pocas palabras, el por qué y lo descartado.
3. Si la decisión es de stack, arquitectura del agente o sistema real a integrar, ofrece crear un ADR corto en `docs/adr/` desde `000-plantilla.md`.
4. Si afecta la sección Stack o las reglas de `CLAUDE.md`, propón el cambio a `CLAUDE.md`.
5. Haz commit solo de los archivos tocados con el mensaje `[docs] decisión D-XXX: <resumen>` y recuérdame hacer push para que el equipo la vea.
