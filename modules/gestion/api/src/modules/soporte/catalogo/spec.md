# Módulo catalogo

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Administrar el catálogo de productos y servicios que el tenant ofrece. Mantiene la lista maestra de ítems, su clasificación (categorías), su identificación (SKU, código de barras) y su precio global por defecto.

Adicionalmente, implementa el **Modelo de Precio Global / Cliente**, permitiendo sobreescribir el precio de un producto para un cliente específico (ej. descuentos por volumen pactados).

Este módulo es intensamente consultado por `ventas` (para armar borradores), `despacho` y `inventario`.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Producto | Ítem vendible (bien físico o servicio). Agregado raíz. |
| SKU | Stock Keeping Unit. Código interno único del producto. |
| Precio Global | El precio por defecto (`Money`) al que se vende el producto a cualquier cliente genérico. |
| Precio Cliente | Precio especial acordado (`Money`) que sobreescribe al global para un cliente específico. Entidad de relación. |
| Tasa IVA | Si el producto está gravado (19%) o exento. |

## Agregados y entidades

```
Producto (AggregateRoot)
├─ sku: string (Único por tenant)
├─ nombre: string
├─ descripcion: string | null
├─ codigoBarras: string | null
├─ categoria: string | null
├─ precioGlobal: Money
├─ tasaIva: TasaIva
└─ activo: boolean

PrecioCliente (AggregateRoot)
├─ productoId: UniqueEntityId
├─ clienteId: UniqueEntityId
└─ precioOverride: Money
```

- **Nota:** `PrecioCliente` es modelado como un Agregado independiente para evitar que el `Producto` crezca infinitamente cargando la lista de todos los overrides de clientes.

## Invariantes y reglas de negocio

