# Módulo tesorería

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Gestionar los flujos de dinero del tenant. Administra cajas físicas, cuentas bancarias, el registro de cobros y pagos, los cierres de caja y las **cuentas corrientes de clientes** (Cuentas por Cobrar).

Aunque tiene un vínculo profundo y transaccional con `ventas`, se clasifica como soporte porque su responsabilidad se limita al dinero y no a los impuestos ni al documento comercial en sí. Reacciona de forma asíncrona (Eventual Consistency) a los eventos de ventas para generar las deudas de los clientes, y permite registrar cobros contra esas deudas.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Caja / Cuenta | Destino físico o lógico del dinero (Caja Efectivo, Cuenta Corriente Banco Santander). |
| Caja principal | La caja del uso diario: a la que el punto de venta acredita los cobros sin preguntar. A lo más una por negocio. |
| Categoría de caja | Para qué se usa una cuenta (Mostrador, Caja chica, Reserva, o la que el negocio invente). Es organización, no contabilidad. |
| Cobro | Ingreso de dinero a una caja asociado a un documento de venta. Agregado. |
| Pago | Egreso de dinero asociado a un documento de compra/gasto. |
| Cuenta Corriente Cliente | El balance deudor o acreedor de un cliente específico. Entidad. |
| Cierre de Caja | Proceso de arqueo que congela los movimientos de una caja hasta ese instante. |
| Arqueo | Lo que se movió desde la apertura, separando el EFECTIVO del resto: es lo que hay que contar en el cajón. |
| Billetaje | El conteo del cajón corte por corte (3 de $10.000, 8 de $500). Opcional. |
| Levantar plata | Sacar el excedente del cajón a otra cuenta del negocio (banco, caja fuerte). Nunca "a la nada". |
| Fondo fijo | Con cuánto tiene que quedar el cajón al cerrar: el sencillo para dar vuelto mañana. |
| Tope de efectivo | Cuánta plata es demasiada para tener en el mostrador. Al pasarlo, el sistema avisa. |
| Descuadre | `saldoFinal − (saldoInicial + cobros − egresos)`. Cero cuadra, negativo faltó, positivo sobró. |
| Clave de admin | La autorización de supervisor: la clave de CUALQUIER administrador activo, tipeada sobre la sesión que sea. |

## Agregados y entidades

```
Cuenta (AggregateRoot)              tabla: tesoreria_cajas
├─ nombre: string
├─ tipo: TipoCuenta ('caja' | 'banco' | 'billetera_digital')
├─ saldo: Money
├─ activa: boolean
├─ esPrincipal: boolean             ← a lo más una true por tenant (RN-20)
├─ categoriaId: UniqueEntityId|null ← para qué se usa; null = sin categorizar
├─ fondoFijo: Money | null          ← con cuánto queda al cerrar; null = no lo usa (RN-29)
└─ topeDeEfectivo: Money | null     ← desde cuánto avisar; null = sin aviso (RN-29)

CategoriaDeCaja (AggregateRoot)     tabla: tesoreria_categorias_caja
├─ nombre: string                   ← único en el tenant, sin distinguir mayúsculas (RN-31)
└─ predefinida: boolean             ← las del sistema: no se eliminan (RN-33)

CierreCaja (AggregateRoot)          tabla: tesoreria_cierres_caja
├─ cuentaId: UniqueEntityId
├─ fecha: Date                      ← la APERTURA (no el cierre)
├─ estado: EstadoCierreCaja ('abierto' | 'cerrado')
├─ saldoAlAbrir: Money | null       ← foto congelada al abrir (RN-21); null en cierres viejos
├─ resumen: ResumenCierre | null    ← congelado al cerrar
├─ billetaje: Billetaje | null      ← conteo por cortes, si se hizo
└─ cerradoEn: Date | null

CuentaCorrienteCliente (AggregateRoot)
├─ clienteId: UniqueEntityId (ref a Clientes)
├─ saldoDeudor: Money
└─ movimientos: MovimientoCtaCte[] (virtual)

MovimientoCtaCte (Entity inmutable)
├─ cuentaCorrienteId: UniqueEntityId
├─ tipo: 'cargo' | 'abono'
├─ monto: Money
├─ origen: 'venta' | 'nc' | 'nd' | 'cobro' | 'anulacion'
├─ referenciaId: string (id del comprobante, NC, ND o Cobro)
└─ fecha: Date

Cobro (AggregateRoot)
├─ cuentaDestinoId: UniqueEntityId
├─ clienteId: UniqueEntityId
├─ imputaciones: ImputacionCobro[]
├─ medioPago: MedioPago ('efectivo' | 'debito' | 'credito' | 'transferencia' | 'cheque')
├─ fecha: Date
├─ estado: EstadoCobro ('borrador' | 'pagado' | 'anulado')
└─ pagoConMaquina: PagoConMaquina | null ← intento, autorización, marca y últimos 4 (RN-37)
```

**Trazabilidad de infraestructura (NO vive en el agregado, se estampa en el mapper
desde `UsuarioContext`/`SucursalContext`):** `tesoreria_cierres_caja.usuario_id`
es quién ABRIÓ y `usuario_cierre_id` quién CERRÓ — son distintos cuando hay
cambio de turno, y por eso el mapper solo escribe el segundo al guardar un
cierre ya cerrado (si escribiera los dos, el del turno siguiente pisaría al que
abrió). Mismo criterio que `comprobantes_venta.usuario_id` en `ventas`.

