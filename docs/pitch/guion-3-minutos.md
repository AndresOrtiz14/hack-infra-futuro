# Guion de 3 minutos · jurado en la mesa (13:45)

Domingo 6-dic, ~08:00, cerrado ~09:30. Lo armaron Andrés y Martín con Claude, desde el borrador de Martín, y se ajustó a lo que el código hace hoy (`modules/analista`, `modules/entrevista`, `modules/riesgo`, `modules/web`).
**Solo la pantalla de la pyme (D-018); el banco va al roadmap. Sin láminas:** se habla mientras se muestra la app en https://apta.higestio.com. El modelo de negocio no va en los 3 minutos; si el juez pregunta, se responde con `docs/negocio/modelo.md`.

Rúbrica (`docs/evento.md`): Impacto 35 %, Creatividad 25 %, Funcionalidad 25 %, Complejidad técnica 15 %.
La Fase 1 pide tres cosas: (01) pitch con presentación de apoyo con link público, (02) el flujo de principio a fin (grabado si dura más de 1 minuto: la entrevista dura ~3 min), (03) por qué es técnicamente complejo, sin mostrar código.

## Qué cambió respecto del borrador (y por qué)
1. **El agente ya no pregunta por la diferencia de Payku.** El analista cruza las fuentes, ve que los $2,4 M que faltan en Payku aparecen como efectivo en el banco y en el sistema de ventas, y **no lo pregunta**: ya está explicado (`modules/analista/README.md`, "Lo que ya no pregunta"). Es mejor historia: "no te pregunta lo que tus datos ya explican".
2. **Las dudas reales de la panadería son 4:** capacidad de pago (T10: le quedan $0,39 M libres al mes y la cuota sería $0,79 M), mes atípico (T5: diciembre y septiembre), socio con sanción CMF (Inversiones Del Sur, 12 %) y falta la cotización del horno.
3. **Cómo quedan:** T10 y T5 *explicadas por la pyme*; la sanción *validada* (el socio no es representante en el SII); la cotización *abierta*. La calificación pasa de **62,9 a 65,6, de amarillo a verde** (modelo 0.5.1 con el arreglo 8dcc621).
4. **Los 5 factores de la CMF.** El cap. B-1 obliga a los bancos a mirar al menos industria, situación del negocio, socios y administración, situación financiera y capacidad de pago, y comportamiento de pago (`docs/financiamiento/requisitos-credito-pyme.md`; leímos la versión SBIF de 2009, la vigente no se pudo descargar). El modelo de Marco no usa esos 5 como áreas: puntúa 5 áreas propias que los cubren y ancla la probabilidad de incumplimiento en la PD estándar de la CMF (4,91 %). Comportamiento de pago lo cubre solo en parte (proveedores, Tesorería, F29 al día): no mira mora bancaria ni DICOM. Se dice "mira lo mismo que la CMF exige a los bancos", no "usa los 5 factores".
5. **Claude no escribe el guion en el despliegue:** corre con `MODO_CLAUDE=grabado`, así que el guion sale de la plantilla del código. Lo que sí es cierto y se puede decir: el código revisa lo que escribe Claude y rechaza cualquier cifra que no venga de los datos; si no pasa, usa la plantilla. Y el estado de cada duda lo decide el código, no el modelo.
6. **Las 5 fuentes tienen adaptadores a APIs reales** (Fapro/SII, Payku, Fintoc, Croma, HiGestio; Fapro y HiGestio ya respondieron de verdad), pero en el demo los datos son **grabados y ficticios** (`USE_MOCKS=1`). Lo único en vivo en el despliegue es la voz de ElevenLabs.

## Estado de cada sección (dom 6-dic 11:35)

**Aprobado por Martín:** Impacto (0:00–0:30) y Funcionalidad (0:30–0:50), con su texto tal cual. Lo demás es borrador de Claude por aprobar, ajustado a lo que hoy hace la demo real.

