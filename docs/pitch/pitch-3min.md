# Pitch de 3 minutos según la rúbrica

6 de diciembre de 2026, madrugada. Dueño: Martín. Se apoya en `docs/pitch/problema-validacion.md` (problema), `docs/pitch/competencia.md` y `docs/negocio/modelo.md`.

## Cómo nos evalúan
- **Ronda 1 (13:45):** un juez pasa por la mesa, 3 minutos, y nos compara contra el equipo vecino del mismo track. Gana el que el juez recuerda mejor al caminar a la mesa siguiente.
- **Lo que hay que mostrar** (`docs/evento.md`): un pitch con presentación de **link público**, el flujo funcionando de principio a fin (grabado si tarda más de 1 min) y por qué es técnicamente difícil.
- **Rúbrica:** Impacto 35%, Creatividad 25%, Funcionalidad 25%, Complejidad técnica 15%.

**Regla para el 1 vs 1:** el juez anota en una hoja con 4 casillas. Cada parte del pitch tiene que dejar escrita una frase en una casilla. Abajo, cada bloque dice a qué casilla apunta.

---

## 1. Lo que falta para el mejor pitch

Ordenado por cuántos puntos mueve. Hora: domingo, Santiago.

| # | Qué falta | Criterio que mueve | Quién | Hasta | Si no se consigue |
|---|---|---|---|---|---|
| 1 | **El flujo de punta a punta corriendo**: conectar Payku → entrevista de voz con la repregunta → informe por áreas → el banco la ve. En `main` todavía no están `entrevista`, `senales`, `identidad`, `carteras` ni la interfaz; el modelo de riesgo de Marco está en su rama, sin unir. | Funcionalidad 25% (y sin esto Impacto y Creatividad pierden credibilidad) | Danilo, con Marco para unir `riesgo` | 08:30 (congelado) | Pasar a lo mínimo que se ve: pantalla de la pyme + voz + informe. El banco puede ser una pantalla estática con la ficha real de la salida de `riesgo` |
| 2 | **Video de una corrida real completa** (la entrevista dura más de 1 min, la regla pide mostrarla grabada) | Funcionalidad | Danilo graba, Andrés edita | 10:00 | Sin video no hay demo segura. No se negocia |
| 3 | **3 a 5 testimonios de pymes** con nombre, rubro y una frase textual | Impacto 35% (tracción) | Andrés y Martín | 11:00 | Decir el número real aunque sea 2 |
| 4 | **El gerente de riesgo con nombre**: permiso para nombrar a Itaú y una frase suya de una línea, por WhatsApp. Mejor aún: "si me llega así, lo miro" | Impacto y Creatividad (un financista real valida al banco como cliente) | Martín | 10:00 | "Gerente de riesgo de un banco grande" |
| 5 | **Precio a la pyme confirmado**: `modelo.md` dice ~$50 mil; se propuso $10 mil de entrada + 1% si consigue el crédito, con tope | Impacto (modelo creíble) y la frase para recordar | Martín decide | 09:00 | Decir solo el cobro al banco, que ya está decidido |
| 6 | **Cómo sabemos que el puntaje predice**: una frase honesta. El modelo de Marco usa referencias de la CMF (cap. B-1), pérdida esperada y simulación del flujo; falta decir cómo se calibra con datos reales | Complejidad y la pregunta más dura del juez | Marco escribe 2 líneas | 10:00 | Respuesta de abajo (sección 4) |
| 7 | **Nombre del proyecto** (la entrega lo pide y el pitch lo repite) | Recordación en el 1 vs 1 | Equipo, decide Martín | 09:00 | — |
| 8 | **Una cifra de cuántas personas trabajan en pymes** (para "mejorar la vida de las personas"). Buscar la última en las estadísticas de empresas del SII o en la ELE-7 | Impacto | Andrés | 10:00 | Usar solo las cifras de crédito |
| 9 | **Presentación con link público** (Google Slides o Canva) | Requisito | Martín | 11:30 | — |
| 10 | **Ensayo cronometrado** 3 veces, con alguien haciendo de juez que interrumpe | Todo | Martín presenta, Danilo maneja la demo | 12:30 | — |