## Invariantes y reglas de negocio

- **RN-01** — **Kardex de Cta. Cte.**: Toda alteración al `saldoDeudor` genera un `MovimientoCtaCte` inmutable.
- **RN-02** — **Único punto de mutación del saldo**: `Cuenta.aplicarMovimiento`. No hay setter y cada movimiento exige concepto.
- **RN-05** — **Cajas No Negativas**: Una caja en efectivo no puede tener saldo negativo. Una cuenta de banco podría (línea de crédito).
- **RN-10** — **Cobro Anulado**: Un cobro puede anularse, lo que revierte el dinero de la caja y re-aumenta el saldo deudor del cliente.
- **RN-10c** — **El cobro es de una cuenta del negocio y de una venta del cliente** (revisión del 28-11). Antes de guardar nada, `RegistrarCobroUseCase` exige que la cuenta de destino elegida a mano exista en el negocio (de este local o del negocio entero) y esté activa (`CUENTA_NO_ENCONTRADA`, `CUENTA_INACTIVA`), y que cada venta imputada exista y sea del cliente del cobro; la nota de débito, por el cliente de su venta (`VENTA_DEL_COBRO_NO_ENCONTRADA`). Con una venta inventada y "por transferencia", `POST /cobros` le bajaba la deuda a cualquiera sin clave; con una cuenta ajena, el cobro quedaba "pagado" sin que la plata entrara a ninguna caja. El fallo definitivo del buzón ante la cuenta apagada (`AplicarCobroAtomicoStore`) sigue como resguardo para la cuenta que se apaga entre el cobro y su ida.
- **RN-15** — **Una caja abierta por cuenta**: no se abre una segunda mientras haya una sin cerrar.
- **RN-16** — **El cierre es inmutable**: cerrar dos veces lanza `CierreYaCerradoException`. Un día cerrado no se reabre.
- **RN-15b** — **Un turno abierto por LOCAL, y reabrir no es la excepción.** El turno que
  nace de una reapertura exige local resoluble: el del cierre original, o —si es de los
  legados, anteriores a que la apertura lo estampara— el de su CAJA. Sin ninguno de los
  dos se rechaza (`CierreSinLocalException`) en vez de dejarlo nacer con `sucursal_id`
  NULL: esa fila es invisible para el índice único parcial por local y podría convivir
  con otro turno abierto del mismo local. La comprobación "¿hay turno vivo en este
  local?" se repite DENTRO de la transacción de la reapertura (la misma consulta de la
  apertura, con el join que resuelve el local por la caja), porque el caso de uso solo
  pregunta por CUENTA.
- **RN-17** — **El resumen llega calculado**: el agregado `CierreCaja` no re-agrega nada, solo congela. Cobros/egresos/ventas son magnitudes no negativas; los saldos sí pueden ser negativos.

### El cuadre lo calcula el SERVIDOR (RN-21 a RN-24)

- **RN-21** — **La apertura congela el saldo** (`saldoAlAbrir`). Es la base de todo el arqueo posterior. Los cierres anteriores a esta columna reconstruyen el saldo inicial restando el kardex del saldo actual — camino de compatibilidad, no el normal.
- **RN-22** — **Un solo cálculo del arqueo**: `ArqueoDeCajaPort` es la ÚNICA fuente. El arqueo en vivo (`GET /cierre-caja/:id/arqueo`) y el que se graba al cerrar salen de la misma llamada, así lo que el cajero vio y lo que quedó escrito no pueden diferir.
- **RN-23** — **Solo el efectivo se cuenta**: cobros y egresos del resumen son SOLO los de medio `efectivo` (o sin medio declarado: apertura, ajustes, lo anterior al dato). Lo que entró por tarjeta sube el saldo de la cuenta pero no deja billetes que contar; meterlo al esperado daba faltante por definición.
- **RN-23b** — **La devolución a la tarjeta resta de la tarjeta del turno** (S61, 12-11-2026). La nota de crédito o la anulación devuelta a la tarjeta (`nota-credito:%` o `anulacion-venta:%`, medio `debito` o `credito`, egreso) baja lo esperado en tarjeta del turno en que se anuló en la máquina, que es el voucher donde sale. No cuenta como cobro. Lo mismo en el detalle del cierre (va en la lista, en negativo, con `devolucion: true`, y no cuenta como operación) y en la conciliación, mensual y día por día. Antes la venta devuelta seguía como cobro vivo y cada devolución salía al cerrar como un faltante de tarjeta. El fragmento SQL es `ES_DEVOLUCION_A_LA_TARJETA`.
- **RN-24** — **El cierre recibe UN dato del cajero**: lo contado. Todo lo demás lo calcula el servidor. Si viene billetaje, tiene que sumar EXACTO lo declarado o el cierre se rechaza entero (`BilletajeInvalidoException`): si el conteo dice otra cosa que el total, uno de los dos está mal.
- **RN-24f** — **El aviso de caja sin cerrar y la foto del voucher** (29-11-2026). El recordatorio avisa una hora después de la hora de cierre del local, contada desde que se abrió ese turno (el día de la apertura, o el siguiente si a esa hora ya había pasado la de cierre); el local sin hora de cierre no recibe aviso, como antes. La foto del voucher se reemplaza mientras el turno está abierto; con el cierre ya cerrado solo entra la primera (`FOTO_DE_VOUCHER_YA_GUARDADA`).
- **RN-24d** — **Anotar recargas es de Vender** (29-11-2026): `GET /servicios-terceros` y `POST /servicios-terceros/:id/operaciones` entran con Recargas o con Vender, siempre que el negocio tenga Recargas encendido (`MODULO_APAGADO` si no). Crear y corregir servicios, apagarlos, ver lo que se le debe a cada compañía, el resumen y pagarle siguen solo con Recargas. La `comision` a mano al anotar también: si quien anota no es administrador ni tiene Recargas, se ignora y se usa la del servicio (hallazgo 2.3 del ciclo del 01-12).
- **RN-24c** — **Devolver cascos sin compra** (29-11-2026): `POST /cuentas/:id/devoluciones-de-garantia` saca del cajón la garantía de N cascos que el cliente trae sin comprar, al depósito del envase del producto (lo pone el servidor). Es una salida de efectivo del turno abierto con su propio concepto ("Devolución de garantía: 6 cascos de …") y referencia `garantia-envase:{clave}`, no un retiro; queda en la bitácora (`caja.garantia-devuelta`). Solo con Envases encendido.
- **RN-24b** — **Lo que se lleva al cerrar no se pierde** (revisión del 28-11). Con `dejaEnCajon`, lo contado menos lo que queda es un retiro: queda escrito en el cierre (`retiro_al_cerrar`) y se anota como movimiento `retiro-al-cerrar:{cierreId}` después de grabar el cierre. Si ese movimiento falla, la apertura siguiente lo asienta con la misma referencia antes de comparar lo contado, igual que el descuadre: sin esto, todo lo que se llevó salía como "faltó al abrir". Reabrir el cierre lo deshace (`anula-retiro-al-cerrar:{cierreId}`), porque el retiro cae dentro del tramo que el turno reabierto vuelve a contar.
- **RN-24e** — **El cierre dice lo que no quedó anotado** (29-11-2026). El descuadre y el retiro al cerrar se anotan después de grabar el cierre, con su propio candado. Si alguno falla, el cierre no se deshace (la apertura siguiente los asienta, RN-24b), pero la respuesta lo dice en `avisos`, en palabras para el cajero, y la pantalla lo muestra. Antes fallaban en silencio.