| Sección | Rúbrica | Estado | Qué falta construir o preparar sobre la demo real | Quién |
|---|---|---|---|---|
| Impacto · 0:00–0:30 | Impacto 35% | ✅ Aprobado | Confirmar el cargo exacto del contacto de Itaú (ayer "gerente de riesgo", hoy "director de crédito") | Martín |
| Funcionalidad · 0:30–0:50 | Funcionalidad 25% | ✅ Aprobado | Llenar $[MONTO] y [DESTINO] con lo que Don Claudio pida en la corrida real | Martín + Danilo |
| Creatividad · 0:50–1:25 | Creatividad 25% | 📝 Borrador | **Grabar ~20 s de la entrevista de voz real de Don Claudio** con la primera duda y su respuesta (la regla pide grabado si dura más de 1 min). Anotar la pregunta textual para decirla. El agente ya se presenta como "asistente financiero de Apta" (`modules/entrevista/prompt.md`), así que el saludo se puede mostrar | Danilo graba, Martín escribe |
| Perfil · 1:25–1:45 | Funcionalidad + Impacto | 📝 Borrador | Leer de la pantalla la calificación y el semáforo (frase neutra ya escrita). **Nuevo en la demo:** la carpeta para cada financista en PDF, Excel y zip, que se puede mandar por correo, y la subida de documentos que Claude lee y las reglas validan. Decidir si se muestra uno de los dos: suma a funcionalidad, pero cuesta ~10 s | Martín decide |
| Banco · 1:45–2:05 | Funcionalidad (20% banco) | 📝 Borrador, **nuevo por D-019** | El lado del banco volvió a la demo: buscar, ficha anónima, pedir avanzar y doble consentimiento en el servidor. Hay que probar el recorrido completo en apta.higestio.com con `BANCO_CODIGO_DEMO` puesto en Dokploy, y tener dos pestañas abiertas (pyme y banco) | Danilo prueba, Martín aprueba el texto |
| Complejidad · 2:05–2:35 | Complejidad 15% | 📝 Borrador | Sumar una línea si se muestra la subida de documentos: "Claude lee el documento, pero si cierra la duda lo deciden reglas en el código". Confirmar con Danilo que todo lo que dice el texto es cierto hoy (5 fuentes, modelo anclado en la CMF, código que decide el estado de las dudas) | Martín + Danilo |
| Cierre · 2:35–3:00 | Impacto | 📝 Borrador | Precio confirmado: $10 mil + 1% del crédito adjudicado. Con el banco ya en la demo, el cierre puede decir "y el banco ya la está viendo" en vez de "con volumen, los bancos van a pagar" | Martín |
| Láminas o link público | Requisito de la Fase 1 | ⚠️ Falta confirmar | La entrega pide un link público de la presentación de apoyo. Si es la portada de apta.higestio.com, revisar que muestre las cifras con su fuente; si son láminas (fondo morado y amarillo, commit 1e9b2dd), subir el link | Martín |
| Ensayo | Todo | ⏱️ Pendiente | Con el banco suman ~20 s: cronometrar. Si pasa de 2:50, cortar primero la frase de Xepelin y Mercado Pago, y después la línea de los 24 financistas | Martín + Danilo |

## El guion final (para ensayar)

Versión del dom 6-dic ~09:30, lista para que Martín la ensaye. Cambios respecto de la de las 08:00: **sin testimonios de pymes** (no hay tiempo para salir a buscarlos), **80% pyme y 20% banco** (el banco aparece en el problema, con el gerente de riesgo, y al final, con el modelo de negocio), el precio a la pyme y una frase sobre el puntaje que sirve salga como salga la corrida.

