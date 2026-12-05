import { Injectable } from '@nestjs/common';
import { AnotarFolioDeLaCajaUseCase } from '@modules/fiscal/application/caf/anotar-folio-de-la-caja.use-case';
import { ErrorDeFiscal } from '@modules/fiscal/fiscal.exceptions';
import {
  FolioDeLaCajaPort,
  FolioImpresoPorLaCaja,
} from '../../application/ports/folio-de-la-caja.port';
import { FolioDeLaCajaRechazadoException } from '../../ventas.exceptions';

/** Cumple `FolioDeLaCajaPort` con el caso de uso de fiscal que anota el folio apartado. */
@Injectable()
export class FiscalFolioDeLaCajaAdapter implements FolioDeLaCajaPort {
  constructor(private readonly anotarFolio: AnotarFolioDeLaCajaUseCase) {}

  async anotar(folio: FolioImpresoPorLaCaja): Promise<void> {
    try {
      await this.anotarFolio.execute({ ...folio, ahora: new Date() });
    } catch (error) {
      // La regla de fiscal se devuelve como de ventas, con el mismo mensaje:
      // quien sube la venta no tiene por qué saber qué módulo dijo que no.
      if (error instanceof ErrorDeFiscal) {
        throw new FolioDeLaCajaRechazadoException(error.message);
      }
      throw error;
    }
  }
}
