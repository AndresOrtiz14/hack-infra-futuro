import { Injectable } from '@nestjs/common';
import { AlmacenFirmaPort, CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';

@Injectable()
export class AlmacenFirmaSimuladoAdapter implements AlmacenFirmaPort {
  async obtenerCredenciales(certificado: CertificadoDigital): Promise<CredencialesFirma> {
    return {
      pfx: Buffer.from('pfx-simulado-dummy-data'),
      password: 'password123',
      rutTitular: certificado.rutContribuyente.valor,
    };
  }
}
