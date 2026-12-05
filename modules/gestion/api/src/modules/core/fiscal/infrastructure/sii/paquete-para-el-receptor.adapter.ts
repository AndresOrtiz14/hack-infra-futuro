import { Logger } from '@nestjs/common';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import {
  PaqueteParaElReceptor,
  PaqueteParaElReceptorPort,
} from '../../domain/ports/paquete-para-el-receptor.port';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { CertificadoDelNegocioNoDisponibleException } from '../../fiscal.exceptions';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';
import { armarEnvioDeIntercambio, nombreDelIntercambio } from './propio/intercambio-xml.builder';
import { generarRepresentacionImpresa } from './representacion-impresa';
import { enlaceDeConsulta } from '../http/enlace-de-consulta';

/**
 * ARMA EL CORREO DE LA FACTURA: el sobre de intercambio firmado con el
 * certificado del negocio, y el PDF.
 *
 * El sobre se firma con el mismo certificado y las mismas piezas que el sobre
 * que va al SII; lo que cambia es que va dirigido al cliente. El `<DTE>` va
 * adentro tal como se guardó al emitirlo: acá no se timbra ni se firma ningún
 * documento.
 */
export class PaqueteParaElReceptorAdapter implements PaqueteParaElReceptorPort {
  private readonly logger = new Logger(PaqueteParaElReceptorAdapter.name);

  constructor(
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
  ) {}

  async armar(dte: DocumentoTributario, ahora: Date): Promise<PaqueteParaElReceptor> {
    if (!dte.xmlFirmado || !dte.folio) {
      throw new Error('el documento todavía no tiene su XML firmado');
    }
    const certificado = await this.certificados.vigente(ahora);
    if (!certificado) {
      throw new CertificadoDelNegocioNoDisponibleException();
    }
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const emisor = dte.datosOrigen.emisor;

    const sobre = armarEnvioDeIntercambio({
      xmlDte: dte.xmlFirmado,
      tipoDte: dte.tipoDte.codigo,
      rutEmisor: emisor.rut,
      rutEnvia: firma.rutTitular,
      rutReceptor: dte.datosOrigen.receptor.rut,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      credenciales: credencialesParaFirmar(firma.pfx, firma.password),
      momento: ahora,
    });

    // El PDF es para leerlo; el que vale es el XML. Si el papel no se puede
    // armar, el correo sale igual con el XML, que es lo que exige la ley.
    let pdf: Buffer | null = null;
    try {
      pdf = await generarRepresentacionImpresa(dte, { urlConsulta: enlaceDeConsulta(dte.id.toString()) });
    } catch (error) {
      this.logger.error(`No se pudo armar el PDF del documento ${dte.id.toString()}: ${String(error)}`);
    }

    const base = `${dte.tipoDte.codigo}_${dte.folio.valor}`;
    return {
      // En ISO-8859-1, que es como lo declara y como se firmó: pasarlo a UTF-8
      // le cambiaría los bytes a los acentos y la firma dejaría de verificar.
      xml: {
        nombre: nombreDelIntercambio(emisor.rut, dte.tipoDte.codigo, dte.folio.valor),
        contenido: Buffer.from(sobre, 'latin1'),
        tipo: 'application/xml',
      },
      pdf: pdf ? { nombre: `DTE_${base}.pdf`, contenido: pdf, tipo: 'application/pdf' } : null,
    };
  }
}

/**
 * EN MODO SIMULADO NO SE LE MANDA NADA AL CLIENTE: el documento es de mentira
 * (no hay certificado ni SII de verdad), y un cliente que recibe una factura
 * falsa de su proveedor es un problema real.
 */
export class PaqueteParaElReceptorSimulado implements PaqueteParaElReceptorPort {
  armar(): Promise<PaqueteParaElReceptor> {
    return Promise.reject(
      new Error('el sistema está en modo de prueba, sin conexión con el SII; no se le manda nada al cliente'),
    );
  }
}
