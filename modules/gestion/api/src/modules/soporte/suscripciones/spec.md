# Módulo suscripciones

> **Clasificación estratégica:** soporte. Cobra el plan de HiGestio a los
> negocios; no emite nada ante el SII. Lo que un pago mueve (el `pagadoHasta`,
> el estado del negocio) lo decide `tenancy`.

## Propósito

Que un negocio pague su plan con tarjeta, todos los meses o una vez al año, sin
hablar con nosotros (PRD del onboarding, épica O3). La pasarela es Flow; el
cobro de cada período (planes, reintentos, importe por período) lo hace Flow, y
acá se guarda lo que sabemos de eso y se lleva cada pago confirmado a la tabla
de pagos de tenancy.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Pasarela | Quien cobra: `flow`, `simulada` (desarrollo y pruebas) o `apagada` (producción sin cuenta en Flow). |
| Suscripción | El cobro con tarjeta de un negocio, mensual o anual. Una por negocio, reutilizable. |
| Periodicidad | Cada cuánto cobra la suscripción: `mensual` o `anual` (desde el 11-10-2026). |
| Mes gratis | Los 30 días con que parte el plan anual la primera vez: el primer cobro es cuando terminan. |
| Inscripción | El paso en que el dueño deja su tarjeta en la pasarela. Vuelve con un token. |
| Inscripción en curso | Una inscripción pedida que todavía no se resolvió. Se guarda su token por si la vuelta no llega. |
| Cobro | Un período cobrado por la pasarela, un mes o un año (en Flow, un importe o `invoice`). Tiene referencia única. |
| Aviso | El POST con un token con que la pasarela avisa un pago. No prueba nada. |
| Adicional | Lo que el negocio suma al plan: sucursal, persona suelta o pack. Se paga por mes, con IVA incluido, también con plan anual. |
| Proporcional | Lo que se cobra altiro al sumar a mitad de período: diferencia mensual por días que quedan, sobre días del período. |
| Período de los adicionales | El mes en curso: el de la suscripción en el mensual; en el anual, el mes contado desde el día en que se cobró el año. |

## Agregado

```
Suscripcion (AggregateRoot)
├─ negocioId, proveedor ('flow' | 'simulada'), plan ('inicio' | 'pyme')
├─ periodicidad: mensual | anual
├─ estado: pendiente | activa | con_problemas | cancelada
├─ clienteExternoId, suscripcionExternaId   (customerId y subscriptionId de Flow)
├─ tarjeta: { marca, ultimos4 } | null
├─ origenDeVuelta   (el origen del front desde donde se pidió pagar, ya validado)
├─ inscripcionEnCurso: { token, pedidaEl } | null   (la inscripción sin resolver)
├─ mesGratisHasta   (el fin del mes gratis del anual, si ya se dio: una vez por negocio)
├─ avisoDeRenovacionPara   (la fecha del cobro anual que ya se avisó: un aviso por cobro)
└─ proximoCobro, creadaEl, actualizadaEl, canceladaEl
```

## Reglas

- **RN-01 · La pasarela manda.** Todo lo que llega de afuera trae un token, y con
  él se le pregunta a la pasarela; nunca se cree el POST (O3-RN1). El estado se
  recalcula desde lo que la pasarela contesta: cancelada gana a con problemas, y
  un cobro rechazado gana a activa.
- **RN-01b · El rechazo se avisa una vez.** Al ENTRAR en `con_problemas` la
  suscripción registra `suscripcion.cobro_rechazado` con el monto, los últimos
  cuatro y hasta cuándo está pagado; notificaciones lo deja en la campana y le
  escribe al dueño. La sincronización diaria vuelve a leer el mismo rechazo y no
  avisa de nuevo, porque el estado ya era ese. Una cancelada con un cobro
  rechazado no avisa: ya no se le cobra el período siguiente. Si la pasarela la
  marca morosa y ninguno de sus importes trae el contador de intentos, el
  detalle sale del impago más viejo: el aviso no puede quedar sin monto ni
  fecha, porque no va a haber otro.
- **RN-02 · Un pago cuenta una vez.** Cada cobro pagado se entrega a
  `RegistrarPagoDelPlanUseCase` con referencia única por proveedor
  (`importe-<id>` en Flow); la segunda vez contesta `ya_estaba`. Por eso la
  vuelta, el aviso y la sincronización pueden reenviar todo sin duplicar.
