import { QuienLoHace } from '../../domain/entities/traspaso.entity';
import { ConfirmacionDeAdminPort } from '../ports/confirmacion-de-admin.port';
import { ClaveDeAdminIncorrectaException, TraspasoAnularPideClaveException } from '../../inventario.exceptions';
import { DependenciasDelMovimiento, moverTraspaso, ResultadoDelTraspaso } from './mover-traspaso';

/**
 * ANULAR MIENTRAS NO SE RECIBA. Si ya había salido, la mercadería vuelve al
 * estante del ORIGEN, aunque el que anula esté parado en otro local o en
 * "Todos los locales". Lo hace cualquiera del origen, o un administrador.
 *
 * LO QUE YA SALIÓ PIDE LA CLAVE DE UN ADMINISTRADOR (re-auditoría del 19-10):
 * anularlo devuelve al stock del origen mercadería que ya va en la camioneta,
 * y sin control era la forma de hacerla desaparecer. Se decide con el estado
 * leído BAJO CANDADO: si alguien lo envía justo mientras otro anula el
 * borrador, el que anula se entera de que ahora pide la clave.
 */
export class AnularTraspasoUseCase {
  constructor(
    private readonly deps: DependenciasDelMovimiento,
    /** Opcional para los tests de antes: sin él, lo enviado no se puede anular. */
    private readonly confirmacion?: ConfirmacionDeAdminPort,
  ) {}

  async execute(id: string, quien: QuienLoHace, ahora: Date, claveAdmin?: string | null): Promise<ResultadoDelTraspaso> {
    const clave = (claveAdmin ?? '').trim();
    let autorizado = false;
    if (clave !== '') {
      if (this.confirmacion === undefined || !(await this.confirmacion.confirmar(clave))) {
        throw new ClaveDeAdminIncorrectaException();
      }
      autorizado = true;
    }
    return moverTraspaso(this.deps, id, 'anular', quien, (t, locales) => {
      if (t.estado === 'enviado' && !autorizado) throw new TraspasoAnularPideClaveException();
      return t.anular(quien, ahora, locales);
    });
  }
}
