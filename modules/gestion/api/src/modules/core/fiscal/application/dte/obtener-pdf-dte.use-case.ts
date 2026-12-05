import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { EmisorDtePort } from '../../domain/ports/emisor-dte.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { BadRequestException } from '@nestjs/common';

export class ObtenerPdfDteUseCase {
  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    private readonly emisor: EmisorDtePort,
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  async execute(origenId: string): Promise<Uint8Array | null> {
    const doc = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(origenId));
    if (!doc || !doc.xmlFirmado) return null;
    
    if (!doc.estado.esEnviado() && !doc.estado.esAceptado()) {
        throw new BadRequestException('El DTE no está en un estado válido para generar PDF');
    }

    const certificado = await this.certificados.vigente(this.hoy());
    if (!certificado) throw new BadRequestException('No hay certificado vigente para generar el PDF');
    
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);

    return this.emisor.obtenerPdf(doc, firma);
  }
}
