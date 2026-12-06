# Guion de 3 minutos · jurado en la mesa (13:45)

Domingo 6-dic, ~08:00. Lo armaron Andrés y Martín con Claude, desde el borrador de Martín, y se ajustó a lo que el código hace hoy (`modules/analista`, `modules/entrevista`, `modules/riesgo`, `modules/web`).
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

## El guion

| Tiempo | Rúbrica | Qué se dice | Qué se muestra (ruta) |
|---|---|---|---|
| 0:00–0:25 | **Impacto** | "Ayer hablamos con el gerente de riesgo de un banco grande. Nos dijo que cerca de la mitad de las pymes que piden crédito se cae por llegar con la información desordenada. Es su experiencia, no una estadística, pero los datos oficiales van en la misma línea: a una pyme la rechazan 5 veces más que a una empresa grande, y el 53,7 % de los micro que necesitan crédito ni siquiera lo pide." | Portada `/` con las 3 cifras y su fuente |
| 0:25–0:45 | **Funcionalidad** | "[DUEÑO] tiene Minimarket Don Claudio, una empresa real que nos dio permiso, y pide $[MONTO] para [DESTINO], a [PLAZO] meses. Entra con su clave del SII, conecta sus fuentes, y cruzamos lo que dicen: [lo que declara] contra el SII, sus cobros en Payku y su sistema de ventas, mes a mes." (leer las cifras desde la pantalla; no memorizarlas) | "Soy una pyme" → `/pyme`: Entrar (hoy el botón dice "ClaveÚnica": hay que cambiarlo a clave del SII) → Conectar todas → monto y plazo → "Revisar mis datos" → `/pyme/revision`, el cruce de fuentes |
| 0:45–1:35 | **Creatividad** | "Ahí está lo nuevo: el agente de voz **no le pregunta lo que sus datos ya explican**. Solo pregunta lo que un analista de crédito le preguntaría y que ninguna fuente responde. Por ejemplo: *'[la primera duda que arme el analista para esta empresa]'*" (se escucha el tramo de la grabación real) "Hoy eso lo pregunta un ejecutivo en una visita, si es que lo hace, o llega semanas después en un correo de crédito. Xepelin o Mercado Pago evalúan a la pyme para prestarle su propia plata; nosotros la preparamos para ir a cualquier banco." | `/pyme/revision` → "Hablar con el agente" con la **grabación real** de una entrevista (ver Tarea 3). Mostrar solo el tramo de la primera duda (~20 s) y las dudas cambiando de estado. Si no hay grabación real: "Ver la entrevista grabada" (texto, sin audio) |
| 1:35–2:05 | **Funcionalidad + Impacto** | "Al cortar, su perfil: la calificación pasa de [PRIMERA] a [SEGUNDA], con puntaje por área y cada duda con su estado: [una validada con una fuente], [una explicada por él], [una abierta, que le quedó marcada para subir]. Y le decimos con qué financistas tiene más chance, según los requisitos públicos de 24 de ellos. Llega al banco sabiendo qué le van a preguntar y con la respuesta lista." | "Ver mi perfil" → `/pyme/perfil`: calificación antes y después, áreas, dudas con su estado y lo que falta subir; los financistas que más calzan (si la pantalla no los muestra, el informe en `/informe?sesion=<id>`) |
| 2:05–2:40 | **Complejidad** | "Esto no es un chat encima de una API. Uno: el código, no el modelo de lenguaje, cruza 5 fuentes que no conversan entre sí, SII, pasarela de pago, banco, sistema de ventas y sanciones de la CMF, con 7 cuadres fuente contra fuente, y decide qué hace ruido; cada dato muestra de dónde viene. Dos: el modelo de riesgo de Marco mira lo mismo que la CMF exige a los bancos, industria, negocio, socios, capacidad de pago y comportamiento de pago, y ancla la probabilidad de no pago en la de referencia de la CMF. Tres: el agente de voz solo pregunta eso, cada cifra que dice sale de una herramienta, y el código, no el modelo, decide si una duda queda validada, explicada o abierta, y recalifica al cerrar. Y si Claude redacta algo con una cifra que no está en los datos, el código lo rechaza." | Se queda en `/pyme/perfil`: señalar los chips de fuente de cada dato y los estados de duda. Sin código |
| 2:40–3:00 | **Impacto** (cierre) | "Cerca de 200 mil pymes piden crédito cada año en Chile. Con Apta llegan listas." | Volver a la portada `/` |

