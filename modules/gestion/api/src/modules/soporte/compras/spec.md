# Módulo compras

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Administrar las adquisiciones del tenant, incluyendo la gestión del directorio de proveedores, el registro de facturas de compra (bienes para vender) y el registro de gastos operativos (servicios, insumos internos).

Este módulo es el origen de las entradas de mercadería (conectando con `inventario`) y de las salidas de dinero por pago a proveedores (conectando asíncronamente con `tesorería`).

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Proveedor | Empresa o persona a la que se le compran bienes o servicios. Agregado. |
| Factura de Compra | Documento tributario recibido de un proveedor por mercadería que entra al inventario. Agregado. |
| Gasto | Egreso operativo (luz, internet, sueldos) que no entra al inventario vendible. Agregado. |
| Categoría de Gasto | Clasificador para ordenamiento financiero (ej. "Servicios Básicos"). |
| Pago | Cancelación de la deuda de una factura o gasto. |

## Agregados y entidades

```
Proveedor (AggregateRoot)
├─ rut: Rut
├─ razonSocial: string
├─ nombreFantasia: string | null
├─ email: Email | null
└─ activo: boolean

FacturaCompra (AggregateRoot)
├─ proveedorId: UniqueEntityId
├─ folioSII: number
├─ fechaRecepcion: Date
├─ estado: EstadoCompra ('pendiente' | 'pagada' | 'anulada')
├─ lineas: LineaCompra[] (ref a ProductoId de catálogo para sumar stock)
└─ totales: TotalesComprobante

Gasto (AggregateRoot)
├─ proveedorId: UniqueEntityId | null
├─ categoriaId: UniqueEntityId
├─ descripcion: string
├─ fecha: Date
├─ montoTotal: Money
└─ estado: EstadoCompra
```

## Invariantes y reglas de negocio

- **RN-01** — **RUT Proveedor Único**: No se puede registrar dos veces al mismo proveedor en el tenant.
- **RN-02** — **Unicidad de Factura**: No se puede registrar la misma factura de compra (mismo `proveedorId` + `folioSII`) dos veces.
- **RN-02b** — **El reintento de una compra es la misma compra**: `POST /facturas-compra` acepta `claveIdempotencia`; el id de la compra sale de esa clave (`idDelIntento('compra', clave)`), así que el reintento devuelve la ya guardada sin mover stock, costo ni deuda. Es lo único que distingue el reintento de una compra sin número. La clave que llega con otro proveedor, otro papel u otro total, o la de una compra ya anulada, responde `CLAVE_DE_COMPRA_USADA`.
- **RN-05** — **Diferencia Compra vs Gasto**: La `FacturaCompra` tiene líneas que referencian al `catalogo` y altera el inventario. El `Gasto` no tiene ítems, solo afecta caja/bancos.
- **RN-06** — **Estados**: Solo compras `pendientes` pueden ser `pagadas` o `anuladas`.
- **RN-07** — **Los renglones conservan su orden**: cada renglón guarda su lugar en la factura (`orden`) y se lee en ese orden, porque su índice es la referencia de su entrada de stock (`compra:{factura}:{renglón}`). La cantidad y lo descartado guardan tres decimales, como el stock.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `compra.ingresada` | `aggregateId`, `lineas[] (productoId, cantidad)` | Inventario (registra la entrada de stock) |
| `compra.pagada` | `aggregateId`, `proveedorId`, `cuentaId`, `medioPago`, `total` | Tesorería (registra salida de caja con su medio de pago) |
| `gasto.registrado` | `aggregateId`, `categoriaId`, `cuentaId`, `medioPago`, `monto` | Tesorería (registra salida si se pagó de inmediato) |
| `gasto.anulado` | `aggregateId`, `cuentaId`, `monto`, `medioPago` | Tesorería (repone el monto con el mismo medio con que se pagó) |
| `compra.anulada` | `aggregateId`, `lineas[]` | Inventario (reversa la entrada de stock) |

## Casos de uso

- **Administrar Proveedores** (Crear, Editar, Desactivar).
- **Ingresar Factura de Compra**: Registra la compra e informa a inventario.
- **Registrar Gasto Operativo**.
- **Pagar Factura / Gasto**.
- **Anular Compra**: pide siempre la clave de un administrador (`PATCH /facturas-compra/:id/anular` con `{ clave }`, tope de 10 por minuto por IP; sin ella, `CLAVE_INCORRECTA`). Anular saca del stock lo que la compra metió, revierte el costo y borra la deuda, de una compra de cualquier fecha. Queda en la bitácora por `compra.anulada` (revisión del 28-11-2026).

## Decisiones consolidadas

- **Desacople de SII**: A diferencia del módulo `fiscal` que envía DTEs, en esta iteración de compras NO se conecta al SII para descargar el registro de compras automáticamente. El ingreso de compras es manual por parte del usuario.

## Nota de crédito del proveedor (19-10-2026)

- Se carga a mano (`tipoDocumento: 'nota_credito'`) o desde su XML (DTE 61). Queda en `compras_facturas` con estado `aplicada`: no se paga.
- Rebaja la deuda de la factura que corrige (`facturaReferenciaId`; desde el XML, la de su `<Referencia>` 33/34 por folio) como un abono sin caja (medio `nota_credito`). Si la factura ya estaba pagada, no rebaja nada y la respuesta lo dice (`rebajadoDeLaFactura`).
- Publica `compra.nota-credito`: inventario saca lo devuelto (si `devuelveMercaderia`) y baja el costo; la bitácora la anota.
- No tiene recepción: `GET /facturas-compra/:id/recepcion` y su reintento responden `NOTA_DE_CREDITO_NO_TIENE_RECEPCION` (la nota saca con `nota_credito:{id}:{i}`; reintentarla como compra metía al stock lo devuelto).
- Va al libro de compras con montos negativos (`tipoDocumento: 'nota_credito'`), así resta del IVA crédito del mes.
- Desde el XML, `CodRef` 3 (corrige montos) se toma como rebaja de precio sin devolución; el resto, como devolución. La pantalla deja cambiarlo.
- Desde el XML, la nota cuya factura no está entre las vigentes (nunca se cargó, o se anuló y su mercadería ya salió) NO saca mercadería por defecto, diga lo que diga su referencia: solo si la persona lo marca (`devuelveMercaderia: true`). Antes salía igual, y la de una compra anulada sacaba la misma mercadería dos veces (auditoría del 12-11-2026).

