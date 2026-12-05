import { EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { ResultadoMovimientoStock } from '../../../domain/repositories/stock.repository';
import { StockProductoOrmEntity } from './stock-producto.orm-entity';
import { MovimientoStockOrmEntity } from './movimiento-stock.orm-entity';
import { movimientoStockAOrm, stockProductoAOrm, stockProductoDesdeOrm } from './inventario-orm.mapper';
import { FichaBase, fichasBase } from './fichas-juntadas.store';
import { TipoMovimiento } from '../../../domain/value-objects/tipo-movimiento.vo';
import { redondear } from '../../../domain/conteo-de-inventario';

export interface OpcionesDelMovimientoEnLocal {
  /**
   * Si el producto no tiene ficha en ESE local, se le abre en 0 antes de
   * mover. Lo pide la llegada de un traspaso: el producto puede no tener
   * ficha en el destino (se cerró ahí, o el local se abrió antes de que el
   * producto tuviera ficha), y la mercadería que llegó no puede quedarse sin
   * estante. El resto de los movimientos NO lo pide: una venta de algo sin
   * ficha es una pregunta, no algo que se arregle abriendo una.
   */
  abrirSiNoHay?: boolean;
  /**
   * Mueve ESTA ficha aunque el producto se haya juntado en otro. Solo lo pide
   * el paso de las existencias al juntar, que justamente vacía la vieja.
   */
  sinTraducir?: boolean;
  /**
   * La ficha base ya averiguada por quien llama (`null` = no se juntó), para
   * no volver a preguntar. Sin ella se pregunta acá.
   */
  fichaBase?: FichaBase | null;
}

/**
 * ESCRIBIR STOCK EN UN LOCAL DICHO, NO EN EL DEL REQUEST.
 *
 * Es la sección crítica del stock (ficha con candado, referencia adentro del
 * candado, saldo + movimiento + buzón en la misma transacción) con el local
 * como PARÁMETRO. Antes vivía dentro de `TypeOrmStockRepository` y leía el
 * local de `SucursalContext.paraEscribir()`: una operación no podía tocar dos
 * locales, y lo que tenía que escribir en otro local (la anulación de una
 * venta, que repone donde salió) abría un contexto falso con `runEn`.
 *
 * El traspaso entre locales es la razón de sacarlo afuera: sale de un local y
 * entra en otro, y el admin que lo hace puede estar parado en un tercero o en
 * "Todos los locales". Escribir con el local del request ahí es mercadería
 * apareciendo en el estante equivocado.
 *
 * Corre sobre el `manager` de una transacción ya abierta: quien llama decide
 * cuántas fichas entran en esa transacción y en qué orden las toma (ver la
 * regla de orden de `StockRepository.aplicarMovimientoAtomico`).
 *
 * Los eventos del stock se encolan CON EL LOCAL DE LA FICHA, no con el del
 * request: el buzón reabre ese local al procesarlos, y un aviso de stock bajo
 * tiene que salir en el local donde quedaron pocos.
 */
export async function aplicarMovimientoEnLocal(
  manager: EntityManager,
  tenantId: string,
  sucursalId: string,
  productoId: UniqueEntityId,
  referenciaId: string | null,
  aplicar: (stock: StockProducto) => MovimientoStock,
  opciones: OpcionesDelMovimientoEnLocal = {},
): Promise<ResultadoMovimientoStock> {
  // 0. EL PRODUCTO QUE SE JUNTÓ EN OTRO mueve su base, convertido (revisión
  //    del 24-10): la nota de crédito de un six-pack vendido antes de juntar
  //    devuelve seis latas, no un six-pack a una ficha que nadie ve.
  if (!opciones.sinTraducir) {
    const base =
      opciones.fichaBase !== undefined
        ? opciones.fichaBase
        : ((await fichasBase(manager, tenantId, [productoId.toString()])).get(productoId.toString()) ?? null);
    if (base !== null) {
      return aplicarEnLaBase(manager, tenantId, sucursalId, productoId, base, referenciaId, aplicar, opciones);
    }
  }

  // 1. La ficha DE ESE LOCAL, con lock: cualquier otra caja del mismo local
  //    que quiera el producto espera acá en vez de leer un saldo viejo. Las
  //    cajas de OTRO local no compiten: su ficha es otra fila.
  let fila = await fichaConCandado(manager, tenantId, sucursalId, productoId);
  if (fila === null) {
    if (!opciones.abrirSiNoHay) return { estado: 'stock-no-encontrado' };
    // El índice único (tenant, local, producto) hace que dos llegadas a la vez
    // abran UNA sola ficha: la segunda no inserta nada y la toma igual abajo.
    const nueva = StockProducto.crear({ productoId });
    await manager
      .createQueryBuilder()
      .insert()
      .into(StockProductoOrmEntity)
      .values(stockProductoAOrm(nueva, tenantId, sucursalId))
      .orIgnore()
      .execute();
    fila = await fichaConCandado(manager, tenantId, sucursalId, productoId);
    if (fila === null) return { estado: 'stock-no-encontrado' };
  }

  // 2. La idempotencia, ya con el lock tomado.
  if (referenciaId !== null) {
    const yaAplicado = await manager.findOne(MovimientoStockOrmEntity, {
      where: { tenantId, referenciaId },
    });
    if (yaAplicado !== null) {
      return {
        estado: 'ya-aplicado',
        movimiento: {
          cantidad: Number(yaAplicado.cantidad),
          cantidadResultante: Number(yaAplicado.cantidadResultante),
        },
        // El saldo de AHORA sale de la fila que ya está tomada con FOR
        // UPDATE: no cuesta una consulta más y es el único que no puede
        // haberse movido entre la lectura y el uso. Ver el puerto.
        saldoActual: Number(fila.saldoActual),
      };
    }
  }

  // 3. El cálculo del dominio, sobre lo que se acaba de leer bajo lock.
  const stock = stockProductoDesdeOrm(fila);
  const movimiento = aplicar(stock);

  // 4. Cantidad, movimiento y eventos, todo junto: o queda el movimiento con
  //    su fila que lo explica, o no queda nada.
  await manager.save(StockProductoOrmEntity, stockProductoAOrm(stock, tenantId, sucursalId));
  await manager.save(
    MovimientoStockOrmEntity,
    movimientoStockAOrm(movimiento, tenantId, stock.id.toString(), sucursalId),
  );
  await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
  await SucursalContext.runEn(sucursalId, () =>
    encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents),
  );
  return { estado: 'aplicado', stock };
}

