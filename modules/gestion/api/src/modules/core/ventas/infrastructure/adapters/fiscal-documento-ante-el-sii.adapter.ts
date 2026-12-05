import { Injectable } from '@nestjs/common';
import { ConsultarDtePorOrigenUseCase } from '@modules/fiscal/application/dte/consultar-dte-por-origen.use-case';
import { DocumentoActualAnteElSii, DocumentoAnteElSiiPort } from '../../application/ports/documento-ante-el-sii.port';

/** Cumple `DocumentoAnteElSiiPort` leyendo el documento tributario de la venta. */
@Injectable()
export class FiscalDocumentoAnteElSiiAdapter implements DocumentoAnteElSiiPort {
  constructor(private readonly consultar: ConsultarDtePorOrigenUseCase) {}

  async actual(ventaId: string): Promise<DocumentoActualAnteElSii | null> {
    const dte = await this.consultar.execute(ventaId);
    return dte === null ? null : { folio: dte.folio, estado: dte.estado };
  }
}
