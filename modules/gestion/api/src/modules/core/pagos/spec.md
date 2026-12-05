# Contexto `pagos` — cobros con máquina

La caja manda el total de una venta a una máquina de tarjetas y el sistema
sigue el cobro hasta que la máquina responde. **Un puerto
(`ProveedorTerminalPort`), un adaptador por marca**: Mercado Pago Point (Orders
API), TUU (pago remoto) y el simulador de la demo. Después: Getnet y Transbank.

**Getnet y Transbank no se ofrecen para conectar** (29-11-2026): el adaptador
por el agente existe, pero nunca se probó con una máquina real y la página no
le puede hablar al agente del computador. `/pagos-pos/proveedores` no los lista
y `POST /pagos-pos/conexiones/:proveedor/por-el-agente` rechaza una conexión
nueva con `PROVEEDOR_NO_DISPONIBLE`; la que ya estaba se devuelve igual
(`ProveedorPos.seOfreceParaConectar`).

El PRD que manda es "PRD del cobro integrado" (vault). Este módulo es su M0:
**el cobro no se duplica ni se pierde**.

## Agregados

- **`ConexionPos`** — la cuenta del negocio en un proveedor: Mercado Pago
  (OAuth, un botón) o TUU (la API key del COMERCIO, una para todas sus
  máquinas). Guarda la credencial **cifrada con el cofre**, que nunca sale por
  la API ni al log. Estados: `conectada`, `vencida`, `con_error` y
  `desconectada` (baja lógica: borra la credencial y apaga sus máquinas). Lleva
  versión, como el intento.
- **`TerminalPos`** — una máquina del negocio: nombre para el cajero,
  proveedor, serie, la **conexión** de la que cuelga, su **local** y la
  **cuenta de caja** donde entra lo que cobra. Ya no guarda credencial. Baja
  lógica.
- **`IntentoCobroPos`** — un cobro mandado a una máquina. Su id lo pone la
  pantalla y es también la **clave de idempotencia** ante el proveedor: un
  reintento es EL MISMO cobro, ni local ni en la máquina se duplica.
  Guarda el local, la caja del turno y quién lo mandó (M0-RF5), la tarjeta y la
  autorización que informa la máquina, y una **versión** (M0-RF4).

## Estados del intento

```
pendiente ──la máquina lo recibió──▶ en_terminal ──▶ aprobado | rechazado | cancelado
    │                                    ▲
    └──el envío no contestó──▶ sin_respuesta (se sigue preguntando)

cualquier vivo ──venció la espera──▶ expirado ──▶ aprobado | rechazado | cancelado
```

- **Vivos**: `pendiente`, `en_terminal`, `sin_respuesta`, `expirado`. Se le
  pregunta al proveedor y la venta no admite otro cobro.
- **Finales**: `aprobado`, `rechazado`, `cancelado`.
- `sin_respuesta` **no es un rechazo**: el envío se cortó o tardó, o Mercado
  Pago pide mirar la máquina (`action_required`). La máquina puede tenerlo.
- `expirado` es "la caja se cansó de esperar" (`PAGOS_POS_ESPERA_SEGUNDOS`,
  180). Tampoco es final.

## Reglas

- **M0-RN1. El pago real manda.** Mientras está vivo, lo que diga el proveedor
  se aplica, aunque la caja ya se haya cansado de esperar.
- **M0-RF1. Se guarda antes de mandar.** El intento se escribe antes de hablarle
  a la máquina; si el guardado falla, la máquina nunca se entera.
- **M0-RF2. Un corte no es un rechazo.** El proveedor solo rechaza el envío con
  `ProveedorRechazoElEnvioException` (un 4xx: credencial mala, máquina ocupada).
  Un 5xx, un 408 o un corte dejan el intento `sin_respuesta`.
- **M0-RF3. Una venta, un cobro.** El monto se lee de la venta en borrador en el
  servidor; la pantalla no manda monto. La venta tiene que ser del local de la
  sesión, y la máquina también si tiene local. Un índice único parcial deja un
  solo intento vivo o aprobado por venta (`UQ_pagos_intento_vivo_o_aprobado_por_venta`):
  el segundo recibe `YA_HAY_UN_COBRO_EN_CURSO` o `VENTA_YA_COBRADA`, con el id del
  que estorba.
