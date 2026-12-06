# El flujo de inicio a fin, para auditar

Domingo 6 de diciembre, 04:45. Lo escribió Danilo con Claude para revisarlo con el equipo. **No cambia ninguna decisión.** Junta lo que dicen:

- `DECISIONS.md`, de D-011 a D-015;
- el guion;
- el roadmap;
- el diseño del front;
- lo que ya anda.

Al final quedan 7 preguntas sobre lo que no calza entre esos documentos.

## En una línea

1. La pyme entra y se verifica.
2. Conecta sus fuentes y cruzamos lo que dicen.
3. Si algo no calza, el agente de voz aclara solo eso.
4. Queda su perfil, con el estado de cada duda.
5. Ella decide compartirlo.
6. El banco la ve sin nombre hasta que la pyme acepta.

## Los pasos

| # | Qué pasa | Con qué | Quién lo arma | Cómo está hoy |
|---|---|---|---|---|
| 1 | La pyme entra con el RUT de la empresa y la ClaveÚnica de quien la representa. Si no es representante, no entra | ClaveÚnica simulada; representantes del SII por Fapro | Danilo (`identidad`) | Pantalla por hacer. Fapro real ya respondió con la cuenta de Danilo |
| 2 | Se verifica a la representante y a los socios de más de 10%, con sus alertas | Fapro (socios y representantes) y Croma (sanciones CMF) | Danilo (`identidad`) | Adaptadores listos, con respaldo grabado. En la demo, Inversiones Del Sur (12%) sale con una sanción ficticia |
| 3 | La pyme autoriza cada fuente y la conecta. Dice cuánto vende y cuánto pide | SII (Fapro), banco (Fintoc en modo de prueba), cobros (Payku sandbox) y su sistema de ventas (HiGestio) | Danilo (`senales`, conexiones) | Adaptadores listos. HiGestio ya entrega ventas por mes en producción, con llave y permiso del dueño |
| 4 | Cruzamos las fuentes: lo que declaró contra el SII, Payku, el efectivo del banco y el sistema de ventas. Sale la primera calificación, con razones y alertas | `juntarDatos` (el cruce) y `evaluarPyme` (el puntaje) | Danilo (cruce) y Marco (`riesgo`) | `juntarDatos` listo, fuera del repo (ver la pregunta 4). `riesgo` v0.4.0 en diseño, con mocks |
| 5 | ¿Todo calza y está completo? Si calza, la pyme se salta el agente. Si no, el agente de voz pregunta solo por lo que no calza, pide respaldo y deja cada duda en un estado (ver abajo) | ElevenLabs y las herramientas del agente. Aclarar dudas es pagado: cobro en Payku sandbox | Danilo (`entrevista`) y Marco (cuánto pesa cada respuesta) | Agente creado en ElevenLabs, privado, con la voz Catalina (español de Chile). Tiene 22 pruebas. Falta grabar una entrevista real de respaldo |
| 6 | Segunda calificación, con lo que respondió | `evaluarPyme` con las respuestas (`aplicar_respuestas` en `riesgo`) | Marco | En diseño |
| 7 | Perfil claro: cada dato con su fuente y su fecha, el estado de cada duda y el informe por áreas. El puntaje lo ve solo la pyme | Pantalla de la pyme | Danilo (`web`) | Diseño listo; pantallas por hacer |
| 8 | La pyme decide si comparte su perfil con los bancos | Consentimiento por fuente | Danilo | Por hacer |
| 9 | El banco paga por buscar en la base de pymes que aceptaron compartir (D-014). Ve la ficha sin nombre: cada dato con su fuente y las dudas aclaradas o abiertas. Puede seguirla cada semana o pedir avanzar | Panel del banco | Danilo (`carteras`) | Por hacer. El TODO todavía lo describe como carteras anónimas (D-012) |
| 10 | Si la pyme acepta, recién ahí el banco ve su nombre y contacto | Doble consentimiento | Danilo | Por hacer |
| 11 | Propuesta, fuera de lo de hoy: el desembolso por Payku PayOut | Payku sandbox | Danilo | Fuera de alcance |