- **RN-03 · Nunca dos suscripciones cobrando.** Con una activa o con problemas no
  se contrata otra (`SUSCRIPCION_YA_VIGENTE`); la vuelta repetida no crea otra
  (candado por negocio en Postgres y la suscripción ya vinculada).
- **RN-04 · De la tarjeta, solo marca y últimos 4** (O3-RN2). Las llaves de Flow
  viven en variables de entorno y nunca en el log.
- **RN-05 · El monto sale del backend** (`precios-por-plan.ts` de tenancy), y va en
  el id del plan de Flow (`higestio-pyme-59990`): Flow no deja cambiar el monto de
  un plan con suscriptores, así que un precio nuevo es un plan nuevo. El anual es
  otro plan en Flow, con intervalo anual (`interval` 4) y el monto del año:
  `higestio-pyme-anual-599900`. El id del mensual no cambió de forma.
- **RN-06 · La simulada no arranca en producción.** Sus botones son públicos y
  activan un plan sin cobrar.
- **RN-07 · Se vuelve al origen desde donde se pidió pagar, y a ningún otro.** La
  sesión vive en el navegador de ese origen (`higestio.com`, el subdominio,
  `localhost` en desarrollo). El origen sale del header `Origin` (o del
  `Referer`), se guarda solo si está en la lista (`https://higestio.com`,
  `https://*.higestio.com`, `CORS_ORIGINS` y `FRONT_URL_BASE`) y se vuelve a
  revisar al usarlo. Uno fuera de la lista sería una redirección abierta: se
  vuelve al subdominio del negocio.
- **RN-08 · Solo se pagan los planes que se venden: Inicio y Pyme** (desde el
  15-09-2026). Pedir Pro responde 400 con "Ese plan ya no se ofrece: elige Inicio
  o Pyme" (el DTO; el caso de uso lanza `PLAN_NO_SE_OFRECE`, también 400). El
  negocio que quedó en Pro opera igual y puede pagar Inicio o Pyme, que lo deja
  en ese plan. La lista de acá se ata a `PLANES_EN_VENTA` de tenancy con un test.
- **RN-09 · Volver a contratar no cobra dos veces los mismos días.** Si el
  negocio ya tiene pagado ESE plan más allá de hoy (canceló y vuelve antes de
  que se le acabe), la suscripción nueva parte el día en que se acaba lo pagado
  (`subscription_start` en Flow). Con otro plan se cobra al suscribir. El pago
  nuevo solo corre el `pagadoHasta` al mayor de los dos, así que antes pagaba un
  mes entero para ganar uno o dos días.
- **RN-09b · Pagar mensual en plena prueba no borra los días que quedaban
  (28-11-2026).** El que nunca activó un plan y todavía tiene días de prueba
  empieza a pagar el día en que termina la prueba (`subscription_start`), y
  hasta entonces sigue en prueba. Antes se cobraba al suscribir y el pago
  borraba la prueba: pagar el día 5 perdía 25 días. Con la prueba vencida se
  cobra al suscribir. No vale para el que ya recibió el mes gratis del anual
  (su prueba quedó estirada hasta el fin de ese mes): pasarse al mensual paga al
  suscribir.
- **RN-10 · Una inscripción cuya vuelta no llegó se completa sola.** Al mandar
  al navegador a inscribir (pagar o cambiar la tarjeta) se guarda el token. Si
  la vuelta no llega en cinco minutos, la revisión de inscripciones pregunta con
  ese token cómo terminó y hace lo mismo que la vuelta (`CompletarInscripcion`).
  Deja de preguntar a los dos días.
- **RN-10b · Reintentar no crea otra suscripción (28-11-2026).** Antes de crear
  la suscripción en la pasarela se le pregunta si el cliente ya tiene una viva
  a ese plan (`customer/getSubscriptions` en Flow: ni cancelada ni cancelándose
  al fin del período), y si la tiene se adopta. Es el caso de la pasarela que la
  creó y cuya respuesta se perdió: la revisión volvía a crearla y la tarjeta se
  cobraba dos veces. Si la pasarela no contesta esa pregunta, no se crea a
  ciegas: la revisión lo intenta de nuevo.
