import { QuienLoHace } from '../../domain/entities/traspaso.entity';
import { DependenciasDelMovimiento, moverTraspaso, ResultadoDelTraspaso } from './mover-traspaso';

/**
 * LA MERCADERÍA SALE DEL ORIGEN: baja su stock ahí (`traspaso_salida`, sin
 * dejarlo negativo) y queda "en camino". Publica `traspaso.enviado` con la
 * guía, para el punto 5. Lo hace cualquiera del origen, o un administrador.
 */
export class EnviarTraspasoUseCase {
  constructor(private readonly deps: DependenciasDelMovimiento) {}

  execute(id: string, quien: QuienLoHace, ahora: Date): Promise<ResultadoDelTraspaso> {
    return moverTraspaso(this.deps, id, 'enviar', quien, (t, locales) => t.enviar(quien, ahora, locales), {
      origen: true,
      destino: true,
    });
  }
}