Nada de lo anterior cambia el guion de abajo: hay espacios marcados con `[ ]` para lo que llegue.

---

## 2. El guion de 3 minutos

Martín habla y Danilo maneja la pantalla. ~60 s de pitch, ~90 s de flujo, ~30 s de complejidad.

### 0:00–0:10 · Gancho (Impacto)
> "Pensemos en Carla, dueña de una panadería. Quiere un segundo horno y pide un crédito de 15 millones. El banco no le dice que no: le manda un correo con preguntas. Y otro. A las tres semanas, desiste."

*Casilla del juez: "pyme con un dolor concreto".* Carla es el caso ficticio del demo, por eso "pensemos en". Si en la mañana sale un testimonio real con una historia así, se reemplaza por esa persona con su nombre: pega mucho más.

### 0:10–0:30 · Problema y validación (Impacto)
> "No es un caso aislado. El gerente de riesgo de [un banco grande / Itaú] nos dijo anoche que **cerca de la mitad de las pymes que piden crédito se cae porque llega con la información desordenada**. Los datos oficiales dicen lo mismo: a una pyme la rechazan **cinco veces más** que a una grande, y más de la mitad de los micro que necesitan crédito ni siquiera lo pide. [Esta mañana hablamos con N pymes: …]"

Lámina: "1 de cada 2" + los tres números (ver `problema-validacion.md`).

### 0:30–0:50 · Solución y por qué es nueva (Creatividad)
> "Hicimos lo que hoy hace un analista de crédito, pero antes de que la pyme llegue al banco. La pyme conecta sus cobros, **un agente de voz la entrevista como lo haría el analista**, y le entrega un informe por áreas con lo que el banco le va a preguntar y lo que le falta. Hoy Xepelin o Mercado Pago evalúan para prestar su propia plata. **Nosotros no prestamos: dejamos a la pyme lista para cualquier banco.**"

*Casilla: "entrevista de crédito con IA de voz, neutral".*

### 0:50–1:00 · Negocio en una línea (Impacto)
> "La pyme paga [$10 mil / precio] por prepararse. El banco paga por encontrar pymes listas: media UF por ficha y 0,5% si presta. Le ahorramos las vueltas de correos y los viajes."

### 1:00–2:30 · El flujo (Funcionalidad)
Danilo maneja; Martín narra sobre la pantalla. Se muestra el **video de la corrida real** y, si hay tiempo y wifi, se hace en vivo solo la repregunta.

1. **(15 s) Conecta.** "Carla autoriza sus datos y conecta Payku. Sale su flujo de caja de 12 meses con sus cobros reales, y la verificación de ella y sus socios."
2. **(35 s) La entrevista, el momento wow.** Se escucha al agente. Carla dice "vendo unos 8 millones al mes". El agente: "En tus cobros veo 5,5 millones. ¿De dónde sale el resto?". Martín: "**Esto es lo que hace un analista humano, y lo hace en 5 minutos, sin viajar.**"
3. **(25 s) El informe.** "Cada área con su puntaje, lo que le falta ('respalda las ventas en efectivo') y la respuesta lista para lo que va a preguntar el banco. Hasta encontró que un socio con 12% tiene una sanción: mejor que Carla lo sepa antes que el banco."
4. **(15 s) El banco.** "Carla decide compartir. El banco la encuentra en su rubro, con la ficha lista, y pide avanzar."

*Casilla: "funciona de verdad, con voz en vivo y datos reales".*

### 2:30–3:00 · Por qué no es trivial (Complejidad)
> "Tres cosas difíciles. Uno: el agente de voz **cruza en vivo lo que dice la persona con sus datos reales** y repregunta cuando no calza. Dos: el puntaje no es un número inventado: usa la referencia de la CMF para pymes, **simula 10 mil escenarios del flujo de caja** para ver si alcanza para la cuota y dice qué falta para subir. Tres: todo pasa por consentimiento y queda registrado: **ningún dato sale sin que la pyme lo autorice.** [Nombre]: la pyme llega al banco con todo listo."