| Tiempo | Rúbrica | Qué se dice | Qué se muestra |
|---|---|---|---|
| 0:00–0:30 | **Impacto** | "Anoche hablamos con el director de crédito de Itaú. Nos dijo algo que ni siquiera imaginábamos: cerca de la mitad de las pymes que piden crédito se cae antes de ser evaluada. ¿Por qué? Las pymes llegan con su información desordenada. La tienen repartida entre el SII, su sistema de ventas, el banco, hasta en papel incluso, y nadie les dijo qué mira el banco: su flujo, para qué es la plata y cómo la va a pagar. Más encima, las que sí llegan a evaluarse, que son más de 200.000 solicitudes, estas las rechazan cinco veces más que a una empresa grande." *(texto de Martín, tal cual)*<br><br>Sugerencia de Claude, por decidir: los ~200 mil son nuestra estimación de pymes que *piden* crédito, no de las que se evalúan. Más seguro: "Y a las que sí llegan, las rechazan cinco veces más que a una empresa grande. Son cerca de 200 mil pymes pidiendo crédito cada año en Chile." | Portada `/` con las cifras y su fuente |
| 0:30–0:50 | **Funcionalidad** | "Para ayudar a las pymes creamos Apta, y para ver cómo funciona les presentamos el caso de Don Claudio, una empresa real que nos dio permiso y está pidiendo (monto) para (destino). Don Claudio entra con su clave del SII, conecta sus fuentes, y Apta cruza mes a mes lo que él declara contra el SII, su sistema de ventas y Payku, que por hoy va con cobros de prueba. Toda la información que estaba dispersa queda en un solo lugar." *(texto de Martín, tal cual; falta el monto y el destino)* | "Soy una pyme" → `/pyme` → Entrar → Conectar todas → monto y plazo → `/pyme/revision` |
| 0:50–1:25 | **Creatividad** | "Lo nuevo: un **agente de voz que entrevista como un analista de crédito, pero no pregunta lo que los datos ya explican**. Solo lo que ninguna fuente responde. Escuchen." *(~20 s de la grabación real: la primera duda y la respuesta)* "Hoy esa pregunta llega semanas después en un correo de crédito. Xepelin o Mercado Pago evalúan a la pyme para prestarle su propia plata; **Apta la prepara para ir a cualquier banco.**" | "Hablar con el agente" con la grabación real; se ven las dudas cambiando de estado |
| 1:25–1:45 | **Funcionalidad + Impacto** | "Al cortar, su perfil: **la calificación con su semáforo, el puntaje por área y cada duda con su estado**: validada con una fuente, explicada por él o abierta, con lo que le falta subir. Y con qué financistas tiene más chance, según los requisitos públicos de 24 de ellos. **Llega al banco sabiendo qué le van a preguntar y con la respuesta lista.**" | `/pyme/perfil` |
| 1:45–2:05 | **Funcionalidad** (el 20% del banco, D-019) | *(BORRADOR, por aprobar)* "Si quiere, Don Claudio comparte su perfil. Del otro lado, el banco busca pymes de su rubro y ve la ficha **sin nombre ni RUT**. Pide avanzar, y **solo cuando Don Claudio acepta**, el banco sabe quién es." | Pyme: compartir → `/banco/entrar` (código de demo) → `/banco` buscar → `/banco/:id` ficha anónima → "pedir avanzar" → volver a la pyme y aceptar → la ficha muestra la identidad |
| 2:05–2:35 | **Complejidad** | "Esto no es un chat encima de una API. Uno: **el código cruza cinco fuentes que no conversan entre sí**, SII, pasarela de pago, banco, sistema de ventas y sanciones de la CMF, y cada dato muestra de dónde viene. Dos: el modelo de riesgo **mira lo mismo que la CMF exige a los bancos** y ancla la probabilidad de no pago en la referencia de la CMF. Tres: **el código, no el modelo de lenguaje, decide si una duda queda validada, explicada o abierta**, recalifica al cerrar y rechaza cualquier cifra que no venga de los datos." | Se queda en `/pyme/perfil`: señalar los chips de fuente y los estados de duda |
| 2:35–3:00 | **Impacto** (cierre, el 20% del banco) | "Para la pyme, prepararse cuesta **10 mil pesos, y 1% solo si le adjudican el crédito**. Del otro lado, quien presta ya paga por esta información: Payku nos contó que paga **unos 3.500 dólares al mes** solo por verificar a sus comercios. Con volumen, los bancos van a pagar por encontrar pymes que llegan listas. **Cerca de 200 mil pymes piden crédito cada año en Chile. Con Apta llegan listas.**" | Volver a la portada `/` |

### El espacio del puntaje (sirve salga verde, amarillo o rojo)
La frase de 1:35 no dice ningún número a propósito: "la calificación con su semáforo… y cada duda con su estado". Funciona con cualquier versión del modelo que quede en el demo. Si en la corrida **la calificación sube** después de la entrevista, se agrega, leyendo la pantalla: "*y la entrevista le subió la calificación de [PRIMERA] a [SEGUNDA]*". Si **queda en rojo**, se agrega: "*y le dice, sin rodeos, qué tiene que resolver antes de pedir: mejor saberlo aquí que con un rechazo del banco*". Las dos salidas son buena historia.

**Datos reales o simulados:** el modelo todavía se está ajustando para correr con datos reales o simulados. Si la corrida del demo usa datos simulados, la frase de 0:30 cambia "una empresa real que nos dio permiso" por "*con datos de prueba*", y se dice antes de que pregunten. Nunca presentar datos simulados como reales.

### Qué cortar si pasa de 2:50
1. "el ejecutivo arma la carpeta… semanas en contestar" (−8 s).
2. "Xepelin o Mercado Pago… su propia plata;" (−5 s).
3. "según los requisitos públicos de 24 de ellos" (−3 s).
Nunca cortar la grabación de la voz ni la frase final.

### La frase que se lleva el juez
"**La mitad se cae por papeles desordenados. Con Apta llegan listas.**"