### Acciones de dueño sobre las cuentas (RN-20, RN-25)

- **RN-20** — **A lo más una caja principal por tenant**, y solo de tipo `caja`. Marcar una desmarca la anterior en la misma pasada; desactivar una cuenta le suelta la marca. Sin ninguna marcada, el punto de venta cae a la primera caja activa (comportamiento histórico).
- **RN-25** — **Eliminar es DESACTIVAR**, nunca borrar: el kardex y los cierres de esa cuenta son historia contable. Exige saldo $0 (`CuentaConSaldoException`): la plata se retira o transfiere antes, no se evapora con la cuenta.
- **RN-26** — **La autorización es la CLAVE DE UN ADMIN activo, no el rol de la sesión.** Eliminar una cuenta y elegir la principal exigen una clave que pertenezca a algún administrador activo del negocio, tipeada de nuevo sobre la sesión que sea.
  - **Por qué NO va detrás de `AdminGuard`**: en el mostrador el que está logueado es el cajero. Con un guard de rol habría que cerrar su sesión, entrar como jefe, hacer la acción y volver a entrar — nadie hace eso, y el que lo hace deja la sesión del jefe abierta en el mesón. Así el jefe se acerca, tipea su clave sobre la pantalla del cajero y listo.
  - **Por qué se pide igual teniendo sesión**: una pantalla de mostrador queda sola a cada rato; el botón está a un clic.
  - **La clave mala responde 409, no 401**: la sesión está bien, lo que está mal es un dato del formulario. Con 401 el cliente cierra la sesión y equivocarse al tipear te echaría del sistema.
  - Un admin **desactivado** no autoriza nada: desactivarlo le corta también esto.
- **RN-26b** — **Lo que decide adónde va la plata es del administrador** (auditoría del 12-11): el mapa de a qué cuenta entra cada medio (`PUT /cuentas/destino-por-medio`), crear una cuenta (con o sin saldo inicial), reactivarla y los topes del cajón van detrás de `AdminGuard` y quedan en la bitácora (`caja.destino-por-medio`, `caja.cuenta-creada`, `caja.cuenta-activada`, `caja.topes`). Con solo el permiso de Caja, un cajero mandaba el efectivo a otra cuenta o inventaba una cuenta con saldo, sin rastro. A diferencia de RN-26 no se pide la clave sobre la sesión del cajero: es configuración de una vez, no algo del mostrador.

### Levantar plata y los topes del cajón (RN-27 a RN-29)

- **RN-27** — **Levantar plata es una TRANSFERENCIA, siempre con cuenta destino.** No existe "sacar y ya": así la plata nunca sale del sistema, se sigue viendo y el arqueo de mañana cuadra. Si el dueño se la lleva a la casa, crea una cuenta "Caja fuerte" y la transfiere ahí. Un egreso sin destino haría desaparecer plata con un clic, y esa es justo la operación que no queremos fácil.
  - **NO pide clave** (a diferencia de eliminar o elegir principal): nada se puede perder ni ocultar —queda trazado con quién y cuándo— y ponerle un trámite a la acción que PROTEGE la plata empujaría al cajero a dejarla en el cajón.
  - Los dos movimientos llevan `medioPago: efectivo`: sale efectivo del cajón, y sin esa marca el cierre daría faltante por todo lo levantado.
  - El saldo se valida DENTRO del lock (no antes): afuera, entre el chequeo y la escritura, cabe una venta que cambie el saldo.
  - Idempotente por `claveDeLevantada`: el doble clic del cajero levanta una sola vez.
