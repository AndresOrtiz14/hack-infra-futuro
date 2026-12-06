# Entrevista de respaldo: Carla y el asistente financiero

Sale de `npm run respaldo`. Las dudas, el saludo y las preguntas son las del guion que armó el analista para la panadería; las frases de Carla son fijas, una por tipo de duda; lo demás que dice el agente sale de las herramientas, en modo grabado. Todo es ficticio.

**Agente:** Hola, Carla. Soy tu asistente financiero de Antesala. Al cruzar tus datos quedaron 4 cosas que un banco te preguntaría. ¿Las revisamos?

**Carla:** Dale.

> `cruzar_fuentes` → Panadería Los Aromos SpA. Pide 15 millones de pesos a 24 meses para un segundo horno industrial. Ventas al mes, promedio de 12 meses: declaró 8 millones; SII vía Fapro 7,9 millones; Payku 5,5 millones; sin Payku quedan 2,4 millones. Tu banco muestra 2,4 millones al mes en depósitos en efectivo. Tu sistema de ventas registra 2,4 millones al mes cobrados en efectivo. Tu primera calificación es 63,3 de 100 (tramo medio). Antes de mostrarle tu perfil a un banco hay 4 cosas que aclarar: capacidad de pago; mes atípico; sanción de la CMF a un socio; falta la cotización de la inversión. Hay 4 dudas, 4 abiertas, en este orden. Duda T10, capacidad de pago, abierta. Por qué importa: El banco mira para qué es la plata y si la cuota te cabe en lo que te queda cada mes. Pregunta: Según tu banco, te quedan 0,39 millones libres al mes, y la cuota de este crédito sería de 0,79 millones. ¿Con qué vas a pagar la cuota? Por ejemplo, ventas nuevas que te deje la inversión u otros ingresos. Si no responde claro: Si lo tienes a mano, sube un documento que lo respalde en tu cuenta y lo reviso. Si calza: Gracias, con eso queda claro. Duda T5-2025-12-2026-09, mes atípico, abierta. Por qué importa: El banco mira si tus ventas son parejas y se pueden comprobar. Pregunta: En diciembre de 2025 vendiste 8,57 millones y en septiembre de 2026 vendiste 7,86 millones: bastante más que un mes normal. ¿Qué pasó esos meses? Si no responde claro: Si lo tienes a mano, sube tu cartola del banco o tu libro de ventas en tu cuenta y lo reviso. Si calza: Gracias, con eso queda claro. Duda R-SANCION-demo-cmf-0001, sanción de la cmf a un socio, abierta. Por qué importa: El banco revisa quiénes son los dueños y si alguno tiene problemas con la CMF. Pregunta: INVERSIONES DEL SUR LTDA., socio de tu empresa, aparece en una sanción de la CMF del 14 de agosto de 2025. ¿Qué relación tiene hoy con la empresa? ¿Participa en la administración? Si no responde claro: Lo reviso con los representantes vigentes de la empresa en el SII. Si calza: Gracias, con eso queda claro. Se revisa con los representantes vigentes de la empresa en el SII (Fapro). Duda R-COTIZACION, falta la cotización de la inversión, abierta. Por qué importa: El banco mira para qué es la plata y si la cuota te cabe en lo que te queda cada mes. Pregunta: Pides 15,0 millones para una inversión y todavía no está la cotización de lo que vas a comprar. ¿Qué vas a comprar, a quién y por cuánto? Si no responde claro: Si lo tienes a mano, sube la cotización del proveedor en tu cuenta y lo reviso. Si calza: Gracias, con eso queda claro. Cierre: Eso es todo. Lo que quedó pendiente te lo dejo marcado en tu cuenta. La decisión de prestar la toma siempre una persona del banco.

**Agente:** Son 4 cosas. Partamos por la más importante. Según tu banco, te quedan 0,39 millones libres al mes, y la cuota de este crédito sería de 0,79 millones. ¿Con qué vas a pagar la cuota? Por ejemplo, ventas nuevas que te deje la inversión u otros ingresos.

**Carla:** Con el horno nuevo le voy a vender pan a dos casinos que ya me lo pidieron. Esas son ventas nuevas.

> `validar_dato` {"duda":"T10","lo_que_dice_la_pyme":"con el horno nuevo le venderá pan a dos casinos que ya se lo pidieron"} → Duda T10: explicada por la pyme. Tu explicación queda en el perfil; el banco verá que todavía no tiene un documento que la respalde. Gracias, con eso queda claro. Si tienes un respaldo, te lo dejé marcado en tu cuenta para subirlo: Un respaldo de cómo vas a pagar la cuota.

**Agente:** Gracias, con eso queda claro. Queda explicada con lo que me dices. Si tienes un respaldo, te lo dejé marcado en tu cuenta: un respaldo de cómo vas a pagar la cuota.

**Agente:** Ahora otra. En diciembre de 2025 vendiste 8,57 millones y en septiembre de 2026 vendiste 7,86 millones: bastante más que un mes normal. ¿Qué pasó esos meses?

**Carla:** Diciembre es Navidad, por el pan de pascua, y septiembre son las fiestas patrias.

