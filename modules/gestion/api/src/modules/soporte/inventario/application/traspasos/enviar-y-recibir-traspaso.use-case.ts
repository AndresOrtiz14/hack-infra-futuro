import { QuienLoHace } from '../../domain/entities/traspaso.entity';
import { TraspasoDeOtroLocalException } from '../../inventario.exceptions';
import { DependenciasDelMovimiento, moverTraspaso, ResultadoDelTraspaso } from './mover-traspaso';

/**
 * "ENVIAR Y RECIBIR DE UNA", solo para el administrador: sale del origen y
 * entra completo al destino en la misma transacción. Es para el dueño que
 * lleva la mercadería él mismo y no tiene a nadie del otro lado que la reciba.
 */
export class EnviarYRecibirTraspasoUseCase {
  constructor(private readonly deps: DependenciasDelMovimiento) {}

  execute(id: string, quien: QuienLoHace, ahora: Date): Promise<ResultadoDelTraspaso> {
    // El controlador ya lo cierra con el guardia de administrador; esto es
    // para que el caso de uso no dependa de que alguien se acuerde.
    if (!quien.esAdmin) throw new TraspasoDeOtroLocalException('recibir', null);
    return moverTraspaso(
      this.deps,
      id,
      'enviar',
      quien,
      (t, locales) => t.enviarYRecibir(quien, ahora, locales),
      { origen: true, destino: true },
    );
  }
}
