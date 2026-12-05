# Guion del demo

Lo que ve el jurado. Se escribe antes de construir y se construye solo esto.
Cada paso tiene un caso en `demo/casos.md`. Idea: `docs/idea.md` (D-011 y D-012).

Hay dos pantallas: la de **la pyme** y el **panel del financista**. El financista nunca ve datos de una pyme individual.

Datos fijos del demo (ficticios):
- La pyme protagonista: **Panadería Los Aromos SpA**, RUT **76.543.210-K**. Representante: **Carla Muñoz**. Accionistas: Carla Muñoz 55%, Pedro Rojas 33% e **Inversiones Del Sur Ltda.** 12%. Inversiones Del Sur tiene una sanción registrada en los datos del demo.
- Cartera **"Alimentos · riesgo medio"**: 24 pymes ficticias ya verificadas (con la Panadería son 25). Tamaño mínimo de una cartera: 10 pymes.

## Versión mesa (1 a 2 minutos, 13:45)
1. **Problema** (1 frase, 15 s): "Para financiar a una pyme hay que conocerla a fondo, pero eso cuesta caro, y los datos de la pyme no se pueden repartir entre financistas."
2. **Paso 1 · la pyme se conecta (15 s)**:
   - Carla entra con el RUT de su panadería y autoriza qué datos se usan.
   - El agente verifica a Carla (KYC simulado) y trae la empresa (KYB).
   - **Se ve en pantalla** (pyme): el consentimiento firmado y el trace del agente.
3. **Paso 2 · los dueños (20 s)**:
   - Aparece el árbol de accionistas. Todos los que tienen más de 10% se validan.
   - Uno de ellos es otra empresa (Inversiones Del Sur, 12%): el agente la abre sola y encuentra una sanción.
   - El agente lee además sus cobros en Payku (ventas por mes, anulaciones, clientes recurrentes).
   - **Se ve en pantalla** (pyme): el árbol creciendo, la alerta y las señales de cobros.
4. **Paso 3 · su puntaje (15 s)**:
   - El puntaje baja por la sanción y sale con sus 3 razones principales y qué hacer para subirlo.
   - Carla pregunta "¿por qué tengo este puntaje?" y el agente se lo explica.
   - **Se ve en pantalla** (pyme): el puntaje cambiando y las 3 razones.
5. **Paso 4, el momento "wow" (25 s)**:
   - Se cambia al panel del financista. La panadería ya no tiene nombre: es una más de la cartera "Alimentos · riesgo medio", con 25 pymes.
   - El financista ve el rubro, el riesgo y la rentabilidad promedio esperada de la cartera, y cómo se movieron al entrar una pyme nueva.
   - El financista pide ver a la pyme por su RUT y el sistema se niega.
   - El financista hace una oferta a la cartera.
   - **Se ve en pantalla** (financista): la cartera sin ningún nombre ni RUT, el rechazo y la oferta enviada.
6. **Cierre (15 s)**:
   - Vuelve la pantalla de la pyme: le llegó la oferta. Carla la acepta y recién ahí el financista conoce a quién le presta.
   - Frase final: "La pyme se verifica una vez, a fondo. El financista compite por carteras verificadas. Nadie ve datos que no le autorizaron."

## Versión escenario (si quedamos finalistas, 16:15)
| Parte | Tiempo aprox. | Contenido |
|---|---|---|
| Problema | 15% | Rechazo 5 veces mayor para pymes; 77,6% sin crédito; Payku paga ~USD 3.500 al mes por saber a quién financia |
| Solución | 10% | KYC y KYB a fondo una sola vez, del lado de la pyme; carteras anónimas para los financistas, con doble consentimiento |
| Demo | 50% | Los pasos de arriba |
| Impacto | 15% | Más pymes con ofertas porque se ve su operación real; financistas que ya no pagan por consulta ni cargan con datos personales |
| Cierre | 10% | Qué sigue: carteras como instrumento para inversionistas, como los bonos hipotecarios; registro como asesor crediticio en la CMF (Ley Fintec); open finance en 2027. Quiénes somos |

## Respaldo
- Video del demo bueno: grabarlo antes de las 08:30 del domingo y dejar el enlace aquí.
- Si falla en vivo: pasar al video sin disculparse y seguir narrando.
- Sin wifi: `USE_MOCKS=1` con las respuestas de Payku y Croma grabadas en `demo/fixtures/`.
- Red de respaldo: hotspot de … (anotar de quién).
- Decir antes de que pregunten: las pymes y la sanción son ficticias; la verificación facial va simulada; Payku y Croma son reales.
