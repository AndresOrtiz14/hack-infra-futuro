import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';

/**
 * EL TIMBRE DEL DOCUMENTO, PARA IMPRIMIRLO.
 *
 * El TED (Timbre Electrónico del Documento) es el bloque firmado con la llave
 * del CAF que viaja DENTRO del XML del DTE, y es lo que la representación
 * impresa lleva como código de barras PDF417. No se genera de nuevo acá: se
 * EXTRAE del XML ya firmado, porque regenerarlo produciría un timbre distinto
 * del que el SII recibió y el papel dejaría de calzar con el documento.
 *
 * Devuelve `null` mientras el documento no tenga su XML firmado (la generación
 * es asíncrona: pasa cuando el cron arma el sobre). El que llama decide qué
 * mostrar mientras tanto — el ticket ya dice "Folio del SII pendiente".
 */
export class ObtenerTimbreDteUseCase {
  constructor(private readonly documentos: DocumentoTributarioRepository) {}

  async execute(origenId: string): Promise<string | null> {
    const dte = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(origenId));
    if (!dte || !dte.xmlFirmado) {
      return null;
    }
    return dte.xmlFirmado.match(/<TED[\s\S]*?<\/TED>/)?.[0] ?? null;
  }
}
