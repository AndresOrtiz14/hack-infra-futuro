import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { FormaDevolucionAnulacion } from '../../domain/events/comprobante-anulado.event';
import { ComprobanteNoEncontradoException, FormaDeDevolucionRequeridaException } from '../../ventas.exceptions';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';

export interface AnularVentaConDevolucionInput {
  documentoId: string;
  /** Cómo se devuelve la plata. Obligatorio para anular una venta rechazada. */
  formaDevolucion?: FormaDevolucionAnulacion | null;
  /** La clave de un administrador, cuando quien anula no lo es. */
  clave?: string | null;
  /** Si la sesión es de un administrador: entonces no hace falta la clave. */
  esAdmin: boolean;
}

/**
 * "ANULAR LA VENTA" DESDE MIS VENTAS (punto 2, decisiones del 18-10).
 *
 * Un borrador se descarta como siempre: no se cobró ni salió nada.
 *
 * Una venta que el SII rechazó es otra cosa: se cobró y la mercadería salió.
 * Anularla devuelve la plata (preguntando cómo) y repone el stock, así que la
 * hace el administrador, o un cajero con la clave de un administrador: no el
 * rol de la sesión de cualquiera que esté parado en la caja.
 *
 * Lo que pasa después lo hacen los que escuchan `comprobante.anulado`:
 * inventario repone en el local de la venta, tesorería devuelve la plata,
 * fiscal deja el folio anotado como anulado y la bitácora anota quién fue.
 */
export class AnularVentaConDevolucionUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly claves: ClaveDeAdminPort,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularVentaConDevolucionInput): Promise<void> {
    const venta = await this.comprobantes.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (venta === null) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    if (venta.estado.esRechazada()) {
      if (!input.formaDevolucion) {
        throw new FormaDeDevolucionRequeridaException();
      }
      const clave = (input.clave ?? '').trim();
      if (!input.esAdmin && !(clave !== '' && (await this.claves.confirmar(clave)))) {
        throw new ClaveDeAdminIncorrectaException();
      }
    }

    // `anular` decide qué se puede anular (borrador o rechazada) y deja la
    // forma de devolución solo en la rechazada.
    venta.anular(input.formaDevolucion ?? null);
    await this.comprobantes.guardar(venta);
    await this.publisher.publish(venta.pullDomainEvents());
  }
}