/**
 * EL MOVIMIENTO DE UNA FICHA JUNTADA, HECHO EN SU BASE.
 *
 * `aplicar` está escrito para la ficha vieja (devolver UN six-pack). Se le da
 * una ficha de mentira con lo que la base tiene, medido en la unidad vieja
 * (34 latas son 5,667 six-packs): así su regla de siempre decide igual (si
 * alcanza, si queda negativo). Lo que decidió se anota en la base, por el
 * factor: un six-pack que vuelve son seis latas que entran. La ficha de
 * mentira no se guarda.
 *
 * Si la base no tiene ficha en ese local, se le abre cuando la vieja sí tenía
 * (era mercadería de ese local) o cuando quien llama lo pide.
 */
async function aplicarEnLaBase(
  manager: EntityManager,
  tenantId: string,
  sucursalId: string,
  viejoId: UniqueEntityId,
  base: FichaBase,
  referenciaId: string | null,
  aplicar: (stock: StockProducto) => MovimientoStock,
  opciones: OpcionesDelMovimientoEnLocal,
): Promise<ResultadoMovimientoStock> {
  const baseId = UniqueEntityId.desde(base.productoId);
  let fila = await fichaConCandado(manager, tenantId, sucursalId, baseId);
  if (fila === null) {
    const laViejaEstaba =
      opciones.abrirSiNoHay === true ||
      (await manager.findOne(StockProductoOrmEntity, {
        where: { tenantId, sucursalId, productoId: viejoId.toString() },
      })) !== null;
    if (!laViejaEstaba) return { estado: 'stock-no-encontrado' };
    await manager
      .createQueryBuilder()
      .insert()
      .into(StockProductoOrmEntity)
      .values(stockProductoAOrm(StockProducto.crear({ productoId: baseId }), tenantId, sucursalId))
      .orIgnore()
      .execute();
    fila = await fichaConCandado(manager, tenantId, sucursalId, baseId);
    if (fila === null) return { estado: 'stock-no-encontrado' };
  }

  if (referenciaId !== null) {
    const yaAplicado = await manager.findOne(MovimientoStockOrmEntity, { where: { tenantId, referenciaId } });
    if (yaAplicado !== null) {
      return {
        estado: 'ya-aplicado',
        movimiento: {
          cantidad: Number(yaAplicado.cantidad),
          cantidadResultante: Number(yaAplicado.cantidadResultante),
        },
        saldoActual: Number(fila.saldoActual),
      };
    }
  }

  const stock = stockProductoDesdeOrm(fila);
  const deMentira = StockProducto.desdePersistencia(
    { productoId: viejoId, cantidad: redondear(stock.cantidad / base.factor), stockMinimo: 0 },
    UniqueEntityId.crear(),
  );
  const pedido = aplicar(deMentira);
  const enLaBase = redondear(pedido.cantidad * base.factor);
  let movimiento: MovimientoStock;
  if (pedido.tipo.equals(TipoMovimiento.ENTRADA)) {
    movimiento = stock.registrarEntrada(enLaBase, pedido.motivo, pedido.referenciaId);
  } else if (pedido.tipo.equals(TipoMovimiento.SALIDA)) {
    // Si alcanzaba ya lo decidió la regla de la vieja: acá solo se anota.
    movimiento = stock.registrarSalida(enLaBase, pedido.motivo, pedido.referenciaId, true);
  } else {
    movimiento = stock.ajustar(redondear(pedido.cantidadResultante * base.factor), pedido.motivo, pedido.referenciaId);
  }

  await manager.save(StockProductoOrmEntity, stockProductoAOrm(stock, tenantId, sucursalId));
  await manager.save(MovimientoStockOrmEntity, movimientoStockAOrm(movimiento, tenantId, stock.id.toString(), sucursalId));
  await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
  await SucursalContext.runEn(sucursalId, () =>
    encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents),
  );
  return { estado: 'aplicado', stock };
}

