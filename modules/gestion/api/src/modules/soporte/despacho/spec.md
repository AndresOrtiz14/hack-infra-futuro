# Módulo despacho

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Gestionar las guías de despacho (Remitos) que amparan el traslado físico de mercadería, ya sea para ventas diferidas, traslados entre sucursales o entregas gratuitas.

Emite el DTE 52 (Guía de Despacho Electrónica) al integrarse con el módulo `fiscal` a través de eventos, y notifica a `inventario` para realizar la baja física de los productos enviados.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Remito | Guía de Despacho. Agregado raíz. Ampara traslado de bienes. |
| Línea de Remito | Producto, cantidad y descripción trasladada. |
| Borrador | Remito en construcción. Editable. |
| Emitir | Transición borrador → emitido. Asigna correlativo interno y lo hace inmutable. |
| Facturado | Estado final feliz: El remito fue asociado a una Factura de Venta. |
| Anulado | Estado final alternativo: El traslado se canceló antes de facturarse. |

## Agregados y entidades

```
Remito (AggregateRoot)
├─ clienteId: UniqueEntityId
├─ fechaTraslado: Date
├─ patenteVehiculo: string | null
├─ rutChofer: Rut | null
├─ estado: EstadoRemito ('borrador' | 'emitido' | 'facturado' | 'anulado')
├─ correlativo: number | null
├─ folio: number | null
├─ receptor: ReceptorFiscal | null
└─ lineas: LineaRemito[]

LineaRemito (Entity inmutable)
├─ productoId: UniqueEntityId
├─ descripcion: string
├─ cantidad: number
└─ precioUnitario: Money (opcional, por si el motivo exige valorización)
```

## Invariantes y reglas de negocio

- **RN-01** — **Inmutabilidad**: Al igual que en ventas, un Remito EMITIDO no puede modificar sus líneas.
- **RN-02** — **Dualidad Correlativo/Folio**: El `correlativo` es interno y se asigna al `emitir`. El `folio` oficial tributario se asigna al `congelar` tras la respuesta de fiscal.
- **RN-05** — **Receptor estricto**: Todo remito exige datos fiscales completos del receptor, al igual que una factura. Se consultan al módulo `clientes`.
- **RN-10** — **Cierre de Ciclo**: Un remito emitido (por motivo venta) queda abierto hasta que se factura (estado `facturado`). Una vez facturado, ya no se puede anular.
- **RN-11** — **La ruta es del negocio y lo devuelto no pasa lo que salió** (29-11-2026): armar una ruta exige que cada pedido sea de este negocio (si no, `PEDIDO_NO_ENCONTRADO`). Al marcar una parada entregada, lo que el cliente devolvió se compara por producto con lo que llevaba el pedido: un producto que no venía, o más unidades de las que salieron, se rechaza (`DEVOLUCION_QUE_NO_CALZA`) y la parada queda como estaba.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `remito.emitido` | `aggregateId`, `clienteId`, `numero`, `items`, `lineas` (descripción, cantidad, precio con IVA) | Fiscal (emite la guía electrónica DTE 52 si el negocio emite y tiene folios de guía; si no, queda interna), Inventario (baja stock) |
| `remito.anulado` | `aggregateId`, `correlativo` | Inventario (reversa la baja) |
| `remito.facturado`| `aggregateId`, `comprobanteVentaId` | - |

## Casos de uso

- **Crear Borrador** y **Editar Líneas**.
- **Emitir Remito**: Consulta datos a `clientes`, genera snapshot, publica evento.
- **Asociar Factura**: Pasa a estado `facturado`. Solo con la venta real que la factura: que exista en el negocio, nombre esta guía (`remitoOrigenId`), sea del mismo cliente y esté emitida (revisión del 28-11-2026, #57). Si no, `VENTA_NO_FACTURA_LA_GUIA`.
- **Anular Remito**: por HTTP pide la clave de un administrador (revisión del 28-11-2026, #58), con el mismo tope por IP que anular un cobro, y queda en la bitácora por `remito.anulado`. Lo que vuelve rechazado al cerrar una ruta con guía lo anula el reparto, sin clave.

## Decisiones consolidadas

- **Folio y Correlativo separados**: Igual que en `ventas`, el dominio de `despacho` separa su número interno (`correlativo`) del `folio` que le asigne el SII.
- **"Quedó fiada" es fiado** (29-11-2026): en el circuito `al_entregar`, la parada entregada sin cobro emite la venta a crédito (`formaPago: credito`) a la cuenta del cliente del pedido, y pasa por su tope de fiado como en Vender (`TOPE_DE_FIADO_SUPERADO`). Lleva su propia clave (`reparto:pedido:{id}:fiado`), así el repartidor frenado por el tope todavía la puede cobrar en la puerta. A Consumidor final no se le fía (`PEDIDO_SIN_CUENTA_PARA_FIAR`).
- **Sin SII, la venta del reparto es comprobante interno** (03-12-2026, H13 de la revisión del hallazgo D): el adaptador de ventas mira el módulo `fiscal` de la configuración del negocio, el mismo interruptor de Vender. Con el SII encendido emite `boleta`; apagado, `ticket`, que no entra al libro de ventas del contador. Antes salía siempre `boleta`, y con el SII apagado esa boleta sin folio se contaba en el libro con su IVA (el mismo error que el #61 de encargos).
