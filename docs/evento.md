# El evento

Fuentes: hackinfrafuturo.cl y el programa de platform.hackinfrafuturo.cl (leídos el 4-dic). La organización avisa que el programa puede cambiar: si cambia algo, se actualiza aquí.

## Formato
- Presencial, Universidad del Desarrollo (Las Condes). Unas 500 personas, equipos de hasta 4.
- Premios en efectivo: USD 12.000 (aprox. 11,8 millones CLP), más beneficios de sponsors.
- Organizan: Velum Labs (YC), indies.cl, Alianza Emprende.
- Tema: "Los agentes se traban cuando no pueden entrar a sistemas reales." Se construyen **agentes que funcionen con sistemas reales**.

## Tracks (plataforma, 5-dic 17:07)
El programa del 4-dic traía otros tres tracks (Agent-ready government, Agent infrastructure y Payku); quedaron reemplazados por estos cinco:
- Infraestructura y Dev Tools
- Sociedad, Ciudades y Territorio
- Digital Twins para la movilidad urbana
- **Fintech y Dinero**: el nuestro (D-007), inscrito el sábado ~17:15
- Industrias Olvidadas: estaba lleno a las 17:15

Cada track tiene 34 cupos por orden de llegada; a las 17:15 Fintech tenía 10 equipos. La rúbrica se publica al abrir la inscripción: anotarla abajo en "Criterios de evaluación". Payku sigue siendo sponsor (sandbox de pagos) aunque ya no figure como track.

## Nuestro equipo
- Danilo, Andrés Ortiz y Martín Jara. La plataforma permitía sumar 2 personas más hasta las 23:00 del sábado.

## Sponsors con beneficios útiles
- **ElevenLabs** (voz): 1 mes Creator para todos. Premio aparte al **mejor uso de ElevenLabs**.
- **Croma** (API de datos de gobierno para agentes: causas judiciales, empresas, sanciones, vehículos, licitaciones, legislación, 9 países): 1 mes Hobby para todos.
- **Firecrawl** (web a datos para agentes): 5.000 créditos para todos.
- **Wispr Flow** (dictado): 3 meses Pro. **Markip** (registro de marca): premio a los primeros lugares.
- **Mistral**: cupón de USD 40 en la plataforma.
- **Velum Labs** (organizador): da tokens ilimitados durante la hackatón. Su producto es un gateway (RouteKit/FusionKit) que habla el formato de Claude y el de OpenAI. Al 5-dic 19:00 no se sabe la URL, la key ni la lista de modelos: preguntarlos y anotarlos aquí. Con eso basta cambiar `ANTHROPIC_BASE_URL` y `MODELO` en el agente, sin tocar código. Riesgo: el gateway podría rechazar `output_config.effort`.

## Criterios de evaluación
Rúbrica oficial (5-dic):
| Peso | Criterio | Pregunta del jurado |
|---|---|---|
| **35%** | Impacto | ¿Cuánto mejoraría la vida de las personas si este proyecto prospera? |
| **25%** | Creatividad | ¿Es novedosa, significativamente mejor, o una copia de herramientas que ya existen? |
| **25%** | Funcionalidad | ¿El flujo principal funciona de principio a fin, o se queda en promesas? |
| **15%** | Complejidad técnica | ¿Capa superficial sobre algo existente o implementación de un sistema real? |

Dicho en la presentación del track: **Creatividad vale 0 si se copia alguno de los ejemplos de la lámina del track** (pagos entre personas; pymes: cobranza, facturas, ventas por chat y fiado; agentes que pagan o cobran; fraude y estafas; entender tu plata; infraestructura financiera: conciliación, finanzas abiertas, APIs de cobro y pago).

Track elegido: **Fintech y Dinero**.

Pendiente de preguntar:
- ¿Se permite traer plantilla?: … (decide si `kit/` puede entrar a la app)
- ¿Flyra tiene track o premio?: … (no figura en este programa; lo listaba el repo de otro participante)
- Cuántos finalistas pasan al escenario en total: 3 por track (confirmar si hay otra ronda)

## Fase 1: el jurado en la mesa (publicado por la organización, 6-dic)
Un juez pasa por la mesa. **3 minutos en total** para mostrar tres cosas:
1. **Un pitch con presentación de apoyo.** Cualquier formato con **link público**: Google Slides, una página web, etc.
2. **El flujo principal funcionando de principio a fin.** Si el flujo real tarda más de 1 minuto, se muestra **un caso real donde ya funcionó** (grabado). Si entra en menos de 1 minuto, se corre en vivo.
3. **Por qué es técnicamente complejo y no trivial.** Sin mostrar código: justificarlo rápido.