- **RN-12 · El plan anual cuesta diez meses y la primera vez parte con un mes
  gratis** (decidido el 11-10-2026: Inicio $399.900, Pyme $599.900). El mes
  gratis le toca solo al que NUNCA ACTIVÓ UN PLAN (está probando, o se le venció
  la prueba sin pagar) y una sola vez por negocio: queda anotado en la fila
  (`mesGratisHasta`), que se reutiliza. Va desde el fin de la prueba si todavía
  le quedan días, o desde hoy si ya terminó: decidir temprano no le hace perder
  días. La suscripción se crea en Flow con `subscription_start` en ese día, y
  hasta entonces tenancy deja el negocio en prueba (`PruebaDelNegocioPort`,
  que estira la prueba HASTA esa fecha y no suma días). El que cancela en pleno
  mes gratis y vuelve al anual parte el mismo día de antes; si vuelve al
  mensual, paga al suscribir. La fecha se anota y se guarda antes de estirar la
  prueba y con la inscripción todavía en curso, así que un reintento llega a la
  misma fecha. Durante el mes gratis no sale el aviso de "tu prueba vence": el
  fin de la prueba es el primer cobro, y lo hace la pasarela.
- **RN-13 · Siete días antes de cobrar el año, se le avisa al dueño** (11-10-2026).
  Cuando la sincronización diaria (o cualquier lectura de la pasarela) ve que
  faltan siete días o menos para el próximo cobro de una suscripción anual
  activa, registra `suscripcion.cobro_anual_por_venir` con el día, el monto y
  los últimos cuatro; notificaciones lo deja en la campana de los
  administradores y le escribe al dueño, con dónde cambiar la tarjeta o
  cancelar. Una vez por cobro: la fecha avisada queda en
  `avisoDeRenovacionPara`. El monto es el del último año cobrado (un plan de
  Flow no cambia de precio) y, el primer año, el de hoy; ese primer aviso dice
  que termina el mes gratis. El mensual no se avisa, ni la suscripción con un
  cobro rechazado (tiene su propio aviso), ni la cancelada.
- **RN-14 · Los adicionales se pagan siempre por mes** (08-11-2026). En el plan
  mensual van como ítems con cantidad en la misma suscripción de Flow: un solo
  cargo al mes. En el anual la suscripción del año no se toca: un cron diario
  (`CobrarAdicionalesDeAnualesUseCase`) los cobra con un cargo aparte, a partir
  del primer cobro del plan.
- **RN-15 · Sumar se cobra altiro; sacar no devuelve nada.** Se decide por el
  monto mensual total. Si sube, se cobra lo proporcional de lo que queda con una
  referencia estable; si la tarjeta lo rechaza, no cambia nada
  (`COBRO_DE_ADICIONALES_RECHAZADO`), y bajo el mínimo de $350 no se cobra y se
  suma igual. Si baja, las cantidades de Flow bajan altiro y lo vigente sigue
  hasta el fin del período (`adicionalesProximos` y `adicionalesBajanEl` en el
  negocio, que `tenant.adicionalesEl(fecha)` lee sin depender de un cron). A
  monto igual se aplica de una, sin cobrar. Una compra posterior reemplaza lo
  programado. En prueba, sin suscripción cobrando, y en el mes gratis del anual,
  se guarda sin cobrar. Cuando Flow contesta 1605 (orden ya pagada), cuenta como
  pagado: un reintento nunca cobra dos veces. Sin prueba y sin suscripción cobrando:
  `SUSCRIPCION_NO_VIGENTE`.
- **RN-16 · El cobro mensual del anual no se repite.** Una fila por negocio y
  período con referencia estable (`suscripciones_cobros_de_adicionales`),
  escrita antes de cobrar. Una compra a mitad de mes deja el período cubierto.
  Rechazado se reintenta una vez al día, tres intentos en total: al tercero los
  adicionales bajan a cero y se avisa (`suscripcion.cobro_rechazado` con
  `concepto: 'adicionales'`). No se saca a nadie, solo no puede crear más. Una
  pasarela caída no cuenta como intento. Un anual cancelado se sigue cobrando
  mientras lo pagado del año esté vigente; cuando se acaba, deja de cobrarse y
  los adicionales bajan a cero.
