# Guion de 3 minutos · jurado en la mesa (13:45)

Domingo 6-dic. **Pitch final**: Martín aprobó Impacto y Funcionalidad (0:00–0:50) con su texto tal cual, y Andrés aprobó el resto, desde Creatividad hasta el cierre. Se ajustó a lo que hace hoy la demo real (`modules/analista`, `modules/entrevista`, `modules/riesgo`, `modules/web`).
**Pyme y banco (D-019): 80 % pyme, 20 % banco. Sin láminas:** se habla mientras se muestra la app en https://apta.higestio.com, con dos pestañas abiertas (pyme y banco).

Rúbrica (`docs/evento.md`): Impacto 35 %, Creatividad 25 %, Funcionalidad 25 %, Complejidad técnica 15 %.
La Fase 1 pide tres cosas: (01) pitch con presentación de apoyo con link público, (02) el flujo de principio a fin (grabado si dura más de 1 minuto: la entrevista dura ~3 min), (03) por qué es técnicamente complejo, sin mostrar código.

## Estado de cada sección (dom 6-dic)

**Texto aprobado completo.** Lo que queda es preparar la demo y ensayar.

| Sección | Rúbrica | Texto | Qué falta preparar | Quién |
|---|---|---|---|---|
| Impacto · 0:00–0:30 | Impacto 35 % | ✅ Martín | Confirmar el cargo exacto del contacto de Itaú (ayer "gerente de riesgo", hoy "director de crédito") | Martín |
| Funcionalidad · 0:30–0:50 | Funcionalidad 25 % | ✅ Martín | Llenar (monto) y (destino) con lo que Don Claudio pida en la corrida real | Martín + Danilo |
| Creatividad · 0:50–1:25 | Creatividad 25 % | ✅ Andrés | Grabar ~20 s de la entrevista de voz real de Don Claudio: la primera duda y su respuesta. El agente ya se presenta como "asistente financiero de Apta" (`modules/entrevista/prompt.md`) | Danilo graba |
| Perfil · 1:25–1:45 | Funcionalidad + Impacto | ✅ Andrés | Leer de la pantalla la calificación y el semáforo. La carpeta por financista se nombra, no se abre | Quien maneja la app |
| Complejidad · 1:45–2:15 | Complejidad 15 % | ✅ Andrés | Confirmar con Danilo que lo que dice el texto es cierto hoy (5 fuentes, modelo anclado en la CMF, código que decide el estado de las dudas) | Martín + Danilo |
| Banco · 2:15–2:35 | Funcionalidad (D-019) | ✅ Andrés | Probar el recorrido completo en apta.higestio.com con `BANCO_CODIGO_DEMO` puesto en Dokploy; dejar el perfil de Don Claudio **ya compartido** y las dos pestañas abiertas | Danilo |
| Cierre · 2:35–3:00 | Impacto 35 % | ✅ Andrés | Nada | — |
| Láminas o link público | Requisito de la Fase 1 | ⚠️ | Hacer pública la presentación de apoyo (Google Slides, v2) y pegar el link en la entrega | Andrés |
| Ensayo | Todo | ⏱️ | Cronometrar tres veces; si pasa de 2:50, usar los cortes de abajo | Martín + Danilo |

**Por qué Complejidad va antes que el banco:** se dice mientras sigue abierto `/pyme/perfil`, donde están los chips de fuente y los estados de las dudas. El banco queda al final y lleva solo al cierre, que habla de quién paga.

## El guion final (para ensayar)

Versión final del dom 6-dic. Respecto de la de las 08:00: **sin testimonios de pymes**, **80 % pyme y 20 % banco** (D-019), el precio a la pyme y una frase sobre el puntaje que sirve salga como salga la corrida.

