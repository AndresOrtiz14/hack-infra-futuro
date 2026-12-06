# Guion del demo

> **D-013 en propuesta.** Danilo y Marco confirman antes de cambiar lo que construyen. Versión anterior: commit `43e5d1a`.

Lo que ve el jurado. Se escribe antes de construir y se construye solo esto.
Cada paso tiene un caso en `demo/casos.md`. Idea: `docs/idea.md`.

Dos pantallas: la de **la pyme** y el **panel del banco**. El banco nunca ve datos personales.

Datos fijos del demo (ficticios):
- **Panadería Los Aromos SpA**, RUT **76.543.210-K**. Dueña y representante: **Carla Muñoz**. Accionistas: Carla Muñoz 55%, Pedro Rojas 33% e **Inversiones Del Sur Ltda.** 12% (con una sanción en los datos del demo).
- Quiere **$15 millones** para un segundo horno industrial, a pagar en 24 meses.
- Sus cobros en Payku: **~$5,5 millones al mes** en promedio de 12 meses, con alza en diciembre y septiembre.
- En la entrevista, Carla dice que vende **$8 millones al mes** (incluye efectivo que no pasa por Payku).
- Panel del banco: rubro **Alimentos**, con 12 pymes preparadas más la panadería.

## Versión mesa (1 a 2 minutos, 13:45)
1. **Problema** (1 frase, 15 s): "Cuando una pyme pide crédito, cerca de la mitad la rechazan porque no tiene la información ordenada. Nos lo dijo el gerente de riesgo de un banco grande."
2. **Paso 1 · se conecta (15 s)**:
   - Carla entra, autoriza sus datos y conecta Payku.
   - En segundos aparece su flujo de caja de 12 meses, armado con sus cobros reales, y la verificación de ella y sus socios.
   - **Se ve en pantalla** (pyme): el flujo de caja y el árbol de socios.
3. **Paso 2, el momento "wow" · la entrevista (35 s)**:
   - Carla habla con el agente de voz, en vivo, como si estuviera frente a un analista de crédito.
   - El agente pregunta para qué es la plata, cómo la va a pagar y una pregunta de panadería (cuántos kilos más produce el horno nuevo).
   - Carla dice "vendo unos 8 millones al mes". El agente responde que en Payku ve $5,5 millones y le pregunta de dónde sale el resto. Carla explica el efectivo y el agente lo anota como algo a respaldar.
   - **Se ve en pantalla** (pyme): la transcripción en vivo y el trace del agente consultando el flujo de caja.
4. **Paso 3 · el informe (20 s)**:
   - Al cortar, aparece el informe por áreas: flujo de caja, uso de fondos y capacidad de pago, industria y negocio, gestión y visión, identidad y socios.
   - Cada área con su puntaje, lo que le falta ("respalda las ventas en efectivo con tus boletas") y la respuesta lista para la pregunta que hará el banco (incluida la sanción del socio con 12%).
   - **Se ve en pantalla** (pyme): el informe y la lista de lo que falta.
5. **Paso 4 · el banco (15 s)**:
   - Carla decide compartir su informe. Se cambia al panel del banco, que firmó que no procesa datos personales.
   - El banco ve la panadería como una pyme más del rubro Alimentos, con su informe por áreas y sin nombre ni RUT. Pide avanzar con ella.
   - **Se ve en pantalla** (banco): el informe anónimo y el botón "pedir avanzar".
6. **Cierre (10 s)**:
   - Carla acepta y recién ahí el banco ve a quién le va a prestar.
   - Frase final: "La pyme llega al banco con todo listo. El banco recibe pymes preparadas, sin vueltas ni viajes."

## Versión escenario (si quedamos finalistas, 16:15)
| Parte | Tiempo aprox. | Contenido |
|---|---|---|
| Problema | 15% | ~50% rechazados por información desordenada; el ciclo de correos con preguntas; rechazo 5 veces mayor que a una grande |
| Solución | 10% | Una entrevista de crédito estandarizada con IA de voz, más el flujo de caja con cobros reales, en un informe por áreas |
| Demo | 50% | Los pasos de arriba |
| Impacto | 15% | Pymes que llegan preparadas y no las devuelven; bancos que ahorran tiempo de analistas y viajes |
| Cierre | 10% | Qué sigue: más industrias (preguntas propias de cada una), carteras para inversionistas, open finance en 2027. Quiénes somos |

## Respaldo
- Video del demo bueno: grabarlo antes de las 08:30 del domingo y dejar el enlace aquí.
- Si falla en vivo: pasar al video sin disculparse y seguir narrando.
- La voz es lo más frágil: tener grabada una entrevista buena (audio y transcripción) para pasar al paso 3 si ElevenLabs o el wifi fallan.
- Sin wifi: `USE_MOCKS=1` con Payku, Croma y la entrevista grabados en `demo/fixtures/`.
- Red de respaldo: hotspot de … (anotar de quién).
- Decir antes de que pregunten: la panadería y la sanción son ficticias; la verificación facial va simulada; ElevenLabs, Payku y Croma son reales.