- **RN-28** — **Los dos movimientos se commitean juntos o no se escribe ninguno** (`CuentaRepository.transferirAtomico`). Si fueran dos llamadas sueltas y el proceso muere en el medio, la plata sale de la caja y no llega al banco: no es un descuadre explicable, es plata que el sistema dice que no existe en ninguna parte.
  - **Los locks se toman ORDENADOS POR ID**, no en el orden de los argumentos. Dos levantadas cruzadas (A→B y B→A a la vez) tomarían una cuenta cada una y se esperarían para siempre; ordenadas, la segunda espera a la primera y las dos terminan. Lo cubre un e2e con `Promise.all` contra Postgres — el doble en memoria no puede probarlo.
- **RN-29** — **Fondo fijo y tope son referencias, no reglas**: no mueven un peso ni bloquean nada. El arqueo devuelve `sugerenciaDeLevantada` (lo que sobra del fondo fijo, 0 si no hay) y `hayDemasiadoEfectivo` (pasó el tope). Ninguno puede ser negativo. `null` apaga cada uno por separado; en el DTO, campo ausente = no se toca, `null` = se apaga.
- **RN-29b** — **El redondeo del efectivo es uno por venta cobrada en efectivo** (auditoría del 12-11). `POST /cuentas/:id/redondeos` lo manda el cajero, con un tope de $5 por llamada; la referencia tiene que ser `redondeo:{ventaId}` y esa venta tener un cobro pagado en efectivo (`REDONDEO_SIN_VENTA_EN_EFECTIVO` si no). Con una referencia inventada cada vez, el tope por llamada no frenaba nada: dos mil llamadas eran $10.000 menos esperados en el cajón. Repetir la misma referencia sigue sin anotar otro. La caja instalada lo anota por dentro, después de registrar sus cobros.

### El abono de tarjeta y su reclamo (RN-36)

- **RN-36** — **Un reclamo de abono vivo no se retoma; uno muerto sí.** La clave del
  abono de Transbank se reclama antes de mover plata (fila `'en-curso'` en
  `tesoreria_abonos_tarjeta`), y ese reclamo tiene HORA (`reclamado_en`).
  - **Vivo** (menos de `RECLAMO_DE_ABONO_VIVO_SEG`, 60 s): el que llega segundo recibe
    "ya se está registrando en otra pantalla". Es el duplicado más común —el segundo
    toque del doble clic, con el claim del primero ya commiteado y visible— y antes
    entraba por la puerta de "retomar lo que quedó a medias", corriendo el flujo
    entero en paralelo con el dueño.
  - **Muerto** (más viejo que eso): se retoma con un UPDATE condicional que además
    refresca la hora, así dos rezagados no lo retoman los dos. Retomar es inocuo:
    cada paso es idempotente por la clave.
  - **Soltar el reclamo exige el id propio.** El `liberar` por (negocio, clave) a secas
    borraba el reclamo VIVO de otro request y dejaba la clave libre para que un tercero
    arrancara en paralelo con él.
  - **El listado de conciliación no muestra reclamos sin plata.** Un `'en-curso'` cuya
    transferencia nunca entró es el rastro de un intento caído —y si la clave la sorteó
    el servidor, nadie puede completarlo—: listarlo ponía un abono fantasma con monto
    en la conciliación. Los `'en-curso'` que SÍ movieron plata se siguen mostrando, con
    su clave, porque son trabajo pendiente de verdad.

### El cobro que aprobó la máquina (RN-37)

- **RN-37** — **El cobro de la máquina integrada sabe de qué intento salió.** Cuando la
  máquina aprueba, la política del cobro integrado (`pagos`) registra el cobro con clave
  `pagopos:{intentoId}` y le deja `pagoConMaquina`: el intento, la autorización, la marca
  y los últimos 4 que informó la máquina. Es lo que va al papel y lo que el cierre puede
  cruzar exacto contra los intentos.
  - **Por HTTP no entra**: el DTO de `POST /cobros` no lo declara, así que nadie hace pasar
    un cobro digitado por uno de la máquina. Los cobros a mano quedan con los cuatro en NULL.
  - **Nunca frena el cobro**: la plata ya se cobró en la máquina. Unos últimos 4 que no son
    cuatro dígitos se descartan y un texto más largo que su columna se corta; lanzar ahí
    dejaría la venta cobrada sin entrar a la caja.
  - `GET /cobros/:id` devuelve `intentoPosId`, `autorizacion`, `marca` y `ultimos4`.
### La devolución sale por donde salió la plata (RN-37)