/** La ficha del producto en ese local, tomada con FOR UPDATE, o `null` si no tiene. */
function fichaConCandado(
  manager: EntityManager,
  tenantId: string,
  sucursalId: string,
  productoId: UniqueEntityId,
): Promise<StockProductoOrmEntity | null> {
  return manager
    .createQueryBuilder(StockProductoOrmEntity, 'stock')
    .setLock('pessimistic_write')
    .where('stock.tenant_id = :tenantId', { tenantId })
    .andWhere('stock.sucursal_id = :sucursalId', { sucursalId })
    .andWhere('stock.producto_id = :productoId', { productoId: productoId.toString() })
    .getOne();
}

/**
 * El nombre del producto en el aviso de stock bajo, antes de que el evento
 * entre al buzón: así lo lleva tanto el buzón como el camino rápido, que
 * publican el mismo objeto. Se consulta solo cuando el cambio cruzó el mínimo,
 * que es poco: no en cada venta. Va por `tenant_id` además del id, como toda
 * lectura de otra tabla del negocio.
 */
export async function nombrarProductoEnLosAvisos(
  manager: EntityManager,
  tenantId: string,
  stock: StockProducto,
  sucursalId: string,
): Promise<void> {
  if (!stock.tieneAvisoDeStockBajo()) return;
  stock.ponerElLocalEnLosAvisos(sucursalId);
  const filas: Array<{ nombre: string | null }> = await manager.query(
    `SELECT nombre FROM catalogo_productos WHERE id = $1 AND tenant_id = $2`,
    [stock.productoId.toString(), tenantId],
  );
  stock.nombrarProductoEnLosAvisos(filas[0]?.nombre ?? null);
}