> `validar_dato` {"duda":"T5-2025-12-2026-09","lo_que_dice_la_pyme":"diciembre es Navidad por el pan de pascua y septiembre son las fiestas patrias"} → Duda T5-2025-12-2026-09: explicada por la pyme. Tu explicación queda en el perfil; el banco verá que todavía no tiene un documento que la respalde. Gracias, con eso queda claro. Si tienes un respaldo, te lo dejé marcado en tu cuenta para subirlo: Cartola del banco o libro de ventas de diciembre de 2025 y septiembre de 2026.

**Agente:** Gracias, con eso queda claro. Queda explicada con lo que me dices. Si tienes un respaldo, te lo dejé marcado en tu cuenta: cartola del banco o libro de ventas de diciembre de 2025 y septiembre de 2026.

**Agente:** Ahora otra. INVERSIONES DEL SUR LTDA., socio de tu empresa, aparece en una sanción de la CMF del 14 de agosto de 2025. ¿Qué relación tiene hoy con la empresa? ¿Participa en la administración?

**Carla:** No, solo puso capital. No participa en la administración.

> `validar_dato` {"duda":"R-SANCION-demo-cmf-0001","lo_que_dice_la_pyme":"solo puso capital, no administra"} → Duda R-SANCION-demo-cmf-0001: validada. Validada con documento. En el SII, Inversiones Del Sur Ltda. no figura como representante de la empresa: es socia con 12% del capital, sin poder para representarla. Gracias, con eso queda claro.

**Agente:** Gracias, con eso queda claro. Lo revisé con tus fuentes y queda validada.

**Agente:** La última. Pides 15,0 millones para una inversión y todavía no está la cotización de lo que vas a comprar. ¿Qué vas a comprar, a quién y por cuánto?

**Carla:** Es un segundo horno industrial. La cotización la tengo en el correo, la subo después.

> `marcar_duda` {"duda":"R-COTIZACION","estado":"abierta","explicacion":"la cotización la sube después"} → Duda R-COTIZACION: abierta. Queda abierta hasta que subas lo que falta. Te lo dejé marcado en tu cuenta para que lo subas: Cotización de un segundo horno industrial.

**Agente:** Queda abierta por ahora. Te dejé marcado en tu cuenta: cotización de un segundo horno industrial. Cuando lo subas en la pantalla, se revisa al tiro.

**Agente:** ¿Quieres que veamos dónde tienes más chance?

**Carla:** Sí, dale.

> `ver_financistas` → Por tamaño eres microempresa. De 24 financistas, calzas con 18; los que más calzan: 1. Crédito Comercio de BancoEstado Microempresas: es la vía con menos barreras en la banca; está pensado para microempresa. 2. Crédito con garantía FOGAPE de BancoEstado: trae garantía del Estado (FOGAPE), útil porque no tienes una propiedad para dar en garantía. 3. Crédito CORFO Mipyme de intermediarios no bancarios con fondos CORFO: financia inversión a plazo largo, como una máquina; pide 12 meses de antigüedad y tú llevas 81. Es una guía según requisitos públicos: cada institución decide y nadie puede asegurar el crédito. La lista no depende de quién le paga a Antesala.

**Agente:** Según tus requisitos, calzas mejor con el Crédito Comercio de BancoEstado Microempresas, el Crédito con garantía FOGAPE de BancoEstado y el Crédito CORFO Mipyme de intermediarios no bancarios con fondos CORFO. El primero es la vía con menos barreras en la banca. Es una guía: cada institución decide.

**Carla:** ¿Pero me lo van a dar?

**Agente:** No te lo puedo prometer: eso lo decide una persona en cada banco. Lo que sí, tu perfil llega con lo que aclaramos, y eso le ahorra trabajo al banco.

**Agente:** Te quedaron una validada, dos explicadas y una abierta. Eso es todo. Lo que quedó pendiente te lo dejo marcado en tu cuenta. La decisión de prestar la toma siempre una persona del banco. ¡Mucho éxito!

## Cómo quedaron las dudas

- **T10 · Capacidad de pago: explicada.** Lo explicó la pyme: con el horno nuevo le venderá pan a dos casinos que ya se lo pidieron.
- **T5-2025-12-2026-09 · Mes atípico: explicada.** Lo explicó la pyme: diciembre es Navidad por el pan de pascua y septiembre son las fiestas patrias.
- **R-SANCION-demo-cmf-0001 · Sanción de la CMF a un socio: validada.** SII vía Fapro: Inversiones Del Sur Ltda. no figura como representante de la empresa; tiene 12% del capital.
- **R-COTIZACION · Falta la cotización de la inversión: abierta.** Falta: la cotización la sube después

## Lo que quedó marcado en su cuenta para subir

- **Un respaldo de cómo vas a pagar la cuota** (opcional): Por ejemplo, pedidos o contratos nuevos que te deje la inversión. Cierra la duda «capacidad de pago».
- **Cartola del banco o libro de ventas de diciembre de 2025 y septiembre de 2026** (opcional): Respalda tus ventas de esos meses. Cierra la duda «mes atípico».
- **Cotización de un segundo horno industrial**: Muestra en qué vas a usar la plata. Cierra la duda «falta la cotización de la inversión».
