---
name: hack-infra-futuro
description: Contexto y estrategia de la Hack Infra Futuro 2026 (Santiago, 5-6 de diciembre, UDD; hacking del sábado 17:30 al domingo 13:00). Úsala cuando se hable de la hackatón, de elegir idea o track (agent-ready government, agent infrastructure, Payku; Flyra por confirmar), del premio de ElevenLabs, de armar la demo, el pitch, el README de entrega, el plan por fases o de qué sponsor usar. También cuando pregunten "qué hacemos", "qué idea conviene" o "cómo lo presentamos".
---

# Hack Infra Futuro 2026

Lema del evento: **«Agentes que funcionen con sistemas reales.»** Infraestructura que un agente pueda usar de verdad.

## Datos duros

| | |
|---|---|
| Cuándo | Sábado 5 y domingo 6 de diciembre de 2026. Hacking del sábado 17:30 al domingo 13:00 (~19,5 h) |
| Dónde | Universidad del Desarrollo, Av. Plaza 680, Las Condes |
| Equipos | 1 a 4 personas. ~500 participantes |
| Premios | USD 12.000 en efectivo + créditos de sponsors. Premio aparte a «Mejor uso de ElevenLabs» |
| Organizan | Velum Labs (YC), indies.cl y Alianza Emprende. Contacto: benjamin@velum-labs.com |
| Sitio | https://hackinfrafuturo.cl |

**Fuente única de horario, tracks y premios: `docs/evento.md`** (programa oficial de platform.hackinfrafuturo.cl, leído el 4-12). Si algo cambia, se corrige ahí y no aquí.

### Horario (resumen de `docs/evento.md`)

- **Sáb 14:00** acreditación · **16:00** inicio oficial (reglas y **cómo evalúan**: anotarlo en `docs/evento.md`) · **16:55** presentación de tracks (Payku) · **17:30 empieza el hacking**
- **Dom 13:00 cierre de entregas** · **13:45 el jurado pasa por las mesas** con el software andando · 16:15 finalistas al escenario · 17:30 premiación
- Son ~19 horas reales de construcción. **La demo en la mesa pesa más que las slides.**
- Ojo: un deck para sponsors decía 14:30 → 10:30. Quedó descartado porque el programa oficial manda.

### Tracks

| Track | Texto oficial (resumido) | Problema de la landing |
|---|---|---|
| **Agent-ready government** | «Datos y sistemas públicos que un agente pueda consultar y usar» | Datos públicos que nadie puede consultar |
| **Agent infrastructure** | «Herramientas para armar, publicar y correr agentes» | Herramientas que nunca llegan a producción |
| **Payku** (sponsor) | Se presenta el sábado a las 16:55. Payku = pasarela de pagos de Chile, Perú y Venezuela | Procesos internos que nadie puede correr |
| **Flyra** (¿sponsor?) | **Por confirmar en la apertura**: no figura en el programa oficial (`docs/evento.md`); lo listaba el repo de otro participante. Flyra = CRM y back-office para empresas de servicios a domicilio, con API y MCP | Procesos internos que nadie puede correr |

### Sponsors útiles para construir

| Sponsor | Qué da | Skill / referencia |
|---|---|---|
| ElevenLabs | Agentes de voz, TTS, STT. 1 mes Creator a todos | `agentes-de-voz-elevenlabs` |
| Payku | API de cobros, suscripciones, payouts. Sandbox | `pagos-payku` |
| Flyra | REST + MCP (`https://mcp.flyra.io/mcp`), 170+ tools | `flyra` |
| Croma | API de datos de gobierno para agentes (causas, empresas, sanciones, vehículos, licitaciones, leyes; 9 países). 1 mes Hobby (20.000 créditos) a todos | El link está en la landing; reclamar en la apertura y anotar la key en el `.env` compartido |
| Firecrawl | Scraping y búsqueda web a datos estructurados. 5.000 créditos | Útil para portales del Estado sin API |
| Wispr Flow | Dictado para programar. 3 meses Pro | — |

CChC (Cámara Chilena de la Construcción), Buk, UDD y SmartPlus solo aparecen con logo. CChC sugiere que la **permisología** (permisos de edificación, evaluación ambiental) le importa a alguien del jurado.

## Lo que NO se sabe hasta la apertura (16:00; anotarlo en `docs/evento.md`)

- Si se puede traer código hecho antes. Supuesto seguro: **el producto se escribe en el evento, en este repo**. `kit/` es preparación previa y queda aislada fuera de la app. Si se usa algo de ahí, se declara en el README del proyecto.
- Criterios de evaluación exactos. Si un proyecto puede competir en dos tracks a la vez.
- El desafío concreto de Payku y si Flyra tiene track.

## Estrategia (lo que gana una mesa)

