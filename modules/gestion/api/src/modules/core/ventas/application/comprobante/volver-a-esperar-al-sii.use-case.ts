import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';

export interface VolverAEsperarAlSiiInput {
  documentoId: string;
}

/**
 * EL DOCUMENTO DE LA VENTA VOLVIÓ A SALIR AL SII (`dte.reemitido`): la venta
 * deja de estar rechazada y vuelve a esperar el veredicto.
 *
 * Sin esto, el reemitir de fiscal dejaba la venta rechazada para siempre: el
 * SII aceptaba el documento nuevo, el veredicto intentaba congelar una venta
 * que no estaba esperando nada, y el handler lo ignoraba como "ya aplicado".
 *
 * Idempotente: si la venta ya no está rechazada (se reenvió desde Mis ventas,
 * que la deja esperando antes de que llegue este evento), no hace nada.
 */
export class VolverAEsperarAlSiiUseCase {
  constructor(private readonly comprobantes: ComprobanteVentaRepository) {}

  async execute(input: VolverAEsperarAlSiiInput): Promise<void> {
    const venta = await this.comprobantes.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (venta === null || !venta.volverAEsperarAlSii()) {
      return;
    }
    await this.comprobantes.guardar(venta);
  }
}
