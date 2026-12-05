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
| D-007 | sáb 17:15 | Track: **Fintech y Dinero** (inscrito en la plataforma) | es donde calza la plata de la pyme; Industrias Olvidadas estaba lleno | los otros 4 tracks |
| D-008 | sáb 18:40 | ~~Reemplazada por D-011.~~ Idea: un solo sistema para el almacén (gestión + fidelización + capa de la plata). Caso del demo: cobrar el fiado de Don Luis por WhatsApp con Payku y ver la deuda, la caja y los sobres ordenarse solos (`docs/idea.md`, `docs/demo-guion.md`) | el track es Fintech: el héroe es la plata; la gestión y los sellos ya existen (D-009) | demostrar la gestión completa; bancos reales |
| D-009 | sáb 18:30 | La gestión y la fidelización se reciclan enteras: HiGestio (NestJS 11 + Postgres + React, con su adaptador fiscal) en `modules/gestion` y LoyalGrowth (Express + Postgres) en `modules/fidelizacion`, como partes de un solo sistema. Lo nuevo es la capa de la plata y lo que une las partes. Para la gestión deja sin efecto D-005: trae login y multinegocio. Matiza D-002: la gestión y la fidelización corren como dos procesos que se hablan por HTTP | su dueño (Danilo) lo autorizó; 19 h no alcanzan para rehacer ventas, SII y sellos. Se declara en el README | escribir la gestión desde cero; mostrarlas como productos aparte |
| D-010 | sáb 18:40 | Un solo Postgres para todo el sistema (`hack-postgres`, puerto 5434) con las bases `gestio` y `fidelizacion` | un sistema centralizado; no choca con el Postgres de HiGestio (5433) | una base por servicio en contenedores distintos |
| D-011 | sáb 20:20 | **Aceptada por el equipo.** Pivotar del fiado a conocer a la pyme para financiarla (KYC + KYB con accionistas >10% + cómo opera con los cobros de Payku + fraude + score), por módulos. Detalle y validación en `docs/problema-scoring.md` | en la mentoría Payku dijo que es lo que más le importa y que ya paga ~USD 3.500/mes a Sumsub; el problema está medido por el Estado (rechazo 5x, 77,6% sin crédito) | seguir con el fiado (D-008) |
| D-012 | sáb 20:45 | El financista **solo ve carteras anónimas** por rubro, riesgo y rentabilidad promedio, con un mínimo de 10 pymes por cartera. Nunca consulta una pyme individual. La identidad se revela solo si la pyme acepta su oferta (doble consentimiento). KYC/KYB y el puntaje explicado son del lado de la pyme | protección de datos (Ley 19.628) y regulación (Ley Fintec); es la idea de carteras que le gustó a Payku | que el financista consulte pymes por RUT |
