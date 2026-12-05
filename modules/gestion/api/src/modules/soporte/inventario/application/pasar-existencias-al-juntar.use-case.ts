import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { StockRepository } from '../domain/repositories/stock.repository';

export interface PasarExistenciasAlJuntarInput {
  /** La ficha que se juntó (el six-pack cargado aparte). */
  deProductoId: string;
  /** El producto base que se queda (la lata). */
  aProductoId: string;
  /** Cuánto de la unidad base trae una del viejo: 6 latas por six-pack. */
  equivalencia: number;
}

/**
 * EL STOCK DE LA FICHA QUE SE JUNTÓ PASA AL PRODUCTO BASE, CONVERTIDO.
 *
 * Había 4 six-packs: la ficha vieja queda en 0 y la lata suma 24. En el local
 * activo, en UNA transacción para las dos fichas: o pasa todo o no pasa nada.
 *
 * Lo que se mueve es lo que la ficha vieja tenía al leerla. Si justo entre la
 * lectura y el candado se vendió uno (la ficha ya está inactiva, pero un
 * mostrador con la pantalla vieja todavía podía), la vieja queda en -1 y la
 * lata con los 24: el total sigue siendo el verdadero, y el -1 dice dónde mirar.
 * Un saldo negativo también pasa, convertido: era una venta sin stock, y
 * borrarlo escondería el faltante.
 *
 * La reentrega del evento no mueve dos veces: la ficha vieja ya está en cero
 * (no hay nada que pasar) y, si no, las referencias del kardex lo reconocen.
 */
export class PasarExistenciasAlJuntarUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: PasarExistenciasAlJuntarInput, localId: string): Promise<'pasado' | 'nada-que-pasar'> {
    const viejo = await this.stocks.buscarPorProducto(UniqueEntityId.desde(input.deProductoId));
    const cantidad = viejo?.cantidad ?? 0;
    if (cantidad === 0) return 'nada-que-pasar';
    const enLaBase = Math.round(Math.abs(cantidad) * input.equivalencia * 1000) / 1000;
    const referencia = `juntar:${input.deProductoId}:${localId}`;
    const motivo = MotivoMovimiento.PRESENTACION;

    const resultados = await this.stocks.aplicarMovimientosAtomicos([
      {
        productoId: UniqueEntityId.desde(input.deProductoId),
        referenciaId: `${referencia}:sale`,
        // La vieja ya está juntada: sin esto su salida se haría en la base.
        sinTraducir: true,
        aplicar: (stock) =>
          cantidad > 0
            ? stock.registrarSalida(cantidad, motivo, `${referencia}:sale`, true)
            : stock.registrarEntrada(-cantidad, motivo, `${referencia}:sale`),
      },
      {
        productoId: UniqueEntityId.desde(input.aProductoId),
        referenciaId: `${referencia}:entra`,
        aplicar: (stock) =>
          cantidad > 0
            ? stock.registrarEntrada(enLaBase, motivo, `${referencia}:entra`)
            : stock.registrarSalida(enLaBase, motivo, `${referencia}:entra`, true),
      },
    ]);
    for (const resultado of resultados) {
      if (resultado.estado === 'aplicado') await this.publisher.publish(resultado.stock.pullDomainEvents());
    }
    return 'pasado';
  }
}