### Si el juez pregunta
- **¿De dónde salen las cifras?** Testimonio del gerente de riesgo (entrevista del 5-dic, `docs/idea.md`); 5× = 15 % vs 3 % de rechazo, ELE-7, Min. Economía; 53,7 % = EME-8 2025 vía Dipres (`docs/problema-scoring.md`); ~200 mil pymes que piden crédito al año = ELE-7, Min. Economía, 2022 (`docs/negocio/modelo.md`).
- **¿Es real?** Sí: Minimarket Don Claudio es una empresa real que nos dio permiso; el SII (vía Fapro), su sistema de ventas (HiGestio) y Croma se leen en vivo, y la voz es en vivo. **Payku va en su ambiente de prueba (sandbox) con cobros de prueba: decirlo así, no como cobros reales de la empresa.** [Banco/Fintoc: decir cómo quedó.]
- **¿Cómo ganan?** La pyme: $10 mil por prepararse y 1% del crédito adjudicado, con tope. El banco (roadmap, D-018): media UF por ficha abierta y 0,5% del crédito que otorgue, tope UF 5 (`docs/negocio/modelo.md`, D-014).
- **¿Cómo saben que el puntaje predice?** "No tenemos historia de pago propia y no la inventamos. El modelo está anclado en la referencia de la CMF para pymes y lo probamos con miles de pymes sintéticas; con los primeros créditos cursados lo calibramos con los bancos." (D-016 y D-017)
- **¿Qué impide que un banco o Xepelin lo copie?** "Ellos evalúan para prestar su plata. Apta es neutral: el perfil es de la pyme y lo lleva a cualquier banco."
- **¿Es legal?** "La pyme es dueña de sus datos y decide con quién comparte. Para entregar evaluaciones a bancos nos inscribimos como asesor crediticio en la CMF (Ley Fintec)."
- **La ELE dice 15% de rechazo, no 50%:** miden cosas distintas. La ELE cuenta rechazos formales entre las que terminaron la solicitud; el gerente habla de todas las que entran al banco, incluidas las que se caen antes por papeles (`docs/pitch/problema-validacion.md`).
- **¿Y el banco?** Está en el roadmap (D-018): una base de pymes que aceptaron compartir su perfil, ya analizadas. Hoy nos enfocamos en que la pyme llegue lista.
- **¿Y si todo calza?** No hay entrevista ni cobro: el perfil queda listo sin hablar con nadie.

### Cifras que se dicen y su fuente
| Cifra | Fuente |
|---|---|
| ~1 de cada 2 se cae antes de ser evaluada | Testimonio del director de crédito de Itaú (Kuro confirmó permiso para nombrarlo, 6-dic), `docs/idea.md` |
| 5× (15 % vs 3 %) | ELE-7, Min. Economía, dic 2024, `docs/problema-scoring.md` |
| 53,7 % | EME-8 2025, citada por Dipres, `docs/problema-scoring.md` |
| ~200 mil pymes piden crédito al año | Estimación nuestra con ELE-7 (17% pidió crédito) y SII 2024, `docs/negocio/modelo.md` |
| Payku paga ~USD 3.500 al mes en verificación | Dicho por Payku en la mentoría del 5-dic, sin verificar: decir "nos contó" |
| $10 mil + 1% si consigue el crédito | Precio a la pyme confirmado por Martín el 6-dic (`docs/negocio/modelo.md`) |
| Cifras de Minimarket Don Claudio (ventas, dudas, calificaciones) | Lo que muestre la app en la corrida real; anotarlas aquí después del ensayo |
| 7 cuadres, 5 fuentes | `modules/analista/README.md` |

## Datos reales (06-12 ~08:15)
Andrés pidió que el demo corra de punta a punta con datos reales. Danilo confirmó (a Andrés) que se conecta una empresa real, **Minimarket Don Claudio** (D-018) y que Payku va con datos de prueba en su sandbox. Por eso las cifras del guion quedan como [MARCAS]: se llenan después de la primera corrida real.
- **Plan B:** si la corrida real falla en la mesa, se muestra el video de la corrida real. Si tampoco hay video, se usa la panadería ficticia (`USE_MOCKS=1`) y **se dice que es ficticia**. Con la panadería: declara $8 M, SII $7,9 M, Payku $5,5 M y $2,4 M en efectivo; 4 dudas (capacidad de pago, mes atípico, socio con sanción, cotización); 62,9 → 65,6 (`modules/analista/README.md`).
- Por confirmar con Danilo: nombre del dueño, monto, plazo y destino; si el banco (Fintoc) va real o no; si sale el nombre de la empresa en pantalla y en el video (permiso explícito del dueño).

## Ensayo
- Son ~390 palabras habladas más ~20 s de audio: a ritmo de mesa dan ~2:50. Cronometrar tres veces; si pasa de 2:50, usar la lista de cortes de arriba.
- Una persona habla y otra maneja la app. Tener la app ya en `/pyme/revision` en otra pestaña por si la conexión está lenta.
- Riesgo: el agente de voz se presenta como "Antesala" (`modules/entrevista/prompt.md`). Si se muestra el audio, avisar a Danilo o no mostrar ese saludo.
