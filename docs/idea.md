# La idea

Elegida el sábado 5 a las 20:20, tras la mentoría con Payku (D-011, reemplaza a D-008). Ajustada a las 20:45: el financista solo ve carteras anónimas (D-012). No se reabre salvo lo que diga "Si algo cambia" en el plan.
Problema, validación con fuentes, competencia y riesgos: `docs/problema-scoring.md`.

## Cómo se llegó
- 17:30–18:40: la primera idea fue un sistema para el almacén que cobra el fiado por WhatsApp con Payku (D-008).
- ~20:00: en la mentoría, Payku dijo que lo que de verdad le cuesta es **conocer a la pyme antes de financiarla**: quién es (KYC), qué empresa es y quiénes son sus dueños (KYB, todo accionista con más de 10%), cómo opera y si hay riesgo de fraude. Hoy lo compra a varios proveedores caros (Sumsub, ~USD 3.500 al mes) y nada lo centraliza.
- El equipo confirmó el cambio a las 20:20.
- 20:45: por protección de datos y regulación, **el financista no consulta pymes una por una**. Solo ve carteras anónimas por rubro, riesgo y rentabilidad promedio (D-012). Es la idea de las carteras que le gustó a Payku, ahora al centro de la demo.

## Elegida
- **En una frase** (que el jurado entienda sin contexto): la pyme conecta sus datos y un agente la verifica a fondo (quién es, quiénes son sus dueños, cómo cobra y si hay fraude) y le da su puntaje explicado. Después entra, anónima, a una cartera por rubro y riesgo, y los financistas compiten por prestarle a la cartera sin ver nunca su RUT ni su nombre.
- **Para quién**:
  - La pyme: consigue ofertas de financiamiento con datos que hoy nadie mira y sabe por qué tiene su puntaje.
  - Quien financia (Payku, fintechs, factorings, fondos): recibe carteras ya verificadas con KYC y KYB, sin pagar por cada consulta ni cargar con datos personales.
- **Qué le duele hoy y cuánto**:
  - Payku paga ~USD 3.500 al mes a un solo proveedor y paga más por conocer más (mentoría).
  - A una mipyme le rechazan el crédito 5 veces más que a una grande (15% vs 3%) y el 77,6% no tiene ningún crédito formal (Min. Economía, Dipres).
  - La causa, según Dipres: falta información confiable y barata sobre la pyme.
- **Qué hace el agente** (lado pyme), por módulos que se encienden por separado:
  1. **Consentimiento**: la pyme autoriza qué datos se usan. Sin eso no corre nada.
  2. **KYC**: verifica al representante legal (verificación facial simulada en la demo).
  3. **KYB**: trae la empresa y sus accionistas, y valida a todo el que tenga más de 10%. Si un accionista es otra empresa, la abre también.
  4. **Cómo opera**: lee los cobros en Payku (ventas por mes, anulaciones, clientes recurrentes, concentración).
  5. **Fraude**: busca sanciones, causas y señales raras, y explica cada alerta.
  6. **Puntaje**: de 0 a 1.000, con sus 3 razones principales. Lo ve solo la pyme.
- **Qué hace la plataforma** (lado financista):
  - Agrupa a las pymes verificadas en **carteras anónimas** por rubro y tramo de riesgo, con un tamaño mínimo para que nadie pueda ser reconocido.
  - El financista ve por cartera: rubro, riesgo, rentabilidad promedio esperada y cuántas pymes tiene. Nunca ve RUT, nombre ni datos de una pyme.
  - El financista hace una oferta a la cartera. Cada pyme decide si la acepta.
  - **Doble consentimiento**: la identidad de una pyme se revela a un financista solo si esa pyme acepta su oferta.
  - Prestar es siempre decisión de una persona: el agente no aprueba ni desembolsa.
- **Con qué sistema real se conecta**:
  - Payku en sandbox: transacciones, anulaciones, suscripciones y clientes del comercio.
  - Croma (perk del evento): empresas, sanciones CMF y causas judiciales de Chile.
  - Claude con los tokens de Velum.
  - Con `USE_MOCKS=1`, todo con respuestas grabadas en `demo/fixtures/`.
- **Track(s) y premios a los que apunta**: Fintech y Dinero (Payku).
- **El momento "wow"**: el agente descubre que una de las dueñas con más de 10% es otra empresa, la abre sola y encuentra una sanción. El puntaje de la pyme baja y explica por qué. Al cambiar de pantalla, esa misma pyme aparece en el panel del financista solo como parte de una cartera: sin nombre ni RUT, pero moviendo el riesgo y la rentabilidad de la cartera.

## Piezas (módulos) y dueños
| Módulo | Qué hace | Dueño | Depende de |
|---|---|---|---|
| `identidad` (por crear) | KYC del representante y KYB de la empresa con sus accionistas >10%, recursivo | Danilo | Croma |
| `senales` (por crear) | Señales de cómo opera la pyme a partir de sus cobros en Payku | Danilo | Payku |
| `riesgo` (por crear) | Modelo estadístico: alertas de fraude, puntaje explicado con sus 3 razones y los números de cada cartera | Marco | `identidad`, `senales` |
| `carteras` (por crear) | Agrupa pymes verificadas por rubro y riesgo, con tamaño mínimo; calcula riesgo y rentabilidad promedio; recibe ofertas y revela la identidad solo con doble consentimiento (los números los calcula `riesgo`) | Danilo | `riesgo` |
| `agente` (por crear, desde `kit/agente-produccion`) | El agente que verifica a la pyme y le explica su puntaje, con guardarraíles y trace visible | Danilo | todos |
| interfaz del demo | Dos pantallas: la de la pyme (consentimiento, árbol de accionistas, señales, alertas, puntaje y trace) y el panel del financista (carteras anónimas y ofertas) | Danilo | todos |
| `gestion`, `fidelizacion` | HiGestio y LoyalGrowth reciclados (D-009). Ya no son el héroe; la gestión puede ser una fuente más de ventas en el pitch | Danilo | — |

Comercial (validación, modelo de negocio, pitch): Martín, con Andrés de apoyo. Roles completos en `CLAUDE.md`.

## Fuera de alcance
- Verificación facial real: en la demo va simulada (dato biométrico).
- Vender carteras a inversionistas como instrumento (tipo bono hipotecario o securitización): en la demo solo hay ofertas de crédito a la cartera; lo otro va al pitch y al roadmap.
- Que el financista consulte una pyme individual: no existe en el producto.
- Otorgar o desembolsar créditos.
- Open finance: parte en julio de 2027.
- Login, multiusuario y panel de admin nuevos.

## Datos para el pitch
Todos con fuente en `docs/problema-scoring.md`:
- Rechazo 15% vs 3%; 77,6% sin crédito formal; 19,3% del crédito comercial va a pymes contra 48,5% de mediana OCDE.
- Payku paga ~USD 3.500 al mes a Sumsub (dicho en la mentoría).
- Ley Fintec 21.521: entregar evaluaciones de capacidad de pago a terceros es "asesoría crediticia" y exige registro en la CMF. Aunque la cartera sea anónima, es prudente decir que nos inscribiríamos. Decirlo antes de que lo pregunten.
- Protección de datos (Ley 19.628): el financista nunca recibe datos personales sin el consentimiento de la pyme.