| Tiempo | Rúbrica | Qué se dice | Qué se muestra |
|---|---|---|---|
| 0:00–0:30 | **Impacto** | "Anoche hablamos con el director de crédito de Itaú. Nos dijo algo que ni siquiera imaginábamos: cerca de la mitad de las pymes que piden crédito se cae antes de ser evaluada. ¿Por qué? Las pymes llegan con su información desordenada. La tienen repartida entre el SII, su sistema de ventas, el banco, hasta en papel incluso, y nadie les dijo qué mira el banco: su flujo, para qué es la plata y cómo la va a pagar. Más encima, las que sí llegan a evaluarse, que son más de 200.000 solicitudes, estas las rechazan cinco veces más que a una empresa grande." *(texto de Martín, tal cual)*<br><br>Sugerencia de Claude, por decidir: los ~200 mil son nuestra estimación de pymes que *piden* crédito, no de las que se evalúan. Más seguro: "Y a las que sí llegan, las rechazan cinco veces más que a una empresa grande. Son cerca de 200 mil pymes pidiendo crédito cada año en Chile." | Portada `/` con las cifras y su fuente |
| 0:30–0:50 | **Funcionalidad** | "Para ayudar a las pymes creamos Apta, y para ver cómo funciona les presentamos el caso de Don Claudio, una empresa real que nos dio permiso y está pidiendo (monto) para (destino). Don Claudio entra con su clave del SII, conecta sus fuentes, y Apta cruza mes a mes lo que él declara contra el SII, su sistema de ventas y Payku, que por hoy va con cobros de prueba. Toda la información que estaba dispersa queda en un solo lugar." *(texto de Martín, tal cual; falta el monto y el destino)* | "Soy una pyme" → `/pyme` → Entrar → Conectar todas → monto y plazo → `/pyme/revision` |
| 0:50–1:25 | **Creatividad** | "Y aquí está lo nuevo: **un agente de voz que entrevista a Don Claudio como lo haría un analista de crédito, pero no le pregunta lo que sus datos ya explican.** Solo lo que ninguna fuente responde. Escuchen." *(~20 s de la grabación real: la primera duda y la respuesta)* "Hoy esa pregunta llega semanas después, en un correo del banco. Xepelin o Mercado Pago evalúan para prestar su propia plata; **Apta prepara a la pyme para ir a cualquier banco.**" | `/pyme/revision` → "Hablar con el agente" con la grabación real; se ven las dudas cambiando de estado |
| 1:25–1:45 | **Funcionalidad + Impacto** | "Al cortar, su perfil: **la calificación con su semáforo, el puntaje por área y cada duda con su estado**: validada, explicada por él o abierta. Le decimos con qué financistas tiene más chance y le armamos la carpeta para cada uno. **Llega al banco sabiendo qué le van a preguntar, y con la respuesta lista.**" | `/pyme/perfil` (la carpeta se nombra, no se abre) |
| 1:45–2:15 | **Complejidad** | "Esto no es un chat encima de una API. Uno: **el código cruza cinco fuentes que no conversan entre sí**, SII, pasarela de pago, banco, sistema de ventas y sanciones de la CMF, y cada dato muestra de dónde viene. Dos: el modelo de riesgo **mira lo mismo que la CMF exige a los bancos** y ancla la probabilidad de no pago en la referencia de la CMF. Tres: **el código, no el modelo de lenguaje, decide si una duda queda validada, explicada o abierta**, recalifica al cerrar y rechaza cualquier cifra que no venga de los datos." *(texto de Martín, sin cambios)* | Se queda en `/pyme/perfil`: señalar los chips de fuente y los estados de duda. Sin código |
| 2:15–2:35 | **Funcionalidad** (el 20 % del banco, D-019) | "Si quiere, Don Claudio comparte su perfil. Del otro lado, un banco busca pymes y ve su ficha **sin nombre ni RUT**. Pide avanzar, y **solo cuando Don Claudio acepta, el banco sabe quién es.** Los datos son de la pyme." | Pestaña del banco: `/banco` buscar → `/banco/:id` ficha anónima → "pedir avanzar" → pestaña de la pyme: aceptar → la ficha del banco muestra la identidad |
| 2:35–3:00 | **Impacto** (cierre) | "Para la pyme, prepararse cuesta **10 mil pesos, y 1 % solo si le adjudican el crédito**. Y quien presta ya paga por esta información: Payku nos contó que gasta **unos 3.500 dólares al mes** solo en verificar a sus comercios. **La mitad se cae por papeles desordenados. Con Apta llegan listas.**" | Volver a la portada `/` |

