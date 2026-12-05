import { QuienLoHace } from '../../domain/entities/traspaso.entity';
import { DependenciasDelMovimiento, moverTraspaso, ResultadoDelTraspaso } from './mover-traspaso';

/**
 * LLEGÓ AL DESTINO. Entra lo enviado (`traspaso_entrada`) y lo que no llegó
 * sale como merma del destino ("faltó en el traspaso"), con aviso al
 * administrador. Lo hace cualquiera del destino, o un administrador.
 *
 * `recibidas` por número de línea; lo que no viene llegó completo.
 * Recibirlo de nuevo no duplica: responde `ya-estaba`.
 */
export class RecibirTraspasoUseCase {
  constructor(private readonly deps: DependenciasDelMovimiento) {}

  execute(
    id: string,
    recibidas: Array<{ numeroLinea: number; recibida: number }>,
    quien: QuienLoHace,
    ahora: Date,
  ): Promise<ResultadoDelTraspaso> {
    const porLinea = new Map(recibidas.map((r) => [r.numeroLinea, r.recibida]));
    return moverTraspaso(this.deps, id, 'recibir', quien, (t, locales) => t.recibir(porLinea, quien, ahora, locales), {
      destino: true,
    });
  }
}
