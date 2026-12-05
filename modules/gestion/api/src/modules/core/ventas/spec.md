# Módulo ventas

> **Clasificación estratégica:** core — es lo que responde ante el SII. Un
> error acá no se arregla con otro despliegue: el documento ya tomó folio.

## Propósito

El corazón del sistema: comprobantes comerciales (boleta/factura), notas de crédito y notas de débito, con IVA chileno único del 19%. Modela el ciclo de vida completo de los documentos comerciales (borrador, emitida, congelada, rechazada, anulada) y garantiza la regla sagrada del negocio: **un documento emitido es inmutable**.

El vínculo fiscal con el SII vive en el módulo `fiscal`. Este módulo solo conoce el tipo comercial del documento, genera el SnapshotFiscal en el evento `comprobante.emitido` y reacciona al veredicto fiscal para congelar el documento (obteniendo el `folio` definitivo).

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Comprobante | Documento comercial de venta (Boleta o Factura). Agregado raíz. |
| Línea | Renglón del documento: descripción (snapshot), cantidad, precio y tasa de IVA. |
| Borrador | Documento en construcción: editable, sin número interno. |
| Emitir | Transición borrador → emitida: asigna el `correlativo`, prohíbe edición y publica el evento. |
| Congelada | Veredicto positivo: El SII lo aceptó. Se asigna el `folio` oficial tributario. Intocable. |
| Rechazada | Veredicto negativo: El SII lo rebotó. Intocable, habilitado para clonar. |
| Correlativo | Número **interno secuencial** por tipo de documento, asignado al emitir. |
| Folio | Número **tributario oficial**, asignado por el SII/CAF. Llega en el veredicto de aceptación. |
| Nota de crédito (NC) | Documento que revierte/descuenta contra una venta emitida. |
| Nota de débito (ND) | Documento para recargos: aumenta la deuda de una venta anterior. |
| CodRef | Código de referencia SII para NC/ND: 1 (anula), 2 (corrige texto), 3 (corrige montos). |

## Agregados y entidades

```
ComprobanteVenta (AggregateRoot)          NotaCredito / NotaDebito (AggregateRoots)
├─ tipoDocumento: TipoDocumentoVenta      ├─ comprobanteId: UniqueEntityId (ref a Comprobante)
├─ clienteId: UniqueEntityId              ├─ codRef: CodigoReferenciaSii (1, 2, o 3)
├─ fecha: Date                            ├─ motivo: string
├─ estado: EstadoComprobante              ├─ fecha: Date
├─ correlativo: number | null             ├─ estado: EstadoComprobante
├─ folio: number | null                   ├─ correlativo: number | null
├─ receptor: ReceptorFiscal | null        ├─ folio: number | null
└─ lineas: LineaVenta[]                   ├─ receptor: ReceptorFiscal | null
                                          └─ lineas: LineaVenta[]

LineaVenta (Entity hija compartida)
├─ productoId: UniqueEntityId | null
├─ descripcion: string (snapshot)
├─ cantidad: number
├─ precioUnitario: Money
└─ tasaIva: TasaIva
```

- **Ciclo de vida (5 estados):** `borrador → emitida → congelada | rechazada → anulada (solo desde borrador/rechazada)`.
- En `congelar(folio)`, el documento guarda su número oficial tributario.

## Value objects

| VO | Descripción |
|---|---|
| `TipoDocumentoVenta` | `boleta` \| `factura`. |
| `EstadoComprobante` | `borrador` \| `emitida` \| `congelada` \| `rechazada` \| `anulada`. |
| `TotalesComprobante` | `{ netoGravado, exento, iva, total }`. Derivados de las líneas. |
| `CodigoReferenciaSii`| `ANULA (1)`, `CORRIGE_TEXTO (2)`, `CORRIGE_MONTOS (3)`. |
| `ReceptorFiscal` | Foto inmutable al emitir: `{ rut, razonSocial, giro, direccion, comuna }`. `sirveParaFactura()` exige todos los campos para evitar rebotes del SII. Las NC/ND lo heredan. |

## Invariantes y reglas de negocio

