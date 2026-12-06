# La idea

> **Modelo de negocio: D-014 (dom 00:30), en `docs/negocio/modelo.md`.** Deja sin efecto D-012: el banco busca en una base de pymes que aceptaron compartir sus datos. Lo legal se da por resuelto.
>
> **D-013 en propuesta (sáb 23:40).** Tras la entrevista con el gerente de riesgo de Itaú, el cliente principal pasa a ser la pyme: la preparamos para pedir crédito. **Danilo y Marco confirman** qué cambia en lo que ya construyen; mientras tanto, lo que se reutiliza está marcado abajo. La versión anterior (D-011 + D-012) está en el commit `43e5d1a`.

## Cómo se llegó
- 17:30–18:40: fiado por WhatsApp con Payku (D-008, reemplazada).
- ~20:00: mentoría Payku → conocer a la pyme antes de financiarla: KYC, KYB con accionistas >10%, cómo opera, puntaje (D-011).
- 20:45: el financista solo ve carteras anónimas, con doble consentimiento (D-012).
- ~23:30: entrevista con el gerente de riesgo de Itaú (antes en Scotiabank). Lo que dijo, en resumen:
  - "Vamos 2-3 años tarde con la idea original. El cliente final debieran ser las pymes."
  - Las pymes son buenas en lo suyo, pero cuando necesitan escalar no tienen la información ordenada para pedir crédito: **alrededor del 50% se rechaza por eso**.
  - El flujo de hoy: el cliente llega al ejecutivo, el ejecutivo junta lo básico y lo manda a crédito, crédito devuelve un correo con preguntas, y ahí la pyme se demora en juntar más información.
  - Lo más básico es el **flujo de caja**: uso de los fondos, cómo va a pagar. Después, información de la industria y del negocio en particular (en una salmonera: infraestructura, niveles de producción). El último nivel: conocer al gerente general.
  - "Quizás haya un nicho en estandarizar entrevistas con IA para ahorrar tiempo y plata en viajes."

## Elegida
- **En una frase** (que el jurado entienda sin contexto): un agente de voz entrevista al dueño de la pyme como lo haría un analista de crédito, ordena su flujo de caja con sus cobros reales y le entrega un informe con puntaje por áreas, para que llegue al banco con todo listo y no lo devuelvan por falta de información.
- **Para quién**:
  - **La pyme** (cliente principal): llega preparada, sabe qué le van a preguntar y en qué está débil.
  - **El banco o financista**: recibe pymes ya preparadas, con informe por áreas y sin datos personales, y se ahorra las vueltas de preguntas y los viajes.
- **Qué le duele hoy y cuánto**:
  - ~50% de las pymes que piden crédito se rechaza por no tener la información ordenada (gerente de riesgo de Itaú, entrevista del 5-dic).
  - A una mipyme la rechazan 5 veces más que a una grande (15% vs 3%) y el 53,7% de los microemprendedores que necesita crédito ni lo pide (Min. Economía, EME-8 vía Dipres).
  - El ciclo ejecutivo → crédito → correo con preguntas → la pyme junta papeles se repite y se alarga.
- **Qué hace el producto**, por áreas (cada una es un módulo):
  1. **Consentimiento**: la pyme autoriza qué datos se usan. Sin eso no corre nada.
  2. **Identidad y socios** (se reutiliza de D-011): KYC del representante y KYB con todo accionista de más de 10%. Si aparece algo, el informe le avisa a la pyme que el banco lo va a preguntar.
  3. **Flujo de caja**: se arma solo con los cobros reales de Payku (12 meses de ingresos, estacionalidad, anulaciones). Se reutiliza `senales`.
  4. **Entrevista de voz** (ElevenLabs, nuevo): el agente entrevista al dueño como un analista de crédito: para qué quiere la plata, cómo la va a pagar, preguntas propias de su industria y su visión del negocio. Si lo que dice no calza con sus cobros, lo repregunta.
  5. **Informe de preparación**: puntaje por área (flujo de caja, uso de fondos y capacidad de pago, industria y negocio, gestión y visión, identidad y socios), qué le falta y las respuestas listas para las preguntas que hará el banco.
- **Qué es gratis y qué se paga** (D-014, detalle en `docs/negocio/modelo.md`):
  - Pyme gratis: centraliza su información y recibe el resumen "¿estoy lista para buscar crédito? ¿qué me falta?".
  - Pyme pagado: bancos donde tiene más chance, informe de qué pulir y la entrevista de voz como práctica.
