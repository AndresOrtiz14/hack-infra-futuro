# La idea

Elegida el sábado 5 a las 20:20, tras la mentoría con Payku (D-011, reemplaza a D-008). No se reabre salvo lo que diga "Si algo cambia" en el plan.
Problema, validación con fuentes, competencia y riesgos: `docs/problema-scoring.md`.

## Cómo se llegó
- 17:30–18:40: la primera idea fue un sistema para el almacén que cobra el fiado por WhatsApp con Payku (D-008).
- ~20:00: en la mentoría, Payku dijo que lo que de verdad le cuesta es **conocer a la pyme antes de financiarla**: quién es (KYC), qué empresa es y quiénes son sus dueños (KYB, todo accionista con más de 10%), cómo opera y si hay riesgo de fraude. Hoy lo compra a varios proveedores caros (Sumsub, ~USD 3.500 al mes) y nada lo centraliza.
- El equipo confirmó el cambio a las 20:20.

## Elegida
- **En una frase** (que el jurado entienda sin contexto): un agente que, con solo el RUT de una pyme, verifica quién es, quiénes son sus dueños, cómo opera con sus cobros reales y si hay señales de fraude, y le entrega a quien financia un puntaje explicado, pagando solo por la profundidad que necesita.
- **Para quién**:
  - Quien financia o cobra a pymes: Payku, fintechs, factorings y fondos. Es quien paga.
  - La pyme: consigue financiamiento con datos que hoy nadie mira.
- **Qué le duele hoy y cuánto**:
  - Payku paga ~USD 3.500 al mes a un solo proveedor y paga más por conocer más (mentoría).
  - A una mipyme le rechazan el crédito 5 veces más que a una grande (15% vs 3%) y el 77,6% no tiene ningún crédito formal (Min. Economía, Dipres).
  - La causa, según Dipres: falta información confiable y barata sobre la pyme.
- **Qué hace el agente**, por módulos que se encienden por separado:
  1. **KYC**: verifica al representante legal (verificación facial simulada en la demo).
  2. **KYB**: trae la empresa y sus accionistas, y marca a todo el que tenga más de 10%. Si un accionista es otra empresa, la abre también.
  3. **Cómo opera**: lee los cobros en Payku (ventas por mes, anulaciones, clientes recurrentes, concentración).
  4. **Fraude**: busca sanciones, causas y señales raras, y explica cada alerta.
  5. **Puntaje**: de 0 a 1.000, con sus 3 razones principales y lo que costó la consulta.
  - La decisión de prestar es siempre de una persona: el agente recomienda, no aprueba.
- **Con qué sistema real se conecta**:
  - Payku en sandbox: transacciones, anulaciones, suscripciones y clientes del comercio.
  - Croma (perk del evento): empresas, sanciones CMF y causas judiciales de Chile.
  - Claude con los tokens de Velum.
  - Con `USE_MOCKS=1`, todo con respuestas grabadas en `demo/fixtures/`.
- **Track(s) y premios a los que apunta**: Fintech y Dinero (Payku).
- **El momento "wow"**: el agente descubre que una de las dueñas con más de 10% es otra empresa, la abre sola y encuentra una alerta que no se veía mirando solo la pyme. El puntaje baja delante del jurado y explica por qué. Después, con un clic, se apaga el módulo profundo y se ve cuánto más barata sale la consulta.

## Piezas (módulos) y dueños
| Módulo | Qué hace | Dueño | Depende de |
|---|---|---|---|
| `identidad` (por crear) | KYC del representante y KYB de la empresa con sus accionistas >10%, recursivo | por asignar | Croma |
| `senales` (por crear) | Señales de cómo opera la pyme a partir de sus cobros en Payku | por asignar | Payku |
| `riesgo` (por crear) | Alertas de fraude y puntaje explicado con sus 3 razones y su costo por módulo | por asignar | `identidad`, `senales` |
| `agente` (por crear, desde `kit/agente-produccion`) | El agente del financista, con guardarraíles y trace visible | por asignar | todos |
| interfaz del demo | Ficha de la pyme: módulos encendidos, árbol de accionistas, señales, alertas, puntaje y trace | por asignar | todos |
| `gestion`, `fidelizacion` | HiGestio y LoyalGrowth reciclados (D-009). Ya no son el héroe; la gestión puede ser una fuente más de ventas en el pitch | Danilo | — |

## Fuera de alcance
- Verificación facial real: en la demo va simulada (dato biométrico).
- El mercado de carteras anónimas tipo bonos hipotecarios: va al pitch y al roadmap.
- Otorgar o desembolsar créditos.
- Open finance: parte en julio de 2027.
- Login, multiusuario y panel de admin nuevos.

## Datos para el pitch
Todos con fuente en `docs/problema-scoring.md`:
- Rechazo 15% vs 3%; 77,6% sin crédito formal; 19,3% del crédito comercial va a pymes contra 48,5% de mediana OCDE.
- Payku paga ~USD 3.500 al mes a Sumsub (dicho en la mentoría).
- Ley Fintec 21.521: vender el puntaje a terceros es "asesoría crediticia" y exige registro en la CMF. Decirlo antes de que lo pregunten.
