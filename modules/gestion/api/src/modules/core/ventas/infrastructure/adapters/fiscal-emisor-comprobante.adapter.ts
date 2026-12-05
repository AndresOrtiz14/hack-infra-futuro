import { Injectable } from '@nestjs/common';
import { ConsultarEmisorUseCase } from '../../../fiscal/application/emisor/consultar-emisor.use-case';
import {
  DatosEmisorComprobanteDto,
  EmisorComprobantePort,
} from '../../application/ports/emisor-comprobante.port';

/**
 * Cumple `EmisorComprobantePort` con los datos fiscales que fiscal guarda por
 * tenant. Mismo patrón que `ClientesConsultaFiscalAdapter`: el caso de uso de
 * ventas no sabe que del otro lado hay un módulo fiscal.
 */
@Injectable()
export class FiscalEmisorComprobanteAdapter implements EmisorComprobantePort {
  constructor(private readonly consultarEmisor: ConsultarEmisorUseCase) {}

  async consultar(): Promise<DatosEmisorComprobanteDto | null> {
    const emisor = await this.consultarEmisor.execute();
    if (emisor == null) return null;
    return {
      razonSocial: emisor.razonSocial,
      rut: emisor.rut,
      giro: emisor.giro,
      direccion: emisor.direccionOrigen,
      comuna: emisor.comunaOrigen,
    };
  }
}
