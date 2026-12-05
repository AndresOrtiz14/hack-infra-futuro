import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import {
  MovimientoDelLote,
  ResultadoConteoStock,
  ResultadoMovimientoDelLote,
  ResultadoMovimientoStock,
  StockRepository,
} from '../../../domain/repositories/stock.repository';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { StockProductoOrmEntity } from './stock-producto.orm-entity';
import { MovimientoStockOrmEntity } from './movimiento-stock.orm-entity';
import { stockProductoAOrm, stockProductoDesdeOrm, movimientoStockAOrm } from './inventario-orm.mapper';
import { aplicarMovimientoEnLocal, nombrarProductoEnLosAvisos } from './stock-en-local.store';
import { fichasBase } from './fichas-juntadas.store';
import {
  MovimientoParaElConteo,
  saldoAlMomentoDelConteo,
} from '../../../domain/conteo-de-inventario';

/**
 * Adapter TypeORM de `StockRepository`. Como documenta el puerto
 * (`stock.repository.ts`), `guardar()` escribe la fila de stock Y los
 * movimientos generados en la sesión (`stock.movimientos`) en la MISMA
 * transacción, más el encolado en el outbox — mismo patrón que
 * `TypeOrmComprobanteVentaRepository.guardar()` en ventas (agregado + hijos +
 * outbox, una transacción).
 *
 * Concurrencia ("bloqueos... al actualizar saldo_actual"): antes
 * de escribir se toma un `SELECT ... FOR UPDATE` sobre la fila existente,
 * mirando `asignarFolioAtomico` de fiscal. IMPORTANTE — a diferencia de ese
 * método (que hace lectura+cálculo+escritura dentro de UNA transacción), acá
 * el cálculo del nuevo saldo ya ocurrió ANTES de llamar a `guardar()`: los
 * casos de uso (`RegistrarEntradaStockUseCase`/`RegistrarSalidaStockUseCase`)
 * hacen `buscarPorProducto` (lectura SIN lock) + `stock.registrarEntrada/Salida`
 * en memoria + este `guardar()`, tal como exige la firma actual de
 * `StockRepository`. El lock de acá SÍ serializa dos `guardar()` concurrentes
 * para el mismo producto (el segundo espera a que el primero haga commit), lo
 * que evita que dos escrituras se entrelacen a nivel de fila/outbox, pero NO
 * elimina el lost-update clásico si ambos procesos leyeron el mismo saldo base
 * antes de que cualquiera hiciera commit. Cerrar esa brecha del todo
 * requeriría un método atómico "leer con lock + mutar + guardar" (al estilo
 * `emitirConNumero` de ventas o `asignarFolioAtomico` de fiscal), lo que
 * implica cambiar la firma de `StockRepository` y de los casos de uso — fuera
 * del alcance de este track (ver informe de esta tarea).
 */
