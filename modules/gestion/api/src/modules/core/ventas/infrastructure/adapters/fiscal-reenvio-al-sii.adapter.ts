import { Injectable } from '@nestjs/common';
import { ReemitirDteUseCase } from '@modules/fiscal/application/dte/reemitir-dte.use-case';
import { TransicionDteInvalidaException } from '@modules/fiscal/fiscal.exceptions';
import { ReceptorParaElSii, ReenvioAlSiiPort, ResultadoDelReenvio } from '../../application/ports/reenvio-al-sii.port';
import { VentaSinDocumentoAnteElSiiException, VentaYaReenviadaException } from '../../ventas.exceptions';

/** Cumple `ReenvioAlSiiPort` con el reemitir de fiscal (folio nuevo, el viejo queda anulado). */
@Injectable()
export class FiscalReenvioAlSiiAdapter implements ReenvioAlSiiPort {
  constructor(private readonly reemitir: ReemitirDteUseCase) {}

  async reenviar(ventaId: string, receptor: ReceptorParaElSii | null): Promise<ResultadoDelReenvio> {
    let resultado;
    try {
      resultado = await this.reemitir.porOrigen(ventaId, { receptor });
    } catch (error) {
      // El documento ya no está rechazado: otro reenvío de la misma venta
      // (el doble toque) salió primero. No se tomó ningún folio.
      if (error instanceof TransicionDteInvalidaException) {
        throw new VentaYaReenviadaException(ventaId);
      }
      throw error;
    }
    if (resultado === null) {
      throw new VentaSinDocumentoAnteElSiiException(ventaId);
    }
    return { folioNuevo: resultado.folioNuevo, folioAnulado: resultado.folioAnulado };
  }
}
