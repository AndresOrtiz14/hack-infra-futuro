import { Injectable } from '@nestjs/common';
import { CafRepository } from '@modules/fiscal/domain/repositories/caf.repository';
import { EmisionDelNegocioPort } from '@modules/fiscal/domain/ports/emision-del-negocio.port';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { FoliosDeNotaDeCreditoPort } from '../../application/ports/folios-de-nota-de-credito.port';

/**
 * Cumple `FoliosDeNotaDeCreditoPort` con lo que fiscal ya sabe: si el negocio
 * tiene encendida la emisión y si le queda un archivo de folios 61 vigente. Es
 * la misma pregunta que se hace fiscal antes de timbrar (`cafVigentePara`), así
 * que lo que acá se deja pasar allá se puede emitir.
 */
@Injectable()
export class FiscalFoliosDeNotaDeCreditoAdapter implements FoliosDeNotaDeCreditoPort {
  constructor(
    private readonly emision: EmisionDelNegocioPort,
    private readonly cafs: CafRepository,
  ) {}

  async alcanzanParaEmitir(): Promise<boolean> {
    if (!(await this.emision.estaEncendida())) {
      return true;
    }
    return (await this.cafs.cafVigentePara(TipoDte.NOTA_CREDITO, new Date())) !== null;
  }
}