### Cada duda queda en uno de tres estados

Corrección de Danilo del 06-12 a las 02:00:

- **Validada:** la prueba una fuente o un documento.
- **Explicada por la pyme:** lo dijo ella y no hay cómo probarlo.
- **Abierta:** falta algo.

El banco ve el perfil con cada dato, su fuente y el estado de cada duda. Si todo calza, la pyme no pasa por el agente.

### Qué se valida directo y cuándo pregunta el agente

| Lo que el banco necesita saber | Con qué se valida directo | Si no calza o falta, el agente |
|---|---|---|
| Que quien entra representa a la empresa | ClaveÚnica (simulada) y registro de empresas | No pregunta: sin esto no se entra |
| Socios de más de 10% y sus alertas | Registro de empresas y Croma (sanciones CMF) | Pregunta por cada alerta y pide un documento si lo hay |
| Cuánto vende de verdad | SII, Payku, el banco y el sistema de ventas | Si lo que declara no calza, pregunta de dónde sale la diferencia y revisa sus boletas |
| Antigüedad y rubro | SII: inicio de actividades y giro | Si el giro no calza con lo que vende, pregunta |
| Deudas que ya tiene | Deuda con Tesorería (Fapro). El informe de deudas de la CMF queda como propuesta | Pregunta cómo las está pagando |
| Para qué es la plata | No hay fuente directa | Pide la cotización |
| Cómo la va a pagar | Su flujo de caja con el monto y el plazo (modelo de Marco) | Si no alcanza, pregunta qué otros ingresos tiene |
| Gestión y visión | No hay fuente directa | Lo pregunta en la conversación |

## El caso del demo, de punta a punta

La pyme es Panadería Los Aromos SpA, toda ficticia, y pide $15 M para un horno en 24 meses.

| Fuente | Ventas al mes |
|---|---|
| Lo que declara | $8 M |
| SII | $7,9 M |
| Payku | $5,5 M |

Los $2,4 M que faltan aparecen dos veces: como depósitos en efectivo en el banco y como lo cobrado en efectivo en su sistema de ventas. Las tres dudas del demo:

1. **Ventas.** El agente pregunta cómo le pagan el resto y revisa las boletas: **validada con documento**.
2. **Socio con sanción.** Inversiones Del Sur (12%) tiene una sanción. No es representante en el SII: **validada**.
3. **Uso de la plata.** Falta la cotización del horno: **abierta**.

Los grabados de todas las fuentes calzan entre sí: solo se corren un par de pesos por redondeo, y el efectivo por algún vuelto de una devolución.

## Lo que ya anda (06-12, 04:30)

- **Adaptadores** de Fapro, Payku, Fintoc, Croma, ElevenLabs y HiGestio, más `juntarDatos`, que arma el perfil, el cruce y la traza.
  - Tienen respaldo grabado (`USE_MOCKS=1`) y 27 pruebas.
  - Viven en la copia local de Danilo hasta decidir el módulo (pregunta 4).
- **Fapro** probado con la cuenta real de Danilo.
- **HiGestio:** `GET /api/financiamiento/negocios/:subdominio/ventas` está en producción.
  - Entrega solo totales por mes de meses cerrados, por documento y por medio de pago. Nunca entrega una venta suelta ni un cliente con nombre.
  - Responde solo con la llave, y solo para negocios cuyo dueño dio permiso.
  - Se probó con un negocio real con permiso: se cruzó su sistema de ventas con el SII, mes a mes. Sus datos no van al repo ni a la demo.
- **Agente de voz** creado en ElevenLabs (privado), con 22 pruebas. Su servidor y el túnel corren en el Mac de Danilo.

## Para auditar: lo que no calza entre documentos

