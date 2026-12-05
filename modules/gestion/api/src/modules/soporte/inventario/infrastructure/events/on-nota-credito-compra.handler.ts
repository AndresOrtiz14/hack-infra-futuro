import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockRepository } from '../../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../../domain/repositories/movimiento-stock.repository';
import { PresentacionProductoPort } from '../../application/ports/presentacion-producto.port';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';
import { StockNoEncontradoException } from '../../inventario.exceptions';

/** Forma publicada por `compras` (ver `nota-de-credito-de-compra-registrada.event.ts`). */
interface NotaDeCreditoDeCompraEvent extends DomainEvent {
  /** La factura que corrige, o null si no se encontró. */
  facturaReferenciaId?: string | null;
  devuelveMercaderia: boolean;
  lineas: Array<{
    productoId: string;
    cantidad: number;
    enBultos: boolean;
    presentacionId?: string | null;
    netoLinea: number;
  }>;
}

/**
 * LA NOTA DE CRÉDITO DEL PROVEEDOR, EN EL STOCK Y EN EL COSTO.
 *
 * - Si se devolvió la mercadería, sale del stock del local donde se cargó la
 *   nota, con motivo `devolucion_compra` (deja pasar el negativo: la nota ya
 *   existe y el kardex tiene que decir que esa mercadería se fue).
 * - El costo baja con la plata de la nota (ver
 *   `CostoDelProductoPort.corregirPorNotaDeCredito`), pesado contra el stock
 *   de todo el negocio, igual que la compra. Sin devolución, la rebaja se
 *   reparte entre las unidades que entraron con la factura que corrige (las
 *   dice el kardex, ya en unidades de venta), y solo baja lo que queda.
 *
 * Idempotente por `nota_credito:{id}:{índice}`: la reentrega no saca dos veces
 * ni baja el costo dos veces.
 */
@Injectable()
export class OnNotaCreditoCompraHandler implements OnModuleInit {
  private readonly logger = new Logger(OnNotaCreditoCompraHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly presentaciones: PresentacionProductoPort,
    private readonly costos: CostoDelProductoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.nota-credito', (evento) => this.manejar(evento as NotaDeCreditoDeCompraEvent));
  }

  private async manejar(evento: NotaDeCreditoDeCompraEvent): Promise<void> {
    const actualizaCosto = await this.costos.loActualizaLaCompra();
    for (const [indice, linea] of evento.lineas.entries()) {
      if (!linea.productoId) continue;
      const referencia = `nota_credito:${evento.aggregateId}:${indice}`;
      const unidades =
        linea.enBultos || (linea.presentacionId ?? null) !== null
          ? await this.presentaciones.unidadesDeBultos(linea.productoId, linea.cantidad, linea.presentacionId)
          : linea.cantidad;
      const sale = evento.devuelveMercaderia === true && unidades > 0;
      try {
        if (sale) {
          await this.registrarSalida.execute({
            productoId: linea.productoId,
            cantidad: unidades,
            motivo: 'devolucion_compra',
            referenciaId: referencia,
            permitirNegativo: true,
          });
        }
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.warn(
            `Nota de crédito ${evento.aggregateId}: producto ${linea.productoId} sin ficha de stock, no se saca nada.`,
          );
        } else {
          throw error;
        }
      }
      if (!actualizaCosto) continue;
      // El saldo de antes es el de todo el negocio, igual que en la compra. Lo
      // de este local sale de su ficha (ya con lo devuelto afuera, por eso se
      // le vuelve a sumar); un saldo negativo cuenta como cero.
      const productoId = UniqueEntityId.desde(linea.productoId);
      const aqui = (await this.stocks.buscarPorProducto(productoId))?.cantidad ?? 0;
      const enLosDemas = await this.stocks.saldoEnOtrosLocales(productoId);
      const saldoAntes = Math.max(aqui, 0) + enLosDemas + (sale ? unidades : 0);
      await this.costos.corregirPorNotaDeCredito({
        productoId: linea.productoId,
        saldoAntes,
        unidadesQueSalen: sale ? unidades : 0,
        netoDevuelto: linea.netoLinea,
        unidadesDeLaFactura: sale ? null : await this.unidadesDeLaFactura(evento.facturaReferenciaId, linea.productoId),
        referenciaId: referencia,
      });
    }
  }

  /**
   * CUÁNTAS UNIDADES DE ESE PRODUCTO ENTRARON CON LA FACTURA QUE LA NOTA
   * CORRIGE. Salen del kardex: las entradas `compra:{factura}:{renglón}`, ya
   * convertidas a unidades de venta y con lo descartado adentro (se pagó igual,
   * igual que en la ponderación). `null` si la nota no trae su factura o si de
   * esa factura no entró nada de este producto: ahí no hay entre qué repartir.
   */
  private async unidadesDeLaFactura(facturaId: string | null | undefined, productoId: string): Promise<number | null> {
    if (!facturaId) return null;
    const prefijo = `compra:${facturaId}:`;
    const entradas = await this.movimientos.conLocalPorPrefijo(prefijo);
    const total = entradas
      .map(({ movimiento }) => movimiento)
      .filter(
        (m) =>
          m.tipo.codigo === 'entrada' &&
          m.productoId.toString() === productoId &&
          /^\d+$/.test((m.referenciaId ?? '').slice(prefijo.length)),
      )
      .reduce((suma, m) => suma + m.cantidad, 0);
    return total > 0 ? total : null;
  }
}