- **Qué recibe el banco** (pagado, D-014; D-012 queda sin efecto):
  - Acceso a una base de pymes que **aceptaron compartir sus datos**, ya analizadas: rubro, tamaño, flujo de caja, puntaje por áreas y cuánto necesitan (estilo Apollo/Lusha).
  - Seguimiento semanal con los datos actualizados de las pymes que sigue (va en los términos del contrato).
  - Prestar es siempre decisión del banco: nosotros no aprobamos ni prestamos.
- **Con qué sistema real se conecta**:
  - ElevenLabs (agente de voz, plan Creator del evento): la entrevista.
  - Payku en sandbox: cobros para el flujo de caja.
  - Croma (perk del evento): empresas, sanciones CMF y causas de Chile.
  - Claude con los tokens de Velum.
  - Con `USE_MOCKS=1`, respuestas grabadas en `demo/fixtures/`, incluida una entrevista grabada.
- **Track(s) y premios a los que apunta**: Fintech y Dinero (Payku) y el premio aparte a **mejor uso de ElevenLabs**.
- **Creatividad**: la lámina del track pone en 0 a quien copie sus ejemplos (cobranza, fraude, entender tu plata, etc.). Esto no es ninguno: es estandarizar la entrevista de crédito con IA de voz y preparar a la pyme antes del banco.
- **El momento "wow"**: en vivo, la dueña de la panadería conversa con el agente de voz. Dice que vende $8 millones al mes; el agente, que ya leyó sus cobros en Payku, le responde con calma que ve $5,5 millones y le pregunta de dónde sale la diferencia. Al cortar, el informe por áreas aparece armado en pantalla.

## Piezas (módulos) y dueños
| Módulo | Qué hace | Dueño | Cambio con D-013 |
|---|---|---|---|
| `identidad` | KYC del representante y KYB con accionistas >10%, recursivo | Danilo | igual |
| `senales` | Flujo de caja de 12 meses y señales a partir de los cobros en Payku | Danilo | ahora el foco es el flujo de caja |
| `entrevista` (nuevo) | Agente de voz de ElevenLabs con las preguntas de un analista de crédito, por industria; guarda la transcripción y las respuestas estructuradas | Danilo | nuevo |
| `riesgo` | Puntaje por área (0 a 100 cada una), qué falta y las preguntas que hará el banco; números de cada cartera | Marco | de un puntaje único a puntaje por áreas |
| `carteras` | Base del banco: búsqueda de pymes que aceptaron compartir, su ficha analizada y seguimiento semanal (D-014) | Danilo | ya no son carteras anónimas: búsqueda y ficha por pyme |
| `agente` | Orquesta todo, con guardarraíles y trace visible | Danilo | igual |
| interfaz del demo | Pantalla de la pyme (consentimiento, entrevista, informe) y panel del banco | Danilo | se suma la entrevista |

Comercial (validación, modelo de negocio, pitch): Martín, con Andrés de apoyo. Roles completos en `CLAUDE.md`.

## Legal
Se da por resuelto (D-014): operamos con registro en la CMF y el seguimiento semanal va en los términos y condiciones del contrato. En el pitch: "no vendemos datos de pymes; vendemos acceso a los datos que la pyme decidió compartir".

## Fuera de alcance
- Verificación facial real: en la demo va simulada (dato biométrico).
- Vender carteras como instrumento de inversión (tipo bono hipotecario): va al pitch y al roadmap.
- Otorgar o desembolsar créditos.
- Visitas en terreno o medir infraestructura real (el ejemplo de la salmonera): en la demo solo una industria, panadería.
- Open finance: parte en julio de 2027.
- Login, multiusuario y panel de admin nuevos.

## Datos para el pitch
Con fuente en `docs/problema-scoring.md`, más la entrevista de Itaú:
- ~50% rechazados por información desordenada (gerente de riesgo de Itaú, entrevista; citar como "nos dijo el gerente de riesgo de un banco grande").
- Rechazo 15% vs 3%; 77,6% de las mipymes sin crédito formal; 19,3% del crédito comercial va a pymes contra 48,5% de mediana OCDE.
- Ley Fintec: decir antes de que lo pregunten cómo tratamos el informe y el consentimiento.