*Casilla: "sistema real: voz + datos + modelo de riesgo + consentimiento".*

**Cierre (la frase que se lleva el juez):** "La mitad se cae por papeles. Nosotros ordenamos los papeles."

---

## 3. Láminas (6, con link público)

| # | Título | Contenido | Criterio |
|---|---|---|---|
| 1 | [Nombre] | Una línea: "Preparamos a la pyme para pedir crédito, con un analista de IA por voz." Foto de una panadería | — |
| 2 | 1 de cada 2 | Se cae por información desordenada (gerente de riesgo). Ciclo de correos en 4 cajas | Impacto |
| 3 | El sistema lo confirma | 5× · 53,7% · 19,3% vs 48,5%, con fuentes. Franja para el testimonio | Impacto |
| 4 | Cómo funciona | Conecta → entrevista de voz → informe por áreas → el banco la encuentra. Logos reales: Payku, ElevenLabs, Croma | Creatividad + Funcionalidad |
| 5 | Por qué somos distintos | Matriz de `competencia.md`: nosotros solos arriba a la derecha. "No prestamos: preparamos para cualquier banco" | Creatividad |
| 6 | Negocio y qué viene | Pyme [precio] · banco UF 0,5 + 0,5%. ~200 mil empresas piden crédito al año. Siguiente: más industrias, registro CMF como asesor crediticio | Impacto |

La demo va entre la 4 y la 5, o la 5 se salta si el tiempo aprieta. En la mesa se usan 2, 3 y 4; las demás son de respaldo.

---

## 4. Lo que va a preguntar el juez (y respuestas de 10 s)

| Pregunta | Respuesta |
|---|---|
| ¿Cómo saben que el puntaje predice algo? | "Hoy no tenemos historia de pago propia, y no lo vamos a inventar. Partimos de la referencia de la CMF para pymes y de lo que mira un analista. El modelo es transparente: cada punto dice de dónde sale. Con los primeros créditos cursados lo calibramos con los bancos." [Marco ajusta] |
| ¿Qué impide que Xepelin o un banco lo copie? | "Ellos evalúan para prestar su plata; la pyme no confía en compartir todo con quien le presta. Nosotros somos neutrales: la carpeta es de la pyme y la lleva a cualquier banco. Y mientras más pymes preparamos, más sabemos qué pregunta cada banco." |
| ¿Por qué la pyme pagaría? | "Hoy le paga a un contador entre 50 y 150 mil para armar la carpeta, y pierde semanas. Se ahorra ~$250 mil." (`modelo.md`) |
| ¿Por qué el banco pagaría? | "Evaluar una carpeta le cuesta 2 a 8 horas de ejecutivo. Recibe pymes listas y paga solo si le sirven." |
| ¿Es legal? | "La pyme es dueña de sus datos y decide con quién los comparte. Para entregar evaluaciones a bancos nos inscribimos como asesor crediticio en la CMF (Ley Fintec)." |
| La ELE dice 15% de rechazo, no 50% | Ver `problema-validacion.md`, sección 3 |
| ¿Qué es real y qué es simulado? | Decirlo antes de que pregunten: "La panadería es ficticia; ElevenLabs, Payku y Croma son reales; la verificación facial va simulada." |

---

## 5. Cómo ganar el 1 vs 1 contra el vecino
- **Abrir con una persona, no con la tecnología.** El vecino del track Fintech probablemente abre con "una app de finanzas para…". Nosotros abrimos con Carla y el horno.
- **Que el juez escuche la voz.** Es lo que nadie más tiene: 5 segundos de la repregunta valen más que una lámina.
- **Un número y una frase**, repetidos al inicio y al final: "la mitad se cae por papeles".
- **Decir lo que no es** antes de que lo piensen: "no somos otro scoring ni otro prestamista".
- **Terminar a los 2:50**, no a los 3:10. Un juez que corta al equipo se queda con la sensación de desorden.
