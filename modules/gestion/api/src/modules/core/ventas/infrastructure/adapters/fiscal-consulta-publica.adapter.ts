import { Injectable } from '@nestjs/common';
import { ConsultarDtePorOrigenUseCase } from '../../../fiscal/application/dte/consultar-dte-por-origen.use-case';
import { ObtenerTimbreDteUseCase } from '../../../fiscal/application/dte/obtener-timbre-dte.use-case';
import {
  ConsultaPublicaDtePort,
  DocumentoParaElPapel,
} from '../../application/ports/consulta-publica-dte.port';

/**
 * De dónde sale la dirección pública.
 *
 * NO LLEVA EL SUBDOMINIO DEL NEGOCIO a propósito. La consulta pública no
 * necesita saber de qué tenant es el documento: el identificador ya lo
 * identifica solo, y la página es la misma para todos. Además el que escanea
 * es un comprador, no un usuario: mandarlo a `sunegocio.higestio.com` sería
 * llevarlo a la puerta de un sistema que no es suyo.
 */
const URL_PUBLICA_POR_DEFECTO = 'https://higestio.com';

/** Cumple `ConsultaPublicaDtePort` yendo de la venta a su DTE. */
@Injectable()
export class FiscalConsultaPublicaAdapter implements ConsultaPublicaDtePort {
  constructor(
    private readonly consultarDte: ConsultarDtePorOrigenUseCase,
    private readonly obtenerTimbre: ObtenerTimbreDteUseCase,
  ) {}

  async paraComprobante(comprobanteId: string): Promise<DocumentoParaElPapel | null> {
    const dte = await this.consultarDte.execute(comprobanteId);
    // SIN FOLIO NO HAY QUÉ MOSTRAR. La consulta pública exige folio, así que un
    // documento a medio emitir devolvería 404 y el comprador se llevaría un QR
    // roto. Mejor que el papel no lo traiga.
    if (dte === null || dte.folio === null) {
      return null;
    }
    const base = (process.env.URL_PUBLICA ?? URL_PUBLICA_POR_DEFECTO).replace(/\/+$/, '');
    return {
      // El código del SII, para que el papel pueda titularse con el nombre que
      // el SII exige y no con "BOLETA" a secas.
      tipoDte: dte.tipoDte,
      // EL FOLIO SALE DEL DOCUMENTO, que lo tiene desde que se emitió. La venta
      // lo guarda recién cuando el SII acepta, media hora después, y hasta
      // entonces el papel quedaba sin número y declarándose de cortesía.
      //
      // UN DOCUMENTO RECHAZADO CONSERVA SU FOLIO pero no es la boleta de nadie,
      // así que no se entrega: con folio el papel se declara representación
      // impresa, y eso sobre algo que el SII rebotó sería mentir.
      folio: dte.estado === 'rechazado' ? null : dte.folio,
      url: `${base}/boleta/${dte.dteId}`,
      // Se saca del XML firmado y no se regenera: rehacerlo daría un timbre
      // distinto, que no valida contra el documento que se emitió.
      ted: await this.obtenerTimbre.execute(comprobanteId),
      // La dirección con que salió el documento, que es la del local que vendió.
      ...(dte.origen?.direccion ? { origen: dte.origen } : {}),
    };
  }
}