- **RN-37** — **Una nota de crédito devuelve la plata por el camino que dice su `formaDevolucion`, y nunca por dos.**
  - `efectivo`: egreso en la **caja del local de la venta**, anotado con medio `efectivo`. No en la primera caja activa del negocio: desde el consolidado esa podía ser la de otro local.
  - `tarjeta`: se anuló el cobro en la máquina. Egreso en la **cuenta donde entró el cobro con tarjeta** de esa venta, anotado con su medio (`debito` o `credito`), así que el cajón no se toca. Antes salía del cajón: el negocio que manda la tarjeta a "Transbank por cobrar" quedaba con el cajón descuadrado y la cuenta de tarjeta intacta (A8 del PRD del cobro integrado).
  - `a_favor`: no sale plata; abono en la cuenta corriente del cliente.
  - La cuenta la elige `ResolverCuentaDeDevolucionUseCase`, parado en el local de la venta: (1) la cuenta del cobro de la venta con ese medio, si sigue activa; si la venta se cobró en varias, **la primera**, porque la devolución se hace en una sola máquina y a una sola tarjeta; (2) la cuenta configurada para ese medio en el local (C1); (3) solo para el efectivo, la caja principal o cualquier caja del local. El efectivo sale siempre de una cuenta de tipo `caja`; la tarjeta nunca cae al cajón. Sin cuenta, se avisa en el log y no se inventa.
  - El medio de la salida es lo que mantiene honesto el arqueo en el negocio con todo en una sola caja: la devolución a la tarjeta baja el saldo, pero no lo que hay que contar (RN-23).
  - Idempotente por la referencia `nota-credito:{id}`, igual para las dos formas que mueven plata.
  - **En plata sale solo lo que entró por esa venta** (P8, 12-11-2026): en `efectivo`, hasta lo cobrado de la venta por cualquier medio menos lo que ya se le devolvió en plata (otras notas, la anulación); en `tarjeta`, además, hasta lo cobrado con tarjeta menos lo ya devuelto a la tarjeta (`plataQueSePuedeDevolver`). El resto de la nota va a la cuenta corriente como si fuera `a_favor`: rebaja la deuda y, si sobra, queda a favor. Una venta fiada o nunca cobrada devuelta en efectivo ya no saca billetes del cajón ni lo deja en negativo, y el cliente deja de deber lo que devolvió. La plata ya devuelta se lee de los movimientos de caja de las notas de la venta (`VentaDevueltaPort.devolucionesDe`).

### Descuadre por persona (RN-35)

- **RN-35** — El descuadre acumulado se agrupa por quien **CERRÓ** (`usuario_cierre_id`), de los últimos N días. No está guardado como columna: se deriva del resumen congelado. Los cierres sin usuario quedan fuera (son anteriores a que se guardara el dato, y meterlos como "sin nombre" inventaría una persona). El usuario borrado también queda fuera, en vez de mostrarse como un uuid.
  - **Es un dato para conversar, no una acusación**: por eso la respuesta incluye cuántos cierres CUADRARON, no solo el faltante.

### Categorías de caja (RN-30 a RN-34)

- **RN-30** — El nombre es obligatorio, sin espacios de relleno (`NombreCategoriaVacioException`).
- **RN-31** — **Nombre único dentro del negocio**, sin distinguir mayúsculas: dos "delivery" en el selector solo confunden.
- **RN-32** — **Las predefinidas se siembran solas** la primera vez que el negocio pide sus categorías (`ListarCategoriasUseCase`): Mostrador, Caja chica, Reserva. NO se siembran por migración — las migraciones no saben de tenants, y cada negocio nuevo las necesita al llegar, no solo los que existían cuando corrió el script. Sembrar es idempotente.
- **RN-33** — **Las predefinidas no se eliminan** (`CategoriaPredefinidaException`): son el vocabulario común. Las propias sí.
- **RN-34** — **Eliminar una categoría DESVINCULA sus cuentas en la misma transacción**: quedan sin categoría, nunca apuntando a un id muerto. Es parte del contrato de `CategoriaDeCajaRepository.eliminar`, no del caller.
- Categorizar NO pide clave ni rol especial: es ordenar el mueble, no mover plata.

## Puertos (application)

| Puerto | Qué resuelve | Implementación |
|---|---|---|
| `ArqueoDeCajaPort` | Cuánto se movió una cuenta desde la apertura, separando efectivo, más las ventas del período | `ArqueoDeCajaQuery` (SQL de agregación) |
| `HistorialDeCierresPort` | Los cierres de una cuenta con los NOMBRES de quién abrió y cerró | `IdentidadHistorialDeCierresAdapter` (tesorería + identidad) |
| `ConfirmacionDeIdentidadPort` | ¿Esta clave es la de algún admin activo? | `IdentidadConfirmacionAdapter` → `VerificarClaveDeAdminUseCase` |
| `HistorialDeDescuadresPort` | Cómo viene cuadrando cada persona | `IdentidadDescuadresAdapter` (tesorería + identidad) |
| `AplicarCobroPort` | Aplicar el cobro de forma atómica | `AplicarCobroAtomicoStore` |
| `SaldoPendienteVentaPort` | Cuánto queda por cobrar de cada venta | `SaldoPendienteVentaQuery` |
| `VentaDevueltaPort` | El local y los cobros de una venta que se devuelve (RN-37) | `VentaDevueltaQuery` |
| `VentasSinCobroPort` | Las ventas al contado emitidas cuyo cobro no entró (RN-38) | `VentasSinCobroQuery` |

## Eventos de dominio (Emitidos)

| Evento | Payload | Consumidores |
|---|---|---|
| `cuenta.creada` | `aggregateId`, `nombre`, `tipo`, `saldoInicial` | - |
| `cuenta.movimiento_aplicado` | `aggregateId`, `delta`, `concepto`, `saldoResultante` | - |
| `cuenta.en_descubierto` | `aggregateId`, `saldo` | Notificaciones |
| `cobro.registrado` | `aggregateId`, `cuentaDestinoId`, `monto`, imputaciones | - |
| `cobro.anulado` | `aggregateId`, `cuentaDestinoId`, `monto` | - |
| `caja.cerrada` | `aggregateId`, `cuentaId`, `fecha` (día chileno), `cobros`, `egresos`, `ventasDelDia`, `saldoInicial`, `saldoFinal`, `descuadre` | Auditoría, Notificaciones (P9: aviso de descuadre) |

