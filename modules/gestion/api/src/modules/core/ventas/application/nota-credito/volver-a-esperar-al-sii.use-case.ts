import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';

export interface VolverAEsperarAlSiiNotaCreditoInput {
  documentoId: string;
}

/**
 * LA NOTA DE CRÉDITO RECHAZADA VOLVIÓ A SALIR AL SII (`dte.reemitido` de un 61):
 * deja de estar rechazada y vuelve a esperar el veredicto.
 *
 * Es el reintento de la MISMA nota (S15 y #2, auditoría del 12-11): mismo id, así
 * que la plata y la mercadería no se devuelven de nuevo. Sin esto el reemitir de
 * fiscal dejaba la nota rechazada para siempre aunque el SII la aceptara.
 *
 * Idempotente: si la nota ya no está rechazada, no hace nada.
 */
export class VolverAEsperarAlSiiNotaCreditoUseCase {
  constructor(private readonly notas: NotaCreditoRepository) {}

  async execute(input: VolverAEsperarAlSiiNotaCreditoInput): Promise<void> {
    const nota = await this.notas.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (nota === null || !nota.volverAEsperarAlSii()) {
      return;
    }
    await this.notas.guardar(nota);
  }
}