### El espacio del puntaje (sirve salga verde, amarillo o rojo)
La frase de 1:25 no dice ningún número a propósito: "la calificación con su semáforo… y cada duda con su estado". Funciona con cualquier versión del modelo que quede en el demo. Si en la corrida **la calificación sube** después de la entrevista, se agrega, leyendo la pantalla: "*y la entrevista le subió la calificación de [PRIMERA] a [SEGUNDA]*". Si **queda en rojo**, se agrega: "*y le dice, sin rodeos, qué tiene que resolver antes de pedir: mejor saberlo aquí que con un rechazo del banco*". Las dos salidas son buena historia.

**Datos reales o simulados:** el modelo todavía se está ajustando para correr con datos reales o simulados. Si la corrida del demo usa datos simulados, la frase de 0:30 cambia "una empresa real que nos dio permiso" por "*con datos de prueba*", y se dice antes de que pregunten. Nunca presentar datos simulados como reales.

### Qué cortar si pasa de 2:50
1. "Xepelin o Mercado Pago evalúan para prestar su propia plata;" (−5 s).
2. "Payku nos contó que gasta unos 3.500 dólares al mes…" (−7 s): queda "Y quien presta ya paga por esta información."
3. "y le armamos la carpeta para cada uno" (−3 s).
Nunca cortar la grabación de la voz, el doble consentimiento ni la frase final.

### La frase que se lleva el juez
"**La mitad se cae por papeles desordenados. Con Apta llegan listas.**"

### Si el juez pregunta
- **¿De dónde salen las cifras?** Testimonio del director de crédito de Itaú (entrevista del 5-dic, `docs/idea.md`); 5× = 15 % vs 3 % de rechazo, ELE-7, Min. Economía; 53,7 % = EME-8 2025 vía Dipres (`docs/problema-scoring.md`); ~200 mil pymes que piden crédito al año = ELE-7, Min. Economía, 2022 (`docs/negocio/modelo.md`).
- **¿Es real?** Sí: Minimarket Don Claudio es una empresa real que nos dio permiso; el SII (vía Fapro), su sistema de ventas (HiGestio) y Croma se leen en vivo, y la voz es en vivo. **Payku va en su ambiente de prueba (sandbox) con cobros de prueba: decirlo así, no como cobros reales de la empresa.** [Banco/Fintoc: decir cómo quedó.]
- **¿Cómo ganan?** La pyme: $10 mil por prepararse y 1% del crédito adjudicado, con tope. El banco (D-019, ya en la demo): media UF por ficha abierta y 0,5% del crédito que otorgue, tope UF 5 (`docs/negocio/modelo.md`, D-014).
- **¿Cómo saben que el puntaje predice?** "No tenemos historia de pago propia y no la inventamos. El modelo está anclado en la referencia de la CMF para pymes y lo probamos con miles de pymes sintéticas; con los primeros créditos cursados lo calibramos con los bancos." (D-016 y D-017)
- **¿Qué impide que un banco o Xepelin lo copie?** "Ellos evalúan para prestar su plata. Apta es neutral: el perfil es de la pyme y lo lleva a cualquier banco."
- **¿Es legal?** "La pyme es dueña de sus datos y decide con quién comparte. Para entregar evaluaciones a bancos nos inscribimos como asesor crediticio en la CMF (Ley Fintec)."
- **La ELE dice 15% de rechazo, no 50%:** miden cosas distintas. La ELE cuenta rechazos formales entre las que terminaron la solicitud; el director de crédito habla de todas las que entran al banco, incluidas las que se caen antes por papeles (`docs/pitch/problema-validacion.md`).
- **¿Qué ve el banco?** Solo las pymes que aceptaron compartir, sin nombre ni RUT, con las ventas de las fuentes que la pyme eligió. Si pide avanzar, el nombre, RUT y contacto aparecen solo cuando la pyme acepta a ese banco. Todo vive en el servidor (D-019).
- **¿Usan los factores de la CMF?** El cap. B-1 obliga a los bancos a mirar al menos industria, situación del negocio, socios y administración, situación financiera y capacidad de pago, y comportamiento de pago (`docs/financiamiento/requisitos-credito-pyme.md`; leímos la versión SBIF de 2009, la vigente no se pudo descargar). El modelo de Marco no usa esos 5 como áreas: puntúa 5 áreas propias que los cubren y ancla la probabilidad de incumplimiento en la PD estándar de la CMF (4,91 %). Comportamiento de pago lo cubre solo en parte (proveedores, Tesorería, F29 al día): no mira mora bancaria ni DICOM. Se dice "mira lo mismo que la CMF exige a los bancos", no "usa los 5 factores".
- **¿Y si todo calza?** No hay entrevista ni cobro: el perfil queda listo sin hablar con nadie.

