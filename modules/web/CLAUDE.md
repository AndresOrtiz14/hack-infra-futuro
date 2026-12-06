# Módulo: web

> **PLANTILLA: pendiente de validación de Danilo.**

- **Dueño**: Danilo. Plantilla del flujo de botones y navegación hecha por Andrés (tarea en `TODO.md`).
- **Qué hace**: la interfaz del demo: portada, pyme (conectar, revisión con la entrevista grabada, mi perfil) y banco (buscar, ficha).
- **Paso del guion que cubre**: todos (`docs/demo-guion.md`).
- **Estado**: mock (fixtures locales; la salida del modelo de riesgo es real).

## Lo que expone
Nada a otros módulos: es la app. Corre con `npm run dev` en `modules/web` (puerto 5180). Detalle de pantallas y datos en `README.md`.

## Depende de
- Módulos: `riesgo` (solo para generar fixtures con `npm run fixtures`, vía su `__init__.py`).
- Sistemas externos: ninguno todavía.

## Reglas locales
- Las pantallas leen datos solo con las funciones de `src/datos.ts`.
- Lo que depende de una pregunta abierta va en `src/config.ts`.
- Diseño: `docs/diseno/README.md` (nada bajo 14 px, botones de 44 px, un primario por pantalla, cada número con su fuente).
