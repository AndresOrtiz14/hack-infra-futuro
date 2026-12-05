import { Injectable } from '@nestjs/common';
import { AlmacenFirmaPort, CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { BovedaDeFirmaPort } from '../../domain/ports/boveda-de-firma.port';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { CertificadoDelNegocioNoDisponibleException } from '../../fiscal.exceptions';

/**
 * DE DÓNDE SALE LA FIRMA CUANDO HAY QUE EMITIR.
 *
 * Sale de la bóveda del negocio que está emitiendo, y de ningún otro lado.
 *
 * Esto reemplaza al adapter que la leía de una variable del servidor. Esa
 * variable es UNA SOLA: servía cuando había un negocio y era el nuestro, pero
 * con varios clientes el sistema le habría firmado los documentos de todos con
 * el certificado de uno, y cada boleta habría salido ante el SII con el RUT
 * equivocado. Emitir documentos tributarios a nombre de un tercero no es un
 * error de software, es un problema del comerciante con el SII.
 *
 * SI NO HAY FIRMA, NO SE FIRMA. Falla con un mensaje que dice qué hacer. Lo que
 * NUNCA hace es caer en otra fuente: ni una variable de entorno, ni el
 * certificado de otro negocio, ni uno de prueba. Un fallo ruidoso se arregla el
 * mismo día; una boleta firmada con el certificado equivocado se descubre
 * semanas después y ya está emitida.
 */
@Injectable()
export class AlmacenFirmaBovedaAdapter implements AlmacenFirmaPort {
  constructor(private readonly boveda: BovedaDeFirmaPort) {}

  async obtenerCredenciales(certificado: CertificadoDigital): Promise<CredencialesFirma> {
    const firma = await this.boveda.abrir(certificado.id.toString());
    if (firma === null) {
      throw new CertificadoDelNegocioNoDisponibleException();
    }
    return {
      pfx: firma.pfx,
      password: firma.password,
      rutTitular: certificado.rutContribuyente.valor,
    };
  }
}
