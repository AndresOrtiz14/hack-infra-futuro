import { Injectable } from '@nestjs/common';
import { ArchivoDelLibroDeGuiasPort } from '../../domain/ports/archivo-del-libro-de-guias.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { LibroSinCertificadoException } from '../../fiscal.exceptions';
import { construirEnvioLibroDeGuias, envolverLibroDeGuias } from './propio/libro-guias-xml.builder';
import { ESPACIOS_DE_NOMBRES_DEL_LIBRO } from './propio/libro-xml.builder';
import { firmarElementoEnvuelto } from './propio/xmldsig.firmador';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';

/**
 * EL LIBRO DE GUÍAS EN XML, FIRMADO CON EL CERTIFICADO DEL NEGOCIO, con las
 * mismas piezas con que se certificó el libro de guías ante el SII
 * (`scripts/libros-de-pruebas.ts`): el armado, la firma envuelta y el
 * envoltorio. No se manda a ninguna parte: se entrega cuando el SII lo pide.
 *
 * En modo simulado (`firmar: false`) sale sin firma: el certificado de la demo
 * no es de verdad y el archivo no se le entrega a nadie.
 */
@Injectable()
export class ArchivoDelLibroDeGuiasAdapter implements ArchivoDelLibroDeGuiasPort {
  constructor(
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly firmar: boolean,
  ) {}

  async armar(partes: Parameters<ArchivoDelLibroDeGuiasPort['armar']>[0]): Promise<string> {
    const id = `LibroGuia_${partes.periodo.replace('-', '')}`;
    let rutEnvia = partes.emisor.rut;
    let credenciales = null;
    if (this.firmar) {
      const certificado = await this.certificados.vigente(partes.momento);
      if (!certificado) throw new LibroSinCertificadoException();
      const firma = await this.almacenFirma.obtenerCredenciales(certificado);
      credenciales = credencialesParaFirmar(firma.pfx, firma.password);
      rutEnvia = firma.rutTitular;
    }
    const envio = construirEnvioLibroDeGuias({
      caratula: {
        rutEmisor: partes.emisor.rut,
        rutEnvia,
        periodo: partes.periodo,
        fechaResolucion: partes.emisor.fechaResolucion,
        numeroResolucion: partes.emisor.numeroResolucion,
        folioNotificacion: partes.folioNotificacion,
        tipoEnvio: 'TOTAL',
      },
      resumen: partes.resumen,
      guias: partes.lineas,
      id,
      momento: partes.momento,
    });
    const firma = credenciales ? firmarElementoEnvuelto(envio, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_LIBRO) : '';
    return envolverLibroDeGuias(envio, firma);
  }
}