- **RN-01** — **Unicidad de SKU**: El SKU no puede repetirse dentro de un tenant.
- **RN-02** — **Resolución de Precio**: Al consultar el precio para un cliente, si existe un `PrecioCliente` activo, este *gana*. Si no, se retorna el `precioGlobal` del `Producto`.
- **RN-04b** — **Guardar escribe solo lo que cambió**: el repositorio recuerda cómo estaba cada producto al leerlo y, al guardarlo, escribe solo las columnas que cambiaron desde esa lectura (y los códigos y presentaciones solo si cambiaron). Dos personas que editan campos distintos del mismo producto a la vez no se pisan, y el costo que movió una compra en ese instante no vuelve al de antes. Si las dos cambian el mismo campo, gana la última.
- **RN-02b** — **El precio especial es mayor que $0** (`PRECIO_CLIENTE_EN_CERO`): con el pactado en $0, el tope de descuento dejaba de comparar los precios de ese producto para ese cliente. Para volver al de lista, el precio especial se quita.
- **RN-05** — **Baja lógica (Soft Delete)**: Desactivar un producto impide que se añada a nuevos borradores de ventas o remitos, pero no afecta los documentos históricos.
- **RN-02c** — **El precio especial lo pone un administrador**: `PUT` y `DELETE /precios-cliente` piden `AdminGuard` y quedan en la bitácora (`precio-cliente.fijado`, `precio-cliente.quitado`, con el precio de antes y el de después). Ver y resolver siguen abiertos a Clientes y Ventas, que los usan para cobrar.
- **RN-06** — **Vista previa de la importación** (`POST /productos/importar?simular=true`): responde exactamente lo mismo que la importación de verdad y no escribe nada, ni productos ni eventos del buzón.
- **RN-08** — **Cambiar precios no deja un precio en $0** (`PATCH /productos/precios`): el que viene en $0 vuelve en `fallidos` con su motivo y no se toca nada de ese producto, ni su costo; los demás se guardan igual. Para dejar de venderlo, se desactiva.
- **RN-06b** — **La importación reconoce por código, no por nombre**: la fila con código busca el producto por cualquiera de sus códigos (o su SKU). Si nadie tiene ese código, el nombre solo la junta con un producto del mismo nombre que no tiene ningún código (es ponerle el código de barras a lo que se cargó sin él); si los del mismo nombre ya tienen el suyo, es otro producto y se crea. La fila sin código se junta por nombre, y si hay dos con ese nombre falla pidiendo el código.
- **RN-08b** — **De dónde salió el costo** (`GET /productos/:id/costos?limite=`): los últimos cambios de costo del producto (30, hasta 200), del más nuevo al más viejo, con de cuánto a cuánto, el origen (`manual`, `compra`, `importacion`, `nota_credito`...) y, si lo movió una compra, su folio, fecha y proveedor. Los renglones `sin_cambio` no van. Quien no puede ver el costo (`quien-ve-el-costo.ts`) recibe la lista vacía.
- **RN-07** — **Stock inicial al importar**: la columna `stockInicial` solo cuenta en la fila que CREA el producto, y viaja en `producto.creado` para que inventario abra la ficha del local activo con esa cantidad. A un producto que ya estaba no se le toca el stock (aviso en la fila), así que subir dos veces el mismo archivo no lo duplica. Sin local activo (vista consolidada) el archivo con stock se rechaza con `SIN_SUCURSAL_ACTIVA` antes de escribir nada.
- **RN-07b** — **El costo al volver a subir la lista**: la celda de costo igual al de la ficha no lo toca. La que trae otro lo cambia, pero la fila lo dice (`costo: { antes, despues }` y un aviso) y el resumen cuenta cuántos cambian (`costosQueCambian`), para que la vista previa lo muestre antes de subir: el costo de la ficha es el promedio de las compras, y una lista bajada antes de la última factura lo devuelve al de antes. Con `?costos=conservar` (lo elige la vista previa) la celda de costo no toca a los productos que ya tenían uno; a los que no tenían se les pone igual, y la fila dice "el costo se dejó como estaba".
- **RN-09** — **La promo de más de la mitad pide clave** (29-11-2026): una promoción que rebaja más del 50% del precio de lista (`REBAJA_QUE_PIDE_CLAVE`, `Promocion.porcentajeQueRebaja`) pide la clave de un administrador al cargarla y al volver a prenderla (`PROMOCION_PIDE_CLAVE` sin clave, `CLAVE_INCORRECTA` si no es de un admin), y queda en la bitácora (`promocion.con-clave`, `promocion.prendida-con-clave`). La de una categoría se mide con el producto más caro del estante; si falta un precio, no se pide.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `producto.creado` | `aggregateId`, `sku`, `sePrepara`, `stockInicial` (`null` salvo en la importación) | Inventario (abre las fichas de stock; con `stockInicial`, la del local donde se creó) |
| `producto.desactivado` | `aggregateId` | Inventario, Ventas |
| `precio-cliente.establecido` | `productoId`, `clienteId`, `precio` | - |
| `producto.costo-actualizado` | `aggregateId`, `costoAnterior`, `costoNuevo`, `origen`, `historialEscrito` | Catálogo (el historial de costos, salvo `historialEscrito`), Identidad (bitácora, solo `manual`), Recetas (recostea los productos cuya receta lo lleva). Desde el 29-11-2026 también lo encolan la compra, su anulación y la nota de crédito del proveedor, con `historialEscrito: true` porque ya escribieron su renglón. |

## Puertos y Servicios (Exportados a otros módulos)

- **`ConsultaPrecioProductoService`**:
  - Recibe `(productoId, clienteId?)`.
  - Retorna `{ precio: Money, tasaIva: TasaIva, nombre: string }`.
  - Usado por `ventas` al agregar líneas a un borrador.

## Casos de uso

- **Crear / Editar / Desactivar Producto**
- **Establecer / Eliminar Precio Especial para Cliente**
- **Consultar Precio Resolviendo Overrides**

## Decisiones consolidadas

- **Modelo de precios:** el producto tiene UN precio de lista, y `PrecioCliente`
  lo sobreescribe para un cliente puntual. Se eligió override sobre listas de
  precios porque lo que los negocios pactan de verdad es "a este cliente le
  hago tal precio", no una lista entera; con listas habría que mantener una
  por acuerdo y el 90% de las filas serían iguales al precio de lista.
- **Control de Inventario:** El catálogo NO sabe de stock. Si un producto maneja stock o no, es un flag que le importa al módulo `inventario`. El catálogo solo define la ficha comercial del bien. El `stockInicial` de la importación no se guarda en el producto: solo viaja en `producto.creado` (RN-07).