@Injectable()
export class TypeOrmStockRepository implements StockRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(stock: StockProducto): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // Lanza si no hay un local concreto: una ficha de stock sin local sería
    // mercadería que no está en ninguna parte.
    const sucursalId = SucursalContext.paraEscribir('guardar el stock');
    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder(StockProductoOrmEntity, 'stock')
        .setLock('pessimistic_write')
        .where('stock.id = :id', { id: stock.id.toString() })
        .getOne();

      await manager.save(StockProductoOrmEntity, stockProductoAOrm(stock, tenantId, sucursalId));

      for (const movimiento of stock.movimientos) {
        await manager.save(
          MovimientoStockOrmEntity,
          movimientoStockAOrm(movimiento, tenantId, stock.id.toString(), sucursalId),
        );
      }

      await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
      await encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents);
    });
  }

  /**
   * La sección crítica del stock. Ver el contrato completo en
   * `StockRepository.aplicarMovimientoAtomico`.
   *
   * El orden importa: lock de la ficha → chequeo de la referencia → mutación →
   * escritura. La referencia se chequea ADENTRO porque afuera hay una ventana
   * entre el SELECT y el INSERT por la que se cuelan dos reentregas del mismo
   * evento, y cada una descuenta.
   */
  async aplicarMovimientoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (stock: StockProducto) => MovimientoStock,
  ): Promise<ResultadoMovimientoStock> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('mover el stock');
    return this.dataSource.transaction((manager) =>
      this.aplicarSobre(manager, tenantId, sucursalId, productoId, referenciaId, aplicar),
    );
  }

  /**
   * El lote todo-o-nada. Ver el contrato en `StockRepository.aplicarMovimientosAtomicos`.
   *
   * Las fichas se toman ORDENADAS POR PRODUCTO, no en el orden en que llegó el
   * lote: dos recetas que compartan insumos (la carne del lomo y la del
   * churrasco) piden los candados en el mismo orden, así la segunda espera a la
   * primera en vez de abrazarse con ella — es la regla que el puerto ya
   * advertía para el día en que una transacción tocara dos fichas.
   */
  async aplicarMovimientosAtomicos(lote: MovimientoDelLote[]): Promise<ResultadoMovimientoDelLote[]> {
    if (lote.length === 0) return [];
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('mover el stock');
    // La ficha que se juntó en otra se mueve en su base (revisión del 24-10).
    // Se averigua ANTES de ordenar: el candado que se toma es el de la base, y
    // el orden tiene que ser el de las fichas que de verdad se toman.
    const bases = await fichasBase(
      this.dataSource.manager,
      tenantId,
      lote.filter((item) => !item.sinTraducir).map((item) => item.productoId.toString()),
    );
    const fichaQueSeToma = (item: MovimientoDelLote) =>
      item.sinTraducir ? item.productoId.toString() : (bases.get(item.productoId.toString())?.productoId ?? item.productoId.toString());
    // Orden binario simple (no localeCompare): tiene que ser EL MISMO en todo
    // proceso que compita por estas fichas, y una collation distinta bastaría
    // para volver a fabricar el abrazo que este orden elimina.
    const ordenado = [...lote].sort((a, b) => {
      const idA = fichaQueSeToma(a);
      const idB = fichaQueSeToma(b);
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
    return this.dataSource.transaction(async (manager) => {
      const resultados: ResultadoMovimientoDelLote[] = [];
      for (const item of ordenado) {
        // Si `aplicar` lanza, la excepción corta el for y revierte TODO el
        // lote: es exactamente el todo-o-nada que el descuento de una receta
        // necesita (el fallo parcial dejaba el pan y la carne descontados y
        // las papas no, sin ninguna marca).
        const resultado = await aplicarMovimientoEnLocal(
          manager,
          tenantId,
          sucursalId,
          item.productoId,
          item.referenciaId,
          item.aplicar,
          item.sinTraducir
            ? { sinTraducir: true }
            : { fichaBase: bases.get(item.productoId.toString()) ?? null },
        );
        resultados.push({ ...resultado, productoId: item.productoId.toString() });
      }
      return resultados;
    });
  }

  /**
   * Un movimiento sobre el `manager` que ya está en transacción, en el local
   * del request. El cuerpo vive en `stock-en-local.store.ts`, que recibe el
   * local explícito: es el mismo que usa el traspaso para escribir en dos
   * locales a la vez.
   */
  private aplicarSobre(
    manager: EntityManager,
    tenantId: string,
    sucursalId: string,
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (stock: StockProducto) => MovimientoStock,
  ): Promise<ResultadoMovimientoStock> {
    return aplicarMovimientoEnLocal(manager, tenantId, sucursalId, productoId, referenciaId, aplicar);
  }

  /**
   * La toma de inventario de un producto. Ver el contrato en
   * `StockRepository.aplicarConteoAtomico`.
   *
   * El kardex se lee DESPUÉS de tomar la ficha: con el candado puesto ninguna
   * venta de este local puede colar un movimiento entre la lectura y la
   * escritura, así que lo "vendido después del conteo" es exacto.
   */
  async aplicarConteoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    momento: Date,
    aplicar: (stock: StockProducto, saldoAlMomento: number) => MovimientoStock | null,
  ): Promise<ResultadoConteoStock> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('contar el inventario');
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager
        .createQueryBuilder(StockProductoOrmEntity, 'stock')
        .setLock('pessimistic_write')
        .where('stock.tenant_id = :tenantId', { tenantId })
        .andWhere('stock.sucursal_id = :sucursalId', { sucursalId })
        .andWhere('stock.producto_id = :productoId', { productoId: productoId.toString() })
        .getOne();
      if (fila === null) return { estado: 'stock-no-encontrado' };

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
            saldoActual: Number(fila.saldoActual),
          };
        }
      }

      const delKardex = () =>
        manager
          .createQueryBuilder(MovimientoStockOrmEntity, 'm')
          .where('m.tenant_id = :tenantId', { tenantId })
          .andWhere('m.sucursal_id = :sucursalId', { sucursalId })
          .andWhere('m.producto_id = :productoId', { productoId: productoId.toString() });
      const anterior = await delKardex()
        .andWhere('m.fecha <= :momento', { momento })
        .orderBy('m.fecha', 'DESC')
        .getOne();
      const posteriores = await delKardex()
        .andWhere('m.fecha > :momento', { momento })
        .orderBy('m.fecha', 'ASC')
        .getMany();
      const comoMovimiento = (m: MovimientoStockOrmEntity): MovimientoParaElConteo => ({
        tipo: m.tipo,
        cantidad: Number(m.cantidad),
        cantidadResultante: Number(m.cantidadResultante),
      });
      const saldoAlMomento = saldoAlMomentoDelConteo(
        Number(fila.saldoActual),
        anterior === null ? null : comoMovimiento(anterior),
        posteriores.map(comoMovimiento),
      );

      const stock = stockProductoDesdeOrm(fila);
      const movimiento = aplicar(stock, saldoAlMomento);
      if (movimiento !== null) {
        await manager.save(StockProductoOrmEntity, stockProductoAOrm(stock, tenantId, sucursalId));
        await manager.save(
          MovimientoStockOrmEntity,
          movimientoStockAOrm(movimiento, tenantId, stock.id.toString(), sucursalId),
        );
        await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
        await encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents);
      }
      return { estado: 'aplicado', stock, movimiento, saldoAlMomento };
    });
  }

  /** Ver `StockRepository.saldoEnOtrosLocales`: el negativo cuenta como cero, y suma lo que va en camino. */
  async saldoEnOtrosLocales(productoId: UniqueEntityId): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('recalcular el costo');
    const fila: { total: string | null } | undefined = await this.dataSource.manager
      .createQueryBuilder(StockProductoOrmEntity, 'stock')
      .select('SUM(GREATEST(stock.saldo_actual, 0))', 'total')
      .where('stock.tenant_id = :tenantId', { tenantId })
      .andWhere('stock.producto_id = :productoId', { productoId: productoId.toString() })
      .andWhere('stock.sucursal_id <> :sucursalId', { sucursalId })
      .getRawOne();
    // LO QUE VA EN CAMINO EN UN TRASPASO (re-auditoría del 19-10): ya salió
    // del origen y todavía no entra al destino, así que no está en ninguna
    // ficha, pero es mercadería del negocio comprada a su costo. Sin sumarla,
    // la compra que llegaba mientras la camioneta andaba afuera pisaba el
    // costo de lo que iba arriba.
    const [enCamino]: Array<{ total: string | null }> = await this.dataSource.query(
      `SELECT SUM(l.enviada) AS total
         FROM inventario_traspasos t
         JOIN inventario_traspasos_lineas l ON l.traspaso_id = t.id AND l.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1 AND t.estado = 'enviado' AND l.producto_id = $2`,
      [tenantId, productoId.toString()],
    );
    return Number(fila?.total ?? 0) + Math.max(Number(enCamino?.total ?? 0), 0);
  }

  /**
   * Solo `stock_minimo`, con la fila tomada. El UPDATE es SELECTIVO a
   * propósito: el camino viejo (`buscarPorProducto` + `guardar`) reescribía
   * también `saldo_actual` con un número leído sin lock, y la venta que caía
   * en el medio desaparecía de la ficha aunque su movimiento quedara en el
   * kardex. El saldo se mueve SOLO por `aplicarMovimiento(s)Atomico(s)`.
   */
  async actualizarStockMinimoAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('cambiar el stock mínimo');
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager
        .createQueryBuilder(StockProductoOrmEntity, 'stock')
        .setLock('pessimistic_write')
        .where('stock.tenant_id = :tenantId', { tenantId })
        .andWhere('stock.sucursal_id = :sucursalId', { sucursalId })
        .andWhere('stock.producto_id = :productoId', { productoId: productoId.toString() })
        .getOne();
      if (fila === null) return null;

      // El saldo FRESCO importa: decide si el nuevo mínimo cruza el umbral y
      // hay que avisar (`StockBajoDetectado`).
      const stock = stockProductoDesdeOrm(fila);
      aplicar(stock);

      await manager.update(
        StockProductoOrmEntity,
        { id: stock.id.toString(), tenantId },
        { stockMinimo: String(stock.stockMinimo) },
      );
      await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
      await encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents);
      return stock;
    });
  }

  /**
   * Cierra la ficha con su candado tomado: el ajuste a cero que `aplicar`
   * anota se calcula sobre el saldo RECIÉN leído, no sobre uno de hace un
   * rato. Antes el cierre leía sin lock, calculaba afuera y acá solo borraba:
   * la venta que caía entre la lectura y el borrado dejaba al movimiento de
   * cierre — el único rastro que sobrevive a la ficha — diciendo un saldo que
   * ya no era.
   */
  async cerrarFichaAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('cerrar la ficha de stock');
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager
        .createQueryBuilder(StockProductoOrmEntity, 'stock')
        .setLock('pessimistic_write')
        .where('stock.tenant_id = :tenantId', { tenantId })
        .andWhere('stock.sucursal_id = :sucursalId', { sucursalId })
        .andWhere('stock.producto_id = :productoId', { productoId: productoId.toString() })
        .getOne();
      if (fila === null) return null;

      const stock = stockProductoDesdeOrm(fila);
      aplicar(stock);

      // Los movimientos que anotó `aplicar` (el ajuste a cero que explica
      // adónde fue el saldo) se guardan ANTES de sacar la ficha, en la misma
      // transacción: o queda escrito por qué se cerró, o no se cierra.
      for (const movimiento of stock.movimientos) {
        await manager.save(
          MovimientoStockOrmEntity,
          movimientoStockAOrm(movimiento, tenantId, stock.id.toString(), sucursalId),
        );
      }
      await manager.delete(StockProductoOrmEntity, { id: stock.id.toString(), tenantId });
      await nombrarProductoEnLosAvisos(manager, tenantId, stock, sucursalId);
      await encolarEnOutbox(manager, tenantId, stock.id.toString(), stock.domainEvents);
      return stock;
    });
  }

  /**
   * La ficha del producto EN EL LOCAL ACTIVO.
   *
   * En consolidado devuelve la primera que encuentre, que casi nunca es lo que
   * se quiere: para ver el total del negocio está `listar()`, que suma. Se
   * mantiene así porque quien consulta una ficha suelta siempre está parado en
   * un local (el POS, el ajuste manual).
   */
  async buscarPorProducto(productoId: UniqueEntityId): Promise<StockProducto | null> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.filtro();
    const fila = await this.dataSource.manager.findOne(StockProductoOrmEntity, {
      where: {
        tenantId,
        productoId: productoId.toString(),
        ...(sucursalId !== null ? { sucursalId } : {}),
      },
    });
    return fila ? stockProductoDesdeOrm(fila) : null;
  }

  /**
   * TODAS LAS FICHAS. En un local, las de ese local. EN "TODOS LOS LOCALES",
   * UNA POR PRODUCTO, sumada.
   *
   * Antes devolvía una fila por local: la pantalla de Stock listaba el mismo
   * producto dos veces sin decir de cuál era (48 filas para 24 productos), los
   * contadores contaban fichas en vez de productos y "Para reponer" repetía el
   * mismo producto. Lo que un consolidado tiene que decir es cuánto hay en el
   * negocio.
   */
  async listar(): Promise<StockProducto[]> {
    return this.fichas();
  }

  async listarBajoMinimo(): Promise<StockProducto[]> {
    return (await this.fichas()).filter((s) => s.estaBajoMinimo());
  }

  /** El cuerpo compartido de las dos listas de arriba. */
  private async fichas(): Promise<StockProducto[]> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.filtro();
    if (sucursalId !== null) {
      const filas = await this.dataSource.manager.find(StockProductoOrmEntity, {
        where: { tenantId, sucursalId },
      });
      return filas.map(stockProductoDesdeOrm);
    }
    // El mínimo también se suma: si cada local pide tener 5, el negocio entero
    // está bajo mínimo con menos de 10.
    const filas: Array<{ id: string; producto_id: string; cantidad: string; minimo: string }> =
      await this.dataSource.manager
        .createQueryBuilder(StockProductoOrmEntity, 'stock')
        .select('MIN(stock.id::text)', 'id')
        .addSelect('stock.producto_id', 'producto_id')
        .addSelect('SUM(stock.saldo_actual)', 'cantidad')
        .addSelect('SUM(stock.stock_minimo)', 'minimo')
        .where('stock.tenant_id = :tenantId', { tenantId })
        .groupBy('stock.producto_id')
        .getRawMany();
    return filas.map((f) =>
      StockProducto.desdePersistencia(
        {
          productoId: UniqueEntityId.desde(f.producto_id),
          cantidad: Number(f.cantidad),
          stockMinimo: Number(f.minimo),
        },
        UniqueEntityId.desde(f.id),
      ),
    );
  }

  async localesConFicha(productoId: UniqueEntityId): Promise<string[]> {
    const filas: Array<{ sucursal_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT sucursal_id FROM inventario_stocks WHERE tenant_id = $1 AND producto_id = $2 ORDER BY sucursal_id`,
      [TenantContext.currentTenantId(), productoId.toString()],
    );
    return filas.map((f) => f.sucursal_id);
  }

  async saldoDelNegocio(productoId: UniqueEntityId): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const [fichas]: Array<{ total: string | null }> = await this.dataSource.query(
      `SELECT SUM(GREATEST(saldo_actual, 0)) AS total FROM inventario_stocks WHERE tenant_id = $1 AND producto_id = $2`,
      [tenantId, productoId.toString()],
    );
    const [enCamino]: Array<{ total: string | null }> = await this.dataSource.query(
      `SELECT SUM(l.enviada) AS total
         FROM inventario_traspasos t
         JOIN inventario_traspasos_lineas l ON l.traspaso_id = t.id AND l.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1 AND t.estado = 'enviado' AND l.producto_id = $2`,
      [tenantId, productoId.toString()],
    );
    return Number(fichas?.total ?? 0) + Math.max(Number(enCamino?.total ?? 0), 0);
  }

  async listarProductosConFicha(): Promise<UniqueEntityId[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas: { producto_id: string }[] = await this.dataSource.manager
      .createQueryBuilder(StockProductoOrmEntity, 'stock')
      .select('DISTINCT stock.producto_id', 'producto_id')
      .where('stock.tenant_id = :tenantId', { tenantId })
      .getRawMany();
    return filas.map((f) => UniqueEntityId.desde(f.producto_id));
  }
}