1. **¿La entrevista es para todas las pymes o solo cuando hay dudas?**
   - D-013 y el paso 2 del guion la ponen para todas, como la de un analista de crédito.
   - El 06-12 a las 02:00, Danilo corrigió que entra solo si algo no calza o falta.
   - El caso del demo tiene dudas, así que el guion funciona igual. Lo que cambia es la frase del pitch: "aclara tus dudas" en vez de "entrevista de analista".
   - **Decide:** el equipo, porque cambia D-013.
2. **¿Hablar con el agente es pagado?**
   - D-014 pone la "entrevista de práctica por voz" en el plan pagado.
   - Danilo decidió (06-12, 02:05) que aclarar dudas con el agente es pagado. Gratis, la pyme ve sus dudas fuente contra fuente, y las que no aclara quedan abiertas en su perfil.
   - Falta anotarlo en `DECISIONS.md`.
   - **Decide:** el equipo.
3. **¿Qué ve el banco?**
   - D-014 dejó sin efecto D-012: ya no hay carteras anónimas de 10 o más.
   - El paso 4 del guion calza con D-014: el banco ve la panadería sin nombre ni RUT y pide avanzar.
   - Todavía dicen "carteras": el TODO (panel con mínimo 10 y ofertas a la cartera), el roadmap ("Cómo funciona el sistema") y el diagrama.
   - **Decide:** Danilo actualiza el TODO, y el equipo confirma que la ficha va sin nombre hasta que la pyme acepta.
4. **¿Dónde viven los clientes de las fuentes?**
   - D-015 (propuesta de Marco) los pone en Python dentro de `modules/riesgo/obtencion/`.
   - Los adaptadores de Danilo están en TypeScript, probados, y Fapro y HiGestio ya anduvieron de verdad.
   - Opción a): `riesgo` recibe el expediente que arma `juntarDatos`, por HTTP o como JSON.
   - Opción b): Marco porta los clientes a Python.
   - Recomendación: a). Así no se escribe dos veces lo mismo, y `riesgo` queda como el modelo, sin red.
   - **Decide:** Marco y Danilo. Es D-015 y la pregunta 1 de `modules/riesgo/ARQUITECTURA.md`.
5. **¿Qué entrega el sistema de ventas?**
   - `modules/riesgo/ARQUITECTURA.md` pide al ERP 13 meses de documentos, pagos, cuentas y movimientos, y supone entrar a HiGestio con sesión y `X-Tenant`.
   - Lo que hay en producción entrega totales por mes, de 1 a 24 meses cerrados, con llave y permiso del dueño, sin documentos sueltos.
   - Alcanza para cruzar el sistema de ventas con el SII mes a mes, pero no documento por documento (T2, T3).
   - Abrir documentos sueltos es otra conversación de privacidad con el dueño.
   - **Decide:** Marco dice qué necesita de verdad y Danilo ve cómo entregarlo.
6. **¿Qué fuentes entran al guion?**
   - En el paso 1 del guion se conecta solo Payku.
   - Fapro, Fintoc y HiGestio están listos. Por ejemplo, el banco y el sistema de ventas podrían confirmar el efectivo en el paso 2.
   - **Decide:** Martín.
7. **¿Sigue el filtro de "verificadas y completas"?**
   - El roadmap tenía un filtro antes de la cartera.
   - Con D-014, la pyme comparte su perfil con las dudas abiertas a la vista, y el banco decide.
   - Recomendación: que pueda compartir con dudas abiertas, siempre que se vean como abiertas.
   - **Decide:** Marco (la regla) y el equipo.

## De dónde sale cada cosa

- `DECISIONS.md`: D-011 a D-015.
- `docs/demo-guion.md`.
- `docs/financiamiento/roadmap-financiamiento-pyme.md`, sección "Cómo funciona el sistema" (escrita antes de D-014).
- `docs/financiamiento/diseno-front.md`. Las correcciones del 06-12 (01:45 a 03:30) están en la copia local de Danilo; lo que importa de ellas quedó aquí arriba.
- `modules/riesgo/ARQUITECTURA.md` y `MODELO.md`.
