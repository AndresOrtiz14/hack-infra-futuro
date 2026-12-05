import { EventPublisher } from '@shared/application/event-publisher';
import { BoletaDeLaCajaDescartada } from '../../domain/events/boleta-de-la-caja-descartada.event';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';

export interface DescartarVentaDeLaCajaInput {
  /** La clave del administrador que lo autoriza. */
  clave: string;
  /** La clave de idempotencia de la venta que se descarta. */
  claveIdempotencia: string;
  total: number;
  hechaEn: Date;
  /** El folio con que la caja ya imprimió la boleta, si salió con uno. */
  folio?: number;
  dispositivoId?: string;
}

/**
 * DESCARTAR UNA VENTA DE LA CAJA QUE NO SUBIÓ (M18, 28-11-2026).
 *
 * La venta que el servidor rechazó queda en la caja instalada con
 * "Reintentar" y "Descartar". Descartar la borraba del computador sin clave
 * ni rastro, aunque el cliente ya se hubiera llevado la boleta y el dinero
 * estuviera en el cajón. Ahora la caja pregunta acá primero: con la clave de
 * un administrador, y la ruta lo deja en la bitácora. Si la boleta ya salió
 * con un folio de la caja, se avisa al dueño: ese folio no llega al SII.
 *
 * No toca ninguna venta ni ningún folio: la venta nunca existió en el
 * servidor, y anular el folio ante el SII lo hace el dueño.
 */
export class DescartarVentaDeLaCajaUseCase {
  constructor(
    private readonly claves: ClaveDeAdminPort,
    private readonly publisher: EventPublisher,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async execute(input: DescartarVentaDeLaCajaInput): Promise<{ descartada: true; folio: number | null }> {
    if (!(await this.claves.confirmar(input.clave))) {
      throw new ClaveDeAdminIncorrectaException();
    }
    const folio = input.folio ?? null;
    if (folio !== null && input.dispositivoId !== undefined) {
      await this.publisher.publish([
        new BoletaDeLaCajaDescartada(
          input.claveIdempotencia,
          folio,
          input.dispositivoId,
          input.total,
          input.hechaEn,
          this.reloj(),
        ),
      ]);
    }
    return { descartada: true, folio };
  }
}
