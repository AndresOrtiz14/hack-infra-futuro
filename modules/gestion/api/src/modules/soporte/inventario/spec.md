# Módulo inventario

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Administrar el stock físico de los productos. Mantiene un Kardex (historial inmutable de entradas y salidas) para garantizar la trazabilidad total de los movimientos de bodega. Calcula el saldo actual y evalúa alertas de stock crítico.

Es un módulo reactivo: reacciona a eventos de negocio de otros módulos (`ventas`, `compras`, `despacho`) para ajustar el stock de manera eventual. También permite ajustes manuales directos para correcciones y mermas.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Stock | Cantidad física disponible de un producto. Agregado raíz. |
| Kardex (Movimiento) | Registro inmutable de una alteración de stock (entrada o salida). |
| Stock Mínimo | Umbral definido por el usuario. Si el saldo cae por debajo, alerta. |
| Venta / Despacho | Salidas de stock motivadas por eventos de otros módulos. |
| Compra | Entrada de stock motivada por recepción de mercadería (módulo compras). |
| Ajuste Manual | Movimiento creado directamente por un usuario (merma, inventario físico). |

## Agregados y entidades

```
StockProducto (AggregateRoot)
├─ productoId: UniqueEntityId (ref a catalogo)
├─ saldoActual: number (admite decimales para kg)
├─ stockMinimo: number | null
└─ movimientos: MovimientoStock[] (lista virtual/histórica)

MovimientoStock (Entity, inmutable append-only)
├─ stockProductoId: UniqueEntityId
├─ tipo: TipoMovimiento ('entrada' | 'salida')
├─ cantidad: number (> 0)
├─ origen: OrigenMovimiento ('venta' | 'compra' | 'ajuste' | 'anulacion_venta')
├─ referenciaId: string | null (id del comprobante/factura/remito externo)
├─ detalle: string
└─ fecha: Date
```

## Invariantes y reglas de negocio

- **RN-01** — **Kardex Inmutable**: Todo cambio en `saldoActual` exige crear un `MovimientoStock`. Los movimientos no se editan ni se eliminan.
- **RN-02** — **Stock Negativo Permitido**: Por decisión de negocio, el saldo actual PUEDE caer a negativo si las ventas operan más rápido que los ingresos de compras.
- **RN-05** — **Alerta de Stock Crítico**: Si un movimiento provoca que `saldoActual < stockMinimo` (y antes no lo estaba), el agregado emite `stock.bajo-detectado`.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `stock.ajustado` | `productoId`, `saldoNuevo`, `diferencia` | (Para hooks externos opcionales) |
| `stock.bajo-detectado`| `productoId`, `saldoActual`, `stockMinimo` | Notificaciones |

## Eventos escuchados (Outbox Handlers)

| Evento | Origen | Reacción (Caso de Uso) |
|---|---|---|
| `producto.creado` | `catalogo` | Crea `StockProducto` en 0 en cada local abierto. Si trae `stockInicial` (la importación desde Excel), la ficha del local donde se creó nace con esa cantidad, como movimiento `inicial`; nunca pisa una ficha que ya estaba. |
| `comprobante.emitido`| `ventas` | Registra movimientos de `salida` por origen `venta`. |
| `comprobante.anulado`| `ventas` | Registra movimientos de `entrada` por origen `anulacion_venta` (repone). |
| `compra.ingresada` | `compras` | Registra movimientos de `entrada` por origen `compra`. Lo descartado al recibir sale como `merma` y deja pasar el negativo: un producto que ya estaba bajo cero no traba la factura. |
| `compra.anulada` | `compras` | Saca lo que esa compra metió (lo que dice el kardex, menos su merma) con una `salida` de motivo `anulacion_compra`. Deja pasar el negativo. El costo lo deshace el catálogo (`OnCompraAnuladaRevertirCostoHandler`) si esa compra fue el último cambio de costo; si no, queda y se avisa. |
| `compra.nota-credito` | `compras` | Si la nota devuelve mercadería, la saca del local con motivo `devolucion_compra` (deja pasar el negativo). Baja el costo con la plata de la nota, pesada contra el stock de todo el negocio (`corregirPorNotaDeCredito`). Sin devolución, la rebaja se reparte entre las unidades que entraron con la factura que corrige (las entradas `compra:{factura}:{renglón}` del kardex) y solo baja la parte de lo que queda; sin su factura, el costo no se mueve. Idempotente por `nota_credito:{id}:{índice}`. |
| `remito.emitido` | `despacho` | Registra movimientos de `salida` por origen `remito`. Descuenta aunque quede negativo: la mercadería ya salió en el camión. |
| `remito.anulado` | `despacho` | Repone lo que dice el kardex que bajó (`remito:{id}:{índice}`), en el local de donde salió; la línea que nunca bajó no repone nada. |

