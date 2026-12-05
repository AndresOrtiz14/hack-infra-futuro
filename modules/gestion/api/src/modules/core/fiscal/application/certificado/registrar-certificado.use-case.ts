import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { revisarQueSirveParaReemplazar } from './sirve-para-reemplazar';

export interface RegistrarCertificadoInput {
  rutContribuyente: string;
  serie: string;
  notValidAfter: Date;
  /** Ya vio que vence antes que el que tiene, y lo quiere igual (como al subir el archivo). */
  reemplazarAunqueVenzaAntes?: boolean;
}

export class RegistrarCertificadoUseCase {
  constructor(
    private readonly certificados: CertificadoRepository,
  ) {}

  async execute(input: RegistrarCertificadoInput, ahora: Date = new Date()): Promise<string> {
    const rut = Rut.crear(input.rutContribuyente);
    // Las mismas que al subir el archivo: ni vencido, ni el viejo encima del vigente.
    revisarQueSirveParaReemplazar(
      input.notValidAfter,
      await this.certificados.vigente(ahora),
      input.reemplazarAunqueVenzaAntes,
      ahora,
    );
    const certificado = CertificadoDigital.crear({
      rutContribuyente: rut,
      serie: input.serie,
      notValidAfter: input.notValidAfter,
    });

    await this.certificados.guardar(certificado);
    return certificado.id.toString();
  }
}
