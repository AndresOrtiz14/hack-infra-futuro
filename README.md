# <Nombre del proyecto>

> Escrito para el jurado. Se completa en las últimas horas (P1).

**Track:** Fintech y Dinero

**En una frase:** la pyme conecta sus datos y un agente la verifica a fondo (quién es, quiénes son sus dueños, cómo cobra y si hay fraude) y le da su puntaje explicado; después entra, anónima, a una cartera por rubro y riesgo, y los financistas compiten por prestarle sin ver nunca su RUT ni su nombre.

## Demo
- App: …
- Video (90 s): …

## Qué sistemas reales usa
- …

## Cómo funciona
Usuario → agente → herramientas → sistemas reales (diagrama simple).

## Correrlo
1. Copiar `.env.example` a `.env`. Con `USE_MOCKS=1` funciona sin keys.
2. …

## Equipo
- P1 … · P2 … · P3 … · P4 …

## Hecho antes del evento
`kit/`, `docs/referencias/` y `.claude/skills/` son la preparación del equipo: conocimiento, un servidor MCP de ejemplo y un núcleo de agente. Si el producto usa algo de ahí, se declara en esta sección.

Código reciclado, con permiso de su dueño (D-009). Se copió sin historial y se declara completo:
- `modules/gestion/api` y `modules/gestion/web`: HiGestio, sistema de gestión para pymes con boleta y factura electrónica (`HiGestioSaaS/higestio-backend` main `1921981c` y `higestio-frontend` main `2d82d8c`).
- `modules/fidelizacion`: LoyalGrowth, tarjeta de sellos y datos de clientes (`HiGestioSaaS/higestio-fidelizacion` main `41b5825`).

Lo que se escribe en el evento: KYC y KYB con accionistas, señales de cobros de Payku, alertas de fraude, puntaje explicado, carteras anónimas con doble consentimiento y el agente de la pyme (`docs/idea.md`).

---
Equipo: para trabajar en este repo, lean primero `CLAUDE.md` y corran `/sync` en Claude Code.