## Casos de uso

- **Ajustar Stock Manualmente** (entradas/salidas/mermas). La entrada a mano solo acepta `compra`, `reposicion`, `inicial`, `ajuste_manual` o `produccion`, y la salida a mano `merma`, `ajuste_manual` o `venta` (integraciones de antes); otro motivo responde `MOTIVO_NO_ES_A_MANO` (`movimiento-a-mano.ts`). La salida puede traer `causa` (`vencido`, `roto`, `robo`, `consumo`, `otro`), que queda en la bitácora de la merma. Una salida a mano grande, con el mismo umbral que el conteo (`diferencia-grande.ts`), le avisa al dueño con `stock.diferencia-grande` de origen `merma`.
- **Cierre de producción** (`GET /inventario/produccion`): por producto, lo producido (motivo `produccion`), lo vendido (`venta` y `remito`, menos `anulacion_venta` y `anulacion_remito`: lo que salió con guía cuenta y lo devuelto se resta, desde el 29-11-2026) y lo perdido (`merma`).
- **Abrir la ficha de stock** (`POST /inventario/stock`): solo para un producto del catálogo de este negocio; con un id que no es del negocio responde `PRODUCTO_NO_ENCONTRADO` (404). Las consultas que cruzan el kardex o los lotes con el catálogo (merma, producción del día, vencimientos) leen el producto solo del mismo negocio.
- **Contar inventario** (`POST /inventario/conteo`): la toma en lote del local activo. Cada línea trae lo contado y el envío trae la HORA del conteo; la diferencia se calcula contra lo que el kardex tenía a esa hora (`conteo-de-inventario.ts`) y se aplica sobre el saldo de ahora, así lo vendido entre contar y guardar se respeta. Lo que coincide no anota nada; cada producto va en su propia transacción con la referencia `conteo:{clave}:{producto}` (reenviar no corrige dos veces). Motivo `conteo`. Se anota en la bitácora (`stock.conteo`) si corrigió algo. Conteos de más de 7 días se rechazan. Si el envío trae `relojDelAparato` (la hora que marcaba el aparato al mandar), cada hora del conteo se corre lo mismo que está corrido ese reloj contra el del servidor: con el PC del mostrador atrasado, lo vendido justo antes de contar no se descuenta dos veces.
- **Producción del día** (`POST /inventario/produccion`): la horneada en lote del local activo, con motivo `produccion`. La clave de carga (`claveIdempotencia`) es obligatoria desde el 29-11-2026: sin ella responde `PRODUCCION_SIN_CLAVE` y no anota nada. Con la misma clave, el reintento o el doble toque devuelven `yaEstaban` en vez de sumar otra vez (referencia `produccion:{clave}:{tanda}:{producto}:{n}`).
- **Traspasos entre locales** (`/traspasos`): la clave del formulario (`claveIdempotencia`) solo devuelve el traspaso que ya existía si llega con el mismo contenido (locales, productos y cantidades); con otro contenido responde `TRASPASO_CLAVE_REPETIDA`. Anular un traspaso que ya salió devuelve la mercadería al origen y pide la clave de un administrador (`claveAdmin`; sin ella `TRASPASO_ANULAR_PIDE_CLAVE`, mala `CLAVE_INCORRECTA`); el local de destino recibe el aviso `traspaso_anulado`. Anular un borrador no pide clave.
- **Historial de un producto** (`GET /inventario/movimientos/:productoId?desde=&cuantos=`): de a tramos, del más reciente hacia atrás. 100 si no se dice, nunca más de 500. Los cálculos internos que necesitan el kardex entero lo piden sin tramo.
- **Vencimientos** (`GET /inventario/vencimientos`): lo que vence en la ventana, con lo que de cada lote sigue en góndola (`enRiesgo`). El stock del producto en ese local se reparte entre sus lotes vigentes del que vence último al que vence primero, porque lo vendido sale primero de lo más viejo (`lotes-en-riesgo.ts`): dos lotes de 12 con 12 en la heladera son 12 en riesgo, no 24. Dar de baja un lote sin decir cuánto tira lo que de ese lote está en riesgo, no lo que se anotó.
- **Procesar Salida por Venta** (automatizado).
- **Procesar Entrada por Reposición** (automatizado).
- **Configurar Stock Mínimo**.

## Decisiones consolidadas

- **Sin reserva estricta:** Al no haber e-commerce de alto tráfico inicialmente, el stock se descuenta tras la emisión del comprobante o remito (eventual consistency), no se "reserva" en el carrito.
- **Inventario Valorizado diferido:** La valorización (FIFO/LIFO/PMP) no se modela en esta iteración. El módulo se concentra en cantidades físicas.