- **RN-17 · Activar el plan mensual paga el primer mes de adicionales.** Flow
  cobra el plan al suscribir y el ítem solo afecta lo que sigue, así que el mes
  completo se cobra aparte, con referencia estable y su fila del período. Si el
  plan parte corrido, el ítem entra en el primer cobro de Flow y no hay cargo.
  Si la tarjeta lo rechaza, el plan sigue activo, los adicionales bajan a cero y
  se avisa. Si la pasarela no responde, el cron reintenta la misma referencia.
  Si el primer cobro del plan rebotó, no se cobra otra cosa.
- **RN-18 · Los adicionales salen en Mis pagos y no pagan el plan.** Se anotan en
  `tenancy_pagos_del_plan` con `concepto = 'adicionales'`, por una puerta aparte
  (`RegistrarCargoDeAdicionalesUseCase`) que no lee ni escribe la fila del
  negocio: nunca mueven `pagadoHasta`, el plan ni el estado. Referencia única: no
  se duplican. El último cobro que muestra la consola sigue siendo el del plan.
- **RN-11 · Un correo que la pasarela no acepta se dice como tal.** Flow rechaza
  correos mal escritos o que no le parecen reales (`CORREO_NO_SIRVE_PARA_COBRAR`,
  409, con el correo en el mensaje), y eso no es una caída de la pasarela.

## Casos de uso

| Caso de uso | Qué hace |
|---|---|
| `IniciarPagoConTarjetaUseCase` | Deja la suscripción pendiente (con su periodicidad), crea el cliente la primera vez y devuelve la URL de inscripción. |
| `VolverDeLaInscripcionUseCase` | Con el token de la vuelta completa la inscripción (`CompletarInscripcion`): si la tarjeta es de este cliente, crea la suscripción (o anota la tarjeta nueva) y aplica lo que dice la pasarela. Al anual con mes gratis lo crea con el primer cobro corrido (RN-12). |
| `CompletarInscripcionesEnCursoUseCase` | Cron cada 10 minutos: completa con el token guardado las inscripciones de más de cinco minutos y menos de dos días cuya vuelta no llegó (RN-10). |
| `ConfirmarPagoNotificadoUseCase` | Con el token del aviso: consulta el pago, busca la suscripción que lo tiene y aplica. Si ninguna lo muestra, aplica lo leído a todas las revisadas. |
| `CancelarSuscripcionUseCase` | Cancela en la pasarela al final del período. |
| `CambiarTarjetaUseCase` | Nueva inscripción sobre el cliente existente. |
| `SincronizarSuscripcionesUseCase` | Cron diario: aplica lo que dice la pasarela a las activas, con problemas y canceladas hace menos de 45 días. |
| `CambiarAdicionalesUseCase` | El dueño deja las cantidades de adicionales: cobra lo proporcional, fija la suscripción, guarda o programa la baja (RN-15). |
| `CobrarAdicionalesDeAnualesUseCase` | Cron diario: cobra lo mensual de los adicionales a los anuales cuyo mes ya llegó, y reintenta los rechazados (RN-16). |
| `ConsultarSuscripcionDelNegocioUseCase` | Lo que `GET /tenants/mi-plan` muestra de la pasarela y la suscripción. |

## Puertos

- `PasarelaDeCobroPort`: adaptadores `PasarelaFlowAdapter`, `PasarelaSimuladaAdapter`, `PasarelaApagadaAdapter`, elegidos por `PASARELA_MODO`.
- `RegistroDePagosPort` y `TarifasPort`: los cumple tenancy (`RegistrarPagoDelPlanUseCase`, `precios-por-plan.ts`). `TarifasPort` da el monto por periodicidad y el fin del mes gratis.
- `PruebaDelNegocioPort`: lo cumple tenancy (`CubrirPruebaHastaUseCase`); deja la prueba al menos hasta el primer cobro del anual.
- `RegistroDePagosPort.registrarCargoDeAdicionales`: anota los cargos de adicionales sin tocar el plan (RN-18).
- `DatosDelNegocioPort`: nombre, subdominio y correo (el del admin que paga, si no el de la ficha del negocio), lo pagado y, si nunca activó un plan, hasta cuándo va su prueba.
- `AdicionalesDelNegocioPort`: lo cumple tenancy; lo vigente a una fecha, y dejar o programar cantidades con la fila del negocio tomada.
- `CandadoDelNegocioPort`: contexto del negocio más `pg_advisory_lock`. No se anida.

## Endpoints (sin el prefijo `/api`)

