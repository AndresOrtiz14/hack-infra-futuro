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
- Tiempo del jurado por mesa: …
- Duración del pitch final y cantidad de finalistas: …
- Qué se entrega (repo, video, enlace): …
- ¿Se permite traer plantilla?: … (decide si `kit/` puede entrar a la app)
- ¿Flyra tiene track o premio?: … (no figura en este programa; lo listaba el repo de otro participante)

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