### Cifras que se dicen y su fuente
| Cifra | Fuente |
|---|---|
| ~1 de cada 2 se cae antes de ser evaluada | Testimonio del director de crédito de Itaú (Kuro confirmó permiso para nombrarlo, 6-dic), `docs/idea.md` |
| 5× (15 % vs 3 %) | ELE-7, Min. Economía, dic 2024, `docs/problema-scoring.md` |
| 53,7 % (no se dice; respaldo) | EME-8 2025, citada por Dipres, `docs/problema-scoring.md` |
| ~200 mil pymes piden crédito al año | Estimación nuestra con ELE-7 (17% pidió crédito) y SII 2024, `docs/negocio/modelo.md` |
| Payku paga ~USD 3.500 al mes en verificación | Dicho por Payku en la mentoría del 5-dic, sin verificar: decir "nos contó" |
| $10 mil + 1% si consigue el crédito | Precio a la pyme confirmado por Martín el 6-dic (`docs/negocio/modelo.md`) |
| Cifras de Minimarket Don Claudio (ventas, dudas, calificaciones) | Lo que muestre la app en la corrida real; anotarlas aquí después del ensayo |
| 5 fuentes (los 7 cuadres no se dicen; respaldo) | `modules/analista/README.md` |

## Datos reales (06-12 ~08:15)
Andrés pidió que el demo corra de punta a punta con datos reales. Danilo confirmó (a Andrés) que se conecta una empresa real, **Minimarket Don Claudio** (D-018) y que Payku va con datos de prueba en su sandbox. Por eso las cifras del guion quedan como [MARCAS]: se llenan después de la primera corrida real.
- **Plan B:** si la corrida real falla en la mesa, se muestra el video de la corrida real. Si tampoco hay video, se usa la panadería ficticia (`USE_MOCKS=1`) y **se dice que es ficticia**. Con la panadería: declara $8 M, SII $7,9 M, Payku $5,5 M y $2,4 M en efectivo; 4 dudas (capacidad de pago, mes atípico, socio con sanción, cotización); 62,9 → 65,6 (`modules/analista/README.md`).
- Por confirmar con Danilo: nombre del dueño, monto, plazo y destino; si el banco (Fintoc) va real o no; si sale el nombre de la empresa en pantalla y en el video (permiso explícito del dueño).

## Ensayo
- Son ~400 palabras habladas más ~20 s de audio: a ritmo de mesa dan ~2:50. Cronometrar tres veces; si pasa de 2:50, usar los cortes de arriba.
- Una persona habla y otra maneja la app. Antes de empezar: la pestaña de la pyme y la del banco abiertas, el perfil de Don Claudio ya compartido y `/pyme/revision` cargada en otra pestaña por si la conexión está lenta.
