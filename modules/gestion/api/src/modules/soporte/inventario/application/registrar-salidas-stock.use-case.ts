import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { StockRepository } from '../domain/repositories/stock.repository';

export interface SalidaDelLote {
  productoId: string;
  cantidad: number;
  /**
   * Referencia OBLIGATORIA, a diferencia de la salida suelta: un lote sin
   * referencias no se puede reintentar sin duplicar, y el único llamador real
   * (el descuento de recetas) siempre la tiene.
   */
  referenciaId: string;
}

export interface RegistrarSalidasStockInput {
  salidas: SalidaDelLote[];
  /** Código de motivo, uno para todo el lote: los renglones son partes del mismo hecho. */
  motivo: string;
  /** RN-02: el descuento por receta deja el saldo negativo en vez de frenar la cocina. */
  permitirNegativo?: boolean;
}

export interface ResultadoSalidasStock {
  /** Renglones que entraron en ESTA llamada. */
  aplicados: number;
  /** Renglones que ya estaban (reentrega del mismo lote): no se descontaron de nuevo. */
  yaAplicados: number;
  /**
   * Productos sin ficha de stock: se saltearon y EL RESTO ENTRÓ IGUAL. La
   * política de avisar o reventar es del llamador (la receta avisa y sigue,
   * porque frenar el servicio por un insumo sin cargar sería peor).
   */
  sinFicha: string[];
}

/**
 * Descuenta VARIOS productos en UNA transacción: o salen todos, o no sale
 * ninguno.
 *
 * Existe por el descuento de recetas (P1): el lomo a lo pobre baja pan, carne,
 * papas y huevo, y hacerlo renglón por renglón dejaba fallos parciales — el
 * tercero reventaba con los dos primeros ya commiteados, el handler se tragaba
 * el error y el depósito quedaba mintiendo hasta el próximo inventario a mano.
 * Con el lote atómico, el fallo revierte todo y el reintento del buzón es
 * seguro: lo aplicado se reconoce por referencia y no se duplica.
 */
export class RegistrarSalidasStockUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: RegistrarSalidasStockInput): Promise<ResultadoSalidasStock> {
    if (input.salidas.length === 0) {
      return { aplicados: 0, yaAplicados: 0, sinFicha: [] };
    }
    const motivo = MotivoMovimiento.desdeCodigo(input.motivo);
    const resultados = await this.stocks.aplicarMovimientosAtomicos(
      input.salidas.map((salida) => ({
        productoId: UniqueEntityId.desde(salida.productoId),
        referenciaId: salida.referenciaId,
        aplicar: (stock) =>
          stock.registrarSalida(
            salida.cantidad,
            motivo,
            salida.referenciaId,
            input.permitirNegativo ?? false,
          ),
      })),
    );

    const resumen: ResultadoSalidasStock = { aplicados: 0, yaAplicados: 0, sinFicha: [] };
    for (const resultado of resultados) {
      if (resultado.estado === 'stock-no-encontrado') {
        resumen.sinFicha.push(resultado.productoId);
      } else if (resultado.estado === 'ya-aplicado') {
        resumen.yaAplicados += 1;
      } else {
        resumen.aplicados += 1;
        // Después del commit, igual que la salida suelta: el outbox ya los
        // tiene, así que un fallo acá no los pierde.
        await this.publisher.publish(resultado.stock.pullDomainEvents());
      }
    }
    return resumen;
  }
}