Las categorías NO emiten eventos: nadie fuera del módulo reacciona a que se cree una etiqueta.

## Eventos escuchados (Outbox Handlers)

Este módulo es un consumidor intensivo de eventos del Core para mantener las cuentas por cobrar sincronizadas:

| Evento Escuchado | Origen | Reacción |
|---|---|---|
| `cliente.creado` | `clientes` | Inicializa la `CuentaCorrienteCliente` en cero. |
| `comprobante.emitido` | `ventas` | Registra Cargo (+) en la Cta Cte del cliente. Aumenta deuda. |
| `comprobante.anulado` | `ventas` | Registra Abono (-) en la Cta Cte. Elimina deuda. La venta rechazada que se anula devolviendo en `efectivo` o `tarjeta` saca de la caja solo lo que se cobró de ella, con la misma regla de la nota de crédito (RN-37), y revierte en la Cta Cte la parte que no se cobró (#8, 12-11-2026), descontando lo que sus notas de crédito anteriores ya le devolvieron en plata o a su cuenta, aunque el SII las haya rechazado (hallazgo G, 30-11-2026). |
| `nota-credito.emitida`| `ventas` | Según `formaDevolucion` (RN-37): `efectivo` saca de la caja del local de la venta, `tarjeta` de la cuenta donde entró el cobro con tarjeta, `a_favor` registra Abono (-) y rebaja la deuda. |
| `nota-debito.emitida` | `ventas` | Registra Cargo (+). Aumenta deuda por recargos. |
| `compra.pagada` | `compras` | Descuenta el saldo de la caja con que se pagó (`OnCompraPagadaHandler`), con su medio de pago: una transferencia no sale del cajón. |
| `gasto.registrado` | `compras` | Descuenta el saldo de la caja con que se pagó el gasto (`OnGastoRegistradoHandler`). |
| `gasto.anulado` | `compras` | Repone el monto en la caja (`OnGastoAnuladoHandler`) con el medio con que se pagó el gasto (lo pagado con tarjeta no vuelve al cajón); `compra.anulada` NO se escucha — el dominio de `compras` solo permite anular facturas pendientes, nunca una ya pagada, así que no hay saldo que revertir por ese evento. |

## Casos de uso

**Cuentas**
- **Crear Cuenta** (`POST /cuentas`) — nace en $0; el saldo inicial entra como movimiento con su fila de kardex.
- **Listar activas / Consultar** (`GET /cuentas`, `GET /cuentas/:id`) — resuelven la categoría a `{id, nombre}` para la pantalla.
- **Aplicar movimiento** (`POST /cuentas/:id/movimientos`, solo el administrador: sin motivo, turno ni anulación) e **historial** (`GET /cuentas/:id/movimientos`).
- **Elegir principal** (`PATCH /cuentas/:id/principal`) — clave de admin (RN-26).
- **Eliminar** (`POST /cuentas/:id/eliminacion`) — clave de admin, exige saldo $0 (RN-25).
- **Cambiar categoría** (`PATCH /cuentas/:id/categoria`) — `categoriaId: null` la quita.
- **Levantar plata** (`POST /cuentas/:id/levantadas`) — transferencia atómica a otra cuenta (RN-27, RN-28).
- **Topes del cajón** (`PATCH /cuentas/:id/topes`) — fondo fijo y tope de efectivo (RN-29).

**Categorías de caja**
- **Listar** (`GET /categorias-de-caja`) — siembra las predefinidas la primera vez (RN-32).
- **Crear** (`POST /categorias-de-caja`) — nombre único (RN-31).
- **Eliminar** (`DELETE /categorias-de-caja/:id`) — solo propias; desvincula sus cuentas (RN-33, RN-34).

**Caja del día**
- **Abrir** (`POST /cierre-caja`) — congela `saldoAlAbrir` y quién abrió.
- **Arqueo en vivo** (`GET /cierre-caja/:id/arqueo`) — el cuadre calculado en el servidor.
- **Cerrar** (`PATCH /cierre-caja/:id/cerrar`) — recibe `contado` y opcionalmente `billetaje`.
- **Caja abierta** (`GET /cierre-caja/abierta?cuentaId=`) e **historial** (`GET /cierre-caja?cuentaId=`).
- **Descuadre por persona** (`GET /cierre-caja/descuadre-por-persona?dias=`) — RN-35.

**Cobros y cuentas corrientes**
- **Registrar / Anular Cobro**: mueve el saldo de la caja y registra el movimiento en la Cta Cte del cliente.
  - `POST /cobros` acepta `claveIdempotencia`: dos llamadas con la misma clave son EL MISMO cobro
    (índice único parcial `UQ_tesoreria_cobros_tenant_clave`; el reintento devuelve el que ya estaba).
    **Y devuelve su ESTADO** (P5): un cobro que alguien anuló entre el intento y su reintento
    responde 409 `COBRO_ANULADO`, no 200. "La segunda llamada devuelve la primera" se cumplía al
    pie de la letra con un objeto que ya no representaba un cobro vigente, y la pantalla del
    cajero daba por hecho un cobro anulado y con la plata revertida.
  - Al guardar un cobro pagado, "no imputar más de lo que la venta debe" se recomprueba DENTRO de la
    transacción, bajo advisory lock por venta: dos cobros paralelos sobre la misma venta terminan
    uno adentro y el otro con `IMPUTACION_EXCEDE_PENDIENTE`. La base además garantiza RN-08 con el
    único `(cobro, venta)`.
  - Registrar y anular son ATÓMICOS los dos: `AplicarCobroPort.aplicar` / `.revertir` escriben caja
    y cta cte en una transacción. Una cuenta destino inexistente o apagada lanza con
    `ErrorDefinitivoDeEvento` en la cadena de `cause`: el buzón fracasa la fila al primer intento y
    avisa (la mecánica del incidente del 23-08 dejó de ser representable).
  - **RN-10b — No se devuelve plata que nunca entró.** `revertir` comprueba PRIMERO que la
    IDA (`cobro:{cobroId}`) esté en el kardex de alguna caja. Un cobro 'pagado' con su
    `cobro.registrado` FRACASADO no movió un peso: revertirlo debitaba la caja por plata que
    jamás entró y volvía a cargar la deuda, así que el cliente terminaba debiendo el doble
    y la caja corta — en silencio y para siempre. El error de "ida ausente" es TRANSITORIO a
    propósito: si la ida solo venía atrasada, la reentrega la encuentra y la reversa procede;
    si nunca va a llegar, la anulación agota intentos y cae a fracasados JUNTO a su ida, que
    es el par que hay que mirar. Las anulaciones a medias anteriores a este cambio pasan sin
    ruido: su ida sí existe.
- **RN-38 — Las ventas al contado emitidas sin cobro las sabe el servidor** (`VentasSinCobroController`,
  28-11-2026). Vender y cobrar son dos pedidos: si el segundo se pierde, la venta queda emitida y su
  plata fuera de la caja. Antes eso vivía solo en el navegador que vendió y se borraba sin rastro.
  - `GET /ventas-sin-cobro`: las ventas `contado` emitidas (o congeladas) del local de la sesión cuyo
    cargo en cuenta corriente no está cubierto por cobros PAGADOS. Sin fiado ni `sin_costo`, sin las
    que tienen nota de crédito emitida. Trae lo que falta, quién vendió y si es del turno abierto.
  - Tampoco las que se cobran por otro camino (hallazgo A de la revisión del 30-11): la factura de
    una guía (`remito_origen_id`), cuya plata entra al rendir la ruta, y la venta de un pedido cuya
    parada quedó entregada con cobro en una ruta todavía sin cerrar, porque ese cobro se le imputa
    al rendir. Rendida la ruta, lo que quedó sin cobrar aparece. La parada "no estaba", "rechazó",
    sin cobro o por entregar no esconde nada: no trae plata al rendir (1.3 del ciclo del 01-12).
  - El cierre de caja la hace valer (02-12-2026): `PATCH /cierre-caja/:id/cerrar` con ventas del
    turno que esperan cobro (`delTurnoAbierto` y sin constancia de anulación, en el local del turno)
    contesta 409 `HAY_VENTAS_SIN_COBRO` con `cantidad`, `pendiente` y `puedeCerrarIgual`, antes de
    tocar nada. Un administrador puede cerrar igual con `cerrarConVentasSinCobro: true`: la respuesta
    trae `cerradaConVentasSinCobro` y la bitácora anota `caja.cerrada-con-ventas-sin-cobro`. Antes lo
    frenaba solo la pantalla, y por la API o una pantalla vieja se cerraba igual.
  - Sale de la bandeja de una de dos maneras, y las dos quedan anotadas:
    - `POST /ventas-sin-cobro/:id/cobro` (medio y clave de intento): el cobro de siempre
      (`RegistrarCobroUseCase`), con el cliente de la venta y lo que le falta según el servidor.
    - `POST /ventas-sin-cobro/:id/anulacion` (clave de admin y motivo): la constancia de que no se
      cobró y se anula con nota de crédito. Es la fila de la bitácora (`venta-sin-cobro.se-anula`,
      una por venta). La venta sigue listada, marcada, hasta que la nota se emite; ya no cuenta como
      plata esperada.
    - `POST /ventas-sin-cobro/:id/cobrada-en-su-dia` (clave de admin y motivo, 29-11-2026): para la
      venta de un turno ya cerrado cuya plata entró ese día (y se contó en ese cierre). Abona lo que le
      falta en la cuenta corriente de su cliente (origen `ajuste`, referencia `en-su-dia:{venta}`) sin
      tocar ninguna caja ni ningún cierre, y queda en la bitácora (`venta-sin-cobro.cobrada-en-su-dia`).
      La del turno abierto se rechaza (`VENTA_SIN_COBRO_DEL_TURNO_ABIERTO`): si se cobró hoy, se
      registra el cobro. Ese abono cuenta como cobrado en la bandeja y en el saldo pendiente de la venta.
- **La libreta es de Fiado** (29-11-2026): `CuentaCorrienteController` pide el módulo `cuenta_corriente`, ya no `cuenta_corriente` o `tesoreria`. El permiso de Caja solo no abre la libreta, y con Fiado apagado en el negocio no la usa nadie. Cobrar la libreta lo sigue haciendo quien tiene Fiado.
- **Consultar / Abonar Cuenta Corriente (manual)**: `CuentaCorrienteController`
  (`GET /cuentas-corrientes/:clienteId`, `POST /cuentas-corrientes/:clienteId/abonos`).
  - **Cobrar la libreta** (`POST /:clienteId/pagos`) pasa por el MISMO store atómico del cobro y
    acepta `claveIdempotencia`; **cargar la deuda del cuaderno** (`POST /:clienteId/cargos`) también
    lleva clave. El doble toque ya no duplica ni la deuda ni la caja.
  - **Lo que nadie coteja pide la clave de un admin** (12-11-2026, S18): la rebaja (sin medio ni
    cuenta), el pago por transferencia o cheque, y la cuenta elegida a mano (`cuentaId`). El
    efectivo se coteja al contar el cajón y la tarjeta contra el depósito de la máquina; la
    transferencia, no: anotarla bajaba la deuda y subía el banco con plata que nunca llegó. Lo que
    pide clave queda en la bitácora (`fiado.rebaja` o `fiado.pago-con-clave`, con medio y monto).
  - La idempotencia del kardex es POR CUENTA (`(tenant, cuenta, referencia)` único): dos clientes
    distintos con la misma referencia de recibo reciben cada uno su movimiento.
- **Cupo de fiado** (`CuentaCorrienteClienteRepository.consumirCupoDeFiado`): el tope se CONSUME
  bajo el candado de la fila de la cuenta — la verificación aprobada deja una reserva en
  `tesoreria_reservas_fiado` que el cargo de la venta consume al aterrizar; la huérfana expira sola.
  Dos ventas fiadas simultáneas ya no se pasan del tope juntas.
  - **LA RESERVA ES DE SU VENTA** (`comprobante_id`, único parcial). Borrarla por (cuenta, monto,
    la más vieja) parecía inofensivo y no lo era: el cargo que llega tarde —su reserva venció y
    otra verificación la purgó— se llevaba la reserva VIVA de otra venta del mismo monto, y en
    una botillería los montos repetidos son la norma. Esa otra venta quedaba sin respaldo y una
    tercera pasaba el tope: la doble aprobación que la reserva vino a cerrar, reabierta en cadena.
    El match por monto queda solo como respaldo para las reservas anteriores a la columna.
  - **Verificar el cupo ESCRIBE**, así que el reintento de una emisión no lo repite: la reserva
    lleva el id del comprobante e insertar es `ON CONFLICT DO NOTHING`, y `EmitirComprobante`
    ni siquiera verifica si el documento ya tiene correlativo. Antes, el doble Cobrar sobre una
    venta fiada dejaba una segunda reserva que ningún cargo iba a consumir (cupo estrangulado 10
    minutos) o rebotaba con "tope superado" pidiendo el número que ya salió impreso.

## Notas de implementación

- `Cuenta` (caja) solo persiste el saldo actual (RN-02): no tiene un kardex
  propio como `CuentaCorrienteCliente`. `MovimientoCuenta` (tabla
  `tesoreria_movimientos_caja`) es un registro de trazabilidad APARTE del
  agregado que `AplicarMovimientoCuentaUseCase` usa para dar idempotencia por
  `referenciaId` a los handlers de eventos (mismo mecanismo que
  `MovimientoStock.referenciaId` en `inventario`).
- **`ArqueoDeCajaQuery` replica en SQL la matemática de `TotalesComprobante`**
  (ventas): por línea, la bruta aporta `round(bruto × cantidad) − descuento` y
  la neta `round(precio × cantidad)`; el IVA de las netas gravadas se agrega POR
  DOCUMENTO como `round(19% de su suma)`. **Si esa cuenta cambia en `ventas`,
  hay que tocarla acá también.** No se puede llamar al módulo de ventas directo:
  `ventas` IMPORTA `tesoreria` (por el medio de pago del detalle), así que
  importarlo de vuelta arma el ciclo.
- El arqueo lee los MOVIMIENTOS sin filtrar por local (la cuenta es una sola y
  su cajón también) pero las VENTAS sí respetan el local activo: el que cierra
  la caja del local A no tiene por qué ver las ventas del B en su resumen.
- `CierreCaja.fechaIso` usa `diaChileno`: el que cierra a las 21:00 vería su
  cierre fechado mañana si se sacara el día con `toISOString()` (UTC).
- Los filtros `desde`/`hasta` del historial de cierres y de lo vendido con
  tarjeta en la conciliación son **días chilenos**: van de las 00:00 a las
  23:59:59.999 hora de Chile (`inicioDelDiaChileno` / `finDelDiaChileno`), no
  de la zona del servidor. Producción corre en UTC: con la zona del servidor,
  lo cobrado o cerrado después de las 20:00 caía en el día siguiente.

## Decisiones consolidadas

- **Clasificación Soporte**: Tesorería se mantiene como módulo de Soporte (no pertenece al Core puro porque no dicta reglas de negocio sobre la generación del ingreso, solo administra la cobranza y custodia).
- **Dependencias Cruzadas**: Las fuertes dependencias con `ventas` se manejan puramente de forma asíncrona mediante el bus de eventos (`comprobante.emitido` -> Cargo en Cta Cte). Esto previene que una falla en la capa de pagos/cajas impida la facturación (Core).
- **Import de `identidad`**: tesorería lo importa por DOS lecturas, ambas por puerto y sin ciclo (identidad no importa tesorería): los nombres de quién abrió/cerró cada caja, y la verificación de la clave de admin. Tesorería nunca ve un hash.