| Ruta | Quién | Responde |
|---|---|---|
| `POST /suscripcion/tarjeta` `{ plan, periodicidad? }` | admin | 200 `{ url }` · 400 `DATOS_INVALIDOS` con plan `pro` ("Ese plan ya no se ofrece: elige Inicio o Pyme") o una periodicidad que no es `mensual` ni `anual` (sin ella, mensual) · 409 `PASARELA_APAGADA`, `SUSCRIPCION_YA_VIGENTE`, `FALTA_CORREO_PARA_COBRAR`, `CORREO_NO_SIRVE_PARA_COBRAR` · 502 `PASARELA_NO_RESPONDE` |
| `POST /suscripcion/cambiar-tarjeta` | admin | 200 `{ url }` · 409 `SUSCRIPCION_NO_VIGENTE`, `PASARELA_APAGADA` |
| `PUT /suscripcion/adicionales` `{ sucursales, usuarios, packs }` | admin | 200 `{ adicionales, adicionalesProximos, adicionalesBajanEl, montoMensualDeAdicionales, cobradoAhora }` · 400 `DATOS_INVALIDOS` · 409 `SUSCRIPCION_NO_VIGENTE`, `COBRO_DE_ADICIONALES_RECHAZADO`, `PASARELA_APAGADA` · 502 `PASARELA_NO_RESPONDE` |
| `POST /suscripcion/cancelar` | admin | 200 `{ estado, tarjeta, proximoCobro }` · 409 `SUSCRIPCION_NO_VIGENTE` |
| `POST /suscripcion/pasarela/retorno/:suscripcionId` (form `token`) | público | 303 a `{origen}/configuracion?pestana=plan&suscripcion=ok\|error` (origen permitido, o `https://{subdominio}.higestio.com`) |
| `POST /suscripcion/pasarela/confirmacion` (form `token`) | público | 200 `{ recibido: true }` · 404 `PAGO_NO_ENCONTRADO` |
| `POST /suscripcion/simulada/aprobar` `{ token }` | público, solo simulada | 200 `{ url }` (la pestaña Plan) |
| `POST /suscripcion/simulada/rechazar` `{ token }` | público, solo simulada | 200 `{ url }` con `suscripcion=error` |

## Lo que la documentación de Flow no decía, confirmado contra el sandbox

Probado de punta a punta el 18 y 19-09-2026 (tarjeta de prueba, túnel a la API
local; ver `pasarela-flow.adapter.ts`):

- el `urlCallback` del plan recibe un POST con `token` unos tres minutos después de cada cobro, también el primero, y se consulta con `payment/getStatus`;
- los importes de `subscription/get` NO traen `payment`; la orden de pago está en `invoice/get` (`flowOrder`, y `commerceOrder` = `sus_<suscripción>_<importe>_<fecha>`);
- las fechas vienen en hora de Chile y `period_end` es el último día cubierto;
- `customer/register` sobre un cliente con tarjeta la reemplaza, y cambiarla no cobra;
- `plans/get` de un plan inexistente contesta 401 con código 501;
- `customer/create` rechaza con 401 un correo que no le parece real (probado con example.com);
- el cobro automático acepta débito (RedCompra) y AMEX, y de $34.000 Flow retiene $983 más $187 de IVA.

Y los adicionales, confirmado el 08-11-2026 con la tarjeta de prueba:

- `subscription/addItem` a mitad de período no cobra ni prorratea: solo afecta lo que sigue; aparece en `subscription/get` como `items:[{item_id,quantity,totalAmount}]`;
- `customer/charge` cobra al instante a la tarjeta inscrita y devuelve `{flowOrder, status}` (2 = pagado);
- `customer/charge` con un `commerceOrder` ya pagado contesta HTTP 400 con código 1605;
- un plan de Flow no puede costar menos de $350, así que no sirve un plan en cero para los adicionales.

## Preguntas abiertas

- **Cambiar de plan (O3-RF10) quedó fuera.** `subscription/changePlan` existe, pero la documentación no dice cómo se cobra ni se avisa el saldo prorrateado, y el tipo de `newPlanId` no calza entre el servicio y el esquema. Por ahora se cancela y se contrata el otro, y lo que quedaba del período no se prorratea.
- El aviso de un pago revisa todas las suscripciones que pueden estar cobrando. Leer el `commerceOrder` del pago llevaría directo a la suya.
