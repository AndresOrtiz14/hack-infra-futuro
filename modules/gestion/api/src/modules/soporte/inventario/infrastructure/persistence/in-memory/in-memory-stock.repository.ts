import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import {
  MovimientoDelLote,
  ResultadoConteoStock,
  ResultadoMovimientoDelLote,
  ResultadoMovimientoStock,
  StockRepository,
} from '../../../domain/repositories/stock.repository';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { saldoAlMomentoDelConteo } from '../../../domain/conteo-de-inventario';

/**
 * Los tests que no hablan de sucursales corren fuera de todo scope. Para esos,
 * el doble se comporta como antes: un solo local implícito.
 */
const LOCAL_UNICO = '__sin-sucursal__';

/**
 * Implementación en memoria de `StockRepository`. Se guarda por id del agregado
 * pero se consulta por producto (a lo más un stock por producto).
 */
export class InMemoryStockRepository
  extends InMemoryRepository<StockProducto>
  implements StockRepository
{
  /**
   * El kardex, opcional.
   *
   * En Postgres el saldo y su movimiento se escriben en la MISMA transacción,
   * así que el doble en memoria tiene que hacer lo mismo o los tests ven un
   * saldo sin la fila que lo explica. Es opcional porque no todos los tests
   * miran el kardex.
   */
  constructor(
    private readonly kardex?: {
      guardar(movimiento: MovimientoStock): Promise<void>;
      listarPorProducto?(productoId: UniqueEntityId): Promise<MovimientoStock[]>;
    },
  ) {
    super();
  }

  async listar(): Promise<StockProducto[]> {
    return this.delLocalActivo();
  }

  /**
   * Espejo de la columna `sucursal_id`: a qué local pertenece cada ficha.
   * `guardar` la escribe con el local activo al momento de guardarla, igual que
   * el adapter de Postgres.
   */
  override async guardar(stock: StockProducto): Promise<void> {
    const local = SucursalContext.actual();
    const yaTiene = this.localDe.get(stock.id.toString());
    if (yaTiene === undefined) {
      this.localDe.set(
        stock.id.toString(),
        local !== null && local.tipo === 'una' ? local.sucursalId : LOCAL_UNICO,
      );
    }
    await super.guardar(stock);
  }

  /**
   * Igual que el adapter real: si hay un local activo se busca SOLO su ficha.
   * Sin local (consolidado o fuera de request) no se filtra, que es lo que hace
   * que los tests viejos sigan viendo la única ficha que abrieron.
   */
  async buscarPorProducto(productoId: UniqueEntityId): Promise<StockProducto | null> {
    return this.delLocalActivo().find((s) => s.productoId.equals(productoId)) ?? null;
  }

  /**
   * Cierra la ficha. Igual que el adapter real: `aplicar` corre sobre la ficha
   * recién buscada (en memoria no hay saldo viejo que releer), sus movimientos
   * van al kardex y recién después se saca la ficha — el kardex sobrevive al
   * cierre.
   */
  async cerrarFichaAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null> {
    const stock = await this.buscarPorProducto(productoId);
    if (stock === null) return null;
    aplicar(stock);
    for (const movimiento of stock.movimientos) {
      await this.kardex?.guardar(movimiento);
    }
    this.store.delete(stock.id.toString());
    this.localDe.delete(stock.id.toString());
    return stock;
  }

  /** Igual que el adapter real: SOLO cambia el mínimo, el saldo no se toca acá. */
  async actualizarStockMinimoAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null> {
    const stock = await this.buscarPorProducto(productoId);
    if (stock === null) return null;
    aplicar(stock);
    await this.guardar(stock);
    return stock;
  }

  async listarBajoMinimo(): Promise<StockProducto[]> {
    return this.delLocalActivo().filter((s) => s.estaBajoMinimo());
  }

  async localesConFicha(productoId: UniqueEntityId): Promise<string[]> {
    return [
      ...new Set(
        this.todos()
          .filter((s) => s.productoId.equals(productoId))
          .map((s) => this.localDe.get(s.id.toString()) ?? LOCAL_UNICO),
      ),
    ].sort();
  }

  /** En memoria no hay traspasos en camino: la suma de las fichas, sin negativos. */
  async saldoDelNegocio(productoId: UniqueEntityId): Promise<number> {
    return this.todos()
      .filter((s) => s.productoId.equals(productoId))
      .reduce((total, s) => total + Math.max(s.cantidad, 0), 0);
  }

  async listarProductosConFicha(): Promise<UniqueEntityId[]> {
    const vistos = new Set<string>();
    return this.todos()
      .map((s) => s.productoId)
      .filter((id) => {
        if (vistos.has(id.toString())) {
          return false;
        }
        vistos.add(id.toString());
        return true;
      });
  }

  /** Las fichas del local activo, o todas si se está mirando el consolidado. */
  private delLocalActivo(): StockProducto[] {
    const local = SucursalContext.filtro();
    if (local === null) {
      return this.todos();
    }
    return this.todos().filter((s) => this.localDe.get(s.id.toString()) === local);
  }

  /**
   * Mismo contrato que el adapter real, incluido el chequeo de la referencia:
   * en memoria no hay concurrencia que romper, pero la idempotencia sí se
   * prueba acá y tiene que comportarse igual.
   */
  async aplicarMovimientoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (stock: StockProducto) => MovimientoStock,
  ): Promise<ResultadoMovimientoStock> {
    const stock = await this.buscarPorProducto(productoId);
    if (stock === null) {
      return { estado: 'stock-no-encontrado' };
    }
    const yaAplicado = referenciaId !== null ? this.referenciasAplicadas.get(referenciaId) : undefined;
    if (yaAplicado !== undefined) {
      // `stock.cantidad` es el saldo de AHORA, no el de cuando ese movimiento
      // entró: es lo que necesita la ponderación tardía del costo (ver el
      // puerto). El adapter real lo lee de la fila ya tomada con lock.
      return { estado: 'ya-aplicado', movimiento: yaAplicado, saldoActual: stock.cantidad };
    }
    const movimiento = aplicar(stock);
    await this.guardar(stock);
    await this.kardex?.guardar(movimiento);
    if (referenciaId !== null) {
      this.referenciasAplicadas.set(referenciaId, {
        cantidad: movimiento.cantidad,
        cantidadResultante: movimiento.cantidadResultante,
      });
    }
    return { estado: 'aplicado', stock };
  }

  /**
   * Mismo contrato que el adapter real. El kardex se lee del doble que se pasó
   * al construir (si sabe listar): en memoria hay un solo local por test.
   */
  async aplicarConteoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    momento: Date,
    aplicar: (stock: StockProducto, saldoAlMomento: number) => MovimientoStock | null,
  ): Promise<ResultadoConteoStock> {
    const stock = await this.buscarPorProducto(productoId);
    if (stock === null) return { estado: 'stock-no-encontrado' };
    const yaAplicado = referenciaId !== null ? this.referenciasAplicadas.get(referenciaId) : undefined;
    if (yaAplicado !== undefined) {
      return { estado: 'ya-aplicado', movimiento: yaAplicado, saldoActual: stock.cantidad };
    }
    const kardex = [...((await this.kardex?.listarPorProducto?.(productoId)) ?? [])].sort(
      (a, b) => a.occurredOn.getTime() - b.occurredOn.getTime(),
    );
    const antes = kardex.filter((m) => m.occurredOn.getTime() <= momento.getTime());
    const despues = kardex.filter((m) => m.occurredOn.getTime() > momento.getTime());
    const comoMovimiento = (m: MovimientoStock) => ({
      tipo: m.tipo.codigo,
      cantidad: m.cantidad,
      cantidadResultante: m.cantidadResultante,
    });
    const anterior = antes.length > 0 ? comoMovimiento(antes[antes.length - 1]) : null;
    const saldoAlMomento = saldoAlMomentoDelConteo(stock.cantidad, anterior, despues.map(comoMovimiento));
    const movimiento = aplicar(stock, saldoAlMomento);
    if (movimiento !== null) {
      await this.guardar(stock);
      await this.kardex?.guardar(movimiento);
      if (referenciaId !== null) {
        this.referenciasAplicadas.set(referenciaId, {
          cantidad: movimiento.cantidad,
          cantidadResultante: movimiento.cantidadResultante,
        });
      }
    }
    return { estado: 'aplicado', stock, movimiento, saldoAlMomento };
  }

  /** Las fichas del producto en los demás locales; el negativo cuenta como cero. */
  saldoEnOtrosLocales(productoId: UniqueEntityId): Promise<number> {
    const actual = SucursalContext.filtro() ?? LOCAL_UNICO;
    return Promise.resolve(
      this.todos()
        .filter((s) => s.productoId.equals(productoId) && this.localDe.get(s.id.toString()) !== actual)
        .reduce((total, s) => total + Math.max(s.cantidad, 0), 0),
    );
  }

  /**
   * El lote todo-o-nada del adapter real, simulado con un snapshot: si algún
   * `aplicar` lanza, se restauran TODAS las fichas y el kardex simulado queda
   * como estaba — así los tests unitarios pueden probar la atomicidad sin
   * Postgres (la carrera real se prueba en los e2e de concurrencia).
   */
  async aplicarMovimientosAtomicos(lote: MovimientoDelLote[]): Promise<ResultadoMovimientoDelLote[]> {
    if (lote.length === 0) return [];
    // Mismo orden estable que el adapter real: por producto.
    const ordenado = [...lote].sort((a, b) => {
      const idA = a.productoId.toString();
      const idB = b.productoId.toString();
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });

    // El "rollback" en memoria: se aplican los renglones sobre los agregados y,
    // si uno lanza, se reponen los props originales de cada ficha tocada.
    const resultados: ResultadoMovimientoDelLote[] = [];
    const movimientosDelLote: MovimientoStock[] = [];
    const referenciasNuevas: Array<[string, { cantidad: number; cantidadResultante: number }]> = [];
    const snapshots = new Map<string, { cantidad: number; stockMinimo: number }>();
    try {
      for (const item of ordenado) {
        const stock = await this.buscarPorProducto(item.productoId);
        if (stock === null) {
          resultados.push({ estado: 'stock-no-encontrado', productoId: item.productoId.toString() });
          continue;
        }
        const yaAplicado =
          item.referenciaId !== null ? this.referenciasAplicadas.get(item.referenciaId) : undefined;
        if (yaAplicado !== undefined) {
          resultados.push({
            estado: 'ya-aplicado',
            movimiento: yaAplicado,
            saldoActual: stock.cantidad,
            productoId: item.productoId.toString(),
          });
          continue;
        }
        if (!snapshots.has(stock.id.toString())) {
          snapshots.set(stock.id.toString(), {
            cantidad: stock.cantidad,
            stockMinimo: stock.stockMinimo,
          });
        }
        const movimiento = item.aplicar(stock);
        movimientosDelLote.push(movimiento);
        if (item.referenciaId !== null) {
          referenciasNuevas.push([
            item.referenciaId,
            { cantidad: movimiento.cantidad, cantidadResultante: movimiento.cantidadResultante },
          ]);
        }
        resultados.push({ estado: 'aplicado', stock, productoId: item.productoId.toString() });
      }
    } catch (error) {
      for (const [stockId, previo] of snapshots) {
        const ficha = this.store.get(stockId);
        if (ficha !== undefined) {
          this.store.set(
            stockId,
            StockProducto.desdePersistencia(
              { productoId: ficha.productoId, cantidad: previo.cantidad, stockMinimo: previo.stockMinimo },
              ficha.id,
            ),
          );
        }
      }
      throw error;
    }

    for (const resultado of resultados) {
      if (resultado.estado === 'aplicado') {
        await this.guardar(resultado.stock);
      }
    }
    for (const movimiento of movimientosDelLote) {
      await this.kardex?.guardar(movimiento);
    }
    for (const [referencia, datos] of referenciasNuevas) {
      this.referenciasAplicadas.set(referencia, datos);
    }
    return resultados;
  }

  /** Espejo del índice único de `inventario_movimientos` por (tenant, referencia). */
  private readonly referenciasAplicadas = new Map<
    string,
    { cantidad: number; cantidadResultante: number }
  >();

  private readonly localDe = new Map<string, string>();
}