Los **3 mejores de cada track** presentan exactamente lo mismo en el escenario, frente a todos los jueces.

Reparto sugerido de los 3 minutos (la rúbrica manda: Impacto + Creatividad se ganan en el pitch; Funcionalidad y Complejidad en el flujo y la parte 3):
| Parte | Tiempo | Qué |
|---|---|---|
| Pitch | ~60 s | Problema con cifras, testimonio del gerente de riesgo, solución, por qué es nuevo, modelo de negocio en una línea |
| Flujo | ~90 s | Conectar Payku → entrevista de voz con la repregunta → informe por áreas → el banco la encuentra. La entrevista dura más de 1 min: llevar **grabada una corrida real completa** y en vivo solo un tramo corto |
| Complejidad | ~30 s | Por qué no es trivial (ver `docs/demo-guion.md`) |

## Entrega (formulario de la plataforma, hasta las 13:00 del domingo 6)
**Regla: "Escríbelo tú". La organización pasa las respuestas por Pangram para detectar texto generado con IA.** Claude Code: no redactes las respuestas del formulario; puedes revisar que sean correctas y que cumplan los límites, pero el texto lo escribe una persona del equipo.

Cualquier integrante puede guardar o editar la entrega hasta las 13:00. Campos:
| Campo | Qué pide | Estado |
|---|---|---|
| Nombre del proyecto | Nombre corto para el jurado | **Falta decidirlo** (el README dice "<Nombre del proyecto>") |
| Descripción corta | **Máximo 12 palabras**: qué hace y para quién | Falta |
| Link de la presentación | Google Slides, Figma, Canva, PDF o web, **con acceso público** | Falta |
| Desafío técnico | En pocas palabras, qué parte fue difícil de construir o hacer funcionar | Falta |
| Link de la publicación en redes | Post público (LinkedIn con foto, TikTok o demo en Instagram). **Obligatorio** | Falta (Andrés) |
| Herramientas de sponsors | Sí o no para Mistral AI, ElevenLabs, Firecrawl y Croma | Marcar **solo lo que de verdad se usó** en el proyecto |

## Programa
| Hora | Sábado 5 |
|---|---|
| 14:00 | Acreditación y armado de equipos |
| 16:00 | Inicio oficial: UDD, CENIA, Buk; mentores y jurado |
| 16:55 | Presentación de tracks |
| **17:30** | **Empieza el hacking** |
| 19:30 | Cena |
| 23:00 | Kahoot y taller de pitch |

| Hora | Domingo 6 |
|---|---|
| 03:00 | Bajón (comida) |
| 08:00 | Desayuno |
| **13:00** | **Cierre de entregas**. Almuerzo hasta 13:45 |
| 13:45 | El jurado pasa por las mesas |
| 16:15 | Finalistas en el escenario |
| 17:30 | Premiación |

## Datos extra del kit (5-dic de madrugada; confirmar en la apertura)
- **ElevenLabs Creator**: 275 minutos de agente y 10 llamadas simultáneas. El LLM se cobra aparte y el *burst* viene prendido (USD 0,16/min), así que conviene bajar `max_duration_seconds` a 180–300. Detalle en la skill `agentes-de-voz-elevenlabs`.
- **Croma**: el plan Hobby trae unos 20.000 créditos; el enlace para reclamarlo está en la landing.
- **Payku**: hay sandbox listo (`https://des.payku.cl/api`), con tarjetas de prueba y la firma `Sign` verificada en la skill `pagos-payku`.
- **Flyra** (CRM para empresas de servicios a domicilio, con API REST y MCP): el repo de otro participante lo daba como sponsor con track. Está por confirmar.
- Dirección: Av. Plaza 680, Las Condes. Contacto de la organización: benjamin@velum-labs.com.

## Dónde corre lo nuestro
- **Local**: Postgres propio `hack-postgres` en el puerto 5434 (D-010), con la gestión en el 3220 (web en el 5175) y la fidelización en el 4600. Cómo levantar cada parte: el `CLAUDE.md` de cada módulo.
- **Dokploy de Danilo**, proyecto `hackaton`, aparte de HiGestio. Ahí ya está desplegado el núcleo del agente (`kit/agente-produccion`); le faltan el token y el dominio público. Para acceder, pedírselo a Danilo.

## Nuestro plan por fases
- 17:30–18:30 decidir · 18:30–23:30 esqueleto de punta a punta · 23:30–08:30 profundizar (turnos de sueño, cambio en el bajón) · 08:30–12:30 congelado, video y ensayos · 12:30 entregar.
- Plan completo para humanos: https://claude.ai/artifact/TnWrbzSwaND7xE5XLpND5w
