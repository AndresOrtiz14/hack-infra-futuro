# Guion del demo

Lo que ve el jurado. Se escribe antes de construir y se construye solo esto.
Cada paso tiene un caso en `demo/casos.md`. Base: el tablero v2 del Excalidraw del equipo, con los textos revisados por Fable 5.2.

## Versión mesa (1 a 2 minutos, 13:45)
1. **Problema** (1 frase, 15 s): "Don Luis fía $18.000 y lo anota en un cuaderno; a fin de mes no sabe cuánto le deben ni cuánta plata de la caja es suya."
2. **Paso 1 · se fía con respaldo (15 s)**:
   - En el POS de la gestión se vende fiado a Don Luis, que tiene tope y teléfono.
   - Sale la boleta (SII simulado), la deuda queda en su cuenta corriente y suma un sello en su tarjeta.
   - **Se ve en pantalla**: la deuda de Don Luis y su tarjeta.
3. **Paso 2 · el freno (15 s)**:
   - Se intenta cobrar fuera de horario (o por tercera vez en la semana).
   - El sistema lo bloquea y muestra la regla de la ley de cobranza.
   - **Se ve en pantalla**: el bloqueo y la regla en la bitácora del agente.
4. **Paso 3 · el cobro (25 s)**:
   - Dentro del horario sale el WhatsApp con el monto y el link de Payku.
   - Un jurado paga desde su celular con una tarjeta de prueba del sandbox.
   - **Se ve en pantalla**: el mensaje enviado y el link.
5. **Paso 4, el momento "wow" (20 s)**:
   - Payku avisa y, sin que nadie toque nada, la deuda queda en cero.
   - La caja sube, los sobres se reparten y sale el comprobante.
   - **Se ve en pantalla**: los tres números cambiando y el trace del agente.
6. **Cierre (15 s)**:
   - El dueño pregunta por WhatsApp "¿cómo va el negocio?".
   - Recibe cuánto hay, cuánto es suyo, quién debe y quién se está yendo, con las mismas cifras de la pantalla.
   - Frase final: "Un solo sistema: vende, cobra y hace volver."

## Versión escenario (si quedamos finalistas, 16:15)
| Parte | Tiempo aprox. | Contenido |
|---|---|---|
| Problema | 15% | El cuaderno del fiado y la plata mezclada: el almacenero no sabe cuánto es suyo |
| Solución | 10% | Un solo sistema: la gestión y la fidelización ya existen y funcionan; lo nuevo es la capa que cobra y ordena la plata |
| Demo | 50% | Los pasos de arriba |
| Impacto | 15% | Plan único de $30 a 50 mil contra 1,5 a 3 UF de los ERP; cobranza dentro de la ley; la boleta, la caja y los sellos salen de una sola venta |
| Cierre | 10% | Qué sigue: certificación del SII, bancos con Finanzas Abiertas en 2027 y otros países con otro adaptador fiscal. Quiénes somos |

## Respaldo
- Video del demo bueno: grabarlo antes de las 08:30 del domingo y dejar el enlace aquí.
- Si falla en vivo: pasar al video sin disculparse y seguir narrando.
- Sin wifi, el aviso de Payku no llega: tener `USE_MOCKS=1` con el aviso grabado en `demo/fixtures/`.
- Red de respaldo: hotspot de … (anotar de quién).
- Decir antes de que pregunten: el banco y el SII van simulados en la demo; Payku y la gestión son reales.
