# Guion del demo

Lo que ve el jurado. Se escribe antes de construir y se construye solo esto.
Cada paso tiene un caso en `demo/casos.md`. Idea: `docs/idea.md` (D-011).

Datos fijos del demo (ficticios): la pyme **Panadería Los Aromos SpA**, RUT **76.543.210-K**. Representante: **Carla Muñoz**. Accionistas: Carla Muñoz 55%, Pedro Rojas 33% e **Inversiones Del Sur Ltda.** 12%. Inversiones Del Sur tiene una sanción registrada en los datos del demo.

## Versión mesa (1 a 2 minutos, 13:45)
1. **Problema** (1 frase, 15 s): "Antes de financiar a una pyme, Payku tiene que saber quién es, quiénes son sus dueños y si hay riesgo de fraude. Hoy lo compra por partes, caro, y nada lo junta."
2. **Paso 1 · quién es (15 s)**:
   - El financista escribe el RUT de la pyme y pide "evalúa a esta pyme".
   - El agente verifica a la representante (KYC simulado) y trae la empresa (KYB).
   - **Se ve en pantalla**: la ficha de la pyme con sus módulos encendidos y el trace.
3. **Paso 2 · los dueños (20 s)**:
   - Aparece el árbol de accionistas. Todos los que tienen más de 10% se marcan para validar.
   - Uno de ellos es otra empresa (Inversiones Del Sur, 12%): el agente la abre sola.
   - **Se ve en pantalla**: el árbol creciendo y cada accionista con su verificación.
4. **Paso 3 · cómo opera (15 s)**:
   - El agente lee los cobros de la pyme en Payku.
   - **Se ve en pantalla**: ventas por mes, anulaciones, clientes recurrentes y concentración.
5. **Paso 4, el momento "wow" (25 s)**:
   - El agente encuentra la sanción de Inversiones Del Sur, que no se veía mirando solo la pyme.
   - El puntaje baja delante del jurado y sale con sus 3 razones principales.
   - El financista pregunta "¿le presto $5 millones?". El agente recomienda y aclara que la decisión es de una persona.
   - **Se ve en pantalla**: la alerta, el puntaje cambiando y las 3 razones.
6. **Cierre (15 s)**:
   - Se apaga el módulo profundo y se ve el costo de la consulta bajar: se paga solo lo que se usa.
   - Frase final: "Conocer a una pyme no debería costar USD 3.500 al mes. Lo hacemos por módulos, con sus cobros reales."

## Versión escenario (si quedamos finalistas, 16:15)
| Parte | Tiempo aprox. | Contenido |
|---|---|---|
| Problema | 15% | Rechazo 5 veces mayor para pymes; 77,6% sin crédito; Payku paga ~USD 3.500 al mes por saber a quién financia |
| Solución | 10% | Un solo agente que junta KYC, KYB, cómo opera y fraude, por módulos y con puntaje explicado |
| Demo | 50% | Los pasos de arriba |
| Impacto | 15% | Más pymes con crédito porque se ve su operación real; consultas más baratas para quien financia |
| Cierre | 10% | Qué sigue: carteras anónimas calificadas, como los bonos hipotecarios; registro como asesor crediticio en la CMF (Ley Fintec); open finance en 2027. Quiénes somos |

## Respaldo
- Video del demo bueno: grabarlo antes de las 08:30 del domingo y dejar el enlace aquí.
- Si falla en vivo: pasar al video sin disculparse y seguir narrando.
- Sin wifi: `USE_MOCKS=1` con las respuestas de Payku y Croma grabadas en `demo/fixtures/`.
- Red de respaldo: hotspot de … (anotar de quién).
- Decir antes de que pregunten: la pyme y la sanción son ficticias; la verificación facial va simulada; Payku y Croma son reales.