- **RN-01 a RN-05** — Líneas válidas, cantidad > 0, precio ≥ 0, totales derivados.
- **RN-06** — **INMUTABILIDAD**: Documento EMITIDO, CONGELADO o RECHAZADO no puede mutar líneas.
- **RN-08** — **Dualidad Correlativo/Folio**: `correlativo` se asigna al `emitir` (control interno). `folio` se asigna al `congelar` (recibido desde fiscal).
- **RN-10** — **Anulación estricta:** Un documento congelado (DTE aceptado) NO se anula directamente; se revierte emitiendo una Nota de Crédito.
- **RN-11** — **NC/ND exigen `CodRef` y `motivo`**. `CodRef` determina el tipo de impacto tributario.
- **RN-12c** — **Una NC rechazada no devuelve dos veces** (S15, 12-11-2026). En el tope de RN-12, `yaAcreditado` suma toda nota que **ya devolvió** (`yaDevolvio`: tiene número), también la que el SII rechazó o se anuló después de emitirse: la plata y el stock ya salieron y nada los deshace. Y una NC no se copia: la rechazada responde `NOTA_CREDITO_RECHAZADA_NO_SE_COPIA`, porque la copia era otra nota y devolvía otra vez (y "a favor"). Se reintenta la MISMA nota: el reemitir de fiscal publica `dte.reemitido` y la nota vuelve a `emitida` (`VolverAEsperarAlSiiNotaCreditoUseCase`), sin mover nada de nuevo.
- **RN-12** — Tope de la NC: `total NC + yaAcreditado ≤ total original`. Validado por el dominio (el SII no lo valida por XSD, es regla de negocio).
- **RN-14** — **Receptor estricto para Facturas:** Para facturar se exige RUT, razón social, giro, dirección y comuna. `ventas` los obtiene de `clientes` al emitir. Boletas admiten Consumidor Final.
- **RN-12b** — **Sin folios de nota de crédito no se emite** (auditoría del 12-11-2026). Si el negocio emite al SII y no tiene un archivo de folios 61 vigente y con saldo, emitir la NC responde `NOTA_CREDITO_SIN_FOLIOS` y la nota queda en borrador: no toma número, no publica `nota-credito.emitida` y no se devuelve plata ni mercadería. El comprobante interno no va al SII y no lo necesita. Lo pregunta `FoliosDeNotaDeCreditoPort` (a fiscal), y `GET /notas-credito/folios` (`{ hayFolios }`) deja que la pantalla lo diga antes de devolver.
- **RN-15** — **Al Consumidor Final no se le fía** (29-11-2026). Una venta `credito` a nombre del Consumidor Final del negocio no se emite: 409 `FIADO_SIN_CLIENTE` ("Para fiar, elige un cliente."), antes del correlativo. No tiene tope que la frene y Fiado esconde su cuenta. Lo mismo vale para la caja instalada: sin pagos y sin cliente no sube.
- **RN-16** — **La venta sin costo la abre un administrador** (29-11-2026). `formaPago: 'sin_costo'` saca la mercadería sin esperar plata: `POST /ventas` la acepta si la sesión es de un administrador, o si trae `autorizacionDescuentoId` de `POST /mostrador/autorizar-descuento` por el 100 %, que se gasta en ese intento como la del tope del descuento. Si no, 409 `SIN_COSTO_SIN_AUTORIZAR`. Al emitirse queda en la bitácora (`venta.sin-costo`, por el evento `comprobante.emitido`).
- **RN-17** — **Con Fiado apagado no se fía** (29-11-2026). Si el negocio no usa el módulo `cuenta_corriente` (fuera del plan o apagado en Configuración), una venta `credito` no se emite: 409 `FIADO_APAGADO`, antes del correlativo, también para el administrador. Lo mira `CupoDeFiadoAdapter` con el mismo alcance que el candado de módulos; si no se sabe, se fía como antes.
- **RN-18** — **La venta de una guía se revisa contra la guía** (revisión del 28-11-2026, #56 y #57): una venta con `remitoOrigenId` no descuenta stock y cobra los precios de la guía, así que la guía tiene que existir en el negocio, estar por facturar (`emitido`), ser del mismo cliente y tener los mismos renglones (producto, cantidad y precio; el renglón sin precio toma el que se le ponga), sin rebajas. Si la guía ya tiene una venta viva (borrador, emitida o congelada), la segunda se rechaza con `LA_GUIA_YA_TIENE_VENTA` y el id de la primera, para retomarla. El reintento con la misma clave de idempotencia devuelve la primera.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `comprobante.emitido` | `aggregateId`, `snapshot`, `correlativo` | Fiscal (arma DTE), Inventario, Tesorería |
| `comprobante.congelado` | `aggregateId`, `folio` | Auditoría, UI |
| `comprobante.anulado` | `aggregateId`, `correlativo` | Inventario (reponer), Tesorería |
| `nota-credito.emitida` | `aggregateId`, `comprobanteId`, `codRef`, `motivo`, `formaDevolucion` (`efectivo` \| `tarjeta` \| `a_favor`, operativo, no va al DTE), `snapshot`, `alStock` (desde el 29-11-2026: por renglón, lo que puede volver al stock, nunca más de lo vendido menos lo ya devuelto; y `vuelveAlEstante`, que en `false` manda lo devuelto a merma. Operativo, no va al DTE) | Fiscal (DTE 61), Tesorería (de dónde sale la plata), Inventario (repone con el tope de `alStock`) |

**`SnapshotFiscal`**: Foto inmutable del documento. Incluye `afecto`, `receptor`, `totales` y `lineas`.
Para NC/ND, incluye `referencia: { tipoDocumento, folioOriginal, fechaOriginal, codRef, motivo }`. *Nota: El `folioOriginal` lo resuelve la capa de aplicación inyectando el `folio` del comprobante referenciado, el cual ya debe estar congelado.*

## Casos de uso

- **Crear borrador**
- **Editar líneas (borrador)**
- **Emitir comprobante**: Llama a `clientes` para obtener el receptor completo. Asigna correlativo. Publica `comprobante.emitido`.
- **La boleta ya impresa por la caja no se vuelve a juzgar** (01-12-2026). La venta de la caja que trae `folio` llega a emitir con `yaImpresa`: el mínimo de compra, lo apagado en el local y el tope de fiado no la frenan, igual que al documento que ya tiene correlativo. Ya está en manos del cliente, y rechazarla dejaba el folio pegado a un borrador que nunca llegaba al SII. Tampoco se compara su precio con la lista de hoy para el tope del descuento (02-12-2026): se cobró con la de ese momento; el descuento escrito a mano sí se revisa. Si algún renglón queda bajo la lista más allá del tope, la venta se acepta igual pero publica `venta.caja-bajo-la-lista` (02-12-2026): aviso al administrador (`venta_bajo_la_lista`) y fila en la bitácora (`venta.bajo-la-lista`) con quien la subió, el folio, el descuento y la hora en que la caja la vendió. Quien la subió es la sesión abierta al subir, que no siempre es quien la cobró: los textos dicen "subida por" y no culpan a nadie de cobrarla (02-12-2026). Se compara con el precio de lista más bajo que rigió desde 24 horas antes de la venta hasta hoy (`catalogo_historial_precios`, 02-12-2026): la caja vende con la lista que bajó antes, y el servidor no anota cuándo la bajó. Si la venta trae una autorización de descuento de un administrador, se gasta para ese mismo intento de cobro y los renglones que cubre no se avisan; si cubre todos, no hay aviso (02-12-2026).
- **La venta sin boleta de la caja** (03-12-2026, H4 de la revisión del hallazgo D): en un negocio que emite con el SII, un `ticket` de la caja no pasa por la clave de Vender, porque la caja ya lo vendió sin internet; se acepta, pero publica `venta.caja-sin-boleta`: fila en la bitácora (`venta.sin-boleta-de-la-caja`) con quien la subió, la caja, el monto y la hora de la venta, y un aviso a los administradores (`venta_sin_boleta_de_la_caja`) por caja y por día de Chile que dice cuántas van y por cuánto (el aviso se va sumando y no cuenta dos veces un reintento). Si trae `autorizacionInternoId` vigente desde media hora antes de la venta, se gasta para ese intento de cobro y no avisa. Con el SII apagado, nada. El `ticket` puede traer `dispositivoId` sin folio, para decir de qué caja es.
- **Congelar documento**: Reacciona a `dte.aceptado` (recibe el `folio`).
- **Venta de la caja instalada** (`POST /ventas/de-la-caja`): borrador, emisión, cobros y redondeo en una sola llamada idempotente por `claveIdempotencia`. La hora de la venta es `hechaEn + (ahora - enviadaEn)`, recortada a ahora: corrige el reloj de la caja y ubica la venta, el cobro (`fecha_pago`) y el movimiento de caja en el turno en que se hizo. No sube una venta de hace más de 30 días. Los pagos suman el total exacto del documento (el redondeo del efectivo va aparte, entre -5 y 5, solo con un pago en efectivo) y se revisan antes de emitir, igual que la cuenta de cada medio. Sin pagos es fiado (`credito`). Sin cliente, el Consumidor Final del negocio. Una boleta impresa sin internet trae `folio` y `dispositivoId` (los dos o ninguno, solo en boletas): el folio que la caja se apartó en fiscal (RN-31 de fiscal). Se anota en fiscal por `FolioDeLaCajaPort` antes de emitir; si no vale, 409 `FOLIO_DE_LA_CAJA_NO_VALE` sin gastar correlativo. El reintento con el mismo folio no cambia nada. **Si los pagos no dan el total del servidor** (la caja cobró con una copia vieja de las promos: una venció, la apagaron o hay una nueva), la venta queda con lo cobrado cuando eso se explica con las promos que el negocio tiene cargadas, prendidas o no: el total sin promos menos lo cobrado se reparte entre los renglones que alguna promo rebaja, sin pasarse de lo que rebajaría. Queda marcada con `comprobante.con-el-total-de-la-caja` (bitácora y aviso `venta_por_revisar` a los administradores). Si no se explica (más que el precio entero, o más rebaja que la de todas las promos), 409 `PAGOS_NO_CUADRAN_CON_LA_VENTA` como siempre (28-11-2026). **Descartar una venta de la caja que no subió** (`POST /mostrador/venta-descartada`) pide la clave de un administrador (tope de intentos por IP) y queda en la bitácora (`caja.venta-descartada`); si la boleta ya salió con un folio de la caja, publica `caja.boleta-descartada` y el dueño recibe el aviso de que ese folio no llegó al SII. No toca ninguna venta ni ningún folio: anularlo ante el SII lo hace el dueño (28-11-2026).
- **Emitir NC/ND**: Valida tope. Requiere que el documento referenciado esté **congelado** (para tener el folio a referenciar).
- **Corregir un encargo** (`PATCH /encargos/:id`, 29-11-2026): lo encargado, el día del retiro o la nota, mientras esté pendiente o listo y no lo estén entregando. El abono ya cobrado no se toca, así que el encargo corregido no puede valer menos que el abono. Contesta `{ total, saldo }` y queda en la bitácora (`encargo.corregido`). **El precio del encargo pasa por el tope del descuento** (H5, 03-12-2026): tomarlo (`POST /encargos`) y corregirlo comparan cada renglón con la lista del cliente, con la misma regla que Vender. Más allá del tope piden `autorizacionDescuentoId` (de `POST /mostrador/autorizar-descuento`), que se gasta en `encargo:<id>`; sin ella, 409 `DESCUENTO_SIN_AUTORIZAR`. La sesión de un administrador pasa sin ella. Al corregir solo se compara el renglón nuevo o el que baja de su precio por unidad ya pactado: lo ya autorizado no se vuelve a pedir. El retiro no compara con la lista.

## Decisiones consolidadas (Antiguas PA resueltas)

- **CodRef:** Se modela como `CodigoReferenciaSii` explícito.
- **Receptor en Facturas:** Se valida completitud (`giro`, `comuna`, `direccion` obligatorios) en este módulo.
- **Folio vs Correlativo:** Separados a nivel base de datos y UI. Ambos coexisten.
- **NC/ND contra Congelada:** Sí, solo contra `congelada` para poder heredar y referenciar el `folio` original (obligatorio para la referencia del DTE).

- **Fiar pide el permiso de Fiado de la persona** (02-12-2026). Además de RN-17, una venta `credito` se emite solo si quien vende tiene el módulo `cuenta_corriente` o es administrador (`CupoDeFiadoPort.laPersonaPuedeFiar`, con la persona leída de la base como el candado). Si no: 409 `FIADO_NO_OTORGADO`, antes del cupo y del correlativo. La venta de la caja instalada (`POST /ventas/de-la-caja`, la única que trae `fechaEmision`) ya se hizo y no se rechaza: se emite y publica `venta.fiada-sin-permiso`, que la bitácora anota y que avisa a los administradores (`fiado_sin_permiso`), una vez por venta.