1. **Guion de demo de 90 segundos antes de programar.** Si no cabe en 90 s, es demasiado grande.
2. **Sistema real en la demo.** Sandbox de Payku, API oficial del Estado, cuentas de sponsors: el juez tiene que ver datos de verdad cambiar. Las respuestas grabadas (`USE_MOCKS=1`, D-004) son solo el respaldo por si se cae el wifi.
3. **Que el agente HAGA algo verificable** (agendar, cobrar, armar un expediente, detectar una inconsistencia), no solo responder preguntas.
4. **Patrones de producción como diferenciador**: aprobación humana antes de mover plata, idempotencia, log de auditoría visible, límites por herramienta, modo dry-run. Es justo lo que falta en los demos de agentes y lo que el track de infraestructura premia.
5. **Un número**: «el agente resolvió 9 de 10 tareas de prueba» o «responde en 1,2 s». Un eval chico convence a un juez técnico.
6. **Combinar sponsors suma** (voz de ElevenLabs + cobro de Payku + agenda de Flyra) mientras el núcleo siga siendo uno solo y funcione.
7. **Voz en una sala con 500 personas**: usar audífonos con micrófono o, mejor, que el juez **llame a un número de teléfono** (Twilio en ElevenLabs). Grabar un video de respaldo antes de las 08:30.

## Ideas, por track (elegir una y recortarla)

**Agent-ready government**
- **Línea ciudadana por voz**: un número de teléfono con agente de ElevenLabs que responde con datos oficiales (farmacias de turno, trámites, indicadores) y manda por SMS/WhatsApp el resultado. El núcleo reutilizable es un **servidor MCP de datos públicos** que cualquier agente puede usar (ver `kit/mcp-estado-chile`).
- **Gateway «agent-ready» de datos públicos**: un MCP que normaliza fuentes del Estado y les agrega lo que les falta: **semántica explícita** (la API de turnos del MINSAL mezcla sin avisar turnos del día con 69 farmacias 24 horas que quedaron con fecha de julio; un agente ingenuo concluye «dato viejo» o manda a alguien a la farmacia equivocada), frescura, procedencia (URL + fecha), caché (el MINSAL tarda ~3 s), reintentos y un `llms.txt`. Demostrarlo con un eval: «sin el gateway el agente acierta X/10; con el gateway, Y/10».
- **Licitaciones para pymes**: agente que encuentra Compras Ágiles que calzan con una pyme y le arma la cotización; la persona solo firma. El equipo ya conoce la API de Mercado Público y su ticket.
- **Permisología**: agente que arma la lista de requisitos y el expediente de un permiso (ojo: los datos son más difíciles).

**Agent infrastructure**
- **Guardarraíles para agentes que mueven plata**: proxy/MCP con políticas (montos máximos, aprobación humana por WhatsApp o voz, idempotencia, auditoría, dry-run). Calza también con Payku.
- **De OpenAPI/llms.txt a MCP con evals**: generador que convierte una API en herramientas buenas para agentes y mide la diferencia.
- **Simulador de llamadas para agentes de voz**: corre conversaciones de prueba contra un agente de ElevenLabs y entrega un puntaje.

**Payku**: Payku no tiene servidor MCP. Un **MCP de Payku** seguro (crear link de pago, consultar estado, anular con aprobación) + un agente de voz que **cobra por teléfono enviando un link** (nunca dicta tarjetas por voz).

**Flyra**: **recepcionista de voz** para una empresa de servicios: contesta, cotiza con la lista de precios de Flyra, agenda el trabajo y cobra el abono con Payku.

## Plan por fases (el de `docs/evento.md`, con lo que agrega el kit)

| Hora | Qué |
|---|---|
| Sáb 17:30–18:30 | Decidir: track, idea (`docs/idea.md`), guion de 90 s (`docs/demo-guion.md`), contratos (`shared/CONTRATOS.md`) y stack (D-001) |
| 18:30–23:30 | Esqueleto de punta a punta contra el sistema real, aunque sea feo, y «hola mundo» desplegado |
| 23:30–08:30 | Profundizar: errores, aprobaciones, auditoría, fixtures para `USE_MOCKS`. Turnos de sueño; alguien siempre despierto con el deploy. **Congelar alcance a la 01:00**: desde ahí no entran funciones nuevas, solo se profundiza lo que ya está en el guion. El congelado de código (solo arreglos que rompen el demo) parte a las 08:30 |
| Dom 08:30–12:30 | Congelado: solo arreglos que hagan fallar el demo. `node kit/check-demo.mjs` en verde, **video de respaldo** y ensayos del pitch de mesa (2 min + demo + preguntas; cualquiera del equipo lo puede dar) |
| 12:30 | Entregar con margen (cierre 13:00) |
| 13:45 | Jurado en la mesa |

## Pitch de mesa (2 minutos)

1. **Dolor** en una frase con un caso real («Una señora en Hualpén a las 2 AM no sabe qué farmacia está abierta; el dato existe pero ningún agente lo puede usar»).
2. **Demo en vivo** (90 s): el juez llama o escribe; el agente hace algo real y se ve en pantalla el log de herramientas.
3. **Qué hay debajo**: el pedazo de infraestructura reutilizable (MCP, guardarraíles, eval) y por qué otros agentes lo pueden usar.
4. **Número**: eval, latencia o costo por conversación.
5. **Qué sigue**: quién lo usaría mañana.

## Entrega (README del proyecto)

Qué hace · cómo correrlo en 3 comandos · arquitectura en un diagrama · track(s) · APIs y sponsors usados · qué se reutilizó de antes del evento (`kit/`, si aplica) · video de respaldo · equipo.