- **M0-RF4. Control de versión.** Toda escritura de un intento existente es un
  UPDATE condicionado a la versión leída; el que pierde no escribe ni publica y
  relee. Dos consultas a la vez no publican dos aprobados.
- **Se cancela donde se puede (§13.3).** Antes de cancelar se le pregunta al
  proveedor. Si el cliente ya pagó, queda aprobado. Si la máquina lo tiene,
  responde `CANCELAR_EN_LA_MAQUINA`. Si no llegó a la máquina o nadie sabe dónde
  está, se cancela aquí y se intenta sacarlo del proveedor (mejor esfuerzo).
- **El pago que llega después de cancelar no se bota (Pagos #3).** La caja
  puede cancelar un cobro mientras el cliente paga (el agente del local no
  contestó, o Mercado Pago no soltó la orden a tiempo). Cuando después llega
  noticia del cobro (el aviso del proveedor, la constancia del agente, o la
  persona que revisa), se le pregunta al proveedor, y si dice que se pagó, el
  pago manda: el intento queda `aprobado` y la venta se completa sola si
  todavía se puede, o va a la bandeja con su motivo. Si la venta ya tenía otro
  cobro vivo o aprobado, este no puede quedar aprobado (una venta, un cobro):
  sigue `cancelado` con lo que informó la máquina y entra directo a la bandeja,
  con su aviso, para devolverle el pago al cliente. La consulta de la pantalla
  no pregunta por los cancelados.
- **Lo que contesta la máquina se compara con el cobro (P23).** Si el proveedor
  dice cuánto cobró (Mercado Pago en el pago de la orden, el agente en su
  constancia) y no es lo que se le pidió, el pago no se bota pero la venta no
  se completa: el intento queda `aprobado` y entra directo a la bandeja con lo
  que cobró la máquina en el motivo, y su aviso. Una orden de Mercado Pago que
  dice ser de otro cobro (`external_reference`) no aprueba este: es "no se
  sabe". Y una orden `refunded` no es un pago: es `rechazado` con su motivo.
- **La máquina se libera al vencer, no cuando alguien se acuerda.** Nuestra
  espera termina en minutos, pero la orden sigue encolada en la pantalla del
  aparato y desde ahí TODO cobro nuevo rebota (`409
  already_queued_order_on_terminal` → `MAQUINA_CON_COBRO_ENCOLADO`). Así que se
  le pide al proveedor que la saque **al cancelar Y al vencer**, mientras la
  orden todavía se pueda cancelar: Mercado Pago solo cancela en `created` o
  `at_terminal`, y para la segunda exige la cabecera
  `x-allow-cancelable-status: at_terminal`. Después de que vence de su lado no la
  cancela nadie y hay que esperar a que el aparato sincronice.
- **Se pregunta con respeto (NF-4).** Cada proveedor dice cada cuánto se le puede
  preguntar (`segundosEntreConsultas`: Mercado Pago 5 s, TUU 60 s, simulado 0).
  La consulta de la pantalla lo respeta; "revisar" y el aviso del proveedor no.
- **Los motivos van en palabras (NF-5).** Nada crudo del proveedor llega a la
  pantalla: `motivos-del-proveedor.ts` reconoce el caso y lo dice en español
  chileno.
- **M0-RF6. El barrido.** Cada minuto (`BarridoDeCobrosPosCron`, con lock de
  Postgres, se apaga con `PAGOS_POS_BARRIDO_ENABLED=false`):
  1. pone al día contra el proveedor los vivos de todos los negocios creados en
     las últimas 24 horas;
  2. a cada aprobado con venta, pasados `PAGOS_POS_MINUTOS_PARA_COMPLETAR_VENTA`
     (10), le mira UNA vez si la venta quedó hecha (emitida, congelada o
     rechazada por el SII). Si no, entra a la bandeja y publica
     `pago-pos.cobro-sin-venta`, que notificaciones convierte en aviso.

## Puertos

| Puerto | Qué resuelve | Implementación |
|---|---|---|
| `ProveedorTerminalPort` (domain) | Enviar, consultar, cancelar, devolver y, si sabe, el estado de la máquina | TUU, Mercado Pago, simulador |
| `ResolverMaquinaPort` | La máquina y su credencial, por id. Todo cobro pasa por acá | `ResolverMaquinaDesdeLaConexionAdapter`: la credencial sale de la conexión, renovada si está por vencer |
| `MontoDeLaVentaPort` | El monto, estado, local, tipo y folio de la venta. Solo lectura | `VentasMontoDeLaVentaAdapter` |
| `CajaDelTurnoPort` | La caja del turno abierto en el local de la sesión | `TesoreriaCajaDelTurnoAdapter` |
| `VentaDelCobroPort` | Emitir la venta y registrar su cobro cuando la máquina aprueba | `VentaDelCobroAdapter` (los casos de uso del punto de venta) |
| `AutorizacionOAuthPort` (domain) | Conectar con un botón: la ida, el canje del `code` y la renovación | Mercado Pago, simulado |
| `MaquinasDelProveedorPort` (domain) | Las máquinas de la cuenta y pasarlas a modo integrado | Mercado Pago, simulado; TUU responde que no se puede |
| `EstadoDeAutorizacionPort` | El `state` de OAuth, firmado | `EstadoDeAutorizacionFirmado` (HMAC con llave derivada de la del cofre) |
| `OrigenesPermitidosPort` | A qué origen se puede devolver al dueño | `OrigenesDelDespliegueAdapter` (`CORS_ORIGINS`) |
| `CuentaDeLaMaquinaPort` | La cuenta "Mercado Pago por cobrar" del local | `TesoreriaCuentaDeLaMaquinaAdapter` |
| `LocalesDelNegocioPort` | Que el local de la máquina exista y esté abierto | `TenancyLocalesDelNegocioAdapter` |
| `CobroDePruebaPort` | El cobro de $100 de "Probar" en TUU | `CobroDePruebaAdapter` (`IniciarCobroPosUseCase.cobroDePrueba`) |
| `ContextoDeNegocioPort` | Abrir el negocio en la vuelta de OAuth y en el barrido de tokens | `ContextoDeNegocioAdapter` |

`devolver` (M5): Mercado Pago devuelve por API, total o parcial; TUU lanza
`DevolverEnLaMaquinaException`. `estadoDeLaMaquina` es opcional: Mercado Pago
dice si la máquina es del comercio y si está en modo PDV.

## Conexiones y máquinas (M2)

- **Mercado Pago se conecta con un botón.** La ida lleva un `state` FIRMADO que
  dice de qué negocio es y a qué origen volver. La vuelta es pública: el negocio
  sale del `state` y de ningún otro lado. Un `state` adulterado responde 400 y
  NO redirige; uno válido redirige 303 a
  `{origen}/configuracion?pestana=maquinas&conexion=ok|error`. El origen se
  valida contra `CORS_ORIGINS` a la ida y a la vuelta (sin la variable, fuera de
  producción, solo `localhost`).
- **El token se renueva solo**: al usar la conexión, si le quedan 30 días o menos,
  y en un barrido diario (`PAGOS_POS_RENOVAR_CRON`, se apaga con
  `PAGOS_POS_RENOVAR_ENABLED=false`). Mercado Pago cambia el refresh token en
  cada renovación: un "token ya usado" relee la conexión antes de marcarla
  vencida, por si otra caja la renovó primero.
- **Conectar otra vez la misma cuenta** (mismo `user_id`) renueva la conexión que
  había; sus máquinas apagadas se prenden una por una.
- **TUU** se conecta con la API key del comercio. No documenta cómo listar sus
  máquinas ni cambiar su modo: esas rutas responden 409 `NO_SE_PUEDE_LISTAR` y
  `NO_SE_PUEDE_CAMBIAR_EL_MODO`, y la pantalla pide la serie.
- **La cuenta de cada máquina (M3-RF2).** Al conectar una máquina, tesorería
  asegura la cuenta "Mercado Pago por cobrar" o "TUU por cobrar" de ese local
  (billetera, pero DEL LOCAL), con un id derivado del negocio, el local y el
  proveedor: dos máquinas creadas a la vez terminan en la misma cuenta. Cambiar
  la máquina de local le cambia la cuenta.
- **Una máquina prendida por serie** en cada conexión
  (`UQ_pagos_terminales_conexion_serial_activa`).
- **Probar (M2-RF6).** Mercado Pago confirma que la máquina está en la cuenta y
  en modo integrado, sin cobrar. TUU manda un cobro de $100 sin venta para
  rechazar en la máquina y devuelve el `intentoId`. Nunca lanza por el
  proveedor: dice qué revisar.
- **Los avisos de Mercado Pago** se verifican con `x-signature` y
  `MERCADOPAGO_WEBHOOK_SECRET` (HMAC-SHA256 de
  `id:{data.id en minúsculas};request-id:{x-request-id};ts:{ts};`). Firma mala,
  401. Del aviso solo se usa el `data.id` firmado: con él se sincronizan los
  cobros de esa orden, preguntándole a Mercado Pago. Sin la clave se rechazan
  todos y el cobro se sigue por consulta.
- **El simulado** hace el mismo viaje que Mercado Pago sin salir a la red y lista
  dos máquinas. No se ofrece en producción.
- **La migración `1785610000000`** le da a cada terminal vieja su propia
  conexión con los mismos bytes cifrados de su API key, y la deja en la casa
  matriz. `api_key_cifrada` no se borra todavía: se saca en un despliegue
  siguiente.

## Eventos

| Evento | Payload | Consumidores |
|---|---|---|
| `pago-pos.aprobado` | `intentoId`, `ventaId`, `terminalId`, `sucursalId`, `usuarioId`, `monto`, `tarjeta?`, `autorizacion?`, `referenciaProveedor?` | La venta que se completa sola, la caja |
| `pago-pos.rechazado` | Lo mismo más `motivo` | La pantalla |
| `pago-pos.cobro-sin-venta` | `intentoId`, `ventaId`, `terminalId`, `sucursalId`, `monto`, `aprobadoEn`, `motivo` | Notificaciones |

Pueden llegar dos veces (camino rápido y buzón): quien escucha es idempotente
por `intentoId`.

## Rutas

`pagos-pos/cobros` (quien vende o maneja la caja: módulos `ventas` o `tesoreria`):

| Ruta | Qué hace |
|---|---|
| `POST /pagos-pos/cobros` `{ id, ventaId, terminalId, medioPago? }` | Manda el total de la venta en borrador. 409 `YA_HAY_UN_COBRO_EN_CURSO` / `VENTA_YA_COBRADA` con `intentoId` |
| `GET /pagos-pos/cobros/:id` | Cómo va; si sigue vivo, consulta al proveedor respetando su intervalo |
| `POST /pagos-pos/cobros/:id/revisar` | La persona miró la máquina: consulta sí o sí (200) |
| `PATCH /pagos-pos/cobros/:id/cancelar` | Cancela, o 409 `CANCELAR_EN_LA_MAQUINA` |
| `GET /pagos-pos/cobros/abiertos?terminalId=` | Los vivos de la máquina, para retomar al recargar |
| `GET /pagos-pos/cobros/sin-venta` | La bandeja: aprobados sin venta, y cancelados que el cliente igual pagó con la venta ya cobrada |

Los ids se validan como uuid (400 `ID_INVALIDO`). La respuesta es
`LecturaCobroPos`: `{ id, estado, monto, terminal: { id, nombre }, motivo,
dondeCancelar, tarjeta, autorizacion, venta, motivoSinVenta, ventaId, creado,
vence }`.

Máquinas y conexiones (§13.2):

| Ruta | Quién | Qué hace |
|---|---|---|
| `GET /pagos-pos/proveedores` | admin | Qué se puede conectar y cómo: `[{ proveedor, forma: 'boton' \| 'api_key', formas: ('boton' \| 'credencial')[], disponible }]` |
| `GET /pagos-pos/conexiones` | admin | `[{ id, proveedor, estado, cuenta, motivo, conectadaPor: 'boton' \| 'credencial', creadaEl }]`, sin las desconectadas |
| `POST /pagos-pos/conexiones/mercadopago/autorizar` | admin | `{ url }`; vuelve al `Origin` del pedido |
| `GET /pagos-pos/conexiones/mercadopago/vuelta?code&state` | público | Guarda la conexión y redirige 303 |
| `POST /pagos-pos/conexiones/tuu` `{ apiKey }` | admin | `{ id }` |
| `POST /pagos-pos/conexiones/:proveedor/credencial` `{ credencial }` | admin | `{ id }`; `tuu` y `mercadopago`, otros 400 |
| `DELETE /pagos-pos/conexiones/:id` | admin | `{ maquinasApagadas }` |
| `GET /pagos-pos/conexiones/:id/maquinas-disponibles` | admin | `[{ serial, modelo, serieEnLaEtiqueta, modo, yaConectada }]`; TUU 409 |
| `POST /pagos-pos/conexiones/:id/maquinas/:serial/modo-integrado` | admin | `{ reiniciar: true }` |
| `GET /pagos-pos/terminales?sucursalId=` | `ventas` o `tesoreria` | `[{ id, nombre, proveedor, serial, conexionId, sucursalId, cuentaId, activa }]` |
| `POST /pagos-pos/terminales` `{ id?, conexionId, serial, nombre, sucursalId }` | admin | `{ id }` |
| `PATCH /pagos-pos/terminales/:id` `{ nombre?, sucursalId?, activa? }` | admin | La máquina editada |
| `POST /pagos-pos/terminales/:id/prueba` | admin | `{ ok, detalle, intentoId? }` |
| `POST /pagos-pos/avisos/mercadopago` | público, con firma | Sincroniza los cobros de la orden |

`simulado` también se conecta con `.../simulado/autorizar` y `.../simulado/vuelta`.

**Las dos puertas para conectar.** El botón (OAuth) necesita que la aplicación de
HiGestio esté habilitada en Mercado Pago; mientras eso no esté, el dueño pega el
Access Token de producción de SU cuenta y con eso se listan las máquinas, se
pasan a modo integrado y se cobra. Antes de guardarla, la credencial de Mercado
Pago se comprueba pidiéndole las máquinas de la cuenta: si la pegó mal, sale 422
`CREDENCIAL_RECHAZADA` ahí mismo. La de TUU se guarda sin probar (no hay forma de
validarla sin mandar un cobro: eso es el "Probar" del paso 3). Una conexión
pegada NO se renueva sola ni vence por fecha: no tiene refresh token, así que el
barrido de renovación no la mira, y si el dueño regenera la credencial en el
proveedor, la pega de nuevo.

**Pegarla de nuevo REPARA la conexión, no hace otra.** Cuando el proveedor
rechaza la credencial, la conexión queda `con_error` y sus máquinas siguen
colgando de ella, con su nombre, su local y su cuenta de caja. Pegar la
credencial nueva comprueba que sirva y revive ESA conexión. Pegar de nuevo la
misma en una conexión que anda devuelve la que ya estaba sin molestar al
proveedor (el doble clic); en una caída, se vuelve a comprobar antes de decir
que quedó conectada.

**La pegada es UNA por proveedor: la nueva reemplaza a la que estaba**, aunque la
conexión todavía figure conectada. Es lo que dice la pantalla donde se pega
("Reemplaza a la que tenías guardada", "es una sola para todo tu negocio") y es
el caso normal: cuando el dueño regenera el token en el proveedor, el viejo deja
de servir allá pero acá la conexión sigue conectada, porque el rechazo se sabe
recién al usarla. Si naciera otra conexión, sus máquinas quedarían colgando de la
vieja, con el token que ya no sirve, y el dueño vería el mismo proveedor dos
veces y la misma máquina prendida dos veces. La conexión del BOTÓN no se pisa
nunca: es la otra puerta, tiene sus tokens y se repara volviendo a autorizar. Un
negocio con dos cuentas del mismo proveedor pide distinguirlas por
`cuentaProveedorId`, que hoy la pegada no trae (ver los pendientes del PR).

## La venta se completa sola (§13.4 del PRD: M1-RF1 y M3-RF1)

Con máquina, el orden de la venta es **borrador, máquina, boleta, cobro**: la
boleta sale solo con la plata aprobada. El front crea el borrador y manda el
cobro; el resto lo hace el servidor, así que cerrar el navegador a mitad del
cobro no deja una venta sin boleta ni un cobro sin venta.

`OnPagoPosAprobadoHandler` escucha `pago-pos.aprobado` de un intento CON venta y
corre `CompletarVentaDelCobroUseCase` **en el local y con el usuario del
intento** (el aviso también llega del barrido o del webhook, sin pedido: sin el
local, la salida de stock no tendría dónde anotarse y el cobro buscaría la
cuenta del negocio en vez de la del local):

1. **La boleta.** Si la venta quedó hecha (emitida, congelada o rechazada por el
   SII) no se toca: es el mismo aviso otra vez, o una entrega anterior que murió
   después de emitir. Si sigue en borrador y suma lo que cobró la máquina, se
   emite con el tipo de documento que eligió el cajero. **Sin folios se emite
   igual**, como hoy sin máquina: el DTE espera en el buzón a que lleguen.
2. **El cobro**, con clave `pagopos:{intentoId}`, el medio que informó la
   máquina (y si no informó, el que pidió la caja; si tampoco, débito), en la
   cuenta de la máquina (`ResolverMaquinaPort`) o, sin ella, en la del medio en
   el local. Al cobro le quedan el intento, la autorización, la marca y los
   últimos 4 (RN-37 de tesorería).

   **El medio que informa la máquina puede ser EFECTIVO**, y entonces la plata
   NO va a la cuenta de la máquina: quedó en el cajón. La Point de Mercado Pago
   siempre le ofrece al cliente elegir entre tarjeta y efectivo y no hay forma de
   impedirlo por API, así que el efectivo entra como efectivo y su cuenta la
   resuelve el local. Registrarlo como tarjeta deja el cierre del día con un
   faltante en efectivo y un sobrante en tarjetas por el mismo monto, y eso pasó
   con una Point real el 30-09-2026.

   **El cobro cae en el turno de la venta** (29-11-2026): va a la hora en que la
   caja mandó el cobro (`pagadoEn` = el `creado` del intento), no a la del
   aviso. Un aprobado que llega justo después de cerrar ya no cae en el turno
   siguiente. Si el turno de la venta ya se cerró, con tarjeta queda igual en
   ese turno (su cierre no se recalcula y el siguiente no espera esa plata); en
   **efectivo** no se anota solo, porque esos billetes ya se contaron en el
   cierre: el buzón se rinde con el motivo (ver la tabla de abajo). Un intento
   sin turno abierto al mandarse va a la hora del servidor, como antes.

Todo idempotente: emitir lo emitido devuelve lo que quedó (candado y relectura
en ventas) y la clave del cobro es un índice único. El mismo aviso dos veces, o
dos a la vez, deja una boleta y un cobro.

**Cuando no se puede:**

| Qué pasó | Dónde queda |
|---|---|
| Una regla del negocio impide emitir (venta anulada, factura sin los datos del cliente, el borrador cambió de monto) | El intento va a la **bandeja de cobros sin venta** con el motivo (`motivoSinVenta`), y avisa |
| La boleta salió y el cobro no pudo entrar a la caja (un medio sin cuenta, una venta ya pagada a mano, efectivo aprobado con el turno de la venta ya cerrado) | El buzón se rinde con el motivo (`ErrorDefinitivoDeEvento`): suena la campana y el admin reencola cuando arregla la causa |
| Cualquier otra falla (la base con un hipo) | Se propaga: el buzón reintenta |

Rechazo, cancelación y expiración no pasan por acá: la venta queda en borrador,
sin folio gastado, y el front la anula o la reintenta.

## A confirmar con máquinas reales (M0-RF8)

- TUU: el `dteType` (la documentación pública solo muestra 0 y 48), la grafía
  de la ruta de consulta, los nombres de los campos de estado y de tarjeta, si
  el `paymentMethod` se puede omitir, y si el límite de 1 por minuto cuenta las
  consultas (`TUU_SEGUNDOS_ENTRE_CONSULTAS`).
- Mercado Pago: el formato del monto (se manda el entero como string), los
  campos de la tarjeta y la autorización en el pago, y la ruta de devolución.
- El simulador aprueba todo salvo los montos terminados en 13 (fondos
  insuficientes), para mostrar el camino triste sin hardware.
