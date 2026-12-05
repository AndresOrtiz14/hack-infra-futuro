import { EnvioRechazadoPorElSiiException } from '../../../fiscal.exceptions';
import { desescapar, leerParteDelSobre, type AmbienteDeFactura } from './autenticacion-factura-sii';
import { partirRut, pedir } from './upload-factura-sii';

/**
 * PREGUNTARLE AL SII POR UN DOCUMENTO PUNTUAL (QueryEstDte).
 *
 * El estado del envío (QueryEstUp) dice cuántos documentos del sobre entraron
 * y cuántos no, pero no cuáles. Con un sobre de facturas mezclado, eso dejaba
 * los documentos "esperando al SII" para siempre (#43, F4.3 del ciclo fiscal).
 * Este servicio contesta por UN documento: si el SII lo tiene registrado.
 *
 * Es SOAP, del mismo canal viejo, con el mismo token y el mismo cliente HTTP
 * que la consulta del envío. Los datos que se mandan (receptor, fecha, monto)
 * tienen que coincidir con los del documento que recibió el SII, así que se
 * sacan del XML firmado y no de la venta.
 *
 * El formato sale de la documentación del SII para desarrolladores (servicio
 * QueryEstDte.jws, operación getEstDte). No está probado contra certificación:
 * hay que confirmarlo allá antes de confiar en él.
 */

/** Lo que contesta el SII por un documento. */
export interface EstadoDelDocumento {
  /** DOK, DNK, FAU, FNA, FAN, EMP, TMD, TMC, MMD, MMC, AND, ANC, o un código de error. */
  estado: string;
  glosa: string | null;
  codigoDeError: string | null;
  glosaDeError: string | null;
}

/** Qué significa cada estado, según el SII. */
export const ESTADOS_DEL_DOCUMENTO: Record<string, string> = {
  DOK: 'el SII lo recibió y los datos coinciden',
  DNK: 'el SII lo recibió, pero los datos no coinciden con los registrados',
  FAU: 'el SII no lo recibió',
  FNA: 'el documento no está autorizado',
  FAN: 'el documento está anulado',
  EMP: 'la empresa no está autorizada a emitir documentos electrónicos',
  TMD: 'el SII lo tiene, y una nota de débito le modifica el texto',
  TMC: 'el SII lo tiene, y una nota de crédito le modifica el texto',
  MMD: 'el SII lo tiene, y una nota de débito le modifica los montos',
  MMC: 'el SII lo tiene, y una nota de crédito le modifica los montos',
  AND: 'el SII lo tiene, y una nota de débito lo anula',
  ANC: 'el SII lo tiene, y una nota de crédito lo anula',
};

/** Los datos del documento que pide la consulta, tal como van en el XML firmado. */
export interface DocumentoAConsultar {
  rutEmpresa: string;
  rutConsultante: string;
  rutReceptor: string;
  tipoDte: number;
  folio: number;
  /** AAAA-MM-DD, como en `FchEmis`. */
  fechaEmision: string;
  montoTotal: number;
}

/**
 * Saca del XML firmado lo que la consulta tiene que repetir. `null` si falta
 * algo: sin esos datos el SII contesta "no coinciden" y no se aprende nada.
 */
export function datosDelXmlFirmado(xml: string): Pick<DocumentoAConsultar, 'rutReceptor' | 'fechaEmision' | 'montoTotal'> | null {
  const rutReceptor = etiqueta(xml, 'RUTRecep');
  const fechaEmision = etiqueta(xml, 'FchEmis');
  const monto = etiqueta(xml, 'MntTotal');
  if (!rutReceptor || !fechaEmision || !/^\d{4}-\d{2}-\d{2}$/.test(fechaEmision) || !monto || !/^\d+$/.test(monto)) {
    return null;
  }
  return { rutReceptor, fechaEmision, montoTotal: Number(monto) };
}

/** El sobre de la consulta. Los nombres de los parámetros son los del WSDL de getEstDte. */
export function construirSobreDeEstadoDelDocumento(documento: DocumentoAConsultar, token: string): string {
  const [rutConsultante, dvConsultante] = partirRut(documento.rutConsultante);
  const [rutEmpresa, dvEmpresa] = partirRut(documento.rutEmpresa);
  const [rutReceptor, dvReceptor] = partirRut(documento.rutReceptor);
  // La fecha va DDMMAAAA, sin separadores, a diferencia de `FchEmis`.
  const [anio, mes, dia] = documento.fechaEmision.split('-');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"' +
    ' xmlns:def="http://DefaultNamespace"><soapenv:Body><def:getEstDte>' +
    `<RutConsultante>${rutConsultante}</RutConsultante>` +
    `<DvConsultante>${dvConsultante}</DvConsultante>` +
    `<RutCompania>${rutEmpresa}</RutCompania>` +
    `<DvCompania>${dvEmpresa}</DvCompania>` +
    `<RutReceptor>${rutReceptor}</RutReceptor>` +
    `<DvReceptor>${dvReceptor}</DvReceptor>` +
    `<TipoDte>${documento.tipoDte}</TipoDte>` +
    `<FolioDte>${documento.folio}</FolioDte>` +
    `<FechaEmisionDte>${dia}${mes}${anio}</FechaEmisionDte>` +
    `<MontoDte>${documento.montoTotal}</MontoDte>` +
    `<Token>${token}</Token>` +
    '</def:getEstDte></soapenv:Body></soapenv:Envelope>'
  );
}

/** Lee la respuesta, que viene con XML escapado adentro del SOAP. */
export function leerEstadoDelDocumento(sobre: string): EstadoDelDocumento {
  const adentro = leerParteDelSobre(sobre, 'getEstDteReturn') ?? sobre;
  const estado = etiqueta(adentro, 'ESTADO');
  if (!estado) {
    throw new EnvioRechazadoPorElSiiException(
      'al consultar el estado del documento',
      `la respuesta no trae ESTADO: ${sobre.slice(0, 300)}`,
    );
  }
  return {
    estado,
    glosa: etiqueta(adentro, 'GLOSA_ESTADO'),
    codigoDeError: etiqueta(adentro, 'ERR_CODE'),
    glosaDeError: etiqueta(adentro, 'GLOSA_ERR'),
  };
}

/** Pregunta por un documento. */
export async function consultarEstadoDelDocumento(
  documento: DocumentoAConsultar,
  token: string,
  ambiente: AmbienteDeFactura,
): Promise<EstadoDelDocumento> {
  const sobre = construirSobreDeEstadoDelDocumento(documento, token);
  return leerEstadoDelDocumento(await pedir(ambiente.urlEstadoDelDocumento, sobre, token, ambiente));
}

function etiqueta(xml: string, nombre: string): string | null {
  const encontrado = xml.match(new RegExp(`<(?:\\w+:)?${nombre}>([\\s\\S]*?)</(?:\\w+:)?${nombre}>`));
  return encontrado ? desescapar(encontrado[1]).trim() || null : null;
}
