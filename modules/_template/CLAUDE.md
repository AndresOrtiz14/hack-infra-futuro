# Módulo: <nombre>

Claude Code carga este archivo cuando trabajas dentro de esta carpeta. Mantenlo al día: es lo que los otros tres leen para usar tu módulo sin abrir tu código.

- **Dueño**: P… (<nombre>)
- **Qué hace** (1 frase): …
- **Paso del guion que cubre**: ver `docs/demo-guion.md`, paso …
- **Estado**: mock | real | listo para demo

## Lo que expone (único punto de entrada: `index.*` / `__init__.py`)
| Función | Recibe | Devuelve | Notas |
|---|---|---|---|
| … | | | |

Los tipos que cruzan módulos se definen en `shared/` y se describen en `shared/CONTRATOS.md`.

## Depende de
- Módulos: …
- Sistemas externos: … (variables de entorno: …)

## Mock
- Con `USE_MOCKS=1` responde desde `demo/fixtures/<nombre>/`.
- Cómo grabar una respuesta real nueva: …

## Reglas locales
- No importar archivos internos de otros módulos; solo su punto de entrada.
- Cada llamada a un sistema externo o a una herramienta del agente se registra en el trace.
