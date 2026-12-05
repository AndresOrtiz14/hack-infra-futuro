import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { FolioAnuladoRepository } from '../../domain/repositories/folio-anulado.repository';

export interface DteDTO {
  dteId: string;
  tipoDte: number;
  tipoDteDescripcion: string;
  folio: number | null;
  estado: string;
  trackId: string | null;
  /** Lo que dijo el SII al rechazarlo. Null si no está rechazado o no dio motivo. */
  motivoRechazo: string | null;
  /**
   * Los folios que este documento quemó al volver a mandarse, del más viejo
   * al más nuevo ("el 4567 quedó anulado"). Vacío si salió con el primero.
   */
  foliosAnulados: number[];
  /**
   * La dirección y la comuna con que salió el documento: las del local que
   * vendió si las tenía, si no las del negocio. Es lo que dice el XML, y lo que
   * el papel tiene que repetir.
   */
  origen: { direccion: string; comuna: string };
}

/** Va del documento comercial (venta/NC/ND) a su DTE, para mostrar folio y estado SII. */
export class ConsultarDtePorOrigenUseCase {
  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    /** Opcional: sin él, `foliosAnulados` sale vacío. */
    private readonly anulados?: FolioAnuladoRepository,
  ) {}

  async execute(documentoOrigenId: string): Promise<DteDTO | null> {
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(documentoOrigenId));
    if (documento === null) {
      return null;
    }
    return {
      dteId: documento.id.toString(),
      tipoDte: documento.tipoDte.codigo,
      tipoDteDescripcion: documento.tipoDte.descripcion(),
      folio: documento.folio ? documento.folio.valor : null,
      estado: documento.estado.codigo,
      trackId: documento.trackId ? documento.trackId.valor : null,
      motivoRechazo: documento.motivoRechazo,
      foliosAnulados: this.anulados ? await this.anulados.delDocumento(documento.id.toString()) : [],
      origen: {
        direccion: documento.datosOrigen.emisor?.direccionOrigen ?? '',
        comuna: documento.datosOrigen.emisor?.comunaOrigen ?? '',
      },
    };
  }
}