### Si el juez pregunta
- **¿De dónde salen las cifras?** Testimonio del gerente de riesgo (entrevista del 5-dic, `docs/idea.md`); 5× = 15 % vs 3 % de rechazo, ELE-7, Min. Economía; 53,7 % = EME-8 2025 vía Dipres (`docs/problema-scoring.md`); ~200 mil pymes que piden crédito al año = ELE-7, Min. Economía, 2022 (`docs/negocio/modelo.md`).
- **¿Es real?** Sí: Minimarket Don Claudio es una empresa real que nos dio permiso; el SII (vía Fapro), su sistema de ventas (HiGestio) y Croma se leen en vivo, y la voz es en vivo. **Payku va en su ambiente de prueba (sandbox) con cobros de prueba: decirlo así, no como cobros reales de la empresa.** [Banco/Fintoc: decir cómo quedó.]
- **¿Cómo ganan?** `docs/negocio/modelo.md` (D-014), en una frase: la pyme paga la preparación; después, el banco paga por encontrar pymes que aceptaron compartir (roadmap, D-018).
- **¿Y el banco?** Está en el roadmap (D-018): una base de pymes que aceptaron compartir su perfil, ya analizadas. Hoy nos enfocamos en que la pyme llegue lista.
- **¿Y si todo calza?** No hay entrevista ni cobro: el perfil queda listo sin hablar con nadie.

### Cifras que se dicen y su fuente
| Cifra | Fuente |
|---|---|
| ~1 de cada 2 se cae por información desordenada | Testimonio, gerente de riesgo de Itaú (decir "de un banco grande"), `docs/idea.md` |
| 5× (15 % vs 3 %) | ELE-7, Min. Economía, dic 2024, `docs/problema-scoring.md` |
| 53,7 % | EME-8 2025, citada por Dipres, `docs/problema-scoring.md` |
| ~200 mil pymes piden crédito al año | ELE-7, Min. Economía (2022), `docs/negocio/modelo.md` |
| Cifras de Minimarket Don Claudio (ventas, dudas, calificaciones) | Lo que muestre la app en la corrida real; anotarlas aquí después del ensayo |
| 7 cuadres, 5 fuentes | `modules/analista/README.md` |

## Datos reales (06-12 ~08:15)
Andrés pidió que el demo corra de punta a punta con datos reales. Danilo confirmó (a Andrés) que se conecta una empresa real, **Minimarket Don Claudio** (D-018) y que Payku va con datos de prueba en su sandbox. Por eso las cifras del guion quedan como [MARCAS]: se llenan después de la primera corrida real.
- **Plan B:** si la corrida real falla en la mesa, se muestra el video de la corrida real. Si tampoco hay video, se usa la panadería ficticia (`USE_MOCKS=1`) y **se dice que es ficticia**. Con la panadería: declara $8 M, SII $7,9 M, Payku $5,5 M y $2,4 M en efectivo; 4 dudas (capacidad de pago, mes atípico, socio con sanción, cotización); 62,9 → 65,6 (`modules/analista/README.md`).
- Por confirmar con Danilo: nombre del dueño, monto, plazo y destino; si el banco (Fintoc) va real o no; si sale el nombre de la empresa en pantalla y en el video (permiso explícito del dueño).

## Ensayo
- Son ~430 palabras habladas: a ritmo de mesa dan ~2:50. Cronometrar; si pasa de 3:00, cortar la frase de Xepelin y Mercado Pago.
- Una persona habla y otra maneja la app. Tener la app ya en `/pyme/revision` en otra pestaña por si la conexión está lenta.
- Riesgo: el agente de voz se presenta como "Antesala" (`modules/entrevista/prompt.md`). Si se muestra el audio, avisar a Danilo o no mostrar ese saludo.
